import * as admin from 'firebase-admin';
import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import * as crypto from 'crypto';

const REGION = 'asia-south1'; // Mumbai (India-first)

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeEmail(email: unknown): string {
  return String(email || '').trim().toLowerCase();
}

function normalizePhone(phone: unknown): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

function suppressionId(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_').slice(0, 120) || 'unknown';
}

function checkSpam(body: Record<string, unknown>, honeypotField: string): { isSpam: boolean; reason?: string } {
  const hp = body[honeypotField || '_gotcha'] ?? body.website_hp;
  if (hp !== undefined && hp !== null && String(hp).trim() !== '') {
    return { isSpam: true, reason: 'honeypot_triggered' };
  }
  const blob = `${String(body.fullName || body.name || '')} ${String(body.notes || body.message || '')}`.toLowerCase();
  if ((blob.match(/https?:\/\//g) || []).length >= 3) {
    return { isSpam: true, reason: 'excessive_links' };
  }
  const keywords = ['crypto airdrop', 'viagra', 'casino bonus', 'guaranteed loan 100%', 'buy backlinks', 'seo blast'];
  if (keywords.some((k) => blob.includes(k))) {
    return { isSpam: true, reason: 'spam_keyword_match' };
  }
  const email = normalizeEmail(body.email);
  const blockedDomains = ['mailinator.com', 'guerrillamail.com', 'tempmail.com', '10minutemail.com'];
  if (email && blockedDomains.some((d) => email.endsWith(`@${d}`))) {
    return { isSpam: true, reason: 'disposable_email_domain' };
  }
  return { isSpam: false };
}

/**
 * PUBLIC WRITE-ONLY LEAD CAPTURE ENDPOINT (Web Forms & Website Webhooks)
 * - Accepts POST only (JSON or application/x-www-form-urlencoded). Rejects GET/PUT/DELETE with 405.
 * - Protected by per-form key bound strictly to one companyId + formId (timingSafeEqual).
 * - Rate-limited per IP and per form in server-only `rateLimits` collection (client rules deny all access).
 * - Checks honeypot, spam heuristics, and India DPDP consent when required.
 * - Writes ONLY to companies/{companyId}/marketing/{companyId}_marketing/leads. NEVER reads or returns company data.
 */
export const submitMarketingLead = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed. This endpoint is write-only.' });
    return;
  }

  const db = admin.firestore();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const companyId = String(req.query.companyId || body.companyId || '').trim();
  const formId = String(req.query.formId || body.formId || '').trim();
  const providedKey = String(req.headers['x-vakya-form-key'] || req.query.formKey || body.formKey || '').trim();

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(companyId) || !/^[a-zA-Z0-9_-]{3,80}$/.test(formId) || !providedKey) {
    res.status(400).json({ ok: false, error: 'Invalid submission parameters.' });
    return;
  }

  const rootRef = db.collection('companies').doc(companyId).collection('marketing').doc(`${companyId}_marketing`);
  const companySnap = await db.collection('companies').doc(companyId).get();
  if (!companySnap.exists) {
    res.status(404).json({ ok: false, error: 'Form is unavailable.' });
    return;
  }
  const company = companySnap.data() || {};
  const enabledModules: string[] = Array.isArray(company.enabledModules) ? company.enabledModules : [];
  if (!enabledModules.includes('marketing') || !['trial', 'active'].includes(String(company.status || ''))) {
    res.status(403).json({ ok: false, error: 'Lead capture is unavailable for this workspace.' });
    return;
  }

  const formSnap = await rootRef.collection('forms').doc(formId).get();
  if (!formSnap.exists) {
    res.status(404).json({ ok: false, error: 'Form is unavailable.' });
    return;
  }
  const form = formSnap.data() || {};
  if (form.companyId !== companyId || !form.active) {
    res.status(403).json({ ok: false, error: 'Form is unavailable.' });
    return;
  }

  const storedHash = String(form.formKeyHash || '');
  const providedHash = crypto.createHash('sha256').update(providedKey).digest('hex');
  const keyOk = storedHash
    ? timingSafeMatch(storedHash, providedHash)
    : timingSafeMatch(String(form.formKey || ''), providedKey);
  if (!keyOk) {
    res.status(403).json({ ok: false, error: 'Invalid form key.' });
    return;
  }

  // Load settings for rate limit & SLA
  const settingsSnap = await rootRef.collection('settings').doc('default').get();
  const settings = settingsSnap.data() || {};
  const maxPerIp = Number(settings.rateLimitMaxPerHourPerIp || 30);
  const maxPerForm = Number(settings.rateLimitMaxPerHourPerForm || 300);

  const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
  const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 20);
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const oneHourMs = 60 * 60 * 1000;

  // Enforce IP & form hourly sliding windows inside transaction
  const ipLimitRef = rootRef.collection('rateLimits').doc(`ip_${ipHash}`);
  const formLimitRef = rootRef.collection('rateLimits').doc(`form_${formId}`);
  const allowed = await db.runTransaction(async (tx) => {
    const [ipDoc, fDoc] = await Promise.all([tx.get(ipLimitRef), tx.get(formLimitRef)]);
    const ipData = ipDoc.data() || {};
    const fData = fDoc.data() || {};

    const ipStart = ipData.windowStartMs && nowMs - Number(ipData.windowStartMs) < oneHourMs ? Number(ipData.windowStartMs) : nowMs;
    const ipCount = ipStart === Number(ipData.windowStartMs) ? Number(ipData.count || 0) : 0;
    const fStart = fData.windowStartMs && nowMs - Number(fData.windowStartMs) < oneHourMs ? Number(fData.windowStartMs) : nowMs;
    const fCount = fStart === Number(fData.windowStartMs) ? Number(fData.count || 0) : 0;

    if (ipCount >= maxPerIp || fCount >= maxPerForm) {
      return false;
    }
    tx.set(ipLimitRef, { windowStartMs: ipStart, count: ipCount + 1, updatedAt: nowIso });
    tx.set(formLimitRef, { windowStartMs: fStart, count: fCount + 1, updatedAt: nowIso });
    return true;
  });

  if (!allowed) {
    res.status(429).json({ ok: false, error: 'Too many submissions. Please try again later.' });
    return;
  }

  // Honeypot & spam check
  const spam = checkSpam(body, String(form.honeypotField || '_gotcha'));
  if (spam.isSpam) {
    await rootRef.collection('forms').doc(formId).update({
      spamBlockedCount: admin.firestore.FieldValue.increment(1),
      updatedAt: nowIso,
    });
    res.status(400).json({ ok: false, error: 'Submission could not be accepted.' });
    return;
  }

  // DPDP consent check
  const consentGranted = body.dpdpConsentGranted === true || body.dpdpConsentGranted === 'true' || body.consent === 'on';
  if (form.requireDpdpConsent !== false && !consentGranted) {
    res.status(400).json({ ok: false, error: 'Consent is required before submitting.' });
    return;
  }

  const fullName = String(body.fullName || body.name || '').trim().slice(0, 160);
  const email = normalizeEmail(body.email);
  const phone = String(body.phone || body.mobile || '').trim().slice(0, 30);
  const normPhone = normalizePhone(phone);
  if (!fullName || (!email && normPhone.length < 10)) {
    res.status(400).json({ ok: false, error: 'Please provide a name and either an email or 10-digit mobile number.' });
    return;
  }

  const leadId = `ml_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const slaMinutes = Number(settings.firstResponseSlaMinutes || 60);
  const slaDueAt = new Date(nowMs + slaMinutes * 60_000).toISOString();

  await db.runTransaction(async (tx) => {
    tx.set(rootRef.collection('leads').doc(leadId), {
      id: leadId,
      companyId,
      fullName,
      companyName: String(body.companyName || body.company || '').trim().slice(0, 160) || null,
      designation: String(body.designation || '').trim().slice(0, 120) || null,
      email: email || null,
      normalizedEmail: email || null,
      phone: phone || null,
      normalizedPhone: normPhone || null,
      city: String(body.city || '').trim().slice(0, 100) || null,
      state: String(body.state || '').trim().slice(0, 100) || null,
      productInterest: String(body.productInterest || form.defaultProduct || '').trim().slice(0, 120) || null,
      source: String(body.source || form.defaultSource || 'Web Form').trim().slice(0, 80),
      formId,
      stage: 'New',
      score: consentGranted ? 10 : 0,
      isHotLead: false,
      tags: ['Web Capture'],
      attribution: {
        utmSource: String(body.utm_source || req.query.utm_source || '').trim() || null,
        utmMedium: String(body.utm_medium || req.query.utm_medium || '').trim() || null,
        utmCampaign: String(body.utm_campaign || req.query.utm_campaign || '').trim() || null,
        utmTerm: String(body.utm_term || req.query.utm_term || '').trim() || null,
        utmContent: String(body.utm_content || req.query.utm_content || '').trim() || null,
        referrer: String(req.headers.referer || body.referrer || '').trim().slice(0, 300) || null,
        campaignId: String(body.campaignId || form.defaultCampaignId || '').trim() || null,
        adSet: String(body.adSet || body.adset_name || '').trim() || null,
        adName: String(body.adName || body.ad_name || '').trim() || null,
        keyword: String(body.keyword || body.utm_term || '').trim() || null,
        landingPage: String(body.landingPage || body.pageUrl || '').trim().slice(0, 300) || null,
        device: /mobile|iphone|android/i.test(String(req.headers['user-agent'] || '')) ? 'Mobile' : 'Desktop',
      },
      dpdpConsentGranted: consentGranted,
      dpdpConsentText: String(form.dpdpConsentText || ''),
      dpdpConsentAt: consentGranted ? nowIso : null,
      doNotContact: false,
      slaDueAt,
      lastActivityAt: nowIso,
      activities: [
        {
          id: `act_${leadId}`,
          type: 'form_submit',
          summary: `Captured via ${String(form.name || 'Web Form')}`,
          detail: consentGranted ? 'DPDP consent recorded.' : undefined,
          actorUid: 'public_form',
          actorName: 'Web Form',
          createdAt: nowIso,
        },
      ],
      ownerId: String(form.ownerId || ''),
      teamId: form.teamId || null,
      departmentId: form.departmentId || null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    tx.update(rootRef.collection('forms').doc(formId), {
      submissionsCount: admin.firestore.FieldValue.increment(1),
      updatedAt: nowIso,
    });
  });

  // Never return lead details, counts, or company internal data.
  res.status(201).json({
    ok: true,
    message: String(form.thankYouMessage || 'Thank you! We have received your inquiry.'),
  });
});

/**
 * PUBLIC ONE-CLICK UNSUBSCRIBE ENDPOINT (DPDP & Suppression Compliance)
 * Marks the email in suppressionList and sets doNotContact on matching lead without leaking data.
 */
export const marketingUnsubscribe = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed.' });
    return;
  }
  const companyId = String(req.query.companyId || req.body?.companyId || '').trim();
  const email = normalizeEmail(req.query.email || req.body?.email);
  const sig = String(req.query.sig || req.body?.sig || '').trim();
  const secret = process.env.MARKETING_UNSUBSCRIBE_SECRET || '';

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(companyId) || !email.includes('@')) {
    res.status(400).send('Invalid unsubscribe link.');
    return;
  }
  if (secret) {
    const expected = crypto.createHmac('sha256', secret).update(`${companyId}:${email}`).digest('hex');
    if (!timingSafeMatch(expected, sig)) {
      res.status(403).send('Invalid unsubscribe signature.');
      return;
    }
  }

  const db = admin.firestore();
  const rootRef = db.collection('companies').doc(companyId).collection('marketing').doc(`${companyId}_marketing`);
  const nowIso = new Date().toISOString();
  await rootRef.collection('suppressionList').doc(suppressionId(email)).set({
    id: suppressionId(email),
    companyId,
    email,
    reason: 'unsubscribed',
    createdAt: nowIso,
  }, { merge: true });

  const leadsSnap = await rootRef.collection('leads').where('normalizedEmail', '==', email).get();
  const batch = db.batch();
  leadsSnap.docs.forEach((d) => {
    batch.update(d.ref, {
      doNotContact: true,
      unsubscribedAt: nowIso,
      updatedAt: nowIso,
    });
  });
  await batch.commit();

  res.status(200).send('You have been unsubscribed from future marketing emails.');
});

/**
 * SERVER-SIDE EMAIL SENDER ADAPTER (SES / SendGrid / Resend)
 * Enforces:
 * 1. Tenant isolation & active marketing permission.
 * 2. Hard suppression / Do Not Contact / unsubscribe guard (NEVER sends to unsubscribed recipients).
 * 3. Per-company daily email send quota from settings/plan.
 * 4. Secret-backed provider check (reports clear setup state when secret is absent).
 */
export const sendMarketingEmailStep = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  if (!req.auth || !req.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'Please sign in with a verified email.');
  }
  const companyId = String(req.auth.token.companyId || '');
  const role = String(req.auth.token.role || '');
  if (!companyId || role === 'super_admin' || role.startsWith('vendor_')) {
    throw new HttpsError('permission-denied', 'Unauthorized marketing send request.');
  }

  const db = admin.firestore();
  const rootRef = db.collection('companies').doc(companyId).collection('marketing').doc(`${companyId}_marketing`);
  const recipientEmail = normalizeEmail(req.data?.recipientEmail);
  const subject = String(req.data?.subject || '').trim();
  const bodyText = String(req.data?.bodyText || '').trim();
  const templateName = String(req.data?.templateName || 'Email Step').trim();
  const leadId = req.data?.leadId ? String(req.data.leadId) : undefined;
  const nowIso = new Date().toISOString();

  if (!recipientEmail.includes('@') || !subject) {
    throw new HttpsError('invalid-argument', 'Valid recipient email and subject are required.');
  }

  // Hard guard: suppression list & DNC
  const supSnap = await rootRef.collection('suppressionList').doc(suppressionId(recipientEmail)).get();
  if (supSnap.exists) {
    await rootRef.collection('channelLogs').add({
      companyId,
      channel: 'email',
      templateName,
      recipientContact: recipientEmail,
      leadId: leadId || null,
      status: 'skipped_suppressed',
      reason: 'Recipient is on the unsubscribe/suppression list.',
      createdAt: nowIso,
    });
    return { ok: false, status: 'skipped_suppressed', message: 'Skipped: recipient is unsubscribed or suppressed.' };
  }

  if (leadId) {
    const leadSnap = await rootRef.collection('leads').doc(leadId).get();
    const lead = leadSnap.data() || {};
    if (lead.doNotContact || lead.unsubscribedAt || lead.emailBounced) {
      await rootRef.collection('channelLogs').add({
        companyId,
        channel: 'email',
        templateName,
        recipientContact: recipientEmail,
        leadId,
        status: 'skipped_suppressed',
        reason: 'Lead is marked Do Not Contact, unsubscribed, or bounced.',
        createdAt: nowIso,
      });
      return { ok: false, status: 'skipped_suppressed', message: 'Skipped: lead is marked Do Not Contact or bounced.' };
    }
  }

  // Check daily plan limit
  const settingsSnap = await rootRef.collection('settings').doc('default').get();
  const dailyLimit = Number(settingsSnap.data()?.dailyEmailSendLimit || 500);
  const todayPrefix = nowIso.slice(0, 10);
  const sentTodaySnap = await rootRef.collection('channelLogs')
    .where('channel', '==', 'email')
    .where('status', '==', 'sent')
    .where('createdAt', '>=', `${todayPrefix}T00:00:00.000Z`)
    .get();
  if (sentTodaySnap.size >= dailyLimit) {
    return { ok: false, status: 'daily_limit_reached', message: `Daily email sending limit (${dailyLimit}) reached for your plan.` };
  }

  // Provider secret check (Resend / SendGrid)
  const resendKey = process.env.RESEND_API_KEY || '';
  const sendgridKey = process.env.SENDGRID_API_KEY || '';
  const fromEmail = process.env.MARKETING_FROM_EMAIL || '';

  if ((!resendKey && !sendgridKey) || !fromEmail) {
    await rootRef.collection('channelLogs').add({
      companyId,
      channel: 'email',
      templateName,
      recipientContact: recipientEmail,
      leadId: leadId || null,
      status: 'blocked_provider_unconfigured',
      reason: 'Email provider secret is not configured in the server environment.',
      createdAt: nowIso,
    });
    return {
      ok: false,
      status: 'blocked_provider_unconfigured',
      message: 'Email provider secret is not configured yet. Set RESEND_API_KEY or SENDGRID_API_KEY and MARKETING_FROM_EMAIL on the backend to enable live sending.',
    };
  }

  // Live provider dispatch when configured
  const apiRes = resendKey
    ? await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromEmail, to: [recipientEmail], subject, text: bodyText }),
      })
    : await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sendgridKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: recipientEmail }] }],
          from: { email: fromEmail },
          subject,
          content: [{ type: 'text/plain', value: bodyText }],
        }),
      });

  if (!apiRes.ok) {
    await rootRef.collection('channelLogs').add({
      companyId,
      channel: 'email',
      templateName,
      recipientContact: recipientEmail,
      leadId: leadId || null,
      status: 'bounced',
      reason: `Provider rejected with status ${apiRes.status}`,
      createdAt: nowIso,
    });
    return { ok: false, status: 'provider_error', message: 'Email provider could not deliver this message.' };
  }

  await rootRef.collection('channelLogs').add({
    companyId,
    channel: 'email',
    templateName,
    recipientContact: recipientEmail,
    leadId: leadId || null,
    status: 'sent',
    createdAt: nowIso,
  });

  return { ok: true, status: 'sent', message: 'Email dispatched successfully.' };
});

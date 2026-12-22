import * as admin from 'firebase-admin';
import * as crypto from 'crypto';
import { onCall, onRequest, HttpsError, CallableRequest } from 'firebase-functions/v2/https';

const REGION = 'asia-south1';
const BACKOFF_SECONDS = [60, 300, 1800, 7200, 21600];
const MAX_ATTEMPTS = BACKOFF_SECONDS.length + 1;

function getDb() {
  return admin.firestore();
}

function intRoot(companyId: string) {
  return getDb().collection('companies').doc(companyId).collection('integrations').doc('config');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function deriveMasterKey(): Buffer {
  const raw = process.env.INTEGRATIONS_MASTER_KEY;
  if (!raw || raw.length < 16) {
    throw new HttpsError(
      'failed-precondition',
      'Encrypted vault is not yet configured. Set INTEGRATIONS_MASTER_KEY in Cloud Functions secrets.'
    );
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSecretAesGcm(plaintext: string, keyBuf: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecretAesGcm(ciphertextPayload: string, keyBuf: Buffer): string {
  const [ivB64, tagB64, dataB64] = String(ciphertextPayload || '').split(':');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted payload');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

export function signWebhookPayload(rawBody: string, secret: string, unixSeconds: number): string {
  const mac = crypto.createHmac('sha256', secret).update(`${unixSeconds}.${rawBody}`).digest('hex');
  return `t=${unixSeconds},v1=${mac}`;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const o = Number(p);
    if (o < 0 || o > 255) return null;
    num = (num << 8) + o;
  }
  return num >>> 0;
}

function isPrivateHost(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0.0.0.0' ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean === 'metadata.google.internal' ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fc') ||
    clean.startsWith('fd')
  ) {
    return true;
  }
  const v4 = ipv4ToInt(clean);
  if (v4 === null) return false;
  const b0 = (v4 >>> 24) & 0xff;
  const b1 = (v4 >>> 16) & 0xff;
  return (
    b0 === 10 ||
    b0 === 127 ||
    b0 === 0 ||
    (b0 === 169 && b1 === 254) ||
    (b0 === 172 && b1 >= 16 && b1 <= 31) ||
    (b0 === 192 && b1 === 168)
  );
}

function validateSafeHttpsUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new HttpsError('invalid-argument', 'Please provide a valid HTTPS webhook URL.');
  }
  if (parsed.protocol !== 'https:' || isPrivateHost(parsed.hostname) || parsed.username || parsed.password) {
    throw new HttpsError('invalid-argument', 'Webhook URL must use public HTTPS and cannot target private/local networks.');
  }
  return parsed.toString();
}

function isIpAllowed(clientIp: string, allowList: string[]): boolean {
  const list = (allowList || []).map((x) => x.trim()).filter(Boolean);
  if (list.length === 0) return true;
  const clientInt = ipv4ToInt(clientIp);
  for (const entry of list) {
    if (entry.includes('/')) {
      const [base, maskStr] = entry.split('/');
      const bits = Number(maskStr);
      const baseInt = ipv4ToInt(base);
      if (clientInt !== null && baseInt !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
        const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
        if ((clientInt & mask) === (baseInt & mask)) return true;
      }
    } else if (entry.toLowerCase() === clientIp.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function requireCompanyAdmin(req: CallableRequest) {
  if (!req.auth || !req.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'Please sign in with a verified email address.');
  }
  const companyId = req.auth.token.companyId as string | undefined;
  if (req.auth.token.role !== 'company_admin' || req.auth.token.status !== 'active' || !companyId) {
    throw new HttpsError('permission-denied', 'Only an active Company Admin can manage API keys and integrations.');
  }
  return { uid: req.auth.uid, email: String(req.auth.token.email || ''), companyId };
}

function mintPlainApiKey(): { plaintext: string; prefix: string; hash: string } {
  const rand = crypto.randomBytes(24).toString('hex');
  const plaintext = `vk_live_${rand}`;
  return { plaintext, prefix: plaintext.slice(0, 14), hash: sha256Hex(plaintext) };
}

/**
 * 1. API KEY LIFECYCLE (Create, Rotate, Revoke — Company Admin only)
 */
export const createCompanyApiKey = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const d = req.data || {};
  const name = String(d.name || '').trim().slice(0, 100);
  const scopes: string[] = Array.isArray(d.scopes) ? d.scopes.map(String).slice(0, 20) : [];
  const rateLimitPerMinute = Math.max(1, Math.min(600, Number(d.rateLimitPerMinute || 60)));
  const ipAllowList: string[] = Array.isArray(d.ipAllowList)
    ? d.ipAllowList.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 30)
    : [];
  const expiresAt = d.expiresAt ? String(d.expiresAt) : null;

  if (!name || scopes.length === 0) {
    throw new HttpsError('invalid-argument', 'Provide a key name and at least one scope.');
  }

  const { plaintext, prefix, hash } = mintPlainApiKey();
  const keyId = `key_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  const db = getDb();

  await db.runTransaction(async (tx) => {
    tx.set(intRoot(caller.companyId).collection('apiKeys').doc(keyId), {
      id: keyId,
      companyId: caller.companyId,
      name,
      keyPrefix: prefix,
      keyHash: hash,
      scopes,
      rateLimitPerMinute,
      ipAllowList,
      status: 'active',
      expiresAt,
      createdBy: caller.uid,
      createdAt: nowIso,
      lastUsedAt: null,
      lastUsedIp: null,
      revokedAt: null,
    });
    tx.set(db.collection('platform').doc('apiKeyIndex').collection('keys').doc(hash), {
      companyId: caller.companyId,
      keyId,
      status: 'active',
      updatedAt: nowIso,
    });
  });

  // Plaintext key returned ONCE only!
  return { ok: true, keyId, keyPrefix: prefix, apiKey: plaintext };
});

export const rotateCompanyApiKey = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const oldKeyId = String(req.data?.keyId || '').trim();
  if (!oldKeyId) throw new HttpsError('invalid-argument', 'Key ID required.');

  const db = getDb();
  const oldRef = intRoot(caller.companyId).collection('apiKeys').doc(oldKeyId);
  const oldSnap = await oldRef.get();
  if (!oldSnap.exists) throw new HttpsError('not-found', 'API key not found.');
  const old = oldSnap.data() || {};

  const { plaintext, prefix, hash } = mintPlainApiKey();
  const newKeyId = `key_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    tx.update(oldRef, { status: 'rotated', revokedAt: nowIso });
    if (old.keyHash) {
      tx.set(db.collection('platform').doc('apiKeyIndex').collection('keys').doc(String(old.keyHash)), {
        companyId: caller.companyId,
        keyId: oldKeyId,
        status: 'rotated',
        updatedAt: nowIso,
      });
    }
    tx.set(intRoot(caller.companyId).collection('apiKeys').doc(newKeyId), {
      id: newKeyId,
      companyId: caller.companyId,
      name: String(old.name || 'Rotated Key'),
      keyPrefix: prefix,
      keyHash: hash,
      scopes: old.scopes || [],
      rateLimitPerMinute: Number(old.rateLimitPerMinute || 60),
      ipAllowList: old.ipAllowList || [],
      status: 'active',
      expiresAt: old.expiresAt || null,
      rotatedFromKeyId: oldKeyId,
      createdBy: caller.uid,
      createdAt: nowIso,
    });
    tx.set(db.collection('platform').doc('apiKeyIndex').collection('keys').doc(hash), {
      companyId: caller.companyId,
      keyId: newKeyId,
      status: 'active',
      updatedAt: nowIso,
    });
  });

  return { ok: true, keyId: newKeyId, keyPrefix: prefix, apiKey: plaintext };
});

export const revokeCompanyApiKey = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const keyId = String(req.data?.keyId || '').trim();
  if (!keyId) throw new HttpsError('invalid-argument', 'Key ID required.');

  const db = getDb();
  const keyRef = intRoot(caller.companyId).collection('apiKeys').doc(keyId);
  const snap = await keyRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'API key not found.');
  const data = snap.data() || {};
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    tx.update(keyRef, { status: 'revoked', revokedAt: nowIso });
    if (data.keyHash) {
      tx.set(db.collection('platform').doc('apiKeyIndex').collection('keys').doc(String(data.keyHash)), {
        companyId: caller.companyId,
        keyId,
        status: 'revoked',
        updatedAt: nowIso,
      });
    }
  });
  return { ok: true };
});

/**
 * 2. VERSIONED PUBLIC REST API (`apiV1`) — Strictly company-bound per API key
 */
export const apiV1 = onRequest({ region: REGION }, async (req, res) => {
  const startedAt = Date.now();
  const rawAuth = req.get('authorization') || '';
  const rawKey = rawAuth.startsWith('Bearer ')
    ? rawAuth.slice(7).trim()
    : (req.get('x-api-key') || '').trim();
  const clientIp = (req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();

  if (!rawKey) {
    res.status(401).json({ ok: false, error: 'Missing API key. Pass Authorization: Bearer <key>.' });
    return;
  }

  const db = getDb();
  const keyHash = sha256Hex(rawKey);
  const idxSnap = await db.collection('platform').doc('apiKeyIndex').collection('keys').doc(keyHash).get();
  if (!idxSnap.exists) {
    res.status(401).json({ ok: false, error: 'Invalid API key.' });
    return;
  }
  const idx = idxSnap.data() || {};
  const companyId = String(idx.companyId || '');
  const keyId = String(idx.keyId || '');
  if (!companyId || idx.status !== 'active') {
    res.status(401).json({ ok: false, error: 'API key has been revoked or rotated.' });
    return;
  }

  const keyRef = intRoot(companyId).collection('apiKeys').doc(keyId);
  const keySnap = await keyRef.get();
  if (!keySnap.exists) {
    res.status(401).json({ ok: false, error: 'API key record missing.' });
    return;
  }
  const keyDoc = keySnap.data() || {};
  const nowIso = new Date().toISOString();

  const logUsage = async (statusCode: number, errorReason?: string) => {
    try {
      await intRoot(companyId).collection('apiUsageLogs').add({
        companyId,
        keyId,
        keyPrefix: String(keyDoc.keyPrefix || ''),
        method: req.method,
        path: req.path || '/',
        statusCode,
        clientIp,
        latencyMs: Date.now() - startedAt,
        errorReason: errorReason || null,
        createdAt: nowIso,
      });
    } catch {
      // Non-fatal usage logging
    }
  };

  if (keyDoc.status !== 'active') {
    await logUsage(401, 'api_key_revoked');
    res.status(401).json({ ok: false, error: 'API key is no longer active.' });
    return;
  }
  if (keyDoc.expiresAt && Date.parse(nowIso) >= Date.parse(String(keyDoc.expiresAt))) {
    await logUsage(401, 'api_key_expired');
    res.status(401).json({ ok: false, error: 'API key has expired.' });
    return;
  }
  const requestedComp = String(req.query.companyId || req.body?.companyId || '').trim();
  if (requestedComp && requestedComp !== companyId) {
    await logUsage(403, 'cross_tenant_denied');
    res.status(403).json({ ok: false, error: 'Cross-tenant access denied.' });
    return;
  }
  if (!isIpAllowed(clientIp, Array.isArray(keyDoc.ipAllowList) ? keyDoc.ipAllowList : [])) {
    await logUsage(403, 'ip_not_allowed');
    res.status(403).json({ ok: false, error: 'Client IP is not in this API key allow-list.' });
    return;
  }

  // Per-key 1-minute sliding window rate limit
  const rlRef = intRoot(companyId).collection('secrets').doc(`rl_${keyId}`);
  const limitPerMin = Math.max(1, Number(keyDoc.rateLimitPerMinute || 60));
  const rlResult = await db.runTransaction(async (tx) => {
    const s = await tx.get(rlRef);
    const data = s.exists ? s.data() || {} : {};
    const winStart = data.windowStartIso ? Date.parse(String(data.windowStartIso)) : 0;
    const elapsed = Date.now() - winStart;
    if (!data.windowStartIso || elapsed >= 60_000) {
      tx.set(rlRef, { windowStartIso: nowIso, count: 1 });
      return { allowed: true, retryAfter: 0 };
    }
    const count = Number(data.count || 0);
    if (count >= limitPerMin) {
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((60_000 - elapsed) / 1000)) };
    }
    tx.update(rlRef, { count: count + 1 });
    return { allowed: true, retryAfter: 0 };
  });

  if (!rlResult.allowed) {
    res.set('Retry-After', String(rlResult.retryAfter));
    await logUsage(429, 'rate_limit_exceeded');
    res.status(429).json({ ok: false, error: 'Rate limit exceeded.', retryAfterSeconds: rlResult.retryAfter });
    return;
  }

  const scopes = new Set<string>(Array.isArray(keyDoc.scopes) ? keyDoc.scopes : []);
  const requireScope = async (scope: string): Promise<boolean> => {
    if (!scopes.has(scope)) {
      await logUsage(403, `missing_scope:${scope}`);
      res.status(403).json({ ok: false, error: `API key missing required scope: ${scope}` });
      return false;
    }
    return true;
  };

  await keyRef.update({ lastUsedAt: nowIso, lastUsedIp: clientIp }).catch(() => {});

  const cleanPath = (req.path || '/').replace(/\/+$/, '') || '/';

  // GET /v1/me (Zapier / Make authentication test endpoint)
  if (req.method === 'GET' && cleanPath === '/v1/me') {
    await logUsage(200);
    res.json({ ok: true, companyId, keyName: keyDoc.name, scopes: Array.from(scopes) });
    return;
  }

  // GET /v1/candidates
  if (req.method === 'GET' && cleanPath === '/v1/candidates') {
    if (!(await requireScope('candidates:read'))) return;
    const snap = await db.collection('companies').doc(companyId).collection('ats').doc(`${companyId}_ats`).collection('candidates').limit(100).get();
    await logUsage(200);
    res.json({ ok: true, data: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    return;
  }

  // POST /v1/candidates
  if (req.method === 'POST' && cleanPath === '/v1/candidates') {
    if (!(await requireScope('candidates:write'))) return;
    const id = `cand_${crypto.randomUUID().replace(/-/g, '')}`;
    const payload = {
      id,
      companyId,
      name: String(req.body?.name || '').trim(),
      primaryEmail: String(req.body?.email || '').trim().toLowerCase(),
      primaryPhone: String(req.body?.phone || '').trim(),
      source: 'api',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (!payload.name) {
      await logUsage(400, 'missing_name');
      res.status(400).json({ ok: false, error: 'Field "name" is required.' });
      return;
    }
    await db.collection('companies').doc(companyId).collection('ats').doc(`${companyId}_ats`).collection('candidates').doc(id).set(payload);
    await emitCompanyWebhookEvent(companyId, 'candidate.created', payload);
    await logUsage(201);
    res.status(201).json({ ok: true, data: payload });
    return;
  }

  // GET /v1/leads
  if (req.method === 'GET' && cleanPath === '/v1/leads') {
    if (!(await requireScope('leads:read'))) return;
    const snap = await db.collection('companies').doc(companyId).collection('marketing').doc(`${companyId}_marketing`).collection('leads').limit(100).get();
    await logUsage(200);
    res.json({ ok: true, data: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    return;
  }

  // POST /v1/leads
  if (req.method === 'POST' && cleanPath === '/v1/leads') {
    if (!(await requireScope('leads:write'))) return;
    const id = `ml_${crypto.randomUUID().replace(/-/g, '')}`;
    const payload = {
      id,
      companyId,
      fullName: String(req.body?.fullName || req.body?.name || '').trim(),
      email: String(req.body?.email || '').trim().toLowerCase(),
      phone: String(req.body?.phone || '').trim(),
      companyName: String(req.body?.companyName || '').trim(),
      source: String(req.body?.source || 'API').trim(),
      stage: 'New',
      score: 0,
      isHotLead: false,
      dpdpConsentGranted: Boolean(req.body?.dpdpConsentGranted),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (!payload.fullName) {
      await logUsage(400, 'missing_name');
      res.status(400).json({ ok: false, error: 'Field "fullName" is required.' });
      return;
    }
    await db.collection('companies').doc(companyId).collection('marketing').doc(`${companyId}_marketing`).collection('leads').doc(id).set(payload);
    await emitCompanyWebhookEvent(companyId, 'lead.created', payload);
    await logUsage(201);
    res.status(201).json({ ok: true, data: payload });
    return;
  }

  // GET /v1/deals
  if (req.method === 'GET' && cleanPath === '/v1/deals') {
    if (!(await requireScope('deals:read'))) return;
    const snap = await db.collection('companies').doc(companyId).collection('crm').doc(`${companyId}_crm`).collection('deals').limit(100).get();
    await logUsage(200);
    res.json({ ok: true, data: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    return;
  }

  // GET /v1/employees (Non-sensitive directory only)
  if (req.method === 'GET' && cleanPath === '/v1/employees') {
    if (!(await requireScope('employees:read'))) return;
    const snap = await db.collection('companies').doc(companyId).collection('hrms').doc(`${companyId}_hrms`).collection('employees').limit(100).get();
    const safeRows = snap.docs.map((d) => {
      const e = d.data();
      return {
        id: d.id,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        workEmail: e.workEmail,
        departmentName: e.departmentName,
        designationName: e.designationName,
        status: e.status,
      };
    });
    await logUsage(200);
    res.json({ ok: true, data: safeRows });
    return;
  }

  // GET /v1/webhooks
  if (req.method === 'GET' && cleanPath === '/v1/webhooks') {
    if (!(await requireScope('webhooks:read'))) return;
    const snap = await intRoot(companyId).collection('webhooks').get();
    await logUsage(200);
    res.json({ ok: true, data: snap.docs.map((d) => d.data()) });
    return;
  }

  await logUsage(404, 'route_not_found');
  res.status(404).json({ ok: false, error: `Unknown API route: ${req.method} ${cleanPath}` });
});

/**
 * 3. OUTGOING WEBHOOKS (SSRF-safe, HMAC-SHA256 signed, retries with backoff)
 */
async function deliverWebhookAttempt(params: {
  companyId: string;
  webhookId: string;
  webhookName: string;
  url: string;
  event: string;
  payload: Record<string, unknown>;
  attempt: number;
  deliveryId?: string;
}) {
  const { companyId, webhookId, webhookName, url, event, payload, attempt } = params;
  const deliveryId = params.deliveryId || `whd_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  const masterKey = deriveMasterKey();

  const secSnap = await intRoot(companyId).collection('secrets').doc(`wh_${webhookId}`).get();
  if (!secSnap.exists) return { ok: false, status: 'failed' };
  const secret = decryptSecretAesGcm(String(secSnap.data()?.encryptedValue || ''), masterKey);

  const rawBody = JSON.stringify({ event, companyId, timestamp: nowIso, data: payload });
  const tsUnix = Math.floor(Date.now() / 1000);
  const sigHeader = signWebhookPayload(rawBody, secret, tsUnix);

  let httpStatus = 0;
  let snippet = '';
  let errorMsg = '';

  try {
    validateSafeHttpsUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vakya-Event': event,
        'X-Vakya-Timestamp': String(tsUnix),
        'X-Vakya-Signature': sigHeader,
      },
      body: rawBody,
      signal: controller.signal,
    });
    clearTimeout(timer);
    httpStatus = resp.status;
    snippet = (await resp.text()).slice(0, 300);
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : 'Network error';
  }

  let status: 'delivered' | 'pending_retry' | 'failed' = 'failed';
  let nextRetryAt: string | null = null;
  if (httpStatus >= 200 && httpStatus < 300) {
    status = 'delivered';
  } else if (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408 && httpStatus !== 429) {
    status = 'failed';
  } else if (attempt < MAX_ATTEMPTS) {
    status = 'pending_retry';
    const delaySec = BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)];
    nextRetryAt = new Date(Date.now() + delaySec * 1000).toISOString();
  }

  await intRoot(companyId).collection('webhookDeliveries').doc(deliveryId).set({
    id: deliveryId,
    companyId,
    webhookId,
    webhookName,
    event,
    targetUrl: url,
    payload,
    attempt,
    maxAttempts: MAX_ATTEMPTS,
    status,
    httpStatus: httpStatus || null,
    responseSnippet: snippet || null,
    errorMessage: errorMsg || null,
    nextRetryAt,
    createdAt: nowIso,
  });

  await intRoot(companyId).collection('webhooks').doc(webhookId).update({
    lastDeliveryAt: nowIso,
    lastDeliveryStatus: httpStatus || null,
    failureCount: status === 'delivered' ? 0 : admin.firestore.FieldValue.increment(1),
    updatedAt: nowIso,
  }).catch(() => {});

  return { ok: status === 'delivered', status, httpStatus, deliveryId };
}

export async function emitCompanyWebhookEvent(companyId: string, event: string, payload: Record<string, unknown>) {
  const snap = await intRoot(companyId).collection('webhooks').where('isActive', '==', true).get();
  for (const docSnap of snap.docs) {
    const wh = docSnap.data();
    if (!Array.isArray(wh.events) || !wh.events.includes(event)) continue;
    await deliverWebhookAttempt({
      companyId,
      webhookId: docSnap.id,
      webhookName: String(wh.name || ''),
      url: String(wh.url || ''),
      event,
      payload,
      attempt: 1,
    }).catch(() => {});
  }
}

export const createCompanyWebhook = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const name = String(req.data?.name || '').trim().slice(0, 100);
  const url = validateSafeHttpsUrl(String(req.data?.url || ''));
  const events: string[] = Array.isArray(req.data?.events) ? req.data.events.map(String).slice(0, 20) : [];
  if (!name || events.length === 0) {
    throw new HttpsError('invalid-argument', 'Provide a webhook name and at least one event.');
  }
  const masterKey = deriveMasterKey();
  const whSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
  const whId = `wh_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();

  await intRoot(caller.companyId).collection('secrets').doc(`wh_${whId}`).set({
    encryptedValue: encryptSecretAesGcm(whSecret, masterKey),
    updatedAt: nowIso,
  });
  await intRoot(caller.companyId).collection('webhooks').doc(whId).set({
    id: whId,
    companyId: caller.companyId,
    name,
    url,
    events,
    secretPrefix: `${whSecret.slice(0, 12)}••••`,
    isActive: true,
    failureCount: 0,
    createdBy: caller.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Signing secret returned ONCE on creation
  return { ok: true, webhookId: whId, signingSecret: whSecret };
});

export const testCompanyWebhook = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const webhookId = String(req.data?.webhookId || '').trim();
  const whSnap = await intRoot(caller.companyId).collection('webhooks').doc(webhookId).get();
  if (!whSnap.exists) throw new HttpsError('not-found', 'Webhook not found.');
  const wh = whSnap.data() || {};
  return deliverWebhookAttempt({
    companyId: caller.companyId,
    webhookId,
    webhookName: String(wh.name || ''),
    url: String(wh.url || ''),
    event: 'webhook.test',
    payload: { message: 'Test webhook delivery from Vakya', triggeredBy: caller.email },
    attempt: 1,
  });
});

export const deleteCompanyWebhook = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const webhookId = String(req.data?.webhookId || '').trim();
  const db = getDb();
  const batch = db.batch();
  batch.delete(intRoot(caller.companyId).collection('webhooks').doc(webhookId));
  batch.delete(intRoot(caller.companyId).collection('secrets').doc(`wh_${webhookId}`));
  await batch.commit();
  return { ok: true };
});

/**
 * 4. ENCRYPTED INTEGRATIONS VAULT (Connect / Disconnect — Browser NEVER sees secrets)
 */
export const connectCompanyIntegration = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const providerId = String(req.data?.providerId || '').trim();
  const secretToken = String(req.data?.secretToken || '').trim();
  const accountLabel = String(req.data?.accountLabel || '').trim().slice(0, 120);
  const senderId = String(req.data?.senderId || '').trim().slice(0, 60);
  if (!providerId || !secretToken) {
    throw new HttpsError('invalid-argument', 'Provider ID and token/credential are required.');
  }

  const masterKey = deriveMasterKey();
  const nowIso = new Date().toISOString();

  await intRoot(caller.companyId).collection('secrets').doc(providerId).set({
    providerId,
    encryptedValue: encryptSecretAesGcm(secretToken, masterKey),
    updatedAt: nowIso,
  });
  await intRoot(caller.companyId).collection('connections').doc(providerId).set({
    id: providerId,
    companyId: caller.companyId,
    providerId,
    status: 'connected',
    accountLabel: accountLabel || providerId,
    senderId: senderId || null,
    connectedByUid: caller.uid,
    connectedAt: nowIso,
    disconnectedAt: null,
    hasEncryptedSecret: true,
    updatedAt: nowIso,
  });

  return { ok: true, providerId, status: 'connected' };
});

export const disconnectCompanyIntegration = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const providerId = String(req.data?.providerId || '').trim();
  if (!providerId) throw new HttpsError('invalid-argument', 'Provider ID required.');

  const nowIso = new Date().toISOString();
  const db = getDb();
  const batch = db.batch();
  // Completely removes encrypted token from secret vault!
  batch.delete(intRoot(caller.companyId).collection('secrets').doc(providerId));
  batch.set(
    intRoot(caller.companyId).collection('connections').doc(providerId),
    {
      id: providerId,
      companyId: caller.companyId,
      providerId,
      status: 'disconnected',
      accountLabel: null,
      senderId: null,
      hasEncryptedSecret: false,
      disconnectedAt: nowIso,
      updatedAt: nowIso,
    },
    { merge: true }
  );
  await batch.commit();
  return { ok: true, providerId, status: 'disconnected' };
});

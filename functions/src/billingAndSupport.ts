import * as admin from 'firebase-admin';
import * as crypto from 'crypto';
import { onCall, onRequest, HttpsError, CallableRequest } from 'firebase-functions/v2/https';

const REGION = 'asia-south1';
const GRACE_DAYS = 7;
const GRACE_REMINDER_DAYS = [1, 3, 5, 7];

function getDb() {
  return admin.firestore();
}

function billingRoot() {
  return getDb().collection('platform').doc('billing');
}

function roundInr(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function normalizeState(value?: string | null): string {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getIndianFY(isoDate: string): string {
  const d = new Date(isoDate);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const fyStart = month >= 3 ? year : year - 1;
  return `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
}

function formatSeries(prefix: string, seq: number, isoDate: string): string {
  return `${String(prefix || 'VK').trim().toUpperCase()}/${getIndianFY(isoDate)}/${String(Math.max(1, seq)).padStart(4, '0')}`;
}

function computeGst(taxableInr: number, supplierState: string, customerState: string, ratePct: number) {
  const isIntraState = Boolean(
    normalizeState(supplierState) &&
      normalizeState(customerState) &&
      normalizeState(supplierState) === normalizeState(customerState)
  );
  if (isIntraState) {
    const half = ratePct / 2;
    const cgstInr = roundInr((taxableInr * half) / 100);
    const sgstInr = roundInr((taxableInr * half) / 100);
    return {
      isIntraState: true,
      gstRatePct: ratePct,
      cgstRatePct: half,
      sgstRatePct: half,
      igstRatePct: 0,
      cgstInr,
      sgstInr,
      igstInr: 0,
      totalGstInr: roundInr(cgstInr + sgstInr),
    };
  }
  const igstInr = roundInr((taxableInr * ratePct) / 100);
  return {
    isIntraState: false,
    gstRatePct: ratePct,
    cgstRatePct: 0,
    sgstRatePct: 0,
    igstRatePct: ratePct,
    cgstInr: 0,
    sgstInr: 0,
    igstInr,
    totalGstInr: igstInr,
  };
}

/**
 * Constant-time HMAC-SHA256 Razorpay webhook signature verification.
 */
export function verifyRazorpaySignatureHmac(
  rawBody: string | Buffer,
  signatureHeader: string | undefined | null,
  webhookSecret: string | undefined | null
): boolean {
  if (!webhookSecret || !signatureHeader || !/^[a-f0-9]{64}$/i.test(signatureHeader.trim())) {
    return false;
  }
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(signatureHeader.trim(), 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function requireVerifiedAuth(req: CallableRequest) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in to continue.');
  if (!req.auth.token.email_verified) {
    throw new HttpsError('failed-precondition', 'Please verify your email address before continuing.');
  }
  return {
    uid: req.auth.uid,
    email: String(req.auth.token.email || '').trim().toLowerCase(),
    name: String(req.auth.token.name || req.auth.token.email || 'User'),
    token: req.auth.token,
  };
}

function requireCompanyAdmin(req: CallableRequest) {
  const caller = requireVerifiedAuth(req);
  const companyId = caller.token.companyId as string | undefined;
  if (caller.token.role !== 'company_admin' || caller.token.status !== 'active' || !companyId) {
    throw new HttpsError('permission-denied', 'Only an active Company Admin can manage billing.');
  }
  return { ...caller, companyId };
}

function requireSuperAdmin(req: CallableRequest) {
  const caller = requireVerifiedAuth(req);
  if (caller.token.role !== 'super_admin' || caller.token.status !== 'active' || caller.token.companyId) {
    throw new HttpsError('permission-denied', 'Only the platform administrator can perform this action.');
  }
  return caller;
}

async function sendOptionalPlatformEmail(to: string, subject: string, htmlBody: string) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.BILLING_FROM_EMAIL || process.env.MARKETING_FROM_EMAIL || 'Vakya Billing <billing@jashwantech.com>';
  if (!apiKey || !to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html: htmlBody }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function getSupplierSettings() {
  const snap = await billingRoot().collection('settings').doc('billing_config').get();
  const data = snap.exists ? snap.data() || {} : {};
  return {
    legalName: String(data.legalName || 'Jashwantech Infocorp'),
    address: String(data.address || 'Hyderabad, Telangana, India'),
    state: String(data.state || 'Telangana'),
    gstNumber: String(data.gstNumber || ''),
    sacCode: String(data.sacCode || '998314'),
    gstRatePct: Number(data.gstRatePct ?? 18),
    invoicePrefix: String(data.invoicePrefix || 'VK'),
    creditNotePrefix: String(data.creditNotePrefix || 'VK-CN'),
    nextInvoiceSeq: Number(data.nextInvoiceSeq || 1),
    nextCreditNoteSeq: Number(data.nextCreditNoteSeq || 1),
    graceDays: Number(data.graceDays || GRACE_DAYS),
  };
}

/**
 * 1. CREATE RAZORPAY CHECKOUT ORDER (Company Admin only)
 * Computes all prices, coupon discounts, and GST strictly on the server.
 * Secrets required: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET
 */
export const createRazorpayOrder = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new HttpsError(
      'failed-precondition',
      'Online payments are not yet configured. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET secrets in Cloud Functions.'
    );
  }

  const data = req.data || {};
  const planId = String(data.planId || '').trim();
  const cycle = data.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const addOnIds: string[] = Array.isArray(data.addOnIds) ? data.addOnIds.map(String).slice(0, 10) : [];
  const rawCouponCode = String(data.couponCode || '').trim().toUpperCase();

  if (!planId) throw new HttpsError('invalid-argument', 'Please select a subscription plan.');

  const db = getDb();
  const [companySnap, planSnap, settings] = await Promise.all([
    db.collection('companies').doc(caller.companyId).get(),
    billingRoot().collection('plans').doc(planId).get(),
    getSupplierSettings(),
  ]);

  if (!companySnap.exists) throw new HttpsError('not-found', 'Company record not found.');
  if (!planSnap.exists || planSnap.data()?.isActive === false) {
    throw new HttpsError('not-found', 'Selected plan is unavailable.');
  }

  const company = companySnap.data() || {};
  const plan = planSnap.data() || {};
  const basePrice = roundInr(cycle === 'yearly' ? Number(plan.yearlyPriceInr || 0) : Number(plan.monthlyPriceInr || 0));

  const lineItems: { description: string; quantity: number; unitPriceInr: number; amountInr: number }[] = [
    {
      description: `${String(plan.name)} Plan (${cycle === 'yearly' ? 'Annual' : 'Monthly'})`,
      quantity: 1,
      unitPriceInr: basePrice,
      amountInr: basePrice,
    },
  ];

  const validAddOnIds: string[] = [];
  for (const aId of addOnIds) {
    const aSnap = await billingRoot().collection('addOns').doc(aId).get();
    if (!aSnap.exists || aSnap.data()?.isActive === false) continue;
    const a = aSnap.data() || {};
    const price = roundInr(cycle === 'yearly' ? Number(a.yearlyPriceInr || 0) : Number(a.monthlyPriceInr || 0));
    lineItems.push({
      description: `Add-on: ${String(a.name)} (${cycle === 'yearly' ? 'Annual' : 'Monthly'})`,
      quantity: 1,
      unitPriceInr: price,
      amountInr: price,
    });
    validAddOnIds.push(aId);
  }

  const subtotalInr = roundInr(lineItems.reduce((s, li) => s + li.amountInr, 0));
  let discountInr = 0;
  let appliedCoupon: string | null = null;

  if (rawCouponCode) {
    const couponQ = await billingRoot()
      .collection('coupons')
      .where('code', '==', rawCouponCode)
      .where('isActive', '==', true)
      .limit(1)
      .get();
    if (couponQ.empty) throw new HttpsError('invalid-argument', 'Coupon code is invalid or expired.');
    const c = couponQ.docs[0].data();
    const todayYmd = new Date().toISOString().slice(0, 10);
    if (c.validFrom && todayYmd < c.validFrom) throw new HttpsError('invalid-argument', 'Coupon is not valid yet.');
    if (c.validUntil && todayYmd > c.validUntil) throw new HttpsError('invalid-argument', 'Coupon has expired.');
    if (Number(c.maxUses || 0) > 0 && Number(c.usedCount || 0) >= Number(c.maxUses)) {
      throw new HttpsError('invalid-argument', 'Coupon usage limit reached.');
    }
    if (Array.isArray(c.applicableCycles) && c.applicableCycles.length > 0 && !c.applicableCycles.includes(cycle)) {
      throw new HttpsError('invalid-argument', `Coupon applies only to ${c.applicableCycles.join('/')} billing.`);
    }
    if (subtotalInr < Number(c.minAmountInr || 0)) {
      throw new HttpsError('invalid-argument', `Minimum order amount of INR ${c.minAmountInr} required for this coupon.`);
    }
    const rawDisc = c.discountType === 'percent'
      ? (subtotalInr * Math.min(100, Math.max(0, Number(c.discountValue || 0)))) / 100
      : Math.max(0, Number(c.discountValue || 0));
    discountInr = roundInr(Math.min(subtotalInr, rawDisc));
    appliedCoupon = rawCouponCode;
  }

  const taxableInr = roundInr(Math.max(0, subtotalInr - discountInr));
  const gst = computeGst(taxableInr, settings.state, String(company.state || ''), settings.gstRatePct);
  const totalInr = roundInr(taxableInr + gst.totalGstInr);
  const amountPaise = Math.max(100, Math.round(totalInr * 100));
  const paymentDocId = `pay_${crypto.randomUUID().replace(/-/g, '')}`;

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: paymentDocId.slice(0, 40),
      notes: {
        companyId: caller.companyId,
        planId,
        billingCycle: cycle,
        paymentDocId,
      },
    }),
  });

  if (!rzpRes.ok) {
    throw new HttpsError('internal', 'Unable to initiate payment checkout. Please try again shortly.');
  }
  const rzpOrder = (await rzpRes.json()) as { id: string };
  const nowIso = new Date().toISOString();

  await billingRoot().collection('payments').doc(paymentDocId).set({
    id: paymentDocId,
    companyId: caller.companyId,
    companyName: String(company.name || ''),
    planId,
    planName: String(plan.name || ''),
    addOnIds: validAddOnIds,
    billingCycle: cycle,
    couponCode: appliedCoupon,
    lineItems,
    subtotalInr,
    discountInr,
    taxableAmountInr: taxableInr,
    cgstInr: gst.cgstInr,
    sgstInr: gst.sgstInr,
    igstInr: gst.igstInr,
    gstRatePct: gst.gstRatePct,
    isIntraState: gst.isIntraState,
    totalAmountInr: totalInr,
    refundedAmountInr: 0,
    currency: 'INR',
    status: 'created',
    razorpayOrderId: rzpOrder.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return {
    ok: true,
    paymentDocId,
    orderId: rzpOrder.id,
    amountPaise,
    currency: 'INR',
    keyId,
    totalAmountInr: totalInr,
    companyName: String(company.name || ''),
    adminEmail: caller.email,
  };
});

/**
 * 2. RAZORPAY PAYMENT WEBHOOK (Strict HMAC-SHA256 verification)
 * Secrets required: RAZORPAY_WEBHOOK_SECRET
 */
export const razorpayWebhook = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const sigHeader = req.get('x-razorpay-signature');
  const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body || {}));

  if (!verifyRazorpaySignatureHmac(rawBody, sigHeader, webhookSecret)) {
    res.status(401).json({ ok: false, error: 'Invalid webhook signature' });
    return;
  }

  const event = String(req.body?.event || '');
  const payloadPayment = req.body?.payload?.payment?.entity;
  const payloadRefund = req.body?.payload?.refund?.entity;
  const orderId = String(payloadPayment?.order_id || '');
  const rzpPaymentId = String(payloadPayment?.id || '');
  const nowIso = new Date().toISOString();
  const db = getDb();

  if (event === 'payment.captured' || event === 'subscription.charged') {
    const payQ = await billingRoot().collection('payments').where('razorpayOrderId', '==', orderId).limit(1).get();
    if (payQ.empty) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }
    const payDoc = payQ.docs[0];
    const payData = payDoc.data();
    // Idempotency guard
    if (payData.status === 'captured' && payData.invoiceId) {
      res.status(200).json({ ok: true, duplicate: true });
      return;
    }

    const companyId = String(payData.companyId);
    const planSnap = await billingRoot().collection('plans').doc(String(payData.planId)).get();
    const companySnap = await db.collection('companies').doc(companyId).get();
    if (!planSnap.exists || !companySnap.exists) {
      res.status(200).json({ ok: true, missingRefs: true });
      return;
    }

    const plan = planSnap.data() || {};
    const company = companySnap.data() || {};
    const settings = await getSupplierSettings();
    const moduleSet = new Set<string>(Array.isArray(plan.includedModules) ? plan.includedModules : []);
    const mergedLimits = { ...(plan.limits || {}) };

    for (const aId of Array.isArray(payData.addOnIds) ? payData.addOnIds : []) {
      const aSnap = await billingRoot().collection('addOns').doc(String(aId)).get();
      if (!aSnap.exists) continue;
      const a = aSnap.data() || {};
      if (a.unlockModule) moduleSet.add(String(a.unlockModule));
      if (a.limitKey && Number(a.limitIncrement || 0) > 0) {
        mergedLimits[a.limitKey] = Number(mergedLimits[a.limitKey] || 0) + Number(a.limitIncrement);
      }
    }

    const startYmd = nowIso.slice(0, 10);
    const endDateObj = new Date(`${startYmd}T00:00:00.000Z`);
    if (payData.billingCycle === 'yearly') endDateObj.setUTCFullYear(endDateObj.getUTCFullYear() + 1);
    else endDateObj.setUTCMonth(endDateObj.getUTCMonth() + 1);
    const endYmd = endDateObj.toISOString().slice(0, 10);

    const invoiceId = `inv_${crypto.randomUUID().replace(/-/g, '')}`;
    const subId = `sub_${crypto.randomUUID().replace(/-/g, '')}`;

    await db.runTransaction(async (tx) => {
      const cfgRef = billingRoot().collection('settings').doc('billing_config');
      const cfgSnap = await tx.get(cfgRef);
      const seq = Number(cfgSnap.exists ? cfgSnap.data()?.nextInvoiceSeq || 1 : 1);
      const invoiceNumber = formatSeries(settings.invoicePrefix, seq, nowIso);
      const gst = computeGst(
        Number(payData.taxableAmountInr || 0),
        settings.state,
        String(company.state || ''),
        settings.gstRatePct
      );

      tx.set(cfgRef, { nextInvoiceSeq: seq + 1, updatedAt: nowIso }, { merge: true });
      tx.set(billingRoot().collection('invoices').doc(invoiceId), {
        id: invoiceId,
        invoiceNumber,
        companyId,
        paymentId: payDoc.id,
        supplierName: settings.legalName,
        supplierAddress: settings.address,
        supplierState: settings.state,
        supplierGstNumber: settings.gstNumber,
        sacCode: settings.sacCode,
        customerName: String(company.name || ''),
        customerAddress: String(company.address || ''),
        customerState: String(company.state || ''),
        customerGstNumber: company.gstNumber || null,
        planName: String(payData.planName || ''),
        billingCycle: payData.billingCycle,
        periodStart: startYmd,
        periodEnd: endYmd,
        lineItems: payData.lineItems || [],
        subtotalInr: Number(payData.subtotalInr || 0),
        discountInr: Number(payData.discountInr || 0),
        couponCode: payData.couponCode || null,
        taxableAmountInr: Number(payData.taxableAmountInr || 0),
        gst,
        totalAmountInr: Number(payData.totalAmountInr || 0),
        status: 'paid',
        issuedAt: nowIso,
      });

      tx.set(billingRoot().collection('subscriptions').doc(subId), {
        id: subId,
        companyId,
        companyName: String(company.name || ''),
        planId: String(payData.planId),
        planName: String(payData.planName),
        addOnIds: payData.addOnIds || [],
        billingCycle: payData.billingCycle,
        status: 'active',
        amountInr: Number(payData.taxableAmountInr || 0),
        gstAmountInr: gst.totalGstInr,
        totalAmountInr: Number(payData.totalAmountInr || 0),
        couponCode: payData.couponCode || null,
        startDate: startYmd,
        endDate: endYmd,
        gracePeriodStartedAt: null,
        gracePeriodEndsAt: null,
        graceRemindersSent: [],
        razorpayOrderId: orderId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      tx.update(payDoc.ref, {
        status: 'captured',
        subscriptionId: subId,
        invoiceId,
        method: String(payloadPayment?.method || 'online'),
        razorpayPaymentId: rzpPaymentId,
        paidAt: nowIso,
        updatedAt: nowIso,
      });

      tx.update(db.collection('companies').doc(companyId), {
        status: 'active',
        planId: String(payData.planId),
        planName: String(payData.planName),
        billingCycle: payData.billingCycle,
        planStartDate: startYmd,
        planEndDate: endYmd,
        enabledModules: Array.from(moduleSet),
        limits: mergedLimits,
        gracePeriodStartedAt: null,
        gracePeriodEndsAt: null,
        graceRemindersSent: [],
        lastPaymentFailedAt: null,
        lastPaymentId: payDoc.id,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    if (payData.couponCode) {
      const cQ = await billingRoot().collection('coupons').where('code', '==', payData.couponCode).limit(1).get();
      if (!cQ.empty) {
        await cQ.docs[0].ref.update({ usedCount: admin.firestore.FieldValue.increment(1), updatedAt: nowIso });
      }
    }

    await sendOptionalPlatformEmail(
      String(company.adminEmail || ''),
      `Vakya Payment Confirmed — ${payData.planName} Plan`,
      `<p>Your payment of INR ${payData.totalAmountInr} for <strong>${company.name}</strong> has been confirmed. Your ${payData.planName} plan is active through ${endYmd}. Download your GST tax invoice from Billing in Vakya.</p><p>— Vakya by Jashwantech</p>`
    );
    res.status(200).json({ ok: true });
    return;
  }

  if (event === 'payment.failed' || event === 'subscription.halted') {
    const payQ = await billingRoot().collection('payments').where('razorpayOrderId', '==', orderId).limit(1).get();
    if (!payQ.empty) {
      const payDoc = payQ.docs[0];
      const payData = payDoc.data();
      const companyId = String(payData.companyId);
      const settings = await getSupplierSettings();
      const graceEndsAtIso = new Date(Date.now() + settings.graceDays * 24 * 60 * 60 * 1000).toISOString();

      await payDoc.ref.update({
        status: 'failed',
        failureReason: String(payloadPayment?.error_description || 'Payment authorization failed'),
        failedAt: nowIso,
        updatedAt: nowIso,
      });

      const compRef = db.collection('companies').doc(companyId);
      const compSnap = await compRef.get();
      if (compSnap.exists) {
        const comp = compSnap.data() || {};
        if (!comp.gracePeriodEndsAt) {
          await compRef.update({
            gracePeriodStartedAt: nowIso,
            gracePeriodEndsAt: graceEndsAtIso,
            graceRemindersSent: [1],
            lastPaymentFailedAt: nowIso,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          await sendOptionalPlatformEmail(
            String(comp.adminEmail || ''),
            `Action Required: Payment Failed for ${comp.name} (7-Day Grace Period)`,
            `<p>A recent subscription payment failed. Your workspace stays active until <strong>${graceEndsAtIso.slice(0, 10)}</strong> (${settings.graceDays}-day grace period). Please complete payment under Billing to avoid automatic suspension.</p><p>— Vakya by Jashwantech</p>`
          );
        }
      }
    }
    res.status(200).json({ ok: true });
    return;
  }

  if (event === 'refund.processed' && payloadRefund) {
    const payQ = await billingRoot()
      .collection('payments')
      .where('razorpayPaymentId', '==', String(payloadRefund.payment_id || ''))
      .limit(1)
      .get();
    if (!payQ.empty) {
      const payDoc = payQ.docs[0];
      const payData = payDoc.data();
      if (payData.invoiceId) {
        const invRef = billingRoot().collection('invoices').doc(String(payData.invoiceId));
        const invSnap = await invRef.get();
        if (invSnap.exists) {
          const inv = invSnap.data() || {};
          const refundTotalInr = roundInr(Number(payloadRefund.amount || 0) / 100);
          const settings = await getSupplierSettings();
          const cnId = `cn_${crypto.randomUUID().replace(/-/g, '')}`;
          await db.runTransaction(async (tx) => {
            const cfgRef = billingRoot().collection('settings').doc('billing_config');
            const cfgSnap = await tx.get(cfgRef);
            const seq = Number(cfgSnap.exists ? cfgSnap.data()?.nextCreditNoteSeq || 1 : 1);
            const cnNumber = formatSeries(settings.creditNotePrefix, seq, nowIso);
            const ratio = Number(inv.totalAmountInr || 0) > 0 ? refundTotalInr / Number(inv.totalAmountInr) : 0;
            const taxableRefund = roundInr(Number(inv.taxableAmountInr || 0) * ratio);
            const gst = computeGst(taxableRefund, settings.state, String(inv.customerState || ''), Number(inv.gst?.gstRatePct || 18));
            tx.set(cfgRef, { nextCreditNoteSeq: seq + 1, updatedAt: nowIso }, { merge: true });
            tx.set(billingRoot().collection('creditNotes').doc(cnId), {
              id: cnId,
              creditNoteNumber: cnNumber,
              companyId: String(inv.companyId),
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber,
              paymentId: payDoc.id,
              supplierName: settings.legalName,
              supplierState: settings.state,
              supplierGstNumber: settings.gstNumber,
              customerName: inv.customerName,
              customerState: inv.customerState,
              customerGstNumber: inv.customerGstNumber || null,
              reason: 'Refund processed via payment gateway',
              taxableRefundInr: roundInr(refundTotalInr - gst.totalGstInr),
              gst,
              totalRefundInr: refundTotalInr,
              razorpayRefundId: String(payloadRefund.id || ''),
              issuedAt: nowIso,
            });
            const newRefunded = roundInr(Number(payData.refundedAmountInr || 0) + refundTotalInr);
            const fullRefund = newRefunded >= Number(payData.totalAmountInr || 0);
            tx.update(payDoc.ref, {
              refundedAmountInr: newRefunded,
              status: fullRefund ? 'refunded' : 'partially_refunded',
              updatedAt: nowIso,
            });
            tx.update(invRef, {
              status: fullRefund ? 'refunded' : 'partially_refunded',
            });
          });
        }
      }
    }
    res.status(200).json({ ok: true });
    return;
  }

  res.status(200).json({ ok: true, ignoredEvent: event });
});

/**
 * 3. DAILY GRACE-PERIOD REMINDER & AUTO-SUSPEND SWEEP
 * Called by dailyPlatformMaintenance in functions/src/index.ts.
 */
export async function processBillingGracePeriods(now: Date): Promise<{ remindersSent: number; suspended: number }> {
  const db = getDb();
  const snap = await db.collection('companies').where('gracePeriodEndsAt', '!=', null).get();
  let remindersSent = 0;
  let suspended = 0;

  for (const docSnap of snap.docs) {
    const c = docSnap.data();
    if (!c.gracePeriodEndsAt || !c.gracePeriodStartedAt) continue;
    const endMs = Date.parse(String(c.gracePeriodEndsAt));
    const startMs = Date.parse(String(c.gracePeriodStartedAt));
    if (Number.isNaN(endMs) || Number.isNaN(startMs)) continue;

    if (now.getTime() >= endMs && c.status !== 'suspended') {
      await docSnap.ref.update({
        status: 'suspended',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await sendOptionalPlatformEmail(
        String(c.adminEmail || ''),
        `Workspace Suspended — Unpaid Subscription (${c.name})`,
        `<p>Your 7-day payment grace period has ended and <strong>${c.name}</strong> has been suspended. Your data remains safe. Complete payment under Billing or contact support to restore access immediately.</p><p>— Vakya by Jashwantech</p>`
      );
      suspended += 1;
      continue;
    }

    const daysElapsed = Math.floor(Math.max(0, now.getTime() - startMs) / (24 * 60 * 60 * 1000));
    const currentDay = daysElapsed + 1;
    const sentDays: number[] = Array.isArray(c.graceRemindersSent) ? c.graceRemindersSent : [];
    const dueMilestone = GRACE_REMINDER_DAYS.find((d) => currentDay >= d && !sentDays.includes(d));
    if (dueMilestone) {
      await docSnap.ref.update({
        graceRemindersSent: [...sentDays, dueMilestone],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await sendOptionalPlatformEmail(
        String(c.adminEmail || ''),
        `Payment Reminder (Day ${dueMilestone} of 7) — ${c.name}`,
        `<p>Please complete your overdue Vakya subscription payment before <strong>${String(c.gracePeriodEndsAt).slice(0, 10)}</strong> to keep your workspace active.</p><p>— Vakya by Jashwantech</p>`
      );
      remindersSent += 1;
    }
  }

  return { remindersSent, suspended };
}

/**
 * 4. PLATFORM SUPPORT TICKETS (Zero company business data exposed)
 */
export const createSupportTicket = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const d = req.data || {};
  const subject = String(d.subject || '').trim().slice(0, 160);
  const message = String(d.message || '').trim().slice(0, 5000);
  const category = String(d.category || 'general');
  const priority = ['low', 'medium', 'high', 'urgent'].includes(d.priority) ? d.priority : 'medium';
  if (!subject || message.length < 10) {
    throw new HttpsError('invalid-argument', 'Please enter a subject and at least 10 characters describing your request.');
  }

  const db = getDb();
  const compSnap = await db.collection('companies').doc(caller.companyId).get();
  const companyName = String(compSnap.data()?.name || 'Company');
  const ticketId = `tkt_${crypto.randomUUID().replace(/-/g, '')}`;
  const ticketNumber = `SUP-${Math.floor(1000 + Math.random() * 9000)}`;
  const nowIso = new Date().toISOString();

  await billingRoot().collection('tickets').doc(ticketId).set({
    id: ticketId,
    ticketNumber,
    companyId: caller.companyId,
    companyName,
    createdByUid: caller.uid,
    createdByName: caller.name,
    createdByEmail: caller.email,
    subject,
    category,
    priority,
    message,
    status: 'open',
    attachments: Array.isArray(d.attachments) ? d.attachments.slice(0, 3) : [],
    replyCount: 0,
    lastReplyAt: null,
    lastReplyByRole: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await sendOptionalPlatformEmail(
    process.env.VAKYA_SUPER_ADMIN_EMAIL || 'support@jashwantech.com',
    `[Vakya Support ${ticketNumber}] ${subject}`,
    `<p>New support ticket from <strong>${companyName}</strong> (${caller.email}):</p><p>${subject}</p><p>${message}</p>`
  );

  return { ok: true, ticketId, ticketNumber };
});

export const replySupportTicket = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const ticketId = String(req.data?.ticketId || '').trim();
  const message = String(req.data?.message || '').trim().slice(0, 5000);
  if (!ticketId || !message) {
    throw new HttpsError('invalid-argument', 'Ticket ID and reply message are required.');
  }

  const ticketRef = billingRoot().collection('tickets').doc(ticketId);
  const ticketSnap = await ticketRef.get();
  if (!ticketSnap.exists) throw new HttpsError('not-found', 'Support ticket not found.');
  const ticket = ticketSnap.data() || {};

  const isSA = caller.token.role === 'super_admin' && caller.token.status === 'active' && !caller.token.companyId;
  const isOwnerAdmin =
    caller.token.role === 'company_admin' &&
    caller.token.status === 'active' &&
    caller.token.companyId === ticket.companyId;
  if (!isSA && !isOwnerAdmin) {
    throw new HttpsError('permission-denied', 'You do not have access to this ticket.');
  }

  const replyId = `rep_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  const authorRole = isSA ? 'super_admin' : 'company_admin';

  await billingRoot().collection('ticketReplies').doc(replyId).set({
    id: replyId,
    ticketId,
    companyId: String(ticket.companyId),
    authorUid: caller.uid,
    authorName: caller.name,
    authorRole,
    message,
    attachments: Array.isArray(req.data?.attachments) ? req.data.attachments.slice(0, 3) : [],
    createdAt: nowIso,
  });

  await ticketRef.update({
    replyCount: admin.firestore.FieldValue.increment(1),
    lastReplyAt: nowIso,
    lastReplyByRole: authorRole,
    status: isSA ? (req.data?.nextStatus || 'waiting_customer') : 'open',
    updatedAt: nowIso,
  });

  if (isSA && ticket.createdByEmail) {
    await sendOptionalPlatformEmail(
      String(ticket.createdByEmail),
      `Reply on Support Ticket ${ticket.ticketNumber}: ${ticket.subject}`,
      `<p>Our support team replied to your ticket <strong>${ticket.ticketNumber}</strong>:</p><p>${message}</p><p>— Vakya by Jashwantech</p>`
    );
  }

  return { ok: true, replyId };
});

export const updateSupportTicketStatus = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  requireSuperAdmin(req);
  const ticketId = String(req.data?.ticketId || '').trim();
  const status = String(req.data?.status || '');
  if (!['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Invalid ticket status.');
  }
  await billingRoot().collection('tickets').doc(ticketId).update({
    status,
    updatedAt: new Date().toISOString(),
  });
  return { ok: true };
});

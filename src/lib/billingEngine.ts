/**
 * Pure, deterministic Phase 7A Billing, GST Tax Invoice, Grace Period,
 * Coupon, Support Validation, and Revenue Metrics Engine.
 * Zero Firebase / Node-only imports so it runs identically in browsers & tests.
 */
import type { PlatformModuleKey } from '../config/brand';
import type { CompanyRecord } from '../types/vakya';
import type {
  BillingCycle,
  BillingSupplierSettings,
  CouponCodeRecord,
  CreditNoteRecord,
  GstBreakdown,
  GstInvoiceRecord,
  HelpArticleRecord,
  PaymentRecord,
  PlanAddOnRecord,
  PlanLimitsConfig,
  PlatformRevenueMetrics,
  SubscriptionPlanRecord,
  SubscriptionRecord,
} from '../types/billing';

export const GRACE_PERIOD_DAYS = 7;
export const GRACE_REMINDER_DAYS = [1, 3, 5, 7] as const;

export const DEFAULT_SUPPLIER_SETTINGS: BillingSupplierSettings = {
  id: 'billing_config',
  legalName: 'Jashwantech Infocorp',
  tradeName: 'Vakya by Jashwantech',
  address: 'Hyderabad, Telangana, India',
  city: 'Hyderabad',
  state: 'Telangana',
  gstNumber: '',
  panNumber: '',
  sacCode: '998314', // IT & SaaS cloud software services
  gstRatePct: 18,
  invoicePrefix: 'VK',
  creditNotePrefix: 'VK-CN',
  nextInvoiceSeq: 1,
  nextCreditNoteSeq: 1,
  supportEmail: 'support@jashwantech.com',
  graceDays: GRACE_PERIOD_DAYS,
  updatedAt: '2026-04-01T00:00:00.000Z',
};

export function roundInr(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function normalizeStateName(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function getIndianFinancialYear(isoDate?: string): string {
  const d = isoDate ? new Date(isoDate) : new Date();
  const year = Number.isNaN(d.getTime()) ? new Date().getUTCFullYear() : d.getUTCFullYear();
  const month = Number.isNaN(d.getTime()) ? new Date().getUTCMonth() : d.getUTCMonth();
  const fyStart = month >= 3 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return `${fyStart}-${fyEndShort}`;
}

export function formatBillingSeriesNumber(
  prefix: string,
  seq: number,
  isoDate?: string
): string {
  const cleanPrefix = (prefix || 'VK').trim().toUpperCase();
  const fy = getIndianFinancialYear(isoDate);
  const padded = String(Math.max(1, Math.floor(seq))).padStart(4, '0');
  return `${cleanPrefix}/${fy}/${padded}`;
}

/**
 * Computes Indian GST breakdown:
 * - Same state (supplierState === customerState) => CGST (rate/2) + SGST (rate/2)
 * - Different state (or missing customer state) => IGST (full rate)
 */
export function calculateGstBreakdown(
  taxableAmountInr: number,
  supplierState: string,
  customerState: string,
  gstRatePct = 18
): GstBreakdown {
  const taxable = Math.max(0, roundInr(taxableAmountInr));
  const rate = Math.max(0, Math.min(28, Number(gstRatePct) || 0));
  const sState = normalizeStateName(supplierState);
  const cState = normalizeStateName(customerState);
  const isIntraState = Boolean(sState && cState && sState === cState);

  if (isIntraState) {
    const halfRate = rate / 2;
    const cgstInr = roundInr((taxable * halfRate) / 100);
    const sgstInr = roundInr((taxable * halfRate) / 100);
    return {
      isIntraState: true,
      gstRatePct: rate,
      cgstRatePct: halfRate,
      sgstRatePct: halfRate,
      igstRatePct: 0,
      cgstInr,
      sgstInr,
      igstInr: 0,
      totalGstInr: roundInr(cgstInr + sgstInr),
    };
  }

  const igstInr = roundInr((taxable * rate) / 100);
  return {
    isIntraState: false,
    gstRatePct: rate,
    cgstRatePct: 0,
    sgstRatePct: 0,
    igstRatePct: rate,
    cgstInr: 0,
    sgstInr: 0,
    igstInr,
    totalGstInr: igstInr,
  };
}

export interface CouponValidationResult {
  valid: boolean;
  reason?: string;
  discountInr: number;
}

export function validateCouponForCheckout(params: {
  coupon: CouponCodeRecord | null | undefined;
  subtotalInr: number;
  cycle: BillingCycle;
  todayYmd: string;
}): CouponValidationResult {
  const { coupon, subtotalInr, cycle, todayYmd } = params;
  if (!coupon) return { valid: false, reason: 'Coupon code not found.', discountInr: 0 };
  if (!coupon.isActive) return { valid: false, reason: 'This coupon is no longer active.', discountInr: 0 };
  if (coupon.applicableCycles.length > 0 && !coupon.applicableCycles.includes(cycle)) {
    return { valid: false, reason: `This coupon applies only to ${coupon.applicableCycles.join('/')} billing.`, discountInr: 0 };
  }
  if (coupon.validFrom && todayYmd < coupon.validFrom) {
    return { valid: false, reason: 'This coupon is not valid yet.', discountInr: 0 };
  }
  if (coupon.validUntil && todayYmd > coupon.validUntil) {
    return { valid: false, reason: 'This coupon has expired.', discountInr: 0 };
  }
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, reason: 'This coupon has reached its usage limit.', discountInr: 0 };
  }
  if (subtotalInr < coupon.minAmountInr) {
    return { valid: false, reason: `Minimum order value of ₹${coupon.minAmountInr} required.`, discountInr: 0 };
  }
  const rawDiscount =
    coupon.discountType === 'percent'
      ? (subtotalInr * Math.min(100, Math.max(0, coupon.discountValue))) / 100
      : Math.max(0, coupon.discountValue);
  const discountInr = roundInr(Math.min(subtotalInr, rawDiscount));
  return { valid: true, discountInr };
}

export interface CheckoutCalculation {
  lineItems: {
    description: string;
    quantity: number;
    unitPriceInr: number;
    amountInr: number;
  }[];
  subtotalInr: number;
  discountInr: number;
  couponCode: string | null;
  couponError?: string;
  taxableAmountInr: number;
  gst: GstBreakdown;
  totalAmountInr: number;
  totalAmountPaise: number;
  mergedModules: PlatformModuleKey[];
  mergedLimits: PlanLimitsConfig;
}

export function calculatePlanCheckoutAmount(params: {
  plan: SubscriptionPlanRecord;
  addOns: PlanAddOnRecord[];
  cycle: BillingCycle;
  coupon?: CouponCodeRecord | null;
  supplierState: string;
  customerState: string;
  gstRatePct?: number;
  todayYmd: string;
}): CheckoutCalculation {
  const { plan, addOns, cycle, coupon, supplierState, customerState, gstRatePct = 18, todayYmd } = params;
  const planPrice = roundInr(cycle === 'yearly' ? plan.yearlyPriceInr : plan.monthlyPriceInr);
  const lineItems: CheckoutCalculation['lineItems'] = [
    {
      description: `${plan.name} Plan (${cycle === 'yearly' ? 'Annual' : 'Monthly'})`,
      quantity: 1,
      unitPriceInr: planPrice,
      amountInr: planPrice,
    },
  ];

  const moduleSet = new Set<PlatformModuleKey>(plan.includedModules);
  const mergedLimits: PlanLimitsConfig = { ...plan.limits };

  for (const addOn of addOns.filter((a) => a.isActive)) {
    const price = roundInr(cycle === 'yearly' ? addOn.yearlyPriceInr : addOn.monthlyPriceInr);
    lineItems.push({
      description: `Add-on: ${addOn.name} (${cycle === 'yearly' ? 'Annual' : 'Monthly'})`,
      quantity: 1,
      unitPriceInr: price,
      amountInr: price,
    });
    if (addOn.unlockModule) {
      moduleSet.add(addOn.unlockModule);
    }
    if (addOn.limitKey && addOn.limitIncrement > 0) {
      mergedLimits[addOn.limitKey] = (mergedLimits[addOn.limitKey] || 0) + addOn.limitIncrement;
    }
  }

  const subtotalInr = roundInr(lineItems.reduce((sum, li) => sum + li.amountInr, 0));
  let discountInr = 0;
  let couponCode: string | null = null;
  let couponError: string | undefined;

  if (coupon) {
    const cRes = validateCouponForCheckout({ coupon, subtotalInr, cycle, todayYmd });
    if (cRes.valid) {
      discountInr = cRes.discountInr;
      couponCode = coupon.code.trim().toUpperCase();
    } else {
      couponError = cRes.reason;
    }
  }

  const taxableAmountInr = roundInr(Math.max(0, subtotalInr - discountInr));
  const gst = calculateGstBreakdown(taxableAmountInr, supplierState, customerState, gstRatePct);
  const totalAmountInr = roundInr(taxableAmountInr + gst.totalGstInr);

  return {
    lineItems,
    subtotalInr,
    discountInr,
    couponCode,
    couponError,
    taxableAmountInr,
    gst,
    totalAmountInr,
    totalAmountPaise: Math.round(totalAmountInr * 100),
    mergedModules: Array.from(moduleSet),
    mergedLimits,
  };
}

export function addCycleToDateYmd(startYmd: string, cycle: BillingCycle): string {
  const base = new Date(`${startYmd.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) {
    const now = new Date();
    now.setUTCMonth(now.getUTCMonth() + (cycle === 'yearly' ? 12 : 1));
    return now.toISOString().slice(0, 10);
  }
  if (cycle === 'yearly') {
    base.setUTCFullYear(base.getUTCFullYear() + 1);
  } else {
    base.setUTCMonth(base.getUTCMonth() + 1);
  }
  return base.toISOString().slice(0, 10);
}

/**
 * Pure state transition when a Razorpay payment succeeds:
 * - Activates / restores company status to 'active'
 * - Switches modules & merged limits to the purchased plan + add-ons
 * - Extends plan dates for monthly or yearly cycle
 * - Clears any active 7-day grace period & failure flags
 */
export function applyPaymentActivation(params: {
  company: Pick<
    CompanyRecord,
    | 'companyId'
    | 'status'
    | 'planName'
    | 'enabledModules'
    | 'limits'
    | 'planStartDate'
    | 'planEndDate'
    | 'gracePeriodStartedAt'
    | 'gracePeriodEndsAt'
  >;
  plan: SubscriptionPlanRecord;
  addOns: PlanAddOnRecord[];
  cycle: BillingCycle;
  paymentId: string;
  paidAtIso: string;
}): {
  status: 'active';
  planId: string;
  planName: string;
  billingCycle: BillingCycle;
  planStartDate: string;
  planEndDate: string;
  enabledModules: PlatformModuleKey[];
  limits: PlanLimitsConfig;
  gracePeriodStartedAt: null;
  gracePeriodEndsAt: null;
  graceRemindersSent: number[];
  lastPaymentFailedAt: null;
  lastPaymentId: string;
  updatedAt: string;
} {
  const { plan, addOns, cycle, paymentId, paidAtIso } = params;
  const startYmd = paidAtIso.slice(0, 10);
  const endYmd = addCycleToDateYmd(startYmd, cycle);
  const moduleSet = new Set<PlatformModuleKey>(plan.includedModules);
  const limits: PlanLimitsConfig = { ...plan.limits };

  for (const addOn of addOns.filter((a) => a.isActive)) {
    if (addOn.unlockModule) moduleSet.add(addOn.unlockModule);
    if (addOn.limitKey && addOn.limitIncrement > 0) {
      limits[addOn.limitKey] = (limits[addOn.limitKey] || 0) + addOn.limitIncrement;
    }
  }

  return {
    status: 'active',
    planId: plan.id,
    planName: plan.name,
    billingCycle: cycle,
    planStartDate: startYmd,
    planEndDate: endYmd,
    enabledModules: Array.from(moduleSet),
    limits,
    gracePeriodStartedAt: null,
    gracePeriodEndsAt: null,
    graceRemindersSent: [],
    lastPaymentFailedAt: null,
    lastPaymentId: paymentId,
    updatedAt: paidAtIso,
  };
}

export interface GracePeriodEvaluation {
  state: 'in_grace_period' | 'suspend_now';
  daysElapsed: number;
  daysRemaining: number;
  graceEndsAtIso: string;
  reminderDayToSend: number | null;
}

/**
 * Evaluates the 7-day failed-payment grace period:
 * - Days 1, 3, 5, 7 send reminders (once per milestone)
 * - After Day 7 (daysElapsed >= graceDays), company is automatically suspended
 */
export function evaluateGracePeriodState(params: {
  failedAtIso: string;
  nowIso: string;
  alreadySentDays?: number[];
  graceDays?: number;
}): GracePeriodEvaluation {
  const graceDays = params.graceDays ?? GRACE_PERIOD_DAYS;
  const alreadySent = new Set(params.alreadySentDays || []);
  const failedMs = Date.parse(params.failedAtIso);
  const nowMs = Date.parse(params.nowIso);
  const graceEndsAtMs = failedMs + graceDays * 24 * 60 * 60 * 1000;
  const graceEndsAtIso = new Date(graceEndsAtMs).toISOString();

  const elapsedMs = Math.max(0, nowMs - failedMs);
  const daysElapsed = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
  const daysRemaining = Math.max(0, Math.ceil((graceEndsAtMs - nowMs) / (24 * 60 * 60 * 1000)));

  if (nowMs >= graceEndsAtMs) {
    return {
      state: 'suspend_now',
      daysElapsed,
      daysRemaining: 0,
      graceEndsAtIso,
      reminderDayToSend: null,
    };
  }

  let reminderDayToSend: number | null = null;
  // Day 1 reminder triggers immediately on failure (elapsed >= 0) or day 3/5/7 as thresholds pass
  const currentMilestone = daysElapsed + 1;
  for (const milestone of GRACE_REMINDER_DAYS) {
    if (milestone <= graceDays && currentMilestone >= milestone && !alreadySent.has(milestone)) {
      reminderDayToSend = milestone;
    }
  }

  return {
    state: 'in_grace_period',
    daysElapsed,
    daysRemaining,
    graceEndsAtIso,
    reminderDayToSend,
  };
}

/**
 * Generates a GST-proportioned credit note for a full or partial refund.
 */
export function computeCreditNote(params: {
  creditNoteId: string;
  creditNoteNumber: string;
  invoice: GstInvoiceRecord;
  refundTotalInr: number;
  reason: string;
  razorpayRefundId?: string | null;
  issuedAtIso: string;
}): CreditNoteRecord {
  const { creditNoteId, creditNoteNumber, invoice, reason, razorpayRefundId, issuedAtIso } = params;
  const cappedTotal = roundInr(Math.max(0, Math.min(invoice.totalAmountInr, params.refundTotalInr)));
  const ratio = invoice.totalAmountInr > 0 ? cappedTotal / invoice.totalAmountInr : 0;
  const taxableRefundInr = roundInr(invoice.taxableAmountInr * ratio);
  const gst = calculateGstBreakdown(
    taxableRefundInr,
    invoice.supplierState,
    invoice.customerState,
    invoice.gst.gstRatePct
  );
  // Adjust rounding penny drift so taxable + GST === cappedTotal exactly
  const diff = roundInr(cappedTotal - (taxableRefundInr + gst.totalGstInr));
  const adjustedTaxable = roundInr(taxableRefundInr + diff);

  return {
    id: creditNoteId,
    creditNoteNumber,
    companyId: invoice.companyId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    paymentId: invoice.paymentId,
    supplierName: invoice.supplierName,
    supplierState: invoice.supplierState,
    supplierGstNumber: invoice.supplierGstNumber,
    customerName: invoice.customerName,
    customerState: invoice.customerState,
    customerGstNumber: invoice.customerGstNumber || null,
    reason: reason.trim() || 'Subscription refund',
    taxableRefundInr: adjustedTaxable,
    gst,
    totalRefundInr: cappedTotal,
    razorpayRefundId: razorpayRefundId || null,
    issuedAt: issuedAtIso,
  };
}

/**
 * Super Admin Revenue & Subscription Metrics ONLY.
 * Strictly consumes company summary status/plan metadata + billing records.
 * Contains ZERO company business data (no users, candidates, leads, invoices, resumes).
 */
export function computePlatformRevenueMetrics(params: {
  companies: Pick<CompanyRecord, 'companyId' | 'status' | 'planName' | 'planEndDate' | 'gracePeriodEndsAt'>[];
  subscriptions: SubscriptionRecord[];
  payments: PaymentRecord[];
  nowIso: string;
}): PlatformRevenueMetrics {
  const { companies, subscriptions, payments, nowIso } = params;
  const nowMs = Date.parse(nowIso);
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const sevenDaysAheadMs = nowMs + 7 * 24 * 60 * 60 * 1000;

  const companiesByPlan: Record<string, number> = {};
  const companiesByStatus: Record<string, number> = {};
  let trialsEndingSoonCount = 0;
  let gracePeriodCount = 0;

  for (const c of companies) {
    const planKey = c.planName || 'Unassigned';
    companiesByPlan[planKey] = (companiesByPlan[planKey] || 0) + 1;
    companiesByStatus[c.status] = (companiesByStatus[c.status] || 0) + 1;
    if (c.gracePeriodEndsAt) {
      gracePeriodCount += 1;
    }
    if (c.status === 'trial' && c.planEndDate) {
      const endMs = Date.parse(c.planEndDate);
      if (!Number.isNaN(endMs) && endMs >= nowMs && endMs <= sevenDaysAheadMs) {
        trialsEndingSoonCount += 1;
      }
    }
  }

  let mrrInr = 0;
  let newSubscriptions30d = 0;
  let churned30d = 0;

  for (const s of subscriptions) {
    if (s.status === 'active' || s.status === 'grace_period') {
      mrrInr += s.billingCycle === 'yearly' ? s.amountInr / 12 : s.amountInr;
    }
    const createdMs = Date.parse(s.createdAt);
    if (!Number.isNaN(createdMs) && createdMs >= thirtyDaysAgoMs) {
      newSubscriptions30d += 1;
    }
    if (s.status === 'cancelled' || s.status === 'expired') {
      const cancelMs = Date.parse(s.cancelledAt || s.updatedAt);
      if (!Number.isNaN(cancelMs) && cancelMs >= thirtyDaysAgoMs) {
        churned30d += 1;
      }
    }
  }

  let failedPaymentsCount = 0;
  let failedPaymentsAmountInr = 0;
  let totalRevenueCapturedInr = 0;
  let totalRefundedInr = 0;

  for (const p of payments) {
    if (p.status === 'failed') {
      failedPaymentsCount += 1;
      failedPaymentsAmountInr += p.totalAmountInr;
    } else if (p.status === 'captured' || p.status === 'partially_refunded' || p.status === 'refunded') {
      totalRevenueCapturedInr += p.totalAmountInr;
      totalRefundedInr += p.refundedAmountInr || 0;
    }
  }

  return {
    companiesByPlan,
    companiesByStatus,
    mrrInr: roundInr(mrrInr),
    arrInr: roundInr(mrrInr * 12),
    newSubscriptions30d,
    churned30d,
    failedPaymentsCount,
    failedPaymentsAmountInr: roundInr(failedPaymentsAmountInr),
    gracePeriodCount,
    trialsEndingSoonCount,
    totalRevenueCapturedInr: roundInr(totalRevenueCapturedInr),
    totalRefundedInr: roundInr(totalRefundedInr),
  };
}

/**
 * Pure HMAC verification helper contract note:
 * Node.js crypto HMAC-SHA256 + timingSafeEqual runs on the server inside
 * `functions/src/billingAndSupport.ts`. This helper enforces strict
 * header format checks on both sides.
 */
export function isValidSignatureFormat(sig: string | undefined | null): boolean {
  return typeof sig === 'string' && /^[a-f0-9]{64}$/i.test(sig.trim());
}

/**
 * Default Help Centre guides so non-technical admins see clear guidance immediately
 * even before the Super Admin publishes custom articles.
 */
export const DEFAULT_HELP_ARTICLES: HelpArticleRecord[] = [
  {
    id: 'help_getting_started',
    title: 'Getting Started with Vakya Workspace Setup',
    category: 'Getting Started',
    summary: 'Set up your company profile, GST details, departments, designations, and invite your first users.',
    body: '1. Open Settings and add your company logo, address, state, and GSTIN (used automatically on billing tax invoices).\n2. Review Departments and Designations pre-filled from your Industry Pack.\n3. Open Users & Roles to invite teammates with exact permissions and visibility scope (Own, Team, Department, or All company).\n4. Every user sees only their authorized records inside your isolated workspace.',
    videoTitle: 'Vakya Workspace Tour (4 min)',
    videoDuration: '4:12',
    moduleKey: 'general',
    isPublished: true,
    sortOrder: 1,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'help_billing_gst',
    title: 'Understanding Plans, Coupons & GST Tax Invoices',
    category: 'Billing & Invoices',
    summary: 'How monthly vs yearly subscriptions, add-ons, CGST/SGST vs IGST, and the 7-day grace period work.',
    body: '• Intra-state customers (same state as Jashwantech Infocorp) receive CGST 9% + SGST 9%.\n• Inter-state customers receive IGST 18%.\n• Paid invoices and refund credit notes are available anytime under Billing.\n• If an automatic payment fails, your workspace stays active during a 7-day grace period with reminders on days 1, 3, 5, and 7 before suspension. Completing payment restores access automatically.',
    videoTitle: 'Managing Subscriptions & GST Invoices (3 min)',
    videoDuration: '2:55',
    moduleKey: 'general',
    isPublished: true,
    sortOrder: 2,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'help_data_isolation',
    title: 'Data Privacy, DPDP Compliance & Support Ticket Safety',
    category: 'Security & Privacy',
    summary: 'Why Jashwantech platform admins never access your company data, even when resolving support tickets.',
    body: 'Your workspace is strictly isolated. Platform support staff see ONLY the subject, description, replies, and optional files you explicitly submit in a support ticket. Never paste passwords, Aadhaar numbers, or employee bank details into support messages.',
    videoTitle: 'Privacy & Multi-Tenant Isolation Overview (3 min)',
    videoDuration: '3:08',
    moduleKey: 'general',
    isPublished: true,
    sortOrder: 3,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'help_modules_guide',
    title: 'Quick Overview of Vakya Modules (ATS, HRMS, BD, CRM, Marketing)',
    category: 'Modules',
    summary: 'Switch modules on or off by upgrading your plan or adding an unlock add-on.',
    body: '• ATS: Clients, job requirements, candidate pipeline, interviews, placements, and Vendor Portal.\n• HRMS: Employee directory, attendance, leave, shifts, timesheets, performance, expenses, helpdesk, assets, learning, and payroll foundations.\n• BD: Outbound calling lists, mobile call logging, follow-ups, and manager visibility.\n• CRM: Accounts, contacts, deals, quotations with discount approvals, and invoices.\n• Marketing: DPDP-compliant web forms, lead scoring, nurturing campaigns, and ROI reports.',
    videoTitle: 'Choosing the Right Module Suite (5 min)',
    videoDuration: '5:04',
    moduleKey: 'general',
    isPublished: true,
    sortOrder: 4,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
];

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlanRecord[] = [
  {
    id: 'plan_starter',
    name: 'Starter',
    description: 'Essential workspace for small teams starting with ATS or BD.',
    monthlyPriceInr: 2999,
    yearlyPriceInr: 29990,
    includedModules: ['ats'],
    limits: {
      users: 10,
      vendors: 3,
      storageMb: 2048,
      records: 10000,
      monthlyAiScreenings: 100,
      emailSends: 2500,
    },
    freeTrialDays: 14,
    isActive: true,
    sortOrder: 1,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'plan_growth',
    name: 'Growth',
    description: 'Ideal for growing staffing and sales organizations needing ATS, HRMS, and BD.',
    monthlyPriceInr: 7999,
    yearlyPriceInr: 79990,
    includedModules: ['ats', 'hrms', 'bd'],
    limits: {
      users: 35,
      vendors: 15,
      storageMb: 10240,
      records: 75000,
      monthlyAiScreenings: 500,
      emailSends: 15000,
    },
    freeTrialDays: 14,
    isActive: true,
    isPopular: true,
    sortOrder: 2,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'plan_enterprise',
    name: 'Enterprise Suite',
    description: 'Complete Vakya suite with ATS, HRMS, BD, CRM, and Digital Marketing.',
    monthlyPriceInr: 14999,
    yearlyPriceInr: 149990,
    includedModules: ['ats', 'hrms', 'bd', 'crm', 'marketing'],
    limits: {
      users: 150,
      vendors: 50,
      storageMb: 51200,
      records: 500000,
      monthlyAiScreenings: 2500,
      emailSends: 75000,
    },
    freeTrialDays: 14,
    isActive: true,
    sortOrder: 3,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
];

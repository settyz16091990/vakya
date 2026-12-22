import type {
  CrmAccountRecord,
  CrmActivityRecord,
  CrmContactRecord,
  CrmDealRecord,
  CrmInvoicePaymentStatus,
  CrmInvoiceRecord,
  CrmLeadRecord,
  CrmLineItemCalc,
  CrmPaymentEntry,
  CrmPriceListRecord,
  CrmProductRecord,
  CrmQuoteRecord,
  CrmTargetRecord,
} from '../types/crm';

export const INDIAN_STATES: readonly string[] = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const CRM_LEAD_SOURCES: readonly string[] = [
  'Website',
  'Inbound Call',
  'Referral',
  'BD Conversion',
  'LinkedIn / Social',
  'Event / Trade Show',
  'Email Campaign',
  'Partner',
  'Other',
];

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function normalizeStateName(raw?: string): string {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeCompanyName(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|llp|inc|corp|co)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function normalizePhone10(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

export function formatSeriesNumber(prefix: string, seq: number, year = new Date().getFullYear()): string {
  const cleanPrefix = (prefix || 'DOC').trim().toUpperCase();
  const padded = String(Math.max(1, Math.floor(seq))).padStart(4, '0');
  return `${cleanPrefix}-${year}-${padded}`;
}

export interface RawQuoteLineInput {
  productId: string;
  sku: string;
  name: string;
  hsnSac?: string;
  unit: string;
  qty: number;
  unitPriceInr: number;
  discountPct: number;
  gstRatePct: number;
}

export interface GstCalculationResult {
  isInterState: boolean;
  lineItems: CrmLineItemCalc[];
  subtotalInr: number;
  discountTotalInr: number;
  taxableTotalInr: number;
  cgstTotalInr: number;
  sgstTotalInr: number;
  igstTotalInr: number;
  grandTotalInr: number;
  maxLineDiscountPct: number;
  overallDiscountPct: number;
}

/**
 * Pure Indian GST calculator:
 * - Intra-state (supplierState === placeOfSupplyState): splits GST 50/50 into CGST & SGST
 * - Inter-state (supplierState !== placeOfSupplyState): applies full GST as IGST
 */
export function calculateLineAndGstTotals(input: {
  lines: RawQuoteLineInput[];
  supplierState: string;
  placeOfSupplyState: string;
}): GstCalculationResult {
  const sup = normalizeStateName(input.supplierState);
  const pos = normalizeStateName(input.placeOfSupplyState);
  const isInterState = Boolean(sup && pos && sup !== pos);

  let subtotalInr = 0;
  let discountTotalInr = 0;
  let taxableTotalInr = 0;
  let cgstTotalInr = 0;
  let sgstTotalInr = 0;
  let igstTotalInr = 0;
  let maxLineDiscountPct = 0;

  const lineItems: CrmLineItemCalc[] = input.lines.map((line) => {
    const qty = Math.max(0, Number(line.qty) || 0);
    const unitPriceInr = Math.max(0, Number(line.unitPriceInr) || 0);
    const discountPct = Math.min(100, Math.max(0, Number(line.discountPct) || 0));
    const gstRatePct = Math.min(100, Math.max(0, Number(line.gstRatePct) || 0));

    if (discountPct > maxLineDiscountPct) maxLineDiscountPct = discountPct;

    const grossInr = round2(qty * unitPriceInr);
    const discountInr = round2(grossInr * (discountPct / 100));
    const taxableInr = round2(grossInr - discountInr);

    let cgstInr = 0;
    let sgstInr = 0;
    let igstInr = 0;
    if (isInterState) {
      igstInr = round2(taxableInr * (gstRatePct / 100));
    } else {
      const halfRate = gstRatePct / 2;
      cgstInr = round2(taxableInr * (halfRate / 100));
      sgstInr = round2(taxableInr * (halfRate / 100));
    }
    const lineTotalInr = round2(taxableInr + cgstInr + sgstInr + igstInr);

    subtotalInr = round2(subtotalInr + grossInr);
    discountTotalInr = round2(discountTotalInr + discountInr);
    taxableTotalInr = round2(taxableTotalInr + taxableInr);
    cgstTotalInr = round2(cgstTotalInr + cgstInr);
    sgstTotalInr = round2(sgstTotalInr + sgstInr);
    igstTotalInr = round2(igstTotalInr + igstInr);

    return {
      productId: line.productId,
      sku: line.sku,
      name: line.name,
      hsnSac: line.hsnSac,
      unit: line.unit,
      qty,
      unitPriceInr,
      discountPct,
      gstRatePct,
      grossInr,
      discountInr,
      taxableInr,
      cgstInr,
      sgstInr,
      igstInr,
      lineTotalInr,
    };
  });

  const grandTotalInr = round2(taxableTotalInr + cgstTotalInr + sgstTotalInr + igstTotalInr);
  const overallDiscountPct = subtotalInr > 0 ? round2((discountTotalInr / subtotalInr) * 100) : 0;

  return {
    isInterState,
    lineItems,
    subtotalInr,
    discountTotalInr,
    taxableTotalInr,
    cgstTotalInr,
    sgstTotalInr,
    igstTotalInr,
    grandTotalInr,
    maxLineDiscountPct,
    overallDiscountPct,
  };
}

/**
 * Determine whether a quote's discounts exceed configured product or default limits.
 */
export function evaluateDiscountApproval(input: {
  lines: RawQuoteLineInput[];
  defaultMaxDiscountPct: number;
  productLimits?: Record<string, number>;
}): { requiresApproval: boolean; maxAllowedPct: number; exceedingLines: string[] } {
  const defaultLimit = Math.max(0, Number(input.defaultMaxDiscountPct) || 0);
  const exceedingLines: string[] = [];
  let maxAllowedPct = defaultLimit;

  for (const l of input.lines) {
    const productLimit = input.productLimits?.[l.productId];
    const limit = typeof productLimit === 'number' ? Math.min(defaultLimit, productLimit) : defaultLimit;
    if (l.discountPct > limit) {
      exceedingLines.push(`${l.name} (${l.discountPct}% > ${limit}%)`);
    }
    if (limit < maxAllowedPct) maxAllowedPct = limit;
  }

  return {
    requiresApproval: exceedingLines.length > 0,
    maxAllowedPct,
    exceedingLines,
  };
}

export function resolvePriceForSegment(
  product: CrmProductRecord,
  priceList?: CrmPriceListRecord | null
): { priceInr: number; maxDiscountPct: number } {
  if (!priceList) {
    return { priceInr: product.basePriceInr, maxDiscountPct: product.maxDiscountPct };
  }
  const override = priceList.overrides.find((o) => o.productId === product.id);
  if (!override) {
    return { priceInr: product.basePriceInr, maxDiscountPct: product.maxDiscountPct };
  }
  return {
    priceInr: override.priceInr,
    maxDiscountPct: typeof override.maxDiscountPct === 'number' ? override.maxDiscountPct : product.maxDiscountPct,
  };
}

export function calculateInvoicePaymentStatus(
  grandTotalInr: number,
  payments: Pick<CrmPaymentEntry, 'amountInr'>[]
): { paidAmountInr: number; balanceDueInr: number; paymentStatus: CrmInvoicePaymentStatus } {
  const paidAmountInr = round2(payments.reduce((s, p) => s + Math.max(0, Number(p.amountInr) || 0), 0));
  const balanceDueInr = round2(Math.max(0, grandTotalInr - paidAmountInr));
  let paymentStatus: CrmInvoicePaymentStatus = 'Unpaid';
  if (grandTotalInr > 0 && balanceDueInr <= 0.01) {
    paymentStatus = 'Paid';
  } else if (paidAmountInr > 0) {
    paymentStatus = 'Partly paid';
  }
  return { paidAmountInr, balanceDueInr, paymentStatus };
}

export function computeReceivablesAgeing(
  invoices: CrmInvoiceRecord[],
  todayYmd = new Date().toISOString().slice(0, 10)
): {
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  days90plus: number;
  totalOutstanding: number;
  rows: { invoiceId: string; invoiceNumber: string; accountName: string; dueDate: string; balanceDueInr: number; daysOverdue: number; bucket: string }[];
} {
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
  let current = 0;
  let days1to30 = 0;
  let days31to60 = 0;
  let days61to90 = 0;
  let days90plus = 0;
  const rows: { invoiceId: string; invoiceNumber: string; accountName: string; dueDate: string; balanceDueInr: number; daysOverdue: number; bucket: string }[] = [];

  for (const inv of invoices) {
    if (inv.balanceDueInr <= 0.01 || inv.paymentStatus === 'Paid') continue;
    const dueMs = Date.parse(`${(inv.dueDate || inv.invoiceDate || todayYmd).slice(0, 10)}T00:00:00Z`);
    const daysOverdue = Math.max(0, Math.floor((todayMs - dueMs) / 86400_000));
    let bucket = 'Current';
    if (daysOverdue === 0) {
      current = round2(current + inv.balanceDueInr);
    } else if (daysOverdue <= 30) {
      bucket = '1-30 days';
      days1to30 = round2(days1to30 + inv.balanceDueInr);
    } else if (daysOverdue <= 60) {
      bucket = '31-60 days';
      days31to60 = round2(days31to60 + inv.balanceDueInr);
    } else if (daysOverdue <= 90) {
      bucket = '61-90 days';
      days61to90 = round2(days61to90 + inv.balanceDueInr);
    } else {
      bucket = '90+ days';
      days90plus = round2(days90plus + inv.balanceDueInr);
    }
    rows.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      accountName: inv.accountName || '—',
      dueDate: inv.dueDate,
      balanceDueInr: inv.balanceDueInr,
      daysOverdue,
      bucket,
    });
  }

  return {
    current,
    days1to30,
    days31to60,
    days61to90,
    days90plus,
    totalOutstanding: round2(current + days1to30 + days31to60 + days61to90 + days90plus),
    rows: rows.sort((a, b) => b.daysOverdue - a.daysOverdue),
  };
}

export function detectDuplicateAccounts(
  existing: CrmAccountRecord[],
  candidate: { name: string; gstNumber?: string; email?: string; excludeId?: string }
): CrmAccountRecord[] {
  const normName = normalizeCompanyName(candidate.name);
  const normGst = (candidate.gstNumber || '').trim().toUpperCase();
  const normEmail = (candidate.email || '').trim().toLowerCase();

  return existing.filter((acc) => {
    if (candidate.excludeId && acc.id === candidate.excludeId) return false;
    if (normGst && acc.gstNumber && acc.gstNumber.trim().toUpperCase() === normGst) return true;
    if (normEmail && acc.email && acc.email.trim().toLowerCase() === normEmail) return true;
    if (normName && normName.length >= 3 && acc.normalizedName === normName) return true;
    return false;
  });
}

export function detectDuplicateContacts(
  existing: CrmContactRecord[],
  candidate: { email?: string; phone?: string; excludeId?: string }
): CrmContactRecord[] {
  const normEmail = (candidate.email || '').trim().toLowerCase();
  const normPhone = normalizePhone10(candidate.phone);

  return existing.filter((c) => {
    if (candidate.excludeId && c.id === candidate.excludeId) return false;
    if (normEmail && c.normalizedEmail && c.normalizedEmail === normEmail) return true;
    if (normPhone.length === 10 && c.normalizedPhone && c.normalizedPhone === normPhone) return true;
    return false;
  });
}

export function mergeAccounts(primary: CrmAccountRecord, secondary: CrmAccountRecord): CrmAccountRecord {
  const mergedTags = Array.from(new Set([...(primary.tags || []), ...(secondary.tags || [])]));
  return {
    ...primary,
    industry: primary.industry || secondary.industry,
    companySize: primary.companySize || secondary.companySize,
    segment: primary.segment || secondary.segment,
    website: primary.website || secondary.website,
    phone: primary.phone || secondary.phone,
    email: primary.email || secondary.email,
    address: primary.address || secondary.address,
    city: primary.city || secondary.city,
    state: primary.state || secondary.state,
    gstNumber: primary.gstNumber || secondary.gstNumber,
    territory: primary.territory || secondary.territory,
    tags: mergedTags,
    customFields: { ...(secondary.customFields || {}), ...(primary.customFields || {}) },
    convertedHistoryNote: [primary.convertedHistoryNote, secondary.convertedHistoryNote].filter(Boolean).join('\n') || undefined,
    updatedAt: new Date().toISOString(),
  };
}

export function assignCrmLead(input: {
  index: number;
  mode: 'round_robin' | 'by_territory' | 'unassigned';
  territory?: string;
  members: { uid: string; name: string; teamId?: string; departmentId?: string }[];
  territoryMap?: Record<string, string>; // lowercase territory -> uid
}): { uid?: string; name?: string; teamId?: string; departmentId?: string } {
  if (input.mode === 'unassigned' || input.members.length === 0) return {};
  if (input.mode === 'by_territory' && input.territoryMap && input.territory) {
    const uid = input.territoryMap[input.territory.trim().toLowerCase()];
    const found = input.members.find((m) => m.uid === uid);
    if (found) return found;
  }
  return input.members[input.index % input.members.length];
}

export function isStalledDeal(deal: CrmDealRecord, stalledDays = 14, nowMs = Date.now()): boolean {
  if (deal.wonAt || deal.lostAt) return false;
  const ref = deal.lastActivityAt || deal.updatedAt || deal.createdAt;
  const ms = Date.parse(ref);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms > stalledDays * 86400_000;
}

export function getPeriodKey(date = new Date(), periodType: 'monthly' | 'quarterly' = 'monthly'): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  if (periodType === 'monthly') {
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  const q = Math.ceil(m / 3);
  return `${y}-Q${q}`;
}

export function computeCrmForecastAndReports(input: {
  accounts: CrmAccountRecord[];
  contacts: CrmContactRecord[];
  leads: CrmLeadRecord[];
  deals: CrmDealRecord[];
  quotes: CrmQuoteRecord[];
  invoices: CrmInvoiceRecord[];
  activities: CrmActivityRecord[];
  targets: CrmTargetRecord[];
  members: { uid: string; name: string }[];
  stalledDealDays?: number;
  todayYmd?: string;
}) {
  const todayYmd = input.todayYmd || new Date().toISOString().slice(0, 10);
  const nowMs = Date.parse(`${todayYmd}T12:00:00Z`);
  const stalledDays = input.stalledDealDays ?? 14;

  const openDeals = input.deals.filter((d) => !d.wonAt && !d.lostAt);
  const wonDeals = input.deals.filter((d) => Boolean(d.wonAt));
  const lostDeals = input.deals.filter((d) => Boolean(d.lostAt));

  const totalPipelineInr = round2(openDeals.reduce((s, d) => s + (d.valueInr || 0), 0));
  const weightedForecastInr = round2(
    openDeals.reduce((s, d) => s + (d.valueInr || 0) * ((d.probabilityPct || 0) / 100), 0)
  );
  const wonRevenueInr = round2(wonDeals.reduce((s, d) => s + (d.valueInr || 0), 0));
  const closedCount = wonDeals.length + lostDeals.length;
  const winRatePct = closedCount > 0 ? Math.round((wonDeals.length / closedCount) * 100) : 0;
  const avgDealSizeInr = wonDeals.length > 0 ? round2(wonRevenueInr / wonDeals.length) : 0;

  const cycleDaysList = wonDeals
    .map((d) => {
      const start = Date.parse(d.createdAt);
      const end = Date.parse(d.wonAt || '');
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
      return Math.round((end - start) / 86400_000);
    })
    .filter((v): v is number => v !== null);
  const avgSalesCycleDays = cycleDaysList.length > 0
    ? Math.round(cycleDaysList.reduce((s, v) => s + v, 0) / cycleDaysList.length)
    : 0;

  const stalledDealsCount = openDeals.filter((d) => isStalledDeal(d, stalledDays, nowMs)).length;

  // Pipeline by stage
  const stageMap = new Map<string, { stage: string; count: number; valueInr: number; weightedInr: number }>();
  for (const d of openDeals) {
    const cur = stageMap.get(d.stage) || { stage: d.stage, count: 0, valueInr: 0, weightedInr: 0 };
    cur.count += 1;
    cur.valueInr = round2(cur.valueInr + d.valueInr);
    cur.weightedInr = round2(cur.weightedInr + d.valueInr * (d.probabilityPct / 100));
    stageMap.set(d.stage, cur);
  }

  // Lead source performance
  const sourceMap = new Map<string, { source: string; leads: number; qualified: number; converted: number }>();
  for (const l of input.leads) {
    const key = l.source || 'Other';
    const cur = sourceMap.get(key) || { source: key, leads: 0, qualified: 0, converted: 0 };
    cur.leads += 1;
    if (l.status === 'Qualified') cur.qualified += 1;
    if (l.convertedAt) cur.converted += 1;
    sourceMap.set(key, cur);
  }

  // Revenue by product & by customer (from invoices)
  const productRevMap = new Map<string, { name: string; sku: string; revenueInr: number; qty: number }>();
  const customerRevMap = new Map<string, { accountName: string; invoicedInr: number; paidInr: number; outstandingInr: number }>();
  for (const inv of input.invoices) {
    const custName = inv.accountName || 'Direct';
    const c = customerRevMap.get(custName) || { accountName: custName, invoicedInr: 0, paidInr: 0, outstandingInr: 0 };
    c.invoicedInr = round2(c.invoicedInr + inv.grandTotalInr);
    c.paidInr = round2(c.paidInr + inv.paidAmountInr);
    c.outstandingInr = round2(c.outstandingInr + inv.balanceDueInr);
    customerRevMap.set(custName, c);

    for (const line of inv.lineItems || []) {
      const p = productRevMap.get(line.sku || line.name) || { name: line.name, sku: line.sku, revenueInr: 0, qty: 0 };
      p.revenueInr = round2(p.revenueInr + line.lineTotalInr);
      p.qty += line.qty;
      productRevMap.set(line.sku || line.name, p);
    }
  }

  // Rep performance & target attainment
  const monthKey = todayYmd.slice(0, 7);
  const repPerformance = input.members.map((m) => {
    const repOpen = openDeals.filter((d) => d.ownerId === m.uid || d.assigneeId === m.uid);
    const repWon = wonDeals.filter((d) => d.ownerId === m.uid || d.assigneeId === m.uid);
    const repWonRev = round2(repWon.reduce((s, d) => s + d.valueInr, 0));
    const repForecast = round2(repOpen.reduce((s, d) => s + d.valueInr * (d.probabilityPct / 100), 0));
    const repActivities = input.activities.filter((a) => a.ownerId === m.uid || a.assigneeId === m.uid);
    const targetRec = input.targets.find(
      (t) => t.scopeType === 'rep' && t.scopeId === m.uid && t.periodKey === monthKey
    );
    const targetInr = targetRec?.targetAmountInr || 0;
    return {
      uid: m.uid,
      name: m.name,
      openDealsCount: repOpen.length,
      wonDealsCount: repWon.length,
      wonRevenueInr: repWonRev,
      weightedForecastInr: repForecast,
      activitiesDone: repActivities.filter((a) => a.status === 'Done').length,
      activitiesOverdue: repActivities.filter((a) => a.status === 'Open' && a.dueAt && a.dueAt.slice(0, 10) < todayYmd).length,
      targetInr,
      achievementPct: targetInr > 0 ? Math.round((repWonRev / targetInr) * 100) : 0,
    };
  }).sort((a, b) => b.wonRevenueInr - a.wonRevenueInr);

  const overdueActivities = input.activities.filter(
    (a) => a.status === 'Open' && a.dueAt && a.dueAt.slice(0, 10) < todayYmd
  );

  const ageing = computeReceivablesAgeing(input.invoices, todayYmd);

  return {
    kpis: {
      totalAccounts: input.accounts.length,
      totalContacts: input.contacts.length,
      totalLeads: input.leads.length,
      openDealsCount: openDeals.length,
      totalPipelineInr,
      weightedForecastInr,
      wonRevenueInr,
      winRatePct,
      avgDealSizeInr,
      avgSalesCycleDays,
      stalledDealsCount,
      pendingQuoteApprovals: input.quotes.filter((q) => q.discountApprovalStatus === 'pending').length,
      totalOutstandingInr: ageing.totalOutstanding,
      overdueActivitiesCount: overdueActivities.length,
    },
    pipelineByStage: Array.from(stageMap.values()),
    leadSourcePerformance: Array.from(sourceMap.values()).sort((a, b) => b.leads - a.leads),
    revenueByProduct: Array.from(productRevMap.values()).sort((a, b) => b.revenueInr - a.revenueInr),
    revenueByCustomer: Array.from(customerRevMap.values()).sort((a, b) => b.invoicedInr - a.invoicedInr),
    repPerformance,
    ageing,
  };
}

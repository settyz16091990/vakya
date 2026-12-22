export type CrmLeadStatus = 'New' | 'Contacted' | 'Qualified' | 'Unqualified';

export type CrmQuoteStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Sent'
  | 'Accepted'
  | 'Rejected';

export type CrmOrderStatus = 'Confirmed' | 'Fulfilled' | 'Invoiced' | 'Cancelled';

export type CrmInvoicePaymentStatus = 'Unpaid' | 'Partly paid' | 'Paid';

export type CrmActivityKind = 'Call' | 'Meeting' | 'Email' | 'Note' | 'Task';

export type CrmActivityEntityType = 'account' | 'contact' | 'lead' | 'deal' | 'quote' | 'invoice';

export interface CrmPipelineStage {
  name: string;
  probabilityPct: number;
  isWon?: boolean;
  isLost?: boolean;
}

export interface CrmPipelineRecord {
  id: string;
  companyId: string;
  name: string;
  isDefault: boolean;
  stages: CrmPipelineStage[];
  createdAt: string;
  updatedAt: string;
}

export interface CrmSettingsRecord {
  id: 'config';
  companyId: string;
  supplierState: string;
  defaultMaxDiscountPct: number;
  quotePrefix: string;
  quoteNextSeq: number;
  orderPrefix: string;
  orderNextSeq: number;
  invoicePrefix: string;
  invoiceNextSeq: number;
  lostReasons: string[];
  territories: string[];
  stalledDealDays: number;
  showLeaderboard: boolean;
  updatedAt: string;
}

export interface CrmAccountRecord {
  id: string;
  companyId: string;
  name: string;
  normalizedName: string;
  industry?: string;
  companySize?: string;
  segment?: string;
  website?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  gstNumber?: string;
  territory?: string;
  tags: string[];
  customFields?: Record<string, string>;
  sourceModule?: 'crm' | 'bd' | 'marketing';
  sourceLeadId?: string;
  convertedHistoryNote?: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmContactRecord {
  id: string;
  companyId: string;
  accountId?: string;
  accountName?: string;
  fullName: string;
  designation?: string;
  email?: string;
  normalizedEmail?: string;
  phone?: string;
  normalizedPhone?: string;
  city?: string;
  state?: string;
  tags: string[];
  customFields?: Record<string, string>;
  sourceLeadId?: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmLeadRecord {
  id: string;
  companyId: string;
  companyName: string;
  contactName: string;
  email?: string;
  normalizedEmail?: string;
  phone?: string;
  normalizedPhone?: string;
  industry?: string;
  city?: string;
  state?: string;
  territory?: string;
  source: string;
  status: CrmLeadStatus;
  score: number;
  lostReason?: string;
  notes?: string;
  tags: string[];
  customFields?: Record<string, string>;
  convertedAt?: string;
  convertedAccountId?: string;
  convertedContactId?: string;
  convertedDealId?: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmDealProductItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitPriceInr: number;
  discountPct: number;
  gstRatePct: number;
}

export interface CrmStageHistoryEntry {
  fromStage?: string;
  toStage: string;
  changedByUid: string;
  changedByName: string;
  changedAt: string;
  note?: string;
}

export interface CrmDealRecord {
  id: string;
  companyId: string;
  title: string;
  pipelineId: string;
  pipelineName: string;
  stage: string;
  valueInr: number;
  probabilityPct: number;
  expectedCloseDate: string; // YYYY-MM-DD
  accountId?: string;
  accountName?: string;
  contactId?: string;
  contactName?: string;
  source?: string;
  sourceLeadId?: string;
  products: CrmDealProductItem[];
  nextStep?: string;
  winLossReason?: string;
  stageHistory: CrmStageHistoryEntry[];
  wonAt?: string;
  lostAt?: string;
  lastActivityAt: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmProductRecord {
  id: string;
  companyId: string;
  sku: string;
  name: string;
  description?: string;
  hsnSac?: string;
  unit: string;
  basePriceInr: number;
  gstRatePct: number;
  maxDiscountPct: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CrmPriceListOverride {
  productId: string;
  priceInr: number;
  maxDiscountPct?: number;
}

export interface CrmPriceListRecord {
  id: string;
  companyId: string;
  name: string;
  segment: string;
  overrides: CrmPriceListOverride[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CrmLineItemCalc {
  productId: string;
  sku: string;
  name: string;
  hsnSac?: string;
  unit: string;
  qty: number;
  unitPriceInr: number;
  discountPct: number;
  gstRatePct: number;
  grossInr: number;
  discountInr: number;
  taxableInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  lineTotalInr: number;
}

export interface CrmQuoteRecord {
  id: string;
  companyId: string;
  quoteNumber: string;
  version: number;
  parentQuoteId?: string;
  dealId?: string;
  dealTitle?: string;
  accountId?: string;
  accountName?: string;
  contactId?: string;
  contactName?: string;
  priceListId?: string;
  supplierState: string;
  placeOfSupplyState: string;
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
  requiresDiscountApproval: boolean;
  discountApprovalStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  discountApprovalLimitPct: number;
  discountApprovedByUid?: string;
  discountApprovedByName?: string;
  discountApprovedAt?: string;
  discountRejectionReason?: string;
  terms?: string;
  validUntil: string; // YYYY-MM-DD
  status: CrmQuoteStatus;
  sentAt?: string;
  convertedOrderId?: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmOrderRecord {
  id: string;
  companyId: string;
  orderNumber: string;
  quoteId?: string;
  quoteNumber?: string;
  dealId?: string;
  accountId?: string;
  accountName?: string;
  contactName?: string;
  supplierState: string;
  placeOfSupplyState: string;
  isInterState: boolean;
  lineItems: CrmLineItemCalc[];
  subtotalInr: number;
  discountTotalInr: number;
  taxableTotalInr: number;
  cgstTotalInr: number;
  sgstTotalInr: number;
  igstTotalInr: number;
  grandTotalInr: number;
  status: CrmOrderStatus;
  invoiceId?: string;
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmPaymentEntry {
  id: string;
  amountInr: number;
  paidDate: string; // YYYY-MM-DD
  mode: 'Bank Transfer' | 'UPI' | 'Cheque' | 'Cash' | 'Card' | 'Other';
  reference?: string;
  recordedByUid: string;
  recordedByName: string;
  recordedAt: string;
}

export interface CrmInvoiceRecord {
  id: string;
  companyId: string;
  invoiceNumber: string;
  orderId?: string;
  orderNumber?: string;
  accountId?: string;
  accountName?: string;
  gstNumber?: string;
  supplierState: string;
  placeOfSupplyState: string;
  isInterState: boolean;
  lineItems: CrmLineItemCalc[];
  subtotalInr: number;
  discountTotalInr: number;
  taxableTotalInr: number;
  cgstTotalInr: number;
  sgstTotalInr: number;
  igstTotalInr: number;
  grandTotalInr: number;
  paidAmountInr: number;
  balanceDueInr: number;
  paymentStatus: CrmInvoicePaymentStatus;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  payments: CrmPaymentEntry[];
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmActivityRecord {
  id: string;
  companyId: string;
  entityType: CrmActivityEntityType;
  entityId: string;
  entityLabel: string;
  kind: CrmActivityKind;
  subject: string;
  details?: string;
  dueAt?: string; // ISO or YYYY-MM-DDTHH:MM
  completedAt?: string;
  status: 'Open' | 'Done';
  ownerId: string;
  ownerName?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmTargetRecord {
  id: string;
  companyId: string;
  periodType: 'monthly' | 'quarterly';
  periodKey: string; // e.g. '2026-12' or '2026-Q4'
  scopeType: 'rep' | 'team' | 'company';
  scopeId: string; // uid, teamId, or 'company'
  scopeLabel: string;
  targetAmountInr: number;
  updatedByUid: string;
  updatedAt: string;
}

export interface CrmAuditRecord {
  id: string;
  companyId: string;
  action: string;
  resourceId?: string;
  actorUid: string;
  actorName: string;
  summary: string;
  createdAt: string;
}

export function crmPaths(companyId: string) {
  const root = `companies/${companyId}/crm/${companyId}_crm`;
  return {
    root,
    settings: `${root}/settings`,
    configDoc: `${root}/settings/config`,
    accounts: `${root}/accounts`,
    accountDoc: (id: string) => `${root}/accounts/${id}`,
    contacts: `${root}/contacts`,
    contactDoc: (id: string) => `${root}/contacts/${id}`,
    leads: `${root}/leads`,
    leadDoc: (id: string) => `${root}/leads/${id}`,
    pipelines: `${root}/pipelines`,
    pipelineDoc: (id: string) => `${root}/pipelines/${id}`,
    deals: `${root}/deals`,
    dealDoc: (id: string) => `${root}/deals/${id}`,
    products: `${root}/products`,
    productDoc: (id: string) => `${root}/products/${id}`,
    priceLists: `${root}/priceLists`,
    priceListDoc: (id: string) => `${root}/priceLists/${id}`,
    quotes: `${root}/quotes`,
    quoteDoc: (id: string) => `${root}/quotes/${id}`,
    orders: `${root}/orders`,
    orderDoc: (id: string) => `${root}/orders/${id}`,
    invoices: `${root}/invoices`,
    invoiceDoc: (id: string) => `${root}/invoices/${id}`,
    activities: `${root}/activities`,
    activityDoc: (id: string) => `${root}/activities/${id}`,
    targets: `${root}/targets`,
    targetDoc: (id: string) => `${root}/targets/${id}`,
    audit: `${root}/audit`,
    auditDoc: (id: string) => `${root}/audit/${id}`,
  };
}

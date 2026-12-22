import type { PlatformModuleKey } from '../config/brand';

export type BillingCycle = 'monthly' | 'yearly';

export interface PlanLimitsConfig {
  users: number;
  vendors: number;
  storageMb: number;
  records: number;
  monthlyAiScreenings: number;
  emailSends: number;
}

export interface SubscriptionPlanRecord {
  id: string;
  name: string;
  description: string;
  monthlyPriceInr: number;
  yearlyPriceInr: number;
  includedModules: PlatformModuleKey[];
  limits: PlanLimitsConfig;
  freeTrialDays: number;
  isActive: boolean;
  isPopular?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type AddOnLimitKey = keyof PlanLimitsConfig;

export interface PlanAddOnRecord {
  id: string;
  name: string;
  description: string;
  monthlyPriceInr: number;
  yearlyPriceInr: number;
  limitKey: AddOnLimitKey;
  limitIncrement: number;
  unlockModule?: PlatformModuleKey | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CouponCodeRecord {
  id: string;
  code: string; // Stored uppercase
  description: string;
  discountType: 'percent' | 'flat_inr';
  discountValue: number;
  minAmountInr: number;
  maxUses: number; // 0 = unlimited
  usedCount: number;
  validFrom: string; // YYYY-MM-DD
  validUntil: string; // YYYY-MM-DD
  applicableCycles: BillingCycle[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BillingSupplierSettings {
  id: 'billing_config';
  legalName: string;
  tradeName: string;
  address: string;
  city: string;
  state: string;
  gstNumber: string;
  panNumber: string;
  sacCode: string;
  gstRatePct: number;
  invoicePrefix: string;
  creditNotePrefix: string;
  nextInvoiceSeq: number;
  nextCreditNoteSeq: number;
  supportEmail: string;
  graceDays: number;
  updatedAt: string;
}

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'grace_period'
  | 'suspended'
  | 'cancelled'
  | 'expired';

export interface SubscriptionRecord {
  id: string;
  companyId: string;
  companyName: string;
  planId: string;
  planName: string;
  addOnIds: string[];
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  amountInr: number; // Taxable amount before GST
  gstAmountInr: number;
  totalAmountInr: number; // Grand total inc. GST
  couponCode?: string | null;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  gracePeriodStartedAt?: string | null;
  gracePeriodEndsAt?: string | null;
  graceRemindersSent: number[]; // e.g., [1, 3, 5, 7]
  cancelledAt?: string | null;
  razorpaySubscriptionId?: string | null;
  razorpayOrderId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PaymentStatus = 'created' | 'captured' | 'failed' | 'refunded' | 'partially_refunded';

export interface PaymentRecord {
  id: string;
  companyId: string;
  companyName: string;
  subscriptionId?: string | null;
  planId: string;
  planName: string;
  addOnIds: string[];
  billingCycle: BillingCycle;
  couponCode?: string | null;
  subtotalInr: number;
  discountInr: number;
  taxableAmountInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalAmountInr: number;
  refundedAmountInr: number;
  currency: 'INR';
  status: PaymentStatus;
  method?: string | null; // upi, card, netbanking, manual
  failureReason?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  invoiceId?: string | null;
  paidAt?: string | null;
  failedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GstBreakdown {
  isIntraState: boolean;
  gstRatePct: number;
  cgstRatePct: number;
  sgstRatePct: number;
  igstRatePct: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalGstInr: number;
}

export interface GstInvoiceRecord {
  id: string;
  invoiceNumber: string; // e.g. VK/2026-27/0001
  companyId: string;
  paymentId: string;
  supplierName: string;
  supplierAddress: string;
  supplierState: string;
  supplierGstNumber: string;
  sacCode: string;
  customerName: string;
  customerAddress: string;
  customerState: string;
  customerGstNumber?: string | null;
  planName: string;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEnd: string;
  lineItems: {
    description: string;
    quantity: number;
    unitPriceInr: number;
    amountInr: number;
  }[];
  subtotalInr: number;
  discountInr: number;
  couponCode?: string | null;
  taxableAmountInr: number;
  gst: GstBreakdown;
  totalAmountInr: number;
  status: 'paid' | 'refunded' | 'partially_refunded';
  issuedAt: string;
}

export interface CreditNoteRecord {
  id: string;
  creditNoteNumber: string; // e.g. VK-CN/2026-27/0001
  companyId: string;
  invoiceId: string;
  invoiceNumber: string;
  paymentId: string;
  supplierName: string;
  supplierState: string;
  supplierGstNumber: string;
  customerName: string;
  customerState: string;
  customerGstNumber?: string | null;
  reason: string;
  taxableRefundInr: number;
  gst: GstBreakdown;
  totalRefundInr: number;
  razorpayRefundId?: string | null;
  issuedAt: string;
}

export type SupportTicketStatus = 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type SupportTicketCategory =
  | 'billing'
  | 'account_access'
  | 'bug_report'
  | 'feature_request'
  | 'module_setup'
  | 'general';

export interface SupportAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  uploadedAt: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketNumber: string; // e.g. SUP-1001
  companyId: string;
  companyName: string;
  createdByUid: string;
  createdByName: string;
  createdByEmail: string;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  message: string; // ONLY what the company explicitly writes — never auto-attached business data
  status: SupportTicketStatus;
  attachments: SupportAttachmentMeta[];
  replyCount: number;
  lastReplyAt?: string | null;
  lastReplyByRole?: 'company_admin' | 'super_admin' | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketReplyRecord {
  id: string;
  ticketId: string;
  companyId: string;
  authorUid: string;
  authorName: string;
  authorRole: 'company_admin' | 'super_admin';
  message: string;
  attachments: SupportAttachmentMeta[];
  createdAt: string;
}

export interface HelpArticleRecord {
  id: string;
  title: string;
  category: string;
  summary: string;
  body: string;
  videoTitle?: string;
  videoUrl?: string;
  videoDuration?: string;
  moduleKey?: PlatformModuleKey | 'general';
  isPublished: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformRevenueMetrics {
  companiesByPlan: Record<string, number>;
  companiesByStatus: Record<string, number>;
  mrrInr: number;
  arrInr: number;
  newSubscriptions30d: number;
  churned30d: number;
  failedPaymentsCount: number;
  failedPaymentsAmountInr: number;
  gracePeriodCount: number;
  trialsEndingSoonCount: number;
  totalRevenueCapturedInr: number;
  totalRefundedInr: number;
}

export const SUPPORT_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const SUPPORT_MAX_ATTACHMENTS_PER_MSG = 3;
export const SUPPORT_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const BILLING_PATHS = {
  root: 'platform/billing',
  planDoc: (planId: string) => `platform/billing/plans/${planId}`,
  plansCol: 'platform/billing/plans',
  addOnDoc: (addOnId: string) => `platform/billing/addOns/${addOnId}`,
  addOnsCol: 'platform/billing/addOns',
  couponDoc: (couponId: string) => `platform/billing/coupons/${couponId}`,
  couponsCol: 'platform/billing/coupons',
  settingsDoc: 'platform/billing/settings/billing_config',
  subscriptionDoc: (subId: string) => `platform/billing/subscriptions/${subId}`,
  subscriptionsCol: 'platform/billing/subscriptions',
  paymentDoc: (payId: string) => `platform/billing/payments/${payId}`,
  paymentsCol: 'platform/billing/payments',
  invoiceDoc: (invId: string) => `platform/billing/invoices/${invId}`,
  invoicesCol: 'platform/billing/invoices',
  creditNoteDoc: (cnId: string) => `platform/billing/creditNotes/${cnId}`,
  creditNotesCol: 'platform/billing/creditNotes',
  ticketDoc: (ticketId: string) => `platform/billing/tickets/${ticketId}`,
  ticketsCol: 'platform/billing/tickets',
  ticketReplyDoc: (replyId: string) => `platform/billing/ticketReplies/${replyId}`,
  ticketRepliesCol: 'platform/billing/ticketReplies',
  helpArticleDoc: (articleId: string) => `platform/billing/helpArticles/${articleId}`,
  helpArticlesCol: 'platform/billing/helpArticles',
  supportStoragePath: (companyId: string, ticketId: string, fileName: string) =>
    `platform/supportTickets/${companyId}/${ticketId}/${fileName}`,
} as const;

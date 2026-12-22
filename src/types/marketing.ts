/**
 * Vakya Phase 6 — Digital Marketing and Lead Management CRM Types & Tenant Paths
 * All records live strictly under companies/{companyId}/marketing/{companyId}_marketing/...
 */

export type MarketingLeadStage =
  | 'New'
  | 'Contacted'
  | 'Engaged'
  | 'Marketing Qualified'
  | 'Sales Qualified'
  | 'Converted'
  | 'Lost';

export type MarketingCampaignChannel =
  | 'Search Ads'
  | 'Social Ads'
  | 'Organic Search'
  | 'Organic Social'
  | 'Email'
  | 'Webinar / Event'
  | 'Referral'
  | 'Content / Blog'
  | 'Direct / Website'
  | 'Other';

export type MarketingCampaignStatus = 'Draft' | 'Active' | 'Paused' | 'Completed';

export type MarketingSocialPlatform = 'LinkedIn' | 'Instagram' | 'Facebook' | 'X' | 'YouTube';
export type MarketingSocialStatus = 'Idea' | 'Draft' | 'Approved' | 'Scheduled' | 'Published';

export type MarketingAssignmentMode =
  | 'round_robin'
  | 'by_source'
  | 'by_location'
  | 'by_product'
  | 'by_campaign';

export type MarketingFormFieldType =
  | 'text'
  | 'email'
  | 'phone'
  | 'textarea'
  | 'select'
  | 'checkbox'
  | 'hidden';

export interface MarketingFormField {
  key: string;
  label: string;
  type: MarketingFormFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface MarketingSettingsRecord {
  id: string;
  companyId: string;
  lifecycleStages: MarketingLeadStage[];
  hotLeadScoreThreshold: number;
  firstResponseSlaMinutes: number;
  dailyEmailSendLimit: number;
  emailProviderStatus: 'not_configured' | 'configured';
  emailProviderName?: 'SES' | 'SendGrid' | 'Resend';
  whatsappEnabled: boolean; // Always false until Phase 7B provider & template approvals
  smsEnabled: boolean; // Always false until Phase 7B provider & template approvals
  rateLimitMaxPerHourPerIp: number;
  rateLimitMaxPerHourPerForm: number;
  workingHoursStart: string; // e.g. '09:30'
  workingHoursEnd: string; // e.g. '18:30'
  workingDays: number[]; // 1=Mon ... 6=Sat (IST)
  updatedAt: string;
  updatedByUid: string;
}

export interface MarketingFormRecord {
  id: string;
  companyId: string;
  name: string;
  description?: string;
  formKey: string; // Public per-form binding key (server validates hash/equality against companyId + formId)
  formKeyHash?: string; // SHA-256 hex stored for timingSafeEqual verification in Cloud Function
  active: boolean;
  fields: MarketingFormField[];
  dpdpConsentText: string;
  requireDpdpConsent: boolean;
  thankYouMessage: string;
  redirectUrl?: string;
  defaultSource: string;
  defaultCampaignId?: string;
  defaultProduct?: string;
  honeypotField: string;
  allowedOrigins?: string[];
  submissionsCount: number;
  spamBlockedCount: number;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingAttribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  referrer?: string;
  campaignId?: string;
  campaignName?: string;
  adSet?: string;
  adName?: string;
  keyword?: string;
  device?: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
  landingPage?: string;
}

export interface MarketingLeadActivity {
  id: string;
  type: 'note' | 'call' | 'email' | 'task' | 'stage_change' | 'score_change' | 'merge' | 'handoff' | 'form_submit' | 'unsubscribe';
  summary: string;
  detail?: string;
  actorUid: string;
  actorName: string;
  createdAt: string;
}

export interface MarketingLeadRecord {
  id: string;
  companyId: string;
  fullName: string;
  companyName?: string;
  designation?: string;
  email?: string;
  normalizedEmail?: string;
  phone?: string;
  normalizedPhone?: string;
  city?: string;
  state?: string;
  productInterest?: string;
  source: string;
  formId?: string;
  stage: MarketingLeadStage;
  score: number;
  isHotLead: boolean;
  tags: string[];
  attribution: MarketingAttribution;
  dpdpConsentGranted: boolean;
  dpdpConsentText?: string;
  dpdpConsentAt?: string;
  doNotContact: boolean;
  unsubscribedAt?: string;
  emailBounced?: boolean;
  emailOpenedCount?: number;
  emailClickedCount?: number;
  slaDueAt?: string;
  firstRespondedAt?: string;
  slaBreached?: boolean;
  pushedTo?: 'crm_lead' | 'crm_deal' | 'bd_lead';
  pushedRecordId?: string;
  pushedAt?: string;
  convertedAt?: string;
  lastActivityAt: string;
  activities: MarketingLeadActivity[];
  customFields?: Record<string, string | number | boolean>;
  ownerId: string;
  ownerName?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingScoringRuleRecord {
  id: string;
  companyId: string;
  name: string;
  category: 'profile_fit' | 'engagement' | 'inactivity';
  field: string; // e.g. 'designation', 'city', 'companyName', 'emailOpenedCount', 'emailClickedCount', 'daysInactive', 'source', 'productInterest', 'dpdpConsentGranted'
  operator: 'contains' | 'equals' | 'exists' | 'gte' | 'lte';
  value: string;
  points: number; // Positive for fit/engagement, negative for inactivity
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingAssignmentRuleRecord {
  id: string;
  companyId: string;
  name: string;
  mode: MarketingAssignmentMode;
  matchValue?: string; // e.g. 'Meta Ads', 'Bengaluru', 'HRMS', campaignId
  assigneeUids: string[];
  maxLeadsPerRepPerDay: number;
  respectWorkingHours: boolean;
  priority: number;
  roundRobinCursor: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingCampaignRecord {
  id: string;
  companyId: string;
  name: string;
  channel: MarketingCampaignChannel;
  objective: string;
  status: MarketingCampaignStatus;
  budgetInr: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  utmCampaign: string;
  attributedRevenueInr?: number;
  ownerId: string;
  ownerName?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingSpendRecord {
  id: string;
  companyId: string;
  campaignId: string;
  campaignName: string;
  date: string; // YYYY-MM-DD
  channel: MarketingCampaignChannel;
  amountInr: number;
  clicks?: number;
  impressions?: number;
  notes?: string;
  source: 'manual' | 'csv_import';
  ownerId: string;
  createdAt: string;
}

export interface MarketingEmailTemplateRecord {
  id: string;
  companyId: string;
  name: string;
  subject: string;
  bodyHtml: string; // Rendered safely as escaped plain text preview or sent via server-side adapter
  category: 'nurture' | 'welcome' | 'event' | 'follow_up' | 'offer';
  active: boolean;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingSequenceStep {
  id: string;
  order: number;
  templateId: string;
  templateName: string;
  delayDays: number;
  condition: 'always' | 'if_not_replied' | 'if_score_gte_40' | 'if_not_opened';
}

export interface MarketingSequenceSegment {
  sources: string[];
  stages: MarketingLeadStage[];
  minScore?: number;
  tags: string[];
  locations: string[];
}

export interface MarketingSequenceRecord {
  id: string;
  companyId: string;
  name: string;
  status: 'Draft' | 'Scheduled' | 'Active' | 'Paused' | 'Completed';
  scheduledStartAt?: string;
  segment: MarketingSequenceSegment;
  steps: MarketingSequenceStep[];
  sentCount: number;
  openedCount: number;
  clickedCount: number;
  bouncedCount: number;
  unsubscribedCount: number;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingSuppressionRecord {
  id: string; // normalizedEmail or key
  companyId: string;
  email: string;
  reason: 'unsubscribed' | 'hard_bounce' | 'manual_dnc' | 'dpdp_withdrawal';
  leadId?: string;
  createdAt: string;
}

export interface MarketingChannelTemplateRecord {
  id: string;
  companyId: string;
  channel: 'whatsapp' | 'sms';
  name: string;
  dltOrMetaTemplateId?: string;
  body: string;
  approvalStatus: 'Draft' | 'Pending Provider Setup';
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingChannelLogRecord {
  id: string;
  companyId: string;
  channel: 'email' | 'whatsapp' | 'sms';
  templateName: string;
  recipientContact: string;
  leadId?: string;
  status: 'queued' | 'sent' | 'skipped_suppressed' | 'bounced' | 'blocked_provider_unconfigured';
  reason?: string;
  createdAt: string;
}

export interface MarketingSocialPostRecord {
  id: string;
  companyId: string;
  title: string;
  platform: MarketingSocialPlatform;
  status: MarketingSocialStatus;
  scheduledDate: string; // YYYY-MM-DD
  caption: string;
  assetUrl?: string;
  campaignId?: string;
  approvedByUid?: string;
  approvedByName?: string;
  publishedAt?: string;
  ownerId: string;
  ownerName?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingAuditRecord {
  id: string;
  companyId: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt: string;
}

export interface MarketingPaths {
  root: string;
  settingsDoc: string;
  forms: string;
  formDoc: (id: string) => string;
  leads: string;
  leadDoc: (id: string) => string;
  scoringRules: string;
  scoringRuleDoc: (id: string) => string;
  assignmentRules: string;
  assignmentRuleDoc: (id: string) => string;
  campaigns: string;
  campaignDoc: (id: string) => string;
  spend: string;
  spendDoc: (id: string) => string;
  emailTemplates: string;
  emailTemplateDoc: (id: string) => string;
  sequences: string;
  sequenceDoc: (id: string) => string;
  suppressionList: string;
  suppressionDoc: (id: string) => string;
  channelTemplates: string;
  channelTemplateDoc: (id: string) => string;
  channelLogs: string;
  channelLogDoc: (id: string) => string;
  socialPosts: string;
  socialPostDoc: (id: string) => string;
  audit: string;
  auditDoc: (id: string) => string;
  rateLimits: string;
  rateLimitDoc: (id: string) => string;
}

export function marketingPaths(companyId: string): MarketingPaths {
  const root = `companies/${companyId}/marketing/${companyId}_marketing`;
  return {
    root,
    settingsDoc: `${root}/settings/default`,
    forms: `${root}/forms`,
    formDoc: (id) => `${root}/forms/${id}`,
    leads: `${root}/leads`,
    leadDoc: (id) => `${root}/leads/${id}`,
    scoringRules: `${root}/scoringRules`,
    scoringRuleDoc: (id) => `${root}/scoringRules/${id}`,
    assignmentRules: `${root}/assignmentRules`,
    assignmentRuleDoc: (id) => `${root}/assignmentRules/${id}`,
    campaigns: `${root}/campaigns`,
    campaignDoc: (id) => `${root}/campaigns/${id}`,
    spend: `${root}/spend`,
    spendDoc: (id) => `${root}/spend/${id}`,
    emailTemplates: `${root}/emailTemplates`,
    emailTemplateDoc: (id) => `${root}/emailTemplates/${id}`,
    sequences: `${root}/sequences`,
    sequenceDoc: (id) => `${root}/sequences/${id}`,
    suppressionList: `${root}/suppressionList`,
    suppressionDoc: (id) => `${root}/suppressionList/${id}`,
    channelTemplates: `${root}/channelTemplates`,
    channelTemplateDoc: (id) => `${root}/channelTemplates/${id}`,
    channelLogs: `${root}/channelLogs`,
    channelLogDoc: (id) => `${root}/channelLogs/${id}`,
    socialPosts: `${root}/socialPosts`,
    socialPostDoc: (id) => `${root}/socialPosts/${id}`,
    audit: `${root}/audit`,
    auditDoc: (id) => `${root}/audit/${id}`,
    rateLimits: `${root}/rateLimits`,
    rateLimitDoc: (id) => `${root}/rateLimits/${id}`,
  };
}

export const MARKETING_LEAD_STAGES: readonly MarketingLeadStage[] = [
  'New',
  'Contacted',
  'Engaged',
  'Marketing Qualified',
  'Sales Qualified',
  'Converted',
  'Lost',
];

export const MARKETING_CHANNELS: readonly MarketingCampaignChannel[] = [
  'Search Ads',
  'Social Ads',
  'Organic Search',
  'Organic Social',
  'Email',
  'Webinar / Event',
  'Referral',
  'Content / Blog',
  'Direct / Website',
  'Other',
];

export const MARKETING_SOCIAL_PLATFORMS: readonly MarketingSocialPlatform[] = [
  'LinkedIn',
  'Instagram',
  'Facebook',
  'X',
  'YouTube',
];

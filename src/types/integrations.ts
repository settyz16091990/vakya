export const API_KEY_SCOPES = [
  'candidates:read',
  'candidates:write',
  'jobs:read',
  'jobs:write',
  'submissions:read',
  'leads:read',
  'leads:write',
  'deals:read',
  'deals:write',
  'employees:read',
  'webhooks:read',
  'webhooks:write',
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface ApiKeyScopeMeta {
  key: ApiKeyScope;
  label: string;
  module: string;
}

export const API_KEY_SCOPE_META: readonly ApiKeyScopeMeta[] = [
  { key: 'candidates:read', label: 'Read candidates', module: 'ATS' },
  { key: 'candidates:write', label: 'Create / update candidates', module: 'ATS' },
  { key: 'jobs:read', label: 'Read job requirements', module: 'ATS' },
  { key: 'jobs:write', label: 'Create job requirements', module: 'ATS' },
  { key: 'submissions:read', label: 'Read submissions', module: 'ATS' },
  { key: 'leads:read', label: 'Read leads (BD / CRM / Marketing)', module: 'Leads' },
  { key: 'leads:write', label: 'Create leads (BD / CRM / Marketing)', module: 'Leads' },
  { key: 'deals:read', label: 'Read CRM deals', module: 'CRM' },
  { key: 'deals:write', label: 'Create / update CRM deals', module: 'CRM' },
  { key: 'employees:read', label: 'Read employee directory (non-sensitive)', module: 'HRMS' },
  { key: 'webhooks:read', label: 'List webhook subscriptions', module: 'Platform' },
  { key: 'webhooks:write', label: 'Manage webhook subscriptions (Zapier/Make)', module: 'Platform' },
] as const;

export type ApiKeyStatus = 'active' | 'revoked' | 'rotated';

export interface ApiKeyRecord {
  id: string;
  companyId: string;
  name: string;
  keyPrefix: string; // e.g., vk_live_ab12cd34
  keyHash: string; // SHA-256 hex digest only — never plaintext!
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
  ipAllowList: string[]; // Empty = allow any IP; supports exact IP or IPv4 CIDR
  status: ApiKeyStatus;
  lastUsedAt?: string | null;
  lastUsedIp?: string | null;
  expiresAt?: string | null;
  rotatedFromKeyId?: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt?: string | null;
}

export interface ApiUsageLogRecord {
  id: string;
  companyId: string;
  keyId: string;
  keyPrefix: string;
  method: string;
  path: string;
  statusCode: number;
  clientIp: string;
  latencyMs: number;
  errorReason?: string | null;
  createdAt: string;
}

export const WEBHOOK_EVENTS = [
  'candidate.created',
  'submission.stage_changed',
  'interview.scheduled',
  'placement.joined',
  'lead.created',
  'deal.won',
  'employee.joined',
  'invoice.paid',
  'ticket.created',
  'webhook.test',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookSubscriptionRecord {
  id: string;
  companyId: string;
  name: string;
  url: string;
  events: WebhookEventType[];
  secretPrefix: string; // Display prefix only; full secret encrypted in vault
  isActive: boolean;
  failureCount: number;
  lastDeliveryAt?: string | null;
  lastDeliveryStatus?: number | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type WebhookDeliveryStatus = 'delivered' | 'pending_retry' | 'failed';

export interface WebhookDeliveryLogRecord {
  id: string;
  companyId: string;
  webhookId: string;
  webhookName: string;
  event: WebhookEventType;
  targetUrl: string;
  attempt: number;
  maxAttempts: number;
  status: WebhookDeliveryStatus;
  httpStatus?: number | null;
  responseSnippet?: string | null;
  errorMessage?: string | null;
  nextRetryAt?: string | null;
  createdAt: string;
}

export type IntegrationProviderId =
  | 'google_calendar'
  | 'microsoft_calendar'
  | 'gmail'
  | 'outlook'
  | 'whatsapp_business'
  | 'sms_provider'
  | 'google_sheets'
  | 'zapier_make';

export interface IntegrationProviderMeta {
  id: IntegrationProviderId;
  name: string;
  category: 'Calendar' | 'Email' | 'Messaging' | 'Exports' | 'Automation';
  authMode: 'oauth' | 'api_key' | 'webhook_api';
  description: string;
  requiredSecretsNote: string;
}

export const INTEGRATION_CATALOG: readonly IntegrationProviderMeta[] = [
  {
    id: 'google_calendar',
    name: 'Google Calendar',
    category: 'Calendar',
    authMode: 'oauth',
    description: 'Sync interviews, meetings, and leave events to Google Calendar.',
    requiredSecretsNote: 'Requires Google OAuth app credentials configured on the server.',
  },
  {
    id: 'microsoft_calendar',
    name: 'Microsoft Outlook Calendar',
    category: 'Calendar',
    authMode: 'oauth',
    description: 'Sync interviews, meetings, and leave events to Microsoft 365 calendars.',
    requiredSecretsNote: 'Requires Microsoft OAuth app credentials configured on the server.',
  },
  {
    id: 'gmail',
    name: 'Gmail Mailbox',
    category: 'Email',
    authMode: 'oauth',
    description: 'Send and log candidate, client, and lead emails directly from your Gmail mailbox.',
    requiredSecretsNote: 'Requires Google OAuth app credentials configured on the server.',
  },
  {
    id: 'outlook',
    name: 'Outlook Mailbox',
    category: 'Email',
    authMode: 'oauth',
    description: 'Send and log emails directly from your Microsoft 365 Outlook mailbox.',
    requiredSecretsNote: 'Requires Microsoft OAuth app credentials configured on the server.',
  },
  {
    id: 'whatsapp_business',
    name: 'WhatsApp Business',
    category: 'Messaging',
    authMode: 'api_key',
    description: 'Send approved WhatsApp template messages via Meta Cloud API or BSP.',
    requiredSecretsNote: 'Stores provider API token encrypted in the server-side vault.',
  },
  {
    id: 'sms_provider',
    name: 'SMS Gateway (India DLT)',
    category: 'Messaging',
    authMode: 'api_key',
    description: 'Send DLT-registered SMS alerts via MSG91, Twilio, or HTTP gateway adapter.',
    requiredSecretsNote: 'Stores gateway auth key encrypted in the server-side vault.',
  },
  {
    id: 'google_sheets',
    name: 'Google Sheets & Excel Exports',
    category: 'Exports',
    authMode: 'oauth',
    description: 'Schedule daily, weekly, or monthly automated exports to Sheets or Excel.',
    requiredSecretsNote: 'Uses encrypted server credentials or downloadable scheduled Excel snapshots.',
  },
  {
    id: 'zapier_make',
    name: 'Zapier & Make',
    category: 'Automation',
    authMode: 'webhook_api',
    description: 'Connect Vakya to 5,000+ apps using scoped REST API keys and signed webhooks.',
    requiredSecretsNote: 'No extra OAuth app needed — create a scoped API key and webhook.',
  },
] as const;

export interface IntegrationConnectionRecord {
  id: IntegrationProviderId;
  companyId: string;
  providerId: IntegrationProviderId;
  status: 'connected' | 'disconnected' | 'error';
  accountLabel?: string | null; // e.g., hr@company.in or sender ID (NO tokens!)
  senderId?: string | null;
  templateNamespace?: string | null;
  scopesGranted?: string[];
  connectedByUid?: string | null;
  connectedAt?: string | null;
  disconnectedAt?: string | null;
  hasEncryptedSecret: boolean;
  updatedAt: string;
}

export interface ScheduledExportRecord {
  id: string;
  companyId: string;
  name: string;
  dataset: 'candidates' | 'submissions' | 'leads' | 'deals' | 'employees';
  format: 'google_sheets' | 'excel';
  frequency: 'daily' | 'weekly' | 'monthly';
  targetDestination: string; // Email or Google Sheet ID
  isActive: boolean;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobBoardAdapterConfig {
  id: string;
  companyId: string;
  boardKey: string; // e.g. 'naukri', 'linkedin', 'foundit', 'custom_feed'
  displayName: string;
  supportsPosting: boolean;
  supportsResumeImport: boolean;
  status: 'ready_to_connect' | 'configured' | 'disabled';
  endpointTemplate?: string;
  updatedAt: string;
}

export const INTEGRATION_PATHS = {
  root: (companyId: string) => `companies/${companyId}/integrations/config`,
  apiKeyDoc: (companyId: string, keyId: string) => `companies/${companyId}/integrations/config/apiKeys/${keyId}`,
  apiKeysCol: (companyId: string) => `companies/${companyId}/integrations/config/apiKeys`,
  apiUsageCol: (companyId: string) => `companies/${companyId}/integrations/config/apiUsageLogs`,
  webhookDoc: (companyId: string, webhookId: string) => `companies/${companyId}/integrations/config/webhooks/${webhookId}`,
  webhooksCol: (companyId: string) => `companies/${companyId}/integrations/config/webhooks`,
  webhookDeliveriesCol: (companyId: string) => `companies/${companyId}/integrations/config/webhookDeliveries`,
  connectionDoc: (companyId: string, providerId: string) => `companies/${companyId}/integrations/config/connections/${providerId}`,
  connectionsCol: (companyId: string) => `companies/${companyId}/integrations/config/connections`,
  secretDoc: (companyId: string, secretId: string) => `companies/${companyId}/integrations/config/secrets/${secretId}`,
  scheduledExportsCol: (companyId: string) => `companies/${companyId}/integrations/config/scheduledExports`,
  scheduledExportDoc: (companyId: string, expId: string) => `companies/${companyId}/integrations/config/scheduledExports/${expId}`,
  jobBoardAdaptersCol: (companyId: string) => `companies/${companyId}/integrations/config/jobBoardAdapters`,
  jobBoardAdapterDoc: (companyId: string, id: string) => `companies/${companyId}/integrations/config/jobBoardAdapters/${id}`,
  apiKeyIndexDoc: (keyHash: string) => `platform/apiKeyIndex/keys/${keyHash}`,
} as const;

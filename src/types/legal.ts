export type LegalDocumentId =
  | 'terms_of_service'
  | 'privacy_policy'
  | 'dpa'
  | 'vendor_terms'
  | 'refund_cancellation'
  | 'cookie_notice'
  | 'consent_policy'
  | 'dsr_procedure'
  | 'retention_policy'
  | 'breach_response'
  | 'audit_export_guide';

export interface LegalDocumentRecord {
  id: LegalDocumentId;
  title: string;
  category: 'Legal' | 'Privacy & DPDP' | 'Security & Operations';
  version: string;
  requiresLawyerReview: boolean;
  summary: string;
  content: string;
  updatedAt: string;
  updatedBy?: string;
}

export type DsrRequestType = 'access' | 'correction' | 'deletion' | 'export';
export type DsrStatus = 'open' | 'in_review' | 'completed' | 'rejected';

export interface DataSubjectRequestRecord {
  id: string;
  companyId: string;
  requestType: DsrRequestType;
  dataPrincipalName: string;
  dataPrincipalEmail: string;
  roleType: 'candidate' | 'employee' | 'lead' | 'contact' | 'vendor' | 'other';
  details: string;
  status: DsrStatus;
  dueDateIso: string; // DPDP SLA tracking (e.g. 30 days)
  resolutionNotes?: string;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentRecord {
  id: string;
  companyId: string;
  subjectEmail: string;
  subjectName: string;
  purpose: string;
  source: 'registration' | 'web_form' | 'candidate_upload' | 'vendor_vms' | 'employee_onboarding' | 'cookie_banner';
  consentVersion: string;
  granted: boolean;
  capturedAt: string;
  withdrawnAt?: string | null;
}

export interface RetentionRuleRecord {
  id: string;
  companyId: string;
  dataCategory: string;
  retentionDays: number;
  actionOnExpiry: 'archive' | 'anonymize' | 'delete_after_review';
  legalBasis: string;
  updatedAt: string;
}

export interface SystemStatusService {
  id: string;
  name: string;
  region: string;
  status: 'operational' | 'degraded' | 'maintenance' | 'outage';
  note: string;
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export interface LaunchChecklistItem {
  id: string;
  section: 'Security' | 'Reliability' | 'Compliance & Legal' | 'Product Polish';
  label: string;
  owner: string;
  status: 'done' | 'action_required';
}

export const COMPLIANCE_PATHS = {
  platformLegalDoc: (docId: string) => `platform/legal/docs/${docId}`,
  platformLegalCol: 'platform/legal/docs',
  companyLegalOverridesCol: (companyId: string) => `companies/${companyId}/compliance/config/legalOverrides`,
  companyLegalOverrideDoc: (companyId: string, docId: string) => `companies/${companyId}/compliance/config/legalOverrides/${docId}`,
  companyDsrCol: (companyId: string) => `companies/${companyId}/compliance/config/dsrRequests`,
  companyDsrDoc: (companyId: string, id: string) => `companies/${companyId}/compliance/config/dsrRequests/${id}`,
  companyConsentCol: (companyId: string) => `companies/${companyId}/compliance/config/consentRecords`,
  companyConsentDoc: (companyId: string, id: string) => `companies/${companyId}/compliance/config/consentRecords/${id}`,
  companyRetentionCol: (companyId: string) => `companies/${companyId}/compliance/config/retentionRules`,
  companyRetentionDoc: (companyId: string, id: string) => `companies/${companyId}/compliance/config/retentionRules/${id}`,
  companyAuditExportsCol: (companyId: string) => `companies/${companyId}/compliance/config/auditExports`,
  companyAuditExportDoc: (companyId: string, id: string) => `companies/${companyId}/compliance/config/auditExports/${id}`,
} as const;

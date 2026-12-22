import { BRAND } from '../config/brand';
import type {
  LaunchChecklistItem,
  LegalDocumentRecord,
  ReleaseNoteEntry,
  RetentionRuleRecord,
  SystemStatusService,
} from '../types/legal';

const DRAFT_DATE = '2026-12-22';

export const DEFAULT_LEGAL_DOCUMENTS: LegalDocumentRecord[] = [
  {
    id: 'terms_of_service',
    title: 'Terms of Service',
    category: 'Legal',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Subscription terms, acceptable use, account isolation, plan limits, and governing law (India).',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Agreement & Operator
These Terms govern use of ${BRAND.PRODUCT_NAME} (${BRAND.DEVELOPER_BYLINE}, ${BRAND.DEVELOPER_LEGAL_NAME}). By registering a company account or signing in, your organization agrees to these Terms.

2. Multi-Tenant Workspace Isolation
Each approved company receives a dedicated, logically isolated workspace. Company Administrators manage users, designations, visibility scopes, vendors, and API keys for their own organization only.

3. Subscriptions, Limits & Renewal
Access to modules (ATS, HRMS, Business Development, CRM, Digital Marketing, API & Integrations) is governed by the active subscription plan. Expired plans transition to read-only mode after applicable grace periods.

4. Acceptable Use
Users must not attempt cross-tenant access, probe private endpoints, bypass rate limits, upload executable malware, or send unsolicited messages violating India DLT, TRAI, or DPDP rules.

5. Intellectual Property & Customer Data
Customer companies retain 100% ownership of their records and uploaded original files. ${BRAND.DEVELOPER_LEGAL_NAME} retains rights to the ${BRAND.PRODUCT_NAME} software platform.

6. Limitation of Liability & Governing Law
[To be finalized by Indian corporate legal counsel: liability cap, indemnity, arbitration venue, and governing courts in India.]`,
  },
  {
    id: 'privacy_policy',
    title: 'Privacy Policy (India DPDP)',
    category: 'Privacy & DPDP',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Explains personal data collected, purposes, DPDP rights, sub-processors, AI screening disclosure, and grievance contact.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Who We Are
${BRAND.PRODUCT_NAME} (${BRAND.DEVELOPER_BYLINE}) processes personal data to provide cloud business software for organizations in India and globally.

2. Data We Collect
- Account details: name, verified work email, role, company affiliation, and sign-in security timestamps.
- Workspace data uploaded by your company: candidate profiles, resumes, employee records, client/lead records, invoices, and files.
- Security & operational logs: audit trails, API usage logs, and consent timestamps.

3. Strict Company Isolation
Each company's records and files are stored strictly under its own isolated company path. Platform administrators cannot browse or open customer business records or uploaded resumes.

4. AI-Assisted Resume Screening Disclosure
When a Company Admin enables AI screening, personal identifiers (name, email, phone, address, DOB, gender, marital status, PAN, Aadhaar) are stripped beforehand. Final hiring decisions are always made by a human recruiter.

5. Your Rights Under India's DPDP Act
Data principals may request access, correction, erasure, or grievance redressal through their organization's Company Admin or via ${BRAND.SUPPORT_EMAIL}.

6. Grievance Officer
[Insert Grievance Officer Name, Designation, Address, Phone, and Email before launch.]`,
  },
  {
    id: 'dpa',
    title: 'Data Processing Agreement (DPA)',
    category: 'Privacy & DPDP',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Defines Customer as Data Fiduciary and Jashwantech as Data Processor, security controls, sub-processors, and breach notice.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Roles
The subscribing customer acts as the Data Fiduciary; ${BRAND.DEVELOPER_LEGAL_NAME} acts as the Data Processor handling personal data solely on documented instructions of the customer.

2. Technical & Organizational Safeguards
- Per-tenant logical isolation in database and file storage rules.
- Encryption in transit (TLS 1.2+) and at rest (managed cloud encryption + AES-256-GCM vault for external integration credentials).
- Role-based and visibility-scope access controls (Own, Team, Department, All Company).
- Immutable audit trail for administrative and security-sensitive events.

3. Sub-Processors
[Maintain current approved list: Cloud hosting & database infrastructure, transactional email provider, payment gateway (Razorpay), and optional AI screening provider when enabled by the customer.]

4. Breach Notification
${BRAND.DEVELOPER_LEGAL_NAME} notifies affected Company Admins without undue delay upon confirming a personal data breach, targeting initial notice within 72 hours.

5. Deletion & Return on Termination
Upon termination, customers have 30 days to export data before permanent recursive erasure of records and files.`,
  },
  {
    id: 'vendor_terms',
    title: 'Vendor Terms Template (VMS)',
    category: 'Legal',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Editable onboarding agreement external staffing vendors accept during VMS registration.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Scope of Engagement
By registering through a company's private VMS link, the Vendor agrees to submit candidates strictly for requirements shared with the Vendor by that hiring company.

2. Confidentiality & Single-Company Isolation
Vendor users must treat all job descriptions, client codes, compensation bands, and candidate details as strictly confidential. Access applies only to the inviting company's workspace.

3. Candidate Consent & Accuracy
The Vendor warrants that every submitted candidate has consented to their resume and personal details being shared for recruitment evaluation under India's DPDP Act.

4. Ownership & Non-Duplication
Duplicate submissions (matched by resume hash, email, or phone) are blocked automatically. The Vendor agrees not to share client identities externally without permission.

5. Suspension & Removal
The inviting Company Admin may suspend or remove vendor access immediately at any time while retaining submission history for audit compliance.`,
  },
  {
    id: 'refund_cancellation',
    title: 'Refund & Cancellation Policy',
    category: 'Legal',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Covers subscription cancellation, monthly/yearly cycles, grace periods, GST credit notes, and refund timelines.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Cancellation
Company Admins may cancel upcoming renewals before the next billing date from the Billing screen. Workspace access remains active through the end of the paid period.

2. Failed Payments & Grace Period
Failed renewals receive a 7-day grace period with reminders before transitioning to suspended status. Service restores automatically upon successful payment.

3. Refunds & GST Credit Notes
[Confirm commercial refund policy with finance & legal: e.g., duplicate charges refunded within 7–10 business days via original payment mode; prorated upgrades/downgrades; GST credit notes issued against original invoice numbers where applicable.]

4. Billing Contact
For billing or refund questions, contact ${BRAND.SUPPORT_EMAIL} with your GST invoice number.`,
  },
  {
    id: 'cookie_notice',
    title: 'Cookie & Local Storage Notice',
    category: 'Privacy & DPDP',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Explains essential session storage, theme preferences, PWA caching, and user controls.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Strictly Necessary Storage
${BRAND.PRODUCT_NAME} uses essential browser storage solely for secure sign-in sessions, theme preference, cookie-notice dismissal, and offline PWA asset caching.

2. No Cross-Site Advertising Trackers
We do not place third-party advertising cookies or sell browsing activity.

3. Logout Cache Hygiene
When signing out, cached workspace data is cleared from the browser so no organization data remains visible on shared devices.

4. Managing Preferences
You can update your cookie preference using the banner or your browser's privacy settings.`,
  },
  {
    id: 'consent_policy',
    title: 'Consent Records Policy',
    category: 'Privacy & DPDP',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'How affirmative DPDP consents are captured, timestamped, versioned, and withdrawn.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Affirmative Collection
Every registration form, vendor VMS onboarding form, and public marketing lead form records explicit affirmative consent (never pre-checked) together with the notice version and UTC/IST timestamp.

2. Proof & Auditability
Consent records are logged per company so administrators can verify purpose limitation and withdrawal timestamps.

3. Withdrawal
When a data principal withdraws consent (for example via email unsubscribe or a DSR request), suppression flags immediately prevent further marketing communications.`,
  },
  {
    id: 'dsr_procedure',
    title: 'Data Subject Request (DSR) Procedure',
    category: 'Privacy & DPDP',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Step-by-step handling for Access, Correction, Deletion, and Export requests with 30-day SLA tracking.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Supported Request Types
- Access: Summary of personal records held for the requester.
- Correction: Update inaccurate contact, profile, or resume metadata.
- Deletion (Erasure): Remove personal records where no statutory retention rule requires keeping them.
- Export: Provide a structured machine-readable copy (CSV/JSON).

2. Verification & SLA
Verify the requester's identity before disclosing or deleting data. Target completion within 30 calendar days (adjust as required under finalized DPDP Rules).

3. Recording
Log every request inside Workspace → Legal & Compliance → Data Subject Requests with status and resolution notes.`,
  },
  {
    id: 'retention_policy',
    title: 'Data Retention & Purge Schedule',
    category: 'Security & Operations',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Default retention periods for companies, resumes, logs, invoices, and payroll records in India.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

Recommended starting schedule (validate with your CA and legal counsel):
- Soft-deleted company workspaces: 30 days grace before permanent recursive erasure.
- Candidate resumes & submissions: 730 days (2 years) from last activity, unless longer consent is recorded.
- Marketing leads & form submissions: 365 days without engagement.
- Security & audit logs: 730 days minimum (immutable).
- GST invoices, payment records & payroll records: 2,920 days (8 years) per Indian tax & statutory accounting laws.
- API usage & webhook delivery logs: 90 days rolling retention.`,
  },
  {
    id: 'breach_response',
    title: 'Security Breach-Response Procedure',
    category: 'Security & Operations',
    version: '1.0-draft',
    requiresLawyerReview: true,
    summary: 'Incident triage, containment, key rotation, notification timeline (CERT-In / DPDP), and post-mortem steps.',
    updatedAt: DRAFT_DATE,
    content: `DRAFT FOR LEGAL COUNSEL REVIEW — NOT FINAL LEGAL ADVICE

1. Phase 1 — Detection & Triage (0–2 Hours)
Confirm scope, affected company IDs (if any), and data categories involved. Open a high-priority incident log and assemble Engineering + Security + Legal leads.

2. Phase 2 — Containment (2–6 Hours)
Revoke compromised API keys, sessions, or integration tokens immediately. Suspend affected accounts and rotate secrets in the server secret manager.

3. Phase 3 — Regulatory & Customer Notification
- CERT-In (India): Assess whether mandatory 6-hour incident reporting applies.
- Data Protection Board / DPDP Act & Affected Companies: Notify without undue delay (target within 72 hours for confirmed personal data breaches).

4. Phase 4 — Recovery & Post-Mortem
Restore clean state from verified backups if needed, patch root cause, add regression isolation tests, and archive a blameless post-mortem.`,
  },
  {
    id: 'audit_export_guide',
    title: 'Audit-Log Export Guide',
    category: 'Security & Operations',
    version: '1.0-draft',
    requiresLawyerReview: false,
    summary: 'Instructions for exporting tamper-evident CSV/JSON audit logs safely without spreadsheet formula issues.',
    updatedAt: DRAFT_DATE,
    content: `1. Who Can Export
Only an active Company Admin can export their own company's audit logs. The Super Admin can export only platform-level company lifecycle events.

2. Export Formats
Downloads are available in CSV (with automatic formula neutralization for Excel safety) and JSON for SIEM or compliance archive import.

3. Storage & Handling
Treat exported logs as confidential internal records and keep them inside encrypted, access-controlled storage.`,
  },
];

export const DEFAULT_RETENTION_RULES: Omit<RetentionRuleRecord, 'companyId' | 'updatedAt'>[] = [
  { id: 'soft_deleted_company', dataCategory: 'Soft-deleted companies', retentionDays: 30, actionOnExpiry: 'delete_after_review', legalBasis: 'Service termination policy' },
  { id: 'resumes_inactive', dataCategory: 'Inactive candidate resumes', retentionDays: 730, actionOnExpiry: 'anonymize', legalBasis: 'DPDP purpose limitation' },
  { id: 'marketing_leads', dataCategory: 'Unengaged marketing leads', retentionDays: 365, actionOnExpiry: 'anonymize', legalBasis: 'Consent expiry' },
  { id: 'audit_logs', dataCategory: 'Security & audit logs', retentionDays: 730, actionOnExpiry: 'archive', legalBasis: 'Security & compliance audit' },
  { id: 'gst_invoices_payroll', dataCategory: 'GST invoices & payroll records', retentionDays: 2920, actionOnExpiry: 'archive', legalBasis: 'Indian tax & statutory law (8 yrs)' },
  { id: 'api_webhook_logs', dataCategory: 'API & webhook delivery logs', retentionDays: 90, actionOnExpiry: 'delete_after_review', legalBasis: 'Operational debugging' },
];

export const DEFAULT_SYSTEM_STATUS: SystemStatusService[] = [
  { id: 'web_app', name: 'Web Application & PWA', region: 'Global Edge', status: 'operational', note: 'Serving latest production build' },
  { id: 'auth', name: 'Authentication & Verification', region: 'Asia South (Mumbai)', status: 'operational', note: 'Email/password sign-in & session checks active' },
  { id: 'database', name: 'Tenant Databases & Rules', region: 'Asia South (Mumbai)', status: 'operational', note: 'Strict company isolation enforced' },
  { id: 'storage', name: 'Document & Resume Storage', region: 'Asia South (Mumbai)', status: 'operational', note: 'Immutable original uploads enabled' },
  { id: 'billing', name: 'Billing & GST Invoicing', region: 'India (INR)', status: 'operational', note: 'Ready for live payment gateway activation' },
  { id: 'api_webhooks', name: 'Public API v1 & Webhooks', region: 'Asia South (Mumbai)', status: 'operational', note: 'Scoped keys & signed retries active on Cloud Functions' },
];

export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    version: 'v1.7C — Launch Hardening',
    date: '22-Dec-2026',
    title: 'Security, Reliability, Legal & Compliance Suite',
    highlights: [
      'Enabled App Check enforcement across every callable Cloud Function and added login rate limiting + registration bot protection.',
      'Added editable legal & India DPDP compliance center (11 templates, DSR tracker, consent log, retention rules, breach response, and audit-log CSV/JSON export).',
      'Added Cookie Notice banner, PWA install banner, system status board, onboarding checklist, module sample guides, and launch readiness checklist.',
      'Added composite query indexes, Hosting security headers (CSP/HSTS), backup & environment guides, and collection-wide isolation tests.',
    ],
  },
  {
    version: 'v1.7B — Public API & Integrations',
    date: '22-Dec-2026',
    title: 'Versioned REST API, Signed Webhooks & Encrypted Vault',
    highlights: [
      'Scoped API keys (hashed, shown once) with IP allow-lists, per-minute rate limits, rotation, revocation, and usage logs.',
      'HTTPS-only signed webhooks with exponential retry backoff and Zapier/Make documentation.',
      'Encrypted server vault for Calendar, Email, WhatsApp Business, India DLT SMS, scheduled exports, and job board adapters.',
    ],
  },
  {
    version: 'v1.7A — Billing & Support',
    date: '22-Dec-2026',
    title: 'Subscriptions, GST Tax Invoices & Help Centre',
    highlights: [
      'Plan catalog, INR checkout, verified payment webhooks, 7-day grace period handling, credit notes, and GST PDF invoices.',
      'Company Support Desk, Super Admin Support Inbox, revenue metrics (without accessing company data), and searchable Help Centre.',
    ],
  },
  {
    version: 'v1.0–v1.6 — Business Suite Modules',
    date: '2026',
    title: 'Core Foundation, ATS, HRMS, BD, CRM & Digital Marketing',
    highlights: [
      'Strict multi-tenant isolation, Industry Packs, Vendor VMS, AI-assisted resume screening, Payroll Foundations, BD calling, Sales CRM, and Digital Marketing lead capture.',
    ],
  },
];

export const MODULE_SAMPLE_GUIDES = [
  { module: 'ATS & Recruiting', summary: 'Create a client and requirement, upload resumes, run optional AI screening, invite vendors through VMS links, and track placements.' },
  { module: 'HRMS & Payroll', summary: 'Set up departments, employee IDs, shifts, leave policies, expense approvals, OKRs, and review editable payroll tables with your CA.' },
  { module: 'Business Development', summary: 'Download the Excel lead template, bulk import prospects, assign to executives, log mobile calls, and track follow-ups and targets.' },
  { module: 'Sales & Marketing CRM', summary: 'Convert qualified leads into Accounts, Contacts, and Deals, generate GST-compliant quotes and invoices, and track receivables ageing.' },
  { module: 'Digital Marketing', summary: 'Publish DPDP-compliant lead capture forms, configure scoring rules and auto-assignment, manage suppression lists, and measure campaign ROI.' },
  { module: 'API & Integrations', summary: 'Create least-privilege API keys, subscribe Zapier/Make or custom webhooks, and export audit logs safely for compliance.' },
];

export const ONBOARDING_CHECKLIST_STEPS = [
  { id: 'brand', label: 'Confirm company name, logo, GSTIN, and registered address' },
  { id: 'roles', label: 'Review pre-filled departments, designations, and visibility scopes' },
  { id: 'users', label: 'Invite your team members via verified work email links' },
  { id: 'legal', label: 'Review legal templates, Vendor Terms, and retention schedule' },
  { id: 'modules', label: 'Verify active plan modules and configure module settings' },
  { id: 'api', label: 'Set up optional integrations, webhooks, or scheduled exports' },
];

export const DEFAULT_GO_LIVE_CHECKLIST: LaunchChecklistItem[] = [
  { id: 'sec_rules', section: 'Security', label: 'Firestore & Storage rules audited, linted & deployed (zero open tenant rules)', owner: 'Engineering', status: 'done' },
  { id: 'sec_appcheck', section: 'Security', label: 'App Check enforced on all callable Cloud Functions (enable site key in prod console)', owner: 'DevOps', status: 'action_required' },
  { id: 'sec_csp', section: 'Security', label: 'CSP, HSTS, X-Content-Type-Options, Referrer-Policy & Permissions-Policy configured in Hosting', owner: 'Engineering', status: 'done' },
  { id: 'sec_deps', section: 'Security', label: 'Dependency scan completed — plan upgrade/replacement for xlsx@0.18.5 advisories', owner: 'Engineering', status: 'action_required' },
  { id: 'sec_pentest', section: 'Security', label: 'External penetration test against staging using documented scope', owner: 'Security', status: 'action_required' },
  { id: 'rel_envs', section: 'Reliability', label: 'Separate dev, staging & production Firebase projects created from .firebaserc.example', owner: 'DevOps', status: 'action_required' },
  { id: 'rel_backup', section: 'Reliability', label: 'Daily automated Firestore/Storage backups enabled with tested restore drill', owner: 'DevOps', status: 'action_required' },
  { id: 'rel_indexes', section: 'Reliability', label: 'Composite indexes deployed for high-volume ATS/HRMS/BD/CRM/Marketing queries', owner: 'Engineering', status: 'done' },
  { id: 'rel_load', section: 'Reliability', label: 'Multi-tenant isolation & scale benchmark verified (50 companies × 5,000 records simulation)', owner: 'Engineering', status: 'done' },
  { id: 'cmp_lawyer', section: 'Compliance & Legal', label: 'Lawyer sign-off on all 11 draft policies (ToS, Privacy, DPA, Vendor Terms, Refunds, etc.)', owner: 'Legal', status: 'action_required' },
  { id: 'cmp_dsr', section: 'Compliance & Legal', label: 'DSR tracker, consent log, retention schedule, cookie banner & audit export live', owner: 'Product', status: 'done' },
  { id: 'pol_domain', section: 'Product Polish', label: 'Custom domain + SSL certificate + SPF/DKIM/DMARC email DNS verified', owner: 'DevOps', status: 'action_required' },
  { id: 'pol_pwa', section: 'Product Polish', label: 'PWA manifest, install prompt, mobile responsiveness & console checks passed', owner: 'Engineering', status: 'done' },
];

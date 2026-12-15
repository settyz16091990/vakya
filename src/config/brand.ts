/**
 * Single source of truth for Vakya product branding and platform constants.
 * All UI headers, metadata, emails, reports, PDFs, and footers MUST read from here.
 */
export const BRAND = {
  PRODUCT_NAME: 'Vakya',
  DEVELOPER_NAME: 'Jashwantech',
  DEVELOPER_LEGAL_NAME: 'Jashwantech Infocorp',
  DEVELOPER_BYLINE: 'by Jashwantech',
  COPYRIGHT: '© Jashwantech',
  SUPPORT_EMAIL: 'support@jashwantech.com',
  SUPER_ADMIN_BOOTSTRAP_EMAIL: 'settyz1609@gmail.com',
  TAGLINE: 'Enterprise Multi-Tenant Business Platform',
  DEFAULT_LOCALE: {
    CURRENCY: 'INR',
    CURRENCY_SYMBOL: '₹',
    DATE_FORMAT: 'DD-MMM-YYYY',
    TIMEZONE: 'Asia/Kolkata',
    TIMEZONE_LABEL: 'IST (UTC+05:30)',
    NUMBER_FORMAT: 'en-IN',
    COUNTRY: 'India',
  },
  SECURITY: {
    DEFAULT_INACTIVITY_TIMEOUT_MINUTES: 30,
    MAX_LOGIN_ATTEMPTS: 5,
    LOCKOUT_MINUTES: 15,
    INVITE_EXPIRY_DAYS: 7,
    SOFT_DELETE_RETENTION_DAYS: 30,
    MAX_LOGO_SIZE_BYTES: 1 * 1024 * 1024, // 1 MB
    DEFAULT_DOC_SIZE_MB: 5,
    UNUSED_ACCOUNT_CLEANUP_DAYS: 30,
  },
} as const;

export type PlatformModuleKey = 'ats' | 'hrms' | 'bd' | 'crm' | 'marketing';

export interface PlatformModuleMeta {
  key: PlatformModuleKey;
  name: string;
  shortName: string;
  description: string;
  phase: string;
  availableNow: boolean;
}

export const PLATFORM_MODULES: readonly PlatformModuleMeta[] = [
  {
    key: 'ats',
    name: 'Applicant Tracking System',
    shortName: 'ATS',
    description: 'Job requirements, candidate pipelines, interview scheduling, and vendor submissions.',
    phase: 'Coming in Phase 2A',
    availableNow: false,
  },
  {
    key: 'hrms',
    name: 'Human Resource Management',
    shortName: 'HRMS',
    description: 'Employee directory, attendance, leave approvals, payroll basics, and onboarding.',
    phase: 'Coming in Phase 3',
    availableNow: false,
  },
  {
    key: 'bd',
    name: 'Business Development',
    shortName: 'BD',
    description: 'Lead lists, outbound calling queues, follow-up reminders, and team monitoring.',
    phase: 'Coming in Phase 4',
    availableNow: false,
  },
  {
    key: 'crm',
    name: 'Sales & Marketing CRM',
    shortName: 'CRM',
    description: 'Accounts, sales opportunities, quotations, and revenue pipeline tracking.',
    phase: 'Coming in Phase 5',
    availableNow: false,
  },
  {
    key: 'marketing',
    name: 'Digital Marketing',
    shortName: 'Marketing',
    description: 'Lead capture forms, lead scoring, campaign tracking, and attribution.',
    phase: 'Coming in Phase 6',
    availableNow: false,
  },
] as const;

export const ALLOWED_TOP_LEVEL_COLLECTIONS = [
  'companies',
  'userDirectory',
  'platform',
  'industryPacks',
] as const;

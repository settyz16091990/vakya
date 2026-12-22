import type { PlatformModuleKey } from '../config/brand';

export type AccountRole =
  | 'super_admin'
  | 'company_admin'
  | 'internal_user'
  | 'vendor_admin'
  | 'vendor_user';

export type CompanyStatus =
  | 'pending_approval'
  | 'trial'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'cancelled'
  | 'soft_deleted'
  | 'rejected';

export type UserStatus = 'invited' | 'pending_approval' | 'active' | 'deactivated' | 'suspended';

export type VisibilityScope = 'own' | 'team' | 'department' | 'all_company';

export type DesignationTemplate = 'Manager' | 'Team Lead' | 'Executive' | 'Viewer' | 'Custom';

export interface AuthClaims {
  role?: AccountRole;
  status?: UserStatus;
  companyId?: string;
  designationId?: string;
  departmentId?: string;
  teamId?: string;
  vendorId?: string;
  visibilityScope?: VisibilityScope;
  sensitivePermissions?: string[];
  permissions?: string[];
  email_verified?: boolean;
}

export interface CompanyLimits {
  users: number;
  vendors: number;
  storageMb: number;
  records: number;
  monthlyAiScreenings?: number;
  emailSends?: number;
}

export interface CompanyCounts {
  users: number;
  vendors: number;
  storageMb: number;
  records: number;
}

export interface CompanyRecord {
  companyId: string;
  name: string;
  companyType: string;
  companySize: string;
  industryPackId: string;
  website?: string;
  address?: string;
  city?: string;
  state?: string;
  country: string;
  phone?: string;
  gstNumber?: string;
  logoUrl?: string;
  contactName: string;
  adminUid: string;
  adminEmail: string;
  status: CompanyStatus;
  planName: string;
  planId?: string;
  billingCycle?: 'monthly' | 'yearly';
  planStartDate?: string;
  planEndDate?: string;
  enabledModules: PlatformModuleKey[];
  limits: CompanyLimits;
  counts: CompanyCounts;
  gracePeriodStartedAt?: string | null;
  gracePeriodEndsAt?: string | null;
  graceRemindersSent?: number[];
  lastPaymentFailedAt?: string | null;
  lastPaymentId?: string | null;
  razorpayCustomerId?: string | null;
  razorpaySubscriptionId?: string | null;
  dpdpConsentAcceptedAt?: string;
  rejectionReason?: string;
  softDeletedAt?: string | null;
  purgeScheduledAt?: string | null;
  isTestCompany?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentRecord {
  id: string;
  companyId: string;
  name: string;
  code: string;
  headUid?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DesignationRecord {
  id: string;
  companyId: string;
  departmentId: string;
  name: string;
  templateType: DesignationTemplate;
  visibilityScope: VisibilityScope;
  permissions: string[];
  moduleScopes?: Partial<Record<PlatformModuleKey | 'shared', VisibilityScope>>;
  sensitivePermissions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TeamRecord {
  id: string;
  companyId: string;
  departmentId: string;
  name: string;
  leadUid?: string;
  createdAt: string;
}

export interface CompanyUserRecord {
  uid: string;
  companyId: string;
  name: string;
  email: string;
  role: Exclude<AccountRole, 'super_admin'>;
  departmentId?: string;
  designationId?: string;
  teamId?: string;
  reportingManagerUid?: string;
  vendorId?: string;
  permissionOverrides?: string[];
  status: 'invited' | 'active' | 'deactivated';
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  hasRecords?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserInviteRecord {
  id: string;
  companyId: string;
  companyName: string;
  email: string;
  name: string;
  departmentId?: string;
  designationId?: string;
  teamId?: string;
  reportingManagerUid?: string;
  inviteMode: 'email_link' | 'temp_password';
  status: 'pending' | 'accepted' | 'expired' | 'cancelled';
  expiresAt: string;
  createdBy: string;
  createdAt: string;
}

export type VendorLifecycleStatus =
  | 'invited'
  | 'pending_approval'
  | 'active'
  | 'approved'
  | 'suspended'
  | 'rejected'
  | 'removed';

export interface VendorDocumentItem {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  uploadedAt: string;
}

export interface VendorRecord {
  id: string;
  companyId: string;
  vendorName: string;
  contactName: string;
  contactEmail: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  website?: string;
  gstNumber?: string;
  panNumber?: string;
  vendorAdminUid?: string;
  userLimit: number;
  activeUserCount: number;
  sharedModules: PlatformModuleKey[];
  status: VendorLifecycleStatus;
  rejectionReason?: string;
  suspensionReason?: string;
  termsAcceptedAt?: string;
  documents?: VendorDocumentItem[];
  addedDirectly?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VendorInviteRecord {
  id: string;
  companyId: string;
  vendorName: string;
  contactName?: string;
  contactEmail: string;
  userLimit: number;
  tokenHash?: string;
  status: 'pending' | 'accepted' | 'expired' | 'cancelled';
  singleUse?: boolean;
  resendCount?: number;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface TaskRecord {
  id: string;
  companyId: string;
  title: string;
  description?: string;
  status: 'todo' | 'in_progress' | 'review' | 'done';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  dueDate?: string;
  ownerId: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  linkedRecordType?: string;
  linkedRecordId?: string;
  sharedWithVendorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  id: string;
  companyId: string;
  title: string;
  documentType: string;
  moduleKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  storagePath: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  sharedWithVendorId?: string;
  createdAt: string;
}

export type CustomFieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'multi_select'
  | 'checkbox'
  | 'url';

export interface CustomFieldRecord {
  id: string;
  companyId: string;
  moduleKey: string;
  label: string;
  fieldKey: string;
  fieldType: CustomFieldType;
  options?: string[];
  required: boolean;
  visibleToRoles: string[];
  createdAt: string;
}

export interface ApprovalRecord {
  id: string;
  companyId: string;
  requestType: 'user_create' | 'user_remove' | 'vendor_approval' | 'leave' | 'expense' | 'discount' | 'employee_profile_change' | 'attendance_regularisation' | 'timesheet' | 'helpdesk_request' | 'payroll_run';
  title: string;
  details?: string;
  requesterUid: string;
  requesterName?: string;
  approverUid?: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  companyId: string;
  recipientUid: string;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export interface CommentRecord {
  id: string;
  companyId: string;
  recordType: string;
  recordId: string;
  authorUid: string;
  authorName?: string;
  body: string;
  mentions: string[];
  createdAt: string;
}

export interface EmailTemplateRecord {
  id: string;
  companyId: string;
  name: string;
  subject: string;
  body: string;
  mergeFields: string[];
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  companyId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  createdAt: string;
}

export interface HolidayItem {
  date: string;
  name: string;
}

export interface CompanyConfigRecord {
  id: string;
  companyId: string;
  currency: 'INR';
  dateFormat: 'DD-MMM-YYYY';
  timezone: 'Asia/Kolkata';
  numberFormat: 'en-IN';
  inactivityTimeoutMinutes: number;
  workingDays: string[];
  holidays: HolidayItem[];
  maxDocumentSizeMb: number;
  dailyDigestEnabled: boolean;
  updatedAt: string;
}

export interface SavedViewRecord {
  id: string;
  companyId: string;
  ownerId: string;
  moduleKey: string;
  name: string;
  filters: Record<string, string>;
  columns: string[];
  sortBy?: string;
  viewMode: 'table' | 'card' | 'kanban';
  createdAt: string;
}

export interface PlatformAuditRecord {
  id: string;
  recordType: 'audit_log' | 'platform_setting' | 'notification';
  action: string;
  actorUid: string;
  actorEmail: string;
  targetCompanyId?: string | null;
  summary: string;
  createdAt: string;
}

export interface IndustryPackTemplate {
  packId: string;
  name: string;
  description: string;
  departments: { name: string; code: string }[];
  designations: {
    name: string;
    departmentName: string;
    templateType: DesignationTemplate;
    visibilityScope: VisibilityScope;
    permissions: string[];
  }[];
  modulePipelines: Record<PlatformModuleKey, string[]>;
  suggestedCustomFields: {
    moduleKey: string;
    label: string;
    fieldKey: string;
    fieldType: CustomFieldType;
    options?: string[];
    required: boolean;
  }[];
  version: number;
}

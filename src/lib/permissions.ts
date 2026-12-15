import type { PlatformModuleKey } from '../config/brand';
import type {
  AccountRole,
  CompanyStatus,
  DesignationTemplate,
  VisibilityScope,
} from '../types/vakya';

export interface PermissionDefinition {
  key: string;
  module: PlatformModuleKey | 'shared' | 'sensitive';
  label: string;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Shared platform permissions
  { key: 'shared.tasks.view', module: 'shared', label: 'View tasks', description: 'View tasks within assigned visibility scope.' },
  { key: 'shared.tasks.create', module: 'shared', label: 'Create tasks', description: 'Create and assign tasks and reminders.' },
  { key: 'shared.tasks.edit', module: 'shared', label: 'Edit tasks', description: 'Update task status, priority, and due dates.' },
  { key: 'shared.documents.view', module: 'shared', label: 'View documents', description: 'Preview and download original documents within scope.' },
  { key: 'shared.documents.upload', module: 'shared', label: 'Upload documents', description: 'Upload new documents and versions.' },
  { key: 'shared.approvals.request_user_changes', module: 'shared', label: 'Request user changes', description: 'Submit new-user or user-removal requests to the Admin Approvals inbox.' },
  { key: 'shared.reports.view', module: 'shared', label: 'View reports', description: 'View dashboard analytics and standard reports.' },
  { key: 'shared.import.run', module: 'shared', label: 'Import records', description: 'Upload CSV or Excel sheets using the import engine.' },

  // ATS module permissions (Phase 2A Core)
  { key: 'ats.clients.view', module: 'ats', label: 'View ATS clients', description: 'View clients and end clients.' },
  { key: 'ats.clients.manage', module: 'ats', label: 'Manage ATS clients', description: 'Create, edit, deactivate, and import clients and end clients.' },
  { key: 'ats.requirements.view', module: 'ats', label: 'View job requirements', description: 'Access job openings within visibility scope.' },
  { key: 'ats.requirements.create', module: 'ats', label: 'Create job requirements', description: 'Open and publish job requisitions.' },
  { key: 'ats.requirements.edit', module: 'ats', label: 'Edit job requirements', description: 'Edit job requirement details and assignments.' },
  { key: 'ats.requirements.close', module: 'ats', label: 'Close / hold requirements', description: 'Change requirement status (Open, On Hold, Closed).' },
  { key: 'ats.requirements.delete', module: 'ats', label: 'Delete requirements', description: 'Delete job requirements with confirmation.' },
  { key: 'ats.candidates.view', module: 'ats', label: 'View candidates', description: 'View candidates within assigned visibility scope.' },
  { key: 'ats.candidates.create', module: 'ats', label: 'Create candidates', description: 'Add individual candidate profiles.' },
  { key: 'ats.candidates.edit', module: 'ats', label: 'Edit candidates', description: 'Edit candidate details and notes.' },
  { key: 'ats.candidates.upload', module: 'ats', label: 'Upload resumes', description: 'Bulk upload resumes (PDF, DOC, DOCX, ZIP).' },
  { key: 'ats.candidates.import', module: 'ats', label: 'Import candidates (Excel)', description: 'Import candidates from Excel or CSV spreadsheets.' },
  { key: 'ats.candidates.search', module: 'ats', label: 'Search resumes', description: 'Run full-text skill and keyword search across permitted resumes.' },
  { key: 'ats.candidates.export', module: 'ats', label: 'Export candidates', description: 'Export candidate tables to Excel or CSV (audit logged).' },
  { key: 'ats.candidates.delete', module: 'ats', label: 'Delete candidates', description: 'Soft-delete candidate profiles (30-day retention).' },
  { key: 'ats.documents.view_sensitive', module: 'sensitive', label: 'View candidate PAN & Aadhaar', description: 'View and download sensitive PAN/Aadhaar candidate documents.' },
  { key: 'ats.salary.view', module: 'sensitive', label: 'View candidate salary', description: 'View current and expected CTC/salary on candidate profiles, submissions, and placements.' },

  // ATS module permissions (Phase 2B Submissions, Pipeline, Interviews & Placements)
  { key: 'ats.submissions.view', module: 'ats', label: 'View submissions & pipeline', description: 'View candidate submissions, pipeline stages, interviews, and placements within visibility scope.' },
  { key: 'ats.submissions.create', module: 'ats', label: 'Submit candidates', description: 'Submit candidates to Open job requirements.' },
  { key: 'ats.submissions.edit', module: 'ats', label: 'Edit submissions', description: 'Update submission details, notes, and attached documents.' },
  { key: 'ats.submissions.delete', module: 'ats', label: 'Delete submissions', description: 'Delete submissions and their pipeline history without removing the candidate.' },
  { key: 'ats.pipeline.move', module: 'ats', label: 'Move pipeline stages', description: 'Move submissions across hiring pipeline stages and add stage comments.' },
  { key: 'ats.interviews.manage', module: 'ats', label: 'Manage interviews', description: 'Schedule, reschedule, cancel, and record outcomes for candidate interviews.' },
  { key: 'ats.placements.manage', module: 'ats', label: 'Manage placements', description: 'Create and manage offer, joining, and guarantee tracking records.' },
  { key: 'ats.placements.view_fees', module: 'sensitive', label: 'View placement fees', description: 'View and edit client placement fee percentages, fixed fees, and fee totals.' },

  // HRMS module permissions
  { key: 'hrms.employees.view', module: 'hrms', label: 'View employees', description: 'View employee directory within scope.' },
  { key: 'hrms.leave.approve', module: 'hrms', label: 'Approve leave', description: 'Approve or reject team leave requests.' },
  { key: 'hrms.attendance.manage', module: 'hrms', label: 'Manage attendance', description: 'Review attendance logs and shift schedules.' },

  // BD module permissions
  { key: 'bd.leads.view', module: 'bd', label: 'View BD leads', description: 'View outbound lead lists within scope.' },
  { key: 'bd.leads.manage', module: 'bd', label: 'Manage calls & follow-ups', description: 'Log calls and schedule follow-up reminders.' },
  { key: 'bd.leads.export', module: 'bd', label: 'Export BD leads', description: 'Export BD lead lists (requires export permission).' },

  // CRM module permissions
  { key: 'crm.deals.view_all', module: 'crm', label: 'View sales pipeline', description: 'Inspect accounts, opportunities, and quotations.' },
  { key: 'crm.deals.manage', module: 'crm', label: 'Manage opportunities', description: 'Create deals and update forecast stages.' },
  { key: 'crm.quotations.approve', module: 'crm', label: 'Approve quotations', description: 'Approve customer discounts and quotes.' },

  // Digital Marketing permissions
  { key: 'marketing.campaigns.view', module: 'marketing', label: 'View campaigns', description: 'Track marketing campaigns and attribution.' },
  { key: 'marketing.campaigns.manage', module: 'marketing', label: 'Manage campaigns', description: 'Configure lead capture forms and scoring rules.' },

  // Sensitive permissions (enforced in DB rules & UI masking)
  { key: 'sensitive.view_salary', module: 'sensitive', label: 'View salary data', description: 'Access compensation and CTC fields.' },
  { key: 'sensitive.view_id_docs', module: 'sensitive', label: 'View personal ID documents', description: 'Access PAN, Aadhaar, and KYC documents.' },
  { key: 'sensitive.export_data', module: 'sensitive', label: 'Export data', description: 'Download CSV/Excel exports (logged in Audit Log).' },
  { key: 'sensitive.delete_records', module: 'sensitive', label: 'Delete records', description: 'Permanently delete company records.' },
] as const;

export const DESIGNATION_TEMPLATES: Record<
  Exclude<DesignationTemplate, 'Custom'>,
  { visibilityScope: VisibilityScope; permissions: string[]; sensitivePermissions: string[] }
> = {
  Manager: {
    visibilityScope: 'department',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'shared.approvals.request_user_changes',
      'shared.reports.view',
      'shared.import.run',
      'ats.clients.view',
      'ats.clients.manage',
      'ats.requirements.view',
      'ats.requirements.create',
      'ats.requirements.edit',
      'ats.requirements.close',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.import',
      'ats.candidates.search',
      'ats.candidates.export',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'ats.placements.manage',
      'hrms.employees.view',
      'hrms.leave.approve',
      'bd.leads.view',
      'bd.leads.manage',
      'crm.deals.view_all',
      'crm.deals.manage',
      'marketing.campaigns.view',
    ],
    sensitivePermissions: ['sensitive.export_data', 'ats.salary.view'],
  },
  'Team Lead': {
    visibilityScope: 'team',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'shared.approvals.request_user_changes',
      'shared.reports.view',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.requirements.create',
      'ats.requirements.edit',
      'ats.requirements.close',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.import',
      'ats.candidates.search',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'ats.placements.manage',
      'bd.leads.view',
      'bd.leads.manage',
      'crm.deals.manage',
    ],
    sensitivePermissions: [],
  },
  Executive: {
    visibilityScope: 'own',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.search',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'bd.leads.view',
      'bd.leads.manage',
    ],
    sensitivePermissions: [],
  },
  Viewer: {
    visibilityScope: 'own',
    permissions: [
      'shared.tasks.view',
      'shared.documents.view',
      'shared.reports.view',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.candidates.view',
      'ats.submissions.view',
    ],
    sensitivePermissions: [],
  },
};

export function hasPermission(
  actor: { role?: AccountRole; permissions?: string[]; sensitivePermissions?: string[] } | null | undefined,
  permissionKey: string
): boolean {
  if (!actor) return false;
  if (actor.role === 'company_admin') return true;
  if (actor.role === 'super_admin') return false;
  return Boolean(
    actor.permissions?.includes(permissionKey) ||
      actor.sensitivePermissions?.includes(permissionKey)
  );
}

export interface ScopeActor {
  uid: string;
  role: AccountRole;
  companyId?: string;
  status: string;
  visibilityScope?: VisibilityScope;
  teamId?: string;
  departmentId?: string;
  vendorId?: string;
  permissions?: string[];
  sensitivePermissions?: string[];
}

export interface ScopedEntity {
  companyId: string;
  ownerId?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  sharedWithVendorId?: string;
}

export function canAccessModule(
  companyEnabledModules: readonly PlatformModuleKey[],
  actor: ScopeActor,
  moduleKey: PlatformModuleKey
): boolean {
  if (actor.role === 'super_admin' || actor.status !== 'active' || !actor.companyId) {
    return false;
  }
  if (!companyEnabledModules.includes(moduleKey)) {
    return false;
  }
  if (actor.role === 'company_admin') {
    return true;
  }
  const perms = actor.permissions || [];
  return perms.some((p) => p.startsWith(`${moduleKey}.`));
}

export function canReadScopedRecord(actor: ScopeActor, record: ScopedEntity): boolean {
  if (actor.status !== 'active') return false;
  if (actor.role === 'super_admin') return false; // Super Admin NEVER sees company operational data
  if (!actor.companyId || actor.companyId !== record.companyId) return false;

  if (actor.role === 'company_admin') return true;

  if (actor.role === 'vendor_admin' || actor.role === 'vendor_user') {
    return Boolean(actor.vendorId && record.sharedWithVendorId && record.sharedWithVendorId === actor.vendorId);
  }

  const scope = actor.visibilityScope || 'own';
  if (scope === 'all_company') return true;
  if (scope === 'department' && actor.departmentId && record.departmentId === actor.departmentId) return true;
  if (scope === 'team' && actor.teamId && record.teamId === actor.teamId) return true;

  return record.ownerId === actor.uid || (Boolean(record.assigneeId) && record.assigneeId === actor.uid);
}

export function isCompanyWriteAllowed(status: CompanyStatus): boolean {
  return status === 'trial' || status === 'active';
}

export function isCompanyReadOnly(status: CompanyStatus): boolean {
  return status === 'expired';
}

export function getDaysRemaining(planEndDate?: string): number | null {
  if (!planEndDate) return null;
  const end = new Date(planEndDate);
  if (Number.isNaN(end.getTime())) return null;
  return Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

/**
 * Plain-language login and session error messages.
 * Never exposes Firebase error codes, project IDs, or database details.
 */
export function getFriendlyAuthError(codeOrReason: string): string {
  const c = String(codeOrReason || '').toLowerCase();
  if (c.includes('wrong-password') || c.includes('invalid-credential') || c.includes('invalid-login-credentials')) {
    return 'Incorrect email address or password. Please check your details and try again.';
  }
  if (c.includes('user-not-found')) {
    return 'No account was found with this email address. Check for typos or contact your Company Admin.';
  }
  if (c.includes('email-already-in-use')) {
    return 'This email address is already registered. Each email can belong to only one company.';
  }
  if (c.includes('too-many-requests') || c.includes('rate_limited') || c.includes('locked')) {
    return 'Too many unsuccessful sign-in attempts. Your sign-in is temporarily locked for 15 minutes for security.';
  }
  if (c.includes('email_not_verified')) {
    return 'Please verify your email address using the link sent to your inbox before signing in.';
  }
  if (c.includes('invitation_pending') || c.includes('invited')) {
    return 'Your invitation is still pending. Please open the invitation link in your email to set your password.';
  }
  if (c.includes('pending_approval')) {
    return 'Your company registration is currently awaiting approval from Jashwantech. You will receive an email once approved.';
  }
  if (c.includes('deactivated') || c.includes('user-disabled')) {
    return 'Your account has been deactivated by your Company Admin. Please contact your administrator for assistance.';
  }
  if (c.includes('company_suspended') || c.includes('suspended')) {
    return 'Your company workspace is currently suspended. Please contact your Company Admin or Jashwantech support.';
  }
  if (c.includes('soft_deleted') || c.includes('cancelled')) {
    return 'This company workspace is no longer active. Please contact Jashwantech support for assistance.';
  }
  if (c.includes('missing_claims')) {
    return 'Your workspace permissions could not be verified. Please sign in again or contact your Company Admin.';
  }
  if (c.includes('operation-not-allowed')) {
    return 'Email and password sign-in is not yet enabled on the authentication service. Ask your administrator to enable Email/Password sign-in.';
  }
  if (c.includes('network-request-failed')) {
    return 'Unable to reach Vakya right now. Please check your internet connection and try again.';
  }
  return 'We could not complete your request right now. Please try again in a moment.';
}

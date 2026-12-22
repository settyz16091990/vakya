/**
 * Deterministic Multi-Tenant Security Rules Evaluator mirroring `firestore.rules`
 * and `storage.rules` for fast, verifiable Node.js testing alongside the
 * Firebase Emulator Suite tests in `tests/emulator/isolation.rules.test.ts`.
 */
import type { PlatformModuleKey } from '../config/brand';
import type { AccountRole, CompanyStatus, VisibilityScope } from '../types/vakya';

export interface SimAuthToken {
  uid: string;
  email: string;
  email_verified: boolean;
  role?: AccountRole;
  status?: 'active' | 'deactivated' | 'suspended' | 'pending_approval';
  companyId?: string;
  designationId?: string;
  departmentId?: string;
  teamId?: string;
  vendorId?: string;
  visibilityScope?: VisibilityScope;
  permissions?: string[];
  sensitivePermissions?: string[];
}

export interface SimCompanyDoc {
  companyId: string;
  name: string;
  logoUrl?: string;
  status: CompanyStatus;
  planName: string;
  enabledModules: PlatformModuleKey[];
  counts: { users: number; vendors: number; storageMb: number; records: number };
}

export interface SimUserDoc {
  uid: string;
  companyId: string;
  role: Exclude<AccountRole, 'super_admin'>;
  status: 'invited' | 'active' | 'deactivated';
  vendorId?: string;
  teamId?: string;
  departmentId?: string;
  hrmsExited?: boolean;
}

export interface SimDatabaseState {
  companies: Record<string, SimCompanyDoc>;
  companyUsers: Record<string, Record<string, SimUserDoc>>;
  records: Record<string, Record<string, unknown>>; // full firestore path -> doc data
}

export type RuleOp = 'get' | 'list' | 'create' | 'update' | 'delete';

export interface RuleDecision {
  allowed: boolean;
  reason: string;
}

const ALLOWED_TOP_LEVEL = new Set(['companies', 'userDirectory', 'platform', 'industryPacks']);
const MODULE_COLLECTIONS = new Set(['ats', 'hrms', 'bd', 'crm', 'marketing']);
const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function evaluateFirestoreRule(
  db: SimDatabaseState,
  auth: SimAuthToken | null,
  op: RuleOp,
  path: string,
  incomingData?: Record<string, unknown>
): RuleDecision {
  const parts = path.replace(/^\/+/, '').split('/');
  const top = parts[0];

  if (!ALLOWED_TOP_LEVEL.has(top)) {
    return { allowed: false, reason: 'DENY_GLOBAL_UNAPPROVED_COLLECTION' };
  }

  // 1. /industryPacks/{packId}
  if (top === 'industryPacks') {
    if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_INDUSTRY_PACK_READ' };
    if (isSuperAdmin(auth)) return { allowed: true, reason: 'ALLOW_SUPER_ADMIN_PACK_WRITE' };
    return { allowed: false, reason: 'DENY_INDUSTRY_PACK_WRITE' };
  }

  // Must be signed in & email verified for everything else
  if (!auth || !auth.email_verified) {
    return { allowed: false, reason: 'DENY_UNAUTHENTICATED_OR_UNVERIFIED' };
  }

  // 2. /userDirectory/{uid}
  if (top === 'userDirectory') {
    const targetUid = parts[1];
    if (op === 'get' && targetUid === auth.uid) {
      return { allowed: true, reason: 'ALLOW_SELF_DIRECTORY_READ' };
    }
    return { allowed: false, reason: 'DENY_USER_DIRECTORY_ACCESS' };
  }

  // 3. /platform/{docId} and /platform/billing/{col}/{itemId}
  if (top === 'platform') {
    if (parts[1] === 'apiKeyIndex' || parts[1] === 'ops') {
      return { allowed: false, reason: 'DENY_PLATFORM_INTERNAL_SERVER_ONLY' };
    }
    if (parts[1] === 'legal' && parts[2] === 'docs') {
      if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_LEGAL_DOCS_READ' };
      return isSuperAdmin(auth)
        ? { allowed: true, reason: 'ALLOW_SUPER_ADMIN_LEGAL_DOCS_WRITE' }
        : { allowed: false, reason: 'DENY_NON_SUPER_ADMIN_LEGAL_DOCS_WRITE' };
    }
    if (parts.length === 2) {
      if ((op === 'get' || op === 'list') && isSuperAdmin(auth)) {
        return { allowed: true, reason: 'ALLOW_SUPER_ADMIN_PLATFORM_READ' };
      }
      return { allowed: false, reason: 'DENY_PLATFORM_NON_SUPER_ADMIN_OR_CLIENT_WRITE' };
    }
    if (parts[1] === 'billing' && parts.length >= 3) {
      const col = parts[2];
      const existing = db.records[path];
      const isSA = isSuperAdmin(auth);
      const isCompAdmin =
        auth.role === 'company_admin' &&
        auth.status === 'active' &&
        Boolean(auth.companyId);

      if (op === 'get' || op === 'list') {
        if (isSA) return { allowed: true, reason: 'ALLOW_SA_PLATFORM_BILLING_READ' };
        if (['plans', 'addOns', 'helpArticles', 'settings'].includes(col)) {
          return { allowed: true, reason: 'ALLOW_AUTH_BILLING_CATALOG_READ' };
        }
        if (col === 'coupons') {
          return { allowed: false, reason: 'DENY_NON_SA_COUPONS_READ' };
        }
        if (['subscriptions', 'payments', 'invoices', 'creditNotes', 'tickets', 'ticketReplies'].includes(col)) {
          if (isCompAdmin && existing && existing.companyId === auth.companyId) {
            return { allowed: true, reason: 'ALLOW_COMPANY_ADMIN_OWN_BILLING_OR_TICKET' };
          }
          return { allowed: false, reason: 'DENY_CROSS_COMPANY_OR_NON_ADMIN_BILLING_OR_TICKET' };
        }
      }
      if (op === 'create') {
        if (['plans', 'addOns', 'coupons', 'helpArticles', 'settings'].includes(col)) {
          return isSA
            ? { allowed: true, reason: 'ALLOW_SA_CATALOG_CREATE' }
            : { allowed: false, reason: 'DENY_NON_SA_CATALOG_CREATE' };
        }
        if (col === 'tickets') {
          const ok = isCompAdmin && incomingData?.companyId === auth.companyId && incomingData?.status === 'open';
          return ok
            ? { allowed: true, reason: 'ALLOW_COMPANY_ADMIN_TICKET_CREATE' }
            : { allowed: false, reason: 'DENY_TICKET_CREATE' };
        }
        if (col === 'ticketReplies') {
          const ok = isSA || (isCompAdmin && incomingData?.companyId === auth.companyId);
          return ok
            ? { allowed: true, reason: 'ALLOW_TICKET_REPLY_CREATE' }
            : { allowed: false, reason: 'DENY_TICKET_REPLY_CREATE' };
        }
        return { allowed: false, reason: 'DENY_CLIENT_BILLING_LEDGER_WRITE' };
      }
      if (op === 'update') {
        if (['plans', 'addOns', 'coupons', 'helpArticles', 'settings'].includes(col)) {
          return isSA
            ? { allowed: true, reason: 'ALLOW_SA_CATALOG_UPDATE' }
            : { allowed: false, reason: 'DENY_NON_SA_CATALOG_UPDATE' };
        }
        if (col === 'tickets') {
          const ok = isSA && existing && incomingData?.companyId === existing.companyId;
          return ok
            ? { allowed: true, reason: 'ALLOW_SA_TICKET_STATUS_UPDATE' }
            : { allowed: false, reason: 'DENY_TICKET_UPDATE' };
        }
        return { allowed: false, reason: 'DENY_CLIENT_BILLING_LEDGER_UPDATE' };
      }
      if (op === 'delete') {
        if (['plans', 'addOns', 'coupons', 'helpArticles'].includes(col) && isSA) {
          return { allowed: true, reason: 'ALLOW_SA_CATALOG_DELETE' };
        }
        return { allowed: false, reason: 'DENY_BILLING_OR_TICKET_DELETE' };
      }
    }
    return { allowed: false, reason: 'DENY_PLATFORM_SUBPATH' };
  }

  // 4. /companies/{companyId} (Root summary metadata)
  if (top === 'companies' && parts.length <= 2) {
    const companyId = parts[1];
    if (op === 'list') {
      return isSuperAdmin(auth)
        ? { allowed: true, reason: 'ALLOW_SUPER_ADMIN_COMPANY_LIST' }
        : { allowed: false, reason: 'DENY_NON_SUPER_ADMIN_COMPANY_LIST' };
    }
    if (!companyId || !VALID_ID.test(companyId)) {
      return { allowed: false, reason: 'DENY_INVALID_COMPANY_ID' };
    }
    if (op === 'create' || op === 'delete') {
      return { allowed: false, reason: 'DENY_CLIENT_COMPANY_LIFECYCLE_CLOUD_FUNCTIONS_ONLY' };
    }
    if (op === 'get') {
      if (isSuperAdmin(auth)) return { allowed: true, reason: 'ALLOW_SUPER_ADMIN_COMPANY_SUMMARY' };
      if (isActiveTenantMember(db, auth, companyId)) return { allowed: true, reason: 'ALLOW_OWN_COMPANY_SUMMARY' };
      return { allowed: false, reason: 'DENY_CROSS_TENANT_COMPANY_READ' };
    }
    if (op === 'update') {
      if (!isCompanyAdmin(db, auth, companyId)) return { allowed: false, reason: 'DENY_NON_ADMIN_COMPANY_UPDATE' };
      const company = db.companies[companyId];
      if (!company || !['trial', 'active'].includes(company.status)) {
        return { allowed: false, reason: 'DENY_COMPANY_READ_ONLY_OR_SUSPENDED' };
      }
      const allowedKeys = new Set(['name', 'website', 'address', 'city', 'state', 'country', 'phone', 'gstNumber', 'logoUrl', 'updatedAt']);
      if (incomingData && Object.keys(incomingData).some((k) => !allowedKeys.has(k))) {
        return { allowed: false, reason: 'DENY_IMMUTABLE_OR_SHADOW_FIELD_UPDATE' };
      }
      return { allowed: true, reason: 'ALLOW_ADMIN_PROFILE_UPDATE' };
    }
  }

  // 5. /companies/{companyId}/{subcollection}/...
  if (top === 'companies' && parts.length >= 3) {
    const companyId = parts[1];
    const sub = parts[2];
    const docId = parts[3];

    // CRITICAL: Super Admin has ZERO access to any company subcollection!
    if (isSuperAdmin(auth)) {
      return { allowed: false, reason: 'DENY_SUPER_ADMIN_TENANT_SUBCOLLECTION' };
    }

    if (!isActiveTenantMember(db, auth, companyId)) {
      return { allowed: false, reason: 'DENY_TENANT_ISOLATION_OR_MISSING_CLAIM' };
    }

    const company = db.companies[companyId];
    const writable = company && ['trial', 'active'].includes(company.status);
    const admin = isCompanyAdmin(db, auth, companyId);
    const vendor = isVendor(db, auth, companyId);

    // /companies/{companyId}/users/{userId} and /sensitive/{docId}
    if (sub === 'users') {
      if (parts[4] === 'sensitive') {
        if (op !== 'get') return { allowed: false, reason: 'DENY_SENSITIVE_WRITE_OR_LIST' };
        const hasSensitivePerm =
          admin ||
          Boolean(
            auth.sensitivePermissions?.includes('sensitive.view_salary') ||
              auth.sensitivePermissions?.includes('sensitive.view_id_docs')
          );
        return hasSensitivePerm
          ? { allowed: true, reason: 'ALLOW_AUTHORIZED_SENSITIVE_READ' }
          : { allowed: false, reason: 'DENY_SENSITIVE_PII_NO_PERMISSION' };
      }

      if (op === 'create' || op === 'update' || op === 'delete') {
        return { allowed: false, reason: 'DENY_USER_MUTATION_CLOUD_FUNCTIONS_ONLY' };
      }
      if (op === 'get') {
        return admin || docId === auth.uid
          ? { allowed: true, reason: 'ALLOW_USER_PROFILE_READ' }
          : { allowed: false, reason: 'DENY_OTHER_USER_PROFILE_READ' };
      }
      if (op === 'list') {
        return admin
          ? { allowed: true, reason: 'ALLOW_ADMIN_USER_LIST' }
          : { allowed: false, reason: 'DENY_NON_ADMIN_USER_LIST' };
      }
    }

    // Phase 7B: /companies/{companyId}/integrations/config/{col}/{itemId}
    if (sub === 'integrations') {
      const intRoot = parts[3];
      const col = parts[4];
      if (intRoot !== 'config' || col === 'secrets') {
        return { allowed: false, reason: 'DENY_INTEGRATION_SECRETS_SERVER_ONLY' };
      }
      if (!admin) {
        return { allowed: false, reason: 'DENY_INTEGRATIONS_ADMIN_ONLY' };
      }
      if (op === 'get' || op === 'list') {
        return { allowed: true, reason: 'ALLOW_ADMIN_INTEGRATIONS_READ' };
      }
      if (['scheduledExports', 'jobBoardAdapters'].includes(col) && writable) {
        return { allowed: true, reason: 'ALLOW_ADMIN_NON_SECRET_INTEGRATION_CONFIG_WRITE' };
      }
      return { allowed: false, reason: 'DENY_INTEGRATION_MUTATION_CLOUD_FUNCTIONS_ONLY' };
    }

    // Phase 7C: /companies/{companyId}/compliance/config/{col}/{itemId}
    if (sub === 'compliance') {
      const compRoot = parts[3];
      const col = parts[4];
      if (compRoot !== 'config' || !admin) {
        return { allowed: false, reason: 'DENY_COMPLIANCE_ADMIN_ONLY' };
      }
      if (op === 'get' || op === 'list') {
        return { allowed: true, reason: 'ALLOW_ADMIN_COMPLIANCE_READ' };
      }
      if (
        (op === 'create' || op === 'update') &&
        ['dsrRequests', 'consentRecords', 'legalOverrides', 'retentionRules', 'auditExports'].includes(col) &&
        writable
      ) {
        return { allowed: true, reason: 'ALLOW_ADMIN_COMPLIANCE_WRITE' };
      }
      return { allowed: false, reason: 'DENY_COMPLIANCE_DELETE_IMMUTABLE' };
    }

    // /companies/{companyId}/auditLogs/{logId}
    if (sub === 'auditLogs') {
      if ((op === 'get' || op === 'list') && admin) {
        return { allowed: true, reason: 'ALLOW_ADMIN_AUDIT_LOG_READ' };
      }
      return { allowed: false, reason: 'DENY_AUDIT_LOG_IMMUTABLE_OR_NON_ADMIN' };
    }

    // /companies/{companyId}/vendors/{vendorId}
    if (sub === 'vendors') {
      if (op === 'create' || op === 'update' || op === 'delete') {
        return { allowed: false, reason: 'DENY_VENDOR_MUTATION_CLOUD_FUNCTIONS_ONLY' };
      }
      if (op === 'get') {
        return admin || (vendor && auth.vendorId === docId)
          ? { allowed: true, reason: 'ALLOW_VENDOR_READ' }
          : { allowed: false, reason: 'DENY_OTHER_VENDOR_READ' };
      }
      if (op === 'list') {
        return admin ? { allowed: true, reason: 'ALLOW_ADMIN_VENDOR_LIST' } : { allowed: false, reason: 'DENY_VENDOR_LIST' };
      }
    }

    // Future & Active Modules: /companies/{companyId}/{ats|hrms|bd|crm|marketing}/...
    if (MODULE_COLLECTIONS.has(sub)) {
      if (!company.enabledModules.includes(sub as PlatformModuleKey)) {
        return { allowed: false, reason: 'DENY_DISABLED_MODULE' };
      }

      // Phase 2A ATS deep subcollections: companies/{companyId}/ats/{companyId}_ats/{atsCol}/{docId}/...
      if (sub === 'ats' && parts.length >= 5) {
        const atsRoot = parts[3];
        const atsCol = parts[4];
        const itemId = parts[5];
        const nestedCol = parts[6];
        if (atsRoot !== `${companyId}_ats`) {
          return { allowed: false, reason: 'DENY_INVALID_ATS_ROOT' };
        }
        const existingRecord = db.records[path];
        const hasPerm = (p: string) =>
          admin ||
          Boolean(auth.permissions?.includes(p) || auth.sensitivePermissions?.includes(p));

        // Phase 2C: Vendor-safe requirement projections
        if (atsCol === 'vendorRequirements') {
          if (op === 'get' || op === 'list') {
            if (vendor) {
              if (!isActiveVendor(db, auth, companyId)) {
                return { allowed: false, reason: 'DENY_VENDOR_SUSPENDED_OR_INACTIVE' };
              }
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              if (existingRecord.status !== 'Open') {
                return { allowed: false, reason: 'DENY_VENDOR_REQ_NOT_OPEN' };
              }
              const mode = existingRecord.vendorShareMode;
              const sharedIds = (existingRecord.sharedVendorIds as string[]) || [];
              const isShared =
                mode === 'all_approved' ||
                (mode === 'selected' && Boolean(auth.vendorId && sharedIds.includes(auth.vendorId)));
              return isShared
                ? { allowed: true, reason: 'ALLOW_VENDOR_SHARED_REQ_READ' }
                : { allowed: false, reason: 'DENY_VENDOR_UNSHARED_REQ' };
            }
            return hasPerm('ats.requirements.view')
              ? { allowed: true, reason: 'ALLOW_INTERNAL_VENDOR_REQ_READ' }
              : { allowed: false, reason: 'DENY_VENDOR_REQ_NO_PERM' };
          }
          if (vendor) return { allowed: false, reason: 'DENY_VENDOR_REQ_WRITE' };
          if (!writable) return { allowed: false, reason: 'DENY_COMPANY_READ_ONLY' };
          if (op === 'delete') {
            return hasPerm('ats.requirements.edit') || hasPerm('ats.requirements.close') || hasPerm('ats.requirements.delete')
              ? { allowed: true, reason: 'ALLOW_VENDOR_REQ_DELETE' }
              : { allowed: false, reason: 'DENY_VENDOR_REQ_DELETE_NO_PERM' };
          }
          return hasPerm('ats.requirements.create') || hasPerm('ats.requirements.edit') || hasPerm('ats.requirements.close')
            ? { allowed: true, reason: 'ALLOW_VENDOR_REQ_UPSERT' }
            : { allowed: false, reason: 'DENY_VENDOR_REQ_WRITE_NO_PERM' };
        }

        // Phase 2C: Vendor-safe submission projections
        if (atsCol === 'vendorSubmissions') {
          if (op === 'create' || op === 'delete') {
            return { allowed: false, reason: 'DENY_VENDOR_SUB_CLOUD_FUNCTION_ONLY' };
          }
          if (op === 'get' || op === 'list') {
            if (vendor) {
              if (!isActiveVendor(db, auth, companyId)) {
                return { allowed: false, reason: 'DENY_VENDOR_SUSPENDED_OR_INACTIVE' };
              }
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              if (existingRecord.vendorId !== auth.vendorId) {
                return { allowed: false, reason: 'DENY_OTHER_VENDOR_SUBMISSION' };
              }
              if (auth.role === 'vendor_admin' || existingRecord.submittedByUid === auth.uid) {
                return { allowed: true, reason: 'ALLOW_VENDOR_OWN_SUB_READ' };
              }
              return { allowed: false, reason: 'DENY_VENDOR_RECRUITER_OTHER_SUB' };
            }
            return admin || hasPerm('ats.vendorsubmissions.review')
              ? { allowed: true, reason: 'ALLOW_INTERNAL_VENDOR_SUB_READ' }
              : { allowed: false, reason: 'DENY_VENDOR_SUB_NO_PERM' };
          }
          if (op === 'update') {
            if (vendor || !writable) return { allowed: false, reason: 'DENY_VENDOR_SUB_UPDATE' };
            const allowedKeys = new Set(['stageDisplay', 'sharedFeedback', 'updatedAt']);
            if (incomingData && Object.keys(incomingData).some((k) => !allowedKeys.has(k))) {
              return { allowed: false, reason: 'DENY_VENDOR_SUB_ILLEGAL_FIELD_UPDATE' };
            }
            return admin || hasPerm('ats.vendorsubmissions.review') || hasPerm('ats.pipeline.move')
              ? { allowed: true, reason: 'ALLOW_VENDOR_SUB_FEEDBACK_UPDATE' }
              : { allowed: false, reason: 'DENY_VENDOR_SUB_UPDATE_NO_PERM' };
          }
        }

        // Phase 2C: Monthly AI Screening Usage (Admin read only, server write only)
        if (atsCol === 'aiUsage') {
          if (vendor) return { allowed: false, reason: 'DENY_VENDOR_AI_USAGE' };
          if (op === 'get' || op === 'list') {
            return admin
              ? { allowed: true, reason: 'ALLOW_ADMIN_AI_USAGE_READ' }
              : { allowed: false, reason: 'DENY_NON_ADMIN_AI_USAGE_READ' };
          }
          return { allowed: false, reason: 'DENY_AI_USAGE_SERVER_WRITE_ONLY' };
        }

        if (vendor) {
          return { allowed: false, reason: 'DENY_VENDOR_INTERNAL_ATS' };
        }

        if (atsCol === 'clients') {
          if (op === 'get' || op === 'list') {
            return hasPerm('ats.clients.view')
              ? { allowed: true, reason: 'ALLOW_ATS_CLIENT_READ' }
              : { allowed: false, reason: 'DENY_ATS_CLIENT_NO_PERM' };
          }
          if (!writable || !hasPerm('ats.clients.manage')) {
            return { allowed: false, reason: 'DENY_ATS_CLIENT_WRITE_NO_PERM' };
          }
          if (op === 'delete' && Number(existingRecord?.requirementsCount || 0) > 0) {
            return { allowed: false, reason: 'DENY_CLIENT_HAS_REQUIREMENTS' };
          }
          return { allowed: true, reason: 'ALLOW_ATS_CLIENT_WRITE' };
        }

        if (atsCol === 'requirements') {
          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.requirements.view')) return { allowed: false, reason: 'DENY_ATS_REQ_NO_PERM' };
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            const vis = existingRecord.visibility || 'all_recruiters';
            const assignedUids = (existingRecord.assignedRecruiterUids as string[]) || [];
            const assignedTeams = (existingRecord.assignedTeamIds as string[]) || [];
            const canSee =
              admin ||
              vis === 'all_recruiters' ||
              existingRecord.ownerId === auth.uid ||
              assignedUids.includes(auth.uid) ||
              (auth.teamId && assignedTeams.includes(auth.teamId));
            return canSee
              ? { allowed: true, reason: 'ALLOW_ATS_REQ_READ' }
              : { allowed: false, reason: 'DENY_ATS_REQ_VISIBILITY' };
          }
          if (!writable) return { allowed: false, reason: 'DENY_COMPANY_READ_ONLY' };
          if (op === 'create') {
            return hasPerm('ats.requirements.create')
              ? { allowed: true, reason: 'ALLOW_ATS_REQ_CREATE' }
              : { allowed: false, reason: 'DENY_ATS_REQ_CREATE_NO_PERM' };
          }
          if (op === 'update') {
            return hasPerm('ats.requirements.edit') || hasPerm('ats.requirements.close')
              ? { allowed: true, reason: 'ALLOW_ATS_REQ_UPDATE' }
              : { allowed: false, reason: 'DENY_ATS_REQ_UPDATE_NO_PERM' };
          }
          if (op === 'delete') {
            return hasPerm('ats.requirements.delete')
              ? { allowed: true, reason: 'ALLOW_ATS_REQ_DELETE' }
              : { allowed: false, reason: 'DENY_ATS_REQ_DELETE_NO_PERM' };
          }
        }

        if (atsCol === 'candidates') {
          // Split salary subcollection
          if (nestedCol === 'salary') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.salary.view')) return { allowed: false, reason: 'DENY_ATS_SALARY_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_ATS_SALARY_READ' }
                : { allowed: false, reason: 'DENY_ATS_SALARY_OUT_OF_SCOPE' };
            }
            return writable && (hasPerm('ats.candidates.create') || hasPerm('ats.candidates.edit') || hasPerm('ats.candidates.import'))
              ? { allowed: true, reason: 'ALLOW_ATS_SALARY_WRITE' }
              : { allowed: false, reason: 'DENY_ATS_SALARY_WRITE' };
          }

          // Resume texts subcollection
          if (nestedCol === 'resumeTexts') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.candidates.view') && !hasPerm('ats.candidates.search')) {
                return { allowed: false, reason: 'DENY_ATS_RESUME_TEXT_NO_PERM' };
              }
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_ATS_RESUME_TEXT_READ' }
                : { allowed: false, reason: 'DENY_ATS_RESUME_TEXT_OUT_OF_SCOPE' };
            }
            return writable && (hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.edit'))
              ? { allowed: true, reason: 'ALLOW_ATS_RESUME_TEXT_WRITE' }
              : { allowed: false, reason: 'DENY_ATS_RESUME_TEXT_WRITE' };
          }

          // Candidate documents (PAN/Aadhaar restricted by ats.documents.view_sensitive)
          if (nestedCol === 'documents') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.candidates.view')) return { allowed: false, reason: 'DENY_ATS_DOC_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              if (!hasScopeAccess(db, auth, companyId, existingRecord)) {
                return { allowed: false, reason: 'DENY_ATS_DOC_OUT_OF_SCOPE' };
              }
              if (existingRecord.isSensitive && !hasPerm('ats.documents.view_sensitive')) {
                return { allowed: false, reason: 'DENY_ATS_SENSITIVE_DOC_NO_PERM' };
              }
              return { allowed: true, reason: 'ALLOW_ATS_DOC_READ' };
            }
            return op === 'create' && writable && (hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.edit'))
              ? { allowed: true, reason: 'ALLOW_ATS_DOC_CREATE' }
              : { allowed: false, reason: 'DENY_ATS_DOC_WRITE' };
          }

          // Main candidate record
          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.candidates.view')) return { allowed: false, reason: 'DENY_ATS_CAND_NO_PERM' };
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            return hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_ATS_CAND_READ' }
              : { allowed: false, reason: 'DENY_ATS_CAND_OUT_OF_SCOPE' };
          }
          if (op === 'create') {
            return writable && (hasPerm('ats.candidates.create') || hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.import'))
              ? { allowed: true, reason: 'ALLOW_ATS_CAND_CREATE' }
              : { allowed: false, reason: 'DENY_ATS_CAND_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord)) {
              return { allowed: false, reason: 'DENY_ATS_CAND_UPDATE_SCOPE' };
            }
            return hasPerm('ats.candidates.edit') || hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.delete')
              ? { allowed: true, reason: 'ALLOW_ATS_CAND_UPDATE' }
              : { allowed: false, reason: 'DENY_ATS_CAND_UPDATE_NO_PERM' };
          }
          return admin && writable
            ? { allowed: true, reason: 'ALLOW_ADMIN_CAND_DELETE' }
            : { allowed: false, reason: 'DENY_NON_ADMIN_CAND_DELETE' };
        }

        if (atsCol === 'searchIndex') {
          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.candidates.search') && !hasPerm('ats.candidates.view')) {
              return { allowed: false, reason: 'DENY_ATS_SEARCH_NO_PERM' };
            }
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            return hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_ATS_SEARCH_READ' }
              : { allowed: false, reason: 'DENY_ATS_SEARCH_OUT_OF_SCOPE' };
          }
          return writable && (hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.edit') || hasPerm('ats.candidates.import'))
            ? { allowed: true, reason: 'ALLOW_ATS_SEARCH_WRITE' }
            : { allowed: false, reason: 'DENY_ATS_SEARCH_WRITE' };
        }

        if (atsCol === 'dedupeIndex') {
          if (op === 'list' || op === 'update' || op === 'delete') {
            return { allowed: false, reason: 'DENY_DEDUPE_ENUMERATION_OR_MUTATION' };
          }
          if (op === 'get' && itemId && (hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.import') || hasPerm('ats.candidates.create'))) {
            return { allowed: true, reason: 'ALLOW_BLIND_DEDUPE_CHECK' };
          }
          if (op === 'create' && writable && (hasPerm('ats.candidates.upload') || hasPerm('ats.candidates.import') || hasPerm('ats.candidates.create'))) {
            return { allowed: true, reason: 'ALLOW_BLIND_DEDUPE_WRITE' };
          }
          return { allowed: false, reason: 'DENY_DEDUPE_NO_PERM' };
        }

        // Phase 2B: ATS Settings
        if (atsCol === 'settings') {
          if (op === 'get' || op === 'list') {
            return { allowed: true, reason: 'ALLOW_ATS_SETTINGS_READ' };
          }
          if (op === 'create' || op === 'update') {
            return admin && writable
              ? { allowed: true, reason: 'ALLOW_ADMIN_ATS_SETTINGS_WRITE' }
              : { allowed: false, reason: 'DENY_NON_ADMIN_ATS_SETTINGS_WRITE' };
          }
          return { allowed: false, reason: 'DENY_ATS_SETTINGS_DELETE' };
        }

        // Phase 2B: ATS Submissions (+ split salary, stageHistory, comments)
        if (atsCol === 'submissions') {
          if (nestedCol === 'salary') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.salary.view')) return { allowed: false, reason: 'DENY_SUB_SALARY_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_SUB_SALARY_READ' }
                : { allowed: false, reason: 'DENY_SUB_SALARY_OUT_OF_SCOPE' };
            }
            if (op === 'delete') {
              return writable && hasPerm('ats.submissions.delete') && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_SUB_SALARY_DELETE' }
                : { allowed: false, reason: 'DENY_SUB_SALARY_DELETE' };
            }
            return writable && (hasPerm('ats.submissions.create') || hasPerm('ats.submissions.edit'))
              ? { allowed: true, reason: 'ALLOW_SUB_SALARY_WRITE' }
              : { allowed: false, reason: 'DENY_SUB_SALARY_WRITE' };
          }

          if (nestedCol === 'stageHistory') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.submissions.view')) return { allowed: false, reason: 'DENY_STAGE_HIST_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_STAGE_HIST_READ' }
                : { allowed: false, reason: 'DENY_STAGE_HIST_OUT_OF_SCOPE' };
            }
            if (op === 'create') {
              return writable && (hasPerm('ats.submissions.create') || hasPerm('ats.pipeline.move')) && incomingData?.changedBy === auth.uid
                ? { allowed: true, reason: 'ALLOW_STAGE_HIST_CREATE' }
                : { allowed: false, reason: 'DENY_STAGE_HIST_CREATE' };
            }
            if (op === 'delete') {
              return writable && hasPerm('ats.submissions.delete') && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_STAGE_HIST_DELETE' }
                : { allowed: false, reason: 'DENY_STAGE_HIST_DELETE' };
            }
            return { allowed: false, reason: 'DENY_STAGE_HIST_UPDATE' };
          }

          if (nestedCol === 'comments') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.submissions.view')) return { allowed: false, reason: 'DENY_SUB_COMMENT_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_SUB_COMMENT_READ' }
                : { allowed: false, reason: 'DENY_SUB_COMMENT_OUT_OF_SCOPE' };
            }
            if (op === 'create') {
              return writable && (hasPerm('ats.submissions.create') || hasPerm('ats.submissions.edit') || hasPerm('ats.pipeline.move')) && incomingData?.authorUid === auth.uid
                ? { allowed: true, reason: 'ALLOW_SUB_COMMENT_CREATE' }
                : { allowed: false, reason: 'DENY_SUB_COMMENT_CREATE' };
            }
            if (op === 'delete') {
              return writable && hasPerm('ats.submissions.delete') && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_SUB_COMMENT_DELETE' }
                : { allowed: false, reason: 'DENY_SUB_COMMENT_DELETE' };
            }
            return { allowed: false, reason: 'DENY_SUB_COMMENT_UPDATE' };
          }

          // Phase 2C: AI Screening Reports (strictly internal + ats.screening.view + scope)
          if (nestedCol === 'screeningReports') {
            if (op === 'create' || op === 'delete') {
              return { allowed: false, reason: 'DENY_SCREENING_REPORT_SERVER_WRITE_ONLY' };
            }
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.screening.view')) return { allowed: false, reason: 'DENY_SCREENING_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_SCREENING_REPORT_READ' }
                : { allowed: false, reason: 'DENY_SCREENING_OUT_OF_SCOPE' };
            }
            if (op === 'update') {
              if (!writable || !hasPerm('ats.screening.view') || !existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord)) {
                return { allowed: false, reason: 'DENY_SCREENING_DECISION_UPDATE' };
              }
              const allowedKeys = new Set(['recruiterDecision', 'recruiterDecisionNote', 'recruiterDecidedBy', 'recruiterDecidedAt']);
              if (incomingData && Object.keys(incomingData).some((k) => !allowedKeys.has(k))) {
                return { allowed: false, reason: 'DENY_SCREENING_ILLEGAL_FIELD_UPDATE' };
              }
              return { allowed: true, reason: 'ALLOW_SCREENING_DECISION_UPDATE' };
            }
          }

          // Main submission doc
          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.submissions.view')) return { allowed: false, reason: 'DENY_ATS_SUB_NO_PERM' };
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            return hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_ATS_SUB_READ' }
              : { allowed: false, reason: 'DENY_ATS_SUB_OUT_OF_SCOPE' };
          }
          if (op === 'create') {
            if (!writable || !hasPerm('ats.submissions.create')) {
              return { allowed: false, reason: 'DENY_ATS_SUB_CREATE_NO_PERM' };
            }
            if (!incomingData || incomingData.ownerId !== auth.uid || incomingData.createdBy !== auth.uid) {
              return { allowed: false, reason: 'DENY_ATS_SUB_OWNER_SPOOF' };
            }
            const reqPath = `companies/${companyId}/ats/${atsRoot}/requirements/${String(incomingData.requirementId || '')}`;
            const reqDoc = db.records[reqPath];
            if (!reqDoc) return { allowed: false, reason: 'DENY_ATS_SUB_REQ_NOT_FOUND' };
            if (reqDoc.status !== 'Open') {
              return { allowed: false, reason: 'DENY_ATS_SUB_REQ_NOT_OPEN' };
            }
            const vis = reqDoc.visibility || 'all_recruiters';
            const assignedUids = (reqDoc.assignedRecruiterUids as string[]) || [];
            const assignedTeams = (reqDoc.assignedTeamIds as string[]) || [];
            const canSeeReq =
              admin ||
              vis === 'all_recruiters' ||
              reqDoc.ownerId === auth.uid ||
              assignedUids.includes(auth.uid) ||
              (auth.teamId && assignedTeams.includes(auth.teamId));
            if (!canSeeReq) {
              return { allowed: false, reason: 'DENY_ATS_SUB_REQ_OUT_OF_VISIBILITY' };
            }
            return { allowed: true, reason: 'ALLOW_ATS_SUB_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord)) {
              return { allowed: false, reason: 'DENY_ATS_SUB_UPDATE_SCOPE' };
            }
            return hasPerm('ats.submissions.edit') || hasPerm('ats.pipeline.move') || hasPerm('ats.vendorsubmissions.review') || hasPerm('ats.screening.view')
              ? { allowed: true, reason: 'ALLOW_ATS_SUB_UPDATE' }
              : { allowed: false, reason: 'DENY_ATS_SUB_UPDATE_NO_PERM' };
          }
          if (op === 'delete') {
            if (!writable || !hasPerm('ats.submissions.delete')) {
              return { allowed: false, reason: 'DENY_ATS_SUB_DELETE_NO_PERM' };
            }
            if (!existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord)) {
              return { allowed: false, reason: 'DENY_ATS_SUB_DELETE_SCOPE' };
            }
            return { allowed: true, reason: 'ALLOW_ATS_SUB_DELETE' };
          }
        }

        // Phase 2B: Blind Submission Dedupe Index
        if (atsCol === 'submissionDedupeIndex') {
          if (op === 'list') return { allowed: false, reason: 'DENY_SUB_DEDUPE_LIST' };
          if (op === 'get') {
            return hasPerm('ats.submissions.create')
              ? { allowed: true, reason: 'ALLOW_SUB_DEDUPE_CHECK' }
              : { allowed: false, reason: 'DENY_SUB_DEDUPE_NO_PERM' };
          }
          if (op === 'create' || op === 'update') {
            return writable && hasPerm('ats.submissions.create')
              ? { allowed: true, reason: 'ALLOW_SUB_DEDUPE_WRITE' }
              : { allowed: false, reason: 'DENY_SUB_DEDUPE_WRITE' };
          }
          if (op === 'delete') {
            return writable && hasPerm('ats.submissions.delete')
              ? { allowed: true, reason: 'ALLOW_SUB_DEDUPE_DELETE' }
              : { allowed: false, reason: 'DENY_SUB_DEDUPE_DELETE' };
          }
        }

        // Phase 2B: Interviews & Reminders
        if (atsCol === 'interviews' || atsCol === 'interviewReminders') {
          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.submissions.view')) return { allowed: false, reason: 'DENY_INTERVIEW_NO_PERM' };
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            return hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_INTERVIEW_READ' }
              : { allowed: false, reason: 'DENY_INTERVIEW_OUT_OF_SCOPE' };
          }
          if (op === 'create' || op === 'update') {
            if (!writable || !hasPerm('ats.interviews.manage')) {
              return { allowed: false, reason: 'DENY_INTERVIEW_WRITE_NO_PERM' };
            }
            if (op === 'update' && (!existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord))) {
              return { allowed: false, reason: 'DENY_INTERVIEW_UPDATE_SCOPE' };
            }
            return { allowed: true, reason: 'ALLOW_INTERVIEW_WRITE' };
          }
          if (op === 'delete') {
            return writable && (hasPerm('ats.submissions.delete') || hasPerm('ats.interviews.manage')) && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_INTERVIEW_DELETE' }
              : { allowed: false, reason: 'DENY_INTERVIEW_DELETE' };
          }
        }

        // Phase 2B: Placements (+ split salary & split fees)
        if (atsCol === 'placements') {
          if (nestedCol === 'salary') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.salary.view')) return { allowed: false, reason: 'DENY_PLACEMENT_SALARY_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_PLACEMENT_SALARY_READ' }
                : { allowed: false, reason: 'DENY_PLACEMENT_SALARY_OUT_OF_SCOPE' };
            }
            return writable && hasPerm('ats.placements.manage')
              ? { allowed: true, reason: 'ALLOW_PLACEMENT_SALARY_WRITE' }
              : { allowed: false, reason: 'DENY_PLACEMENT_SALARY_WRITE' };
          }
          if (nestedCol === 'fees') {
            if (op === 'get' || op === 'list') {
              if (!hasPerm('ats.placements.view_fees')) return { allowed: false, reason: 'DENY_PLACEMENT_FEES_NO_PERM' };
              if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
              return hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_PLACEMENT_FEES_READ' }
                : { allowed: false, reason: 'DENY_PLACEMENT_FEES_OUT_OF_SCOPE' };
            }
            return writable && hasPerm('ats.placements.manage') && hasPerm('ats.placements.view_fees')
              ? { allowed: true, reason: 'ALLOW_PLACEMENT_FEES_WRITE' }
              : { allowed: false, reason: 'DENY_PLACEMENT_FEES_WRITE' };
          }

          if (op === 'get' || op === 'list') {
            if (!hasPerm('ats.submissions.view')) return { allowed: false, reason: 'DENY_PLACEMENT_NO_PERM' };
            if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
            return hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_PLACEMENT_READ' }
              : { allowed: false, reason: 'DENY_PLACEMENT_OUT_OF_SCOPE' };
          }
          if (op === 'create' || op === 'update') {
            if (!writable || !hasPerm('ats.placements.manage')) {
              return { allowed: false, reason: 'DENY_PLACEMENT_WRITE_NO_PERM' };
            }
            if (op === 'update' && (!existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord))) {
              return { allowed: false, reason: 'DENY_PLACEMENT_UPDATE_SCOPE' };
            }
            return { allowed: true, reason: 'ALLOW_PLACEMENT_WRITE' };
          }
          return admin && writable
            ? { allowed: true, reason: 'ALLOW_ADMIN_PLACEMENT_DELETE' }
            : { allowed: false, reason: 'DENY_NON_ADMIN_PLACEMENT_DELETE' };
        }

        return { allowed: false, reason: 'DENY_UNKNOWN_ATS_SUBCOLLECTION' };
      }

      // Phase 3A HRMS deep subcollections: companies/{companyId}/hrms/{companyId}_hrms/{col}/...
      if (sub === 'hrms' && parts.length >= 5) {
        const hrmsRoot = parts[3];
        const hrmsCol = parts[4];
        const itemId = parts[5];
        const nestedCol = parts[6];
        if (hrmsRoot !== `${companyId}_hrms`) {
          return { allowed: false, reason: 'DENY_INVALID_HRMS_ROOT' };
        }
        if (vendor) {
          return { allowed: false, reason: 'DENY_VENDOR_HRMS' };
        }
        const existingRecord = db.records[path];
        const hasPerm = (p: string) =>
          admin || Boolean(auth.permissions?.includes(p) || auth.sensitivePermissions?.includes(p));
        const hrAllScope =
          admin ||
          auth.visibilityScope === 'all_company' ||
          hasPerm('hrms.employees.create') ||
          hasPerm('hrms.employees.edit') ||
          hasPerm('hrms.onboarding.manage');
        const canReadEmp = (rec: Record<string, unknown> | undefined) => {
          if (!rec || rec.companyId !== companyId) return false;
          if (hrAllScope) return true;
          if (rec.ownerId === auth.uid || rec.linkedUid === auth.uid) return true;
          if (rec.reportingManagerUid && rec.reportingManagerUid === auth.uid) return true;
          if (auth.visibilityScope === 'department' && auth.departmentId && rec.departmentId === auth.departmentId) {
            return true;
          }
          return false;
        };

        if (hrmsCol === 'settings' || hrmsCol === 'branches' || hrmsCol === 'costCentres' || hrmsCol === 'checklistTemplates') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_CONFIG_READ' };
          return writable && (admin || hasPerm('hrms.employees.edit') || hasPerm('hrms.onboarding.manage'))
            ? { allowed: true, reason: 'ALLOW_HRMS_CONFIG_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_CONFIG_WRITE' };
        }

        if (hrmsCol === 'employees') {
          if (nestedCol === 'sensitive') {
            if (op === 'get') {
              return hasPerm('hrms.sensitive.view')
                ? { allowed: true, reason: 'ALLOW_HRMS_SENSITIVE_READ' }
                : { allowed: false, reason: 'DENY_HRMS_SENSITIVE_NO_PERM' };
            }
            if (op === 'list' || op === 'delete') {
              return { allowed: false, reason: 'DENY_HRMS_SENSITIVE_LIST_OR_DELETE' };
            }
            return writable && (hasPerm('hrms.sensitive.view') || hasPerm('hrms.employees.create') || hasPerm('hrms.employees.edit'))
              ? { allowed: true, reason: 'ALLOW_HRMS_SENSITIVE_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_SENSITIVE_WRITE' };
          }
          if (nestedCol === 'documents') {
            if (op === 'get' || op === 'list') {
              if (!existingRecord || !canReadEmp(existingRecord)) {
                return { allowed: false, reason: 'DENY_HRMS_DOC_SCOPE' };
              }
              if (existingRecord.isSensitive && !hasPerm('hrms.sensitive.view') && !hasPerm('hrms.documents.manage')) {
                return { allowed: false, reason: 'DENY_HRMS_SENSITIVE_DOC' };
              }
              return { allowed: true, reason: 'ALLOW_HRMS_DOC_READ' };
            }
            if (op === 'create') {
              return writable && (hasPerm('hrms.documents.manage') || incomingData?.linkedUid === auth.uid)
                ? { allowed: true, reason: 'ALLOW_HRMS_DOC_CREATE' }
                : { allowed: false, reason: 'DENY_HRMS_DOC_CREATE' };
            }
            if (op === 'delete') {
              return writable && hasPerm('hrms.documents.manage')
                ? { allowed: true, reason: 'ALLOW_HRMS_DOC_DELETE' }
                : { allowed: false, reason: 'DENY_HRMS_DOC_DELETE' };
            }
            return { allowed: false, reason: 'DENY_HRMS_DOC_UPDATE' };
          }
          if (nestedCol === 'history') {
            if (op === 'get' || op === 'list') {
              return hasPerm('hrms.employees.view')
                ? { allowed: true, reason: 'ALLOW_HRMS_HISTORY_READ' }
                : { allowed: false, reason: 'DENY_HRMS_HISTORY_READ' };
            }
            if (op === 'create') {
              return writable && (hasPerm('hrms.employees.create') || hasPerm('hrms.employees.edit') || hasPerm('hrms.onboarding.manage'))
                ? { allowed: true, reason: 'ALLOW_HRMS_HISTORY_CREATE' }
                : { allowed: false, reason: 'DENY_HRMS_HISTORY_CREATE' };
            }
            return { allowed: false, reason: 'DENY_HRMS_HISTORY_IMMUTABLE' };
          }
          if (nestedCol === 'onboarding') {
            if (op === 'get' || op === 'list') {
              return canReadEmp(existingRecord)
                ? { allowed: true, reason: 'ALLOW_HRMS_ONBOARDING_READ' }
                : { allowed: false, reason: 'DENY_HRMS_ONBOARDING_SCOPE' };
            }
            if (op === 'create' || op === 'delete') {
              return writable && (hasPerm('hrms.onboarding.manage') || hasPerm('hrms.employees.create'))
                ? { allowed: true, reason: 'ALLOW_HRMS_ONBOARDING_WRITE' }
                : { allowed: false, reason: 'DENY_HRMS_ONBOARDING_WRITE' };
            }
            return writable && (hasPerm('hrms.onboarding.manage') || existingRecord?.linkedUid === auth.uid || existingRecord?.reportingManagerUid === auth.uid)
              ? { allowed: true, reason: 'ALLOW_HRMS_ONBOARDING_UPDATE' }
              : { allowed: false, reason: 'DENY_HRMS_ONBOARDING_UPDATE' };
          }

          // Main employee doc (NEVER contains sensitive PII)
          const FORBIDDEN_EMP_KEYS = ['dateOfBirth', 'panNumber', 'aadhaarNumber', 'uanNumber', 'bankAccountNumber', 'bankIfsc'];
          if (op === 'get' || op === 'list') {
            if (!hasPerm('hrms.employees.view')) return { allowed: false, reason: 'DENY_HRMS_EMP_NO_PERM' };
            return canReadEmp(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_EMP_READ' }
              : { allowed: false, reason: 'DENY_HRMS_EMP_OUT_OF_SCOPE' };
          }
          if (op === 'create') {
            if (!writable || !hasPerm('hrms.employees.create')) return { allowed: false, reason: 'DENY_HRMS_EMP_CREATE' };
            if (incomingData && FORBIDDEN_EMP_KEYS.some((k) => k in incomingData)) {
              return { allowed: false, reason: 'DENY_HRMS_SENSITIVE_FIELD_IN_MAIN_DOC' };
            }
            return { allowed: true, reason: 'ALLOW_HRMS_EMP_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !hasPerm('hrms.employees.edit')) return { allowed: false, reason: 'DENY_HRMS_EMP_UPDATE' };
            if (incomingData && FORBIDDEN_EMP_KEYS.some((k) => k in incomingData)) {
              return { allowed: false, reason: 'DENY_HRMS_SENSITIVE_FIELD_IN_MAIN_DOC' };
            }
            return { allowed: true, reason: 'ALLOW_HRMS_EMP_UPDATE' };
          }
          if (op === 'delete') {
            return writable && hasPerm('hrms.employees.delete')
              ? { allowed: true, reason: 'ALLOW_HRMS_EMP_DELETE' }
              : { allowed: false, reason: 'DENY_HRMS_EMP_DELETE' };
          }
        }

        if (hrmsCol === 'offboardings') {
          if (op === 'get' || op === 'list') {
            return hasPerm('hrms.onboarding.manage') || existingRecord?.linkedUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_HRMS_OFFBOARDING_READ' }
              : { allowed: false, reason: 'DENY_HRMS_OFFBOARDING_READ' };
          }
          if (op === 'create' || op === 'update') {
            return writable && hasPerm('hrms.onboarding.manage')
              ? { allowed: true, reason: 'ALLOW_HRMS_OFFBOARDING_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_OFFBOARDING_WRITE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_OFFBOARDING_DELETE' };
        }

        if (hrmsCol === 'changeRequests') {
          if (op === 'get' || op === 'list') {
            return hrAllScope || existingRecord?.requesterUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_HRMS_CR_READ' }
              : { allowed: false, reason: 'DENY_HRMS_CR_READ' };
          }
          if (op === 'create') {
            return writable && incomingData?.requesterUid === auth.uid && incomingData?.status === 'pending'
              ? { allowed: true, reason: 'ALLOW_HRMS_CR_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_CR_CREATE' };
          }
          if (op === 'update') {
            return writable && (admin || hasPerm('hrms.employees.edit'))
              ? { allowed: true, reason: 'ALLOW_HRMS_CR_DECIDE' }
              : { allowed: false, reason: 'DENY_HRMS_CR_DECIDE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_CR_DELETE' };
        }

        if (hrmsCol === 'announcements' || hrmsCol === 'policies') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_COMM_READ' };
          if (op === 'create' || op === 'delete') {
            return writable && (admin || hasPerm('hrms.announcements.manage') || (hrmsCol === 'policies' && hasPerm('hrms.documents.manage')))
              ? { allowed: true, reason: 'ALLOW_HRMS_COMM_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_COMM_WRITE' };
          }
          if (op === 'update') {
            const ackKey = hrmsCol === 'announcements' ? 'acknowledgedUids' : 'acknowledgements';
            const keys = incomingData ? Object.keys(incomingData) : [];
            const ackOnly = keys.length > 0 && keys.every((k) => k === ackKey || k === 'updatedAt');
            return writable && (admin || hasPerm('hrms.announcements.manage') || ackOnly)
              ? { allowed: true, reason: 'ALLOW_HRMS_COMM_UPDATE' }
              : { allowed: false, reason: 'DENY_HRMS_COMM_UPDATE' };
          }
        }

        // Phase 3B HRMS time/attendance/leave/timesheet subcollections
        const timeAllScope =
          admin ||
          auth.visibilityScope === 'all_company' ||
          hasPerm('hrms.attendance.manage') ||
          hasPerm('hrms.leave.manage_policies') ||
          hasPerm('hrms.shifts.manage') ||
          hasPerm('hrms.employees.create') ||
          hasPerm('hrms.employees.edit');
        const canReadTimeRec = (rec: Record<string, unknown> | undefined) => {
          if (!rec || rec.companyId !== companyId) return false;
          if (timeAllScope) return true;
          return (
            rec.ownerId === auth.uid ||
            rec.linkedUid === auth.uid ||
            rec.requesterUid === auth.uid ||
            Boolean(rec.reportingManagerUid && rec.reportingManagerUid === auth.uid)
          );
        };
        const isMgrOrHrFor = (rec: Record<string, unknown> | undefined, permKey: string) => {
          if (!rec) return false;
          if (timeAllScope) return true;
          if (rec.reportingManagerUid && rec.reportingManagerUid === auth.uid) return true;
          return hasPerm(permKey) && Boolean(rec.reportingManagerUid && rec.reportingManagerUid === auth.uid);
        };

        if (hrmsCol === 'shifts' || hrmsCol === 'shiftAssignments') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_SHIFT_READ' };
          return writable && (admin || hasPerm('hrms.shifts.manage'))
            ? { allowed: true, reason: 'ALLOW_HRMS_SHIFT_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_SHIFT_WRITE' };
        }
        if (hrmsCol === 'holidays' || hrmsCol === 'leavePolicies') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_LEAVE_CONFIG_READ' };
          return writable && (admin || hasPerm('hrms.leave.manage_policies') || (hrmsCol === 'holidays' && hasPerm('hrms.attendance.manage')))
            ? { allowed: true, reason: 'ALLOW_HRMS_LEAVE_CONFIG_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_LEAVE_CONFIG_WRITE' };
        }
        if (hrmsCol === 'attendance') {
          if (op === 'get' || op === 'list') {
            return canReadTimeRec(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_ATT_READ' }
              : { allowed: false, reason: 'DENY_HRMS_ATT_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && (timeAllScope || incomingData?.ownerId === auth.uid || incomingData?.linkedUid === auth.uid)
              ? { allowed: true, reason: 'ALLOW_HRMS_ATT_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_ATT_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord?.companyId === companyId && (timeAllScope || hasPerm('hrms.attendance.approve') || existingRecord?.ownerId === auth.uid || existingRecord?.linkedUid === auth.uid)
              ? { allowed: true, reason: 'ALLOW_HRMS_ATT_UPDATE' }
              : { allowed: false, reason: 'DENY_HRMS_ATT_UPDATE' };
          }
          return writable && (admin || hasPerm('hrms.attendance.manage'))
            ? { allowed: true, reason: 'ALLOW_HRMS_ATT_DELETE' }
            : { allowed: false, reason: 'DENY_HRMS_ATT_DELETE' };
        }
        if (hrmsCol === 'regularisations' || hrmsCol === 'leaveRequests') {
          const permKey = hrmsCol === 'regularisations' ? 'hrms.attendance.approve' : 'hrms.leave.approve';
          if (op === 'get' || op === 'list') {
            return canReadTimeRec(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_WF_READ' }
              : { allowed: false, reason: 'DENY_HRMS_WF_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.requesterUid === auth.uid && incomingData?.status === 'pending_manager'
              ? { allowed: true, reason: 'ALLOW_HRMS_WF_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_WF_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || existingRecord.companyId !== companyId) {
              return { allowed: false, reason: 'DENY_HRMS_WF_UPDATE' };
            }
            const nextStatus = String(incomingData?.status || '');
            if (existingRecord.requesterUid === auth.uid) {
              return nextStatus === 'cancelled' || nextStatus === 'withdrawn'
                ? { allowed: true, reason: 'ALLOW_HRMS_WF_CANCEL_OWN' }
                : { allowed: false, reason: 'DENY_HRMS_SELF_APPROVAL' };
            }
            return isMgrOrHrFor(existingRecord, permKey) && ['pending_hr', 'approved', 'rejected'].includes(nextStatus)
              ? { allowed: true, reason: 'ALLOW_HRMS_WF_DECIDE' }
              : { allowed: false, reason: 'DENY_HRMS_WF_DECIDE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_WF_DELETE' };
        }
        if (hrmsCol === 'leaveBalances' || hrmsCol === 'leaveLedger') {
          if (op === 'get' || op === 'list') {
            return canReadTimeRec(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_BAL_READ' }
              : { allowed: false, reason: 'DENY_HRMS_BAL_SCOPE' };
          }
          if (op === 'delete' || (hrmsCol === 'leaveLedger' && op === 'update')) {
            return { allowed: false, reason: 'DENY_HRMS_LEDGER_IMMUTABLE' };
          }
          return writable && (admin || hasPerm('hrms.leave.manage_policies') || hasPerm('hrms.leave.approve'))
            ? { allowed: true, reason: 'ALLOW_HRMS_BAL_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_BAL_WRITE' };
        }
        if (hrmsCol === 'projects') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_PROJECT_READ' };
          return writable && (admin || hasPerm('hrms.timesheets.approve') || hasPerm('hrms.employees.edit'))
            ? { allowed: true, reason: 'ALLOW_HRMS_PROJECT_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_PROJECT_WRITE' };
        }
        if (hrmsCol === 'timesheets') {
          if (op === 'get' || op === 'list') {
            return canReadTimeRec(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_TS_READ' }
              : { allowed: false, reason: 'DENY_HRMS_TS_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.requesterUid === auth.uid && incomingData?.isLocked === false && ['draft', 'submitted'].includes(String(incomingData?.status))
              ? { allowed: true, reason: 'ALLOW_HRMS_TS_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_TS_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || existingRecord.companyId !== companyId) {
              return { allowed: false, reason: 'DENY_HRMS_TS_UPDATE' };
            }
            if (existingRecord.isLocked === true || existingRecord.status === 'locked') {
              return { allowed: false, reason: 'DENY_HRMS_TS_LOCKED' };
            }
            const nextStatus = String(incomingData?.status || '');
            if (existingRecord.requesterUid === auth.uid) {
              if (['approved', 'rejected'].includes(nextStatus)) {
                return { allowed: false, reason: 'DENY_HRMS_TS_SELF_APPROVAL' };
              }
              return ['draft', 'submitted'].includes(nextStatus) && incomingData?.isLocked === false
                ? { allowed: true, reason: 'ALLOW_HRMS_TS_EDIT_OWN' }
                : { allowed: false, reason: 'DENY_HRMS_TS_EDIT_OWN' };
            }
            if (isMgrOrHrFor(existingRecord, 'hrms.timesheets.approve') && ['approved', 'rejected', 'locked'].includes(nextStatus)) {
              return { allowed: true, reason: 'ALLOW_HRMS_TS_DECIDE' };
            }
            if (timeAllScope && nextStatus === 'locked' && incomingData?.isLocked === true) {
              return { allowed: true, reason: 'ALLOW_HRMS_TS_LOCK' };
            }
            return { allowed: false, reason: 'DENY_HRMS_TS_UPDATE_DENIED' };
          }
          return { allowed: false, reason: 'DENY_HRMS_TS_DELETE' };
        }
        if (hrmsCol === 'timesheetLocks') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_LOCK_READ' };
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && (admin || hasPerm('hrms.timesheets.approve') || hasPerm('hrms.attendance.manage'))
              ? { allowed: true, reason: 'ALLOW_HRMS_LOCK_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_LOCK_CREATE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_LOCK_IMMUTABLE' };
        }

        // =====================================================================
        // PHASE 3C: PERFORMANCE, EXPENSES, HELPDESK, ASSETS, LEARNING & PULSE
        // =====================================================================
        const perfHr = admin || hasPerm('hrms.performance.manage') || hasPerm('hrms.employees.create');
        const expenseFinance = admin || hasPerm('hrms.expenses.approve_finance');
        const helpdeskAgent = admin || hasPerm('hrms.helpdesk.manage');
        const assetMgr = admin || hasPerm('hrms.assets.manage');
        const learningMgr = admin || hasPerm('hrms.learning.manage');
        const engagementMgr = admin || hasPerm('hrms.engagement.manage');

        if (hrmsCol === 'goals') {
          const existingRecord = db.records[path];
          const canSeeGoal = (rec: Record<string, unknown> | undefined) => {
            if (!rec || rec.companyId !== companyId) return false;
            if (rec.level === 'company') return true;
            if (rec.level === 'department') return perfHr || (Boolean(auth.departmentId) && rec.departmentId === auth.departmentId);
            return perfHr || rec.ownerId === auth.uid || rec.linkedUid === auth.uid || rec.reportingManagerUid === auth.uid;
          };
          if (op === 'get' || op === 'list') {
            return canSeeGoal(existingRecord)
              ? { allowed: true, reason: 'ALLOW_HRMS_GOAL_READ' }
              : { allowed: false, reason: 'DENY_HRMS_GOAL_SCOPE' };
          }
          if (op === 'create') {
            const ok = writable && incomingData?.companyId === companyId && (
              perfHr
              || (incomingData?.level === 'individual' && incomingData?.ownerId === auth.uid)
              || (incomingData?.level === 'department' && hasPerm('hrms.performance.manage'))
            );
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_GOAL_CREATE' } : { allowed: false, reason: 'DENY_HRMS_GOAL_CREATE' };
          }
          if (op === 'update') {
            const ok = writable && existingRecord?.companyId === companyId && (
              perfHr || existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid || existingRecord.reportingManagerUid === auth.uid
            );
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_GOAL_UPDATE' } : { allowed: false, reason: 'DENY_HRMS_GOAL_UPDATE' };
          }
          return writable && (perfHr || (existingRecord?.level === 'individual' && existingRecord?.ownerId === auth.uid))
            ? { allowed: true, reason: 'ALLOW_HRMS_GOAL_DELETE' }
            : { allowed: false, reason: 'DENY_HRMS_GOAL_DELETE' };
        }

        if (hrmsCol === 'performanceTemplates' || hrmsCol === 'reviewCycles') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_PERF_CONFIG_READ' };
          if (hrmsCol === 'reviewCycles' && op === 'delete') return { allowed: false, reason: 'DENY_HRMS_CYCLE_DELETE' };
          return writable && perfHr
            ? { allowed: true, reason: 'ALLOW_HRMS_PERF_CONFIG_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_PERF_CONFIG_WRITE' };
        }

        if (hrmsCol === 'reviews') {
          const existingRecord = db.records[path];
          if (nestedCol === 'managerRating') {
            if (op === 'list') {
              return perfHr
                ? { allowed: true, reason: 'ALLOW_HRMS_MR_LIST_HR' }
                : { allowed: false, reason: 'DENY_HRMS_MR_LIST' };
            }
            if (op === 'get') {
              if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_MR_NOT_FOUND' };
              if (perfHr || existingRecord.reportingManagerUid === auth.uid) {
                return { allowed: true, reason: 'ALLOW_HRMS_MR_READ_MGR_OR_HR' };
              }
              if ((existingRecord.linkedUid === auth.uid || existingRecord.ownerId === auth.uid) && existingRecord.isPublished === true) {
                return { allowed: true, reason: 'ALLOW_HRMS_MR_READ_PUBLISHED' };
              }
              return { allowed: false, reason: 'DENY_HRMS_MANAGER_RATING_UNPUBLISHED' };
            }
            if (op === 'create') {
              return writable && incomingData?.companyId === companyId && (perfHr || (incomingData?.reportingManagerUid === auth.uid && incomingData?.isPublished === false))
                ? { allowed: true, reason: 'ALLOW_HRMS_MR_CREATE' }
                : { allowed: false, reason: 'DENY_HRMS_MR_CREATE' };
            }
            if (op === 'update') {
              return writable && existingRecord?.companyId === companyId && (perfHr || (existingRecord.reportingManagerUid === auth.uid && existingRecord.isPublished === false && incomingData?.isPublished === false))
                ? { allowed: true, reason: 'ALLOW_HRMS_MR_UPDATE' }
                : { allowed: false, reason: 'DENY_HRMS_MR_UPDATE' };
            }
            return { allowed: false, reason: 'DENY_HRMS_MR_DELETE' };
          }
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_REVIEW_NOT_FOUND' };
            const ok = perfHr || existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid || existingRecord.reportingManagerUid === auth.uid;
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_REVIEW_READ' } : { allowed: false, reason: 'DENY_HRMS_REVIEW_SCOPE' };
          }
          if (op === 'create') {
            if (incomingData && ('managerRating' in incomingData || 'calibratedRating' in incomingData)) {
              return { allowed: false, reason: 'DENY_HRMS_RATING_ON_MAIN_DOC' };
            }
            return writable && incomingData?.companyId === companyId && perfHr
              ? { allowed: true, reason: 'ALLOW_HRMS_REVIEW_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_REVIEW_CREATE' };
          }
          if (op === 'update') {
            if (incomingData && ('managerRating' in incomingData || 'calibratedRating' in incomingData)) {
              return { allowed: false, reason: 'DENY_HRMS_RATING_ON_MAIN_DOC' };
            }
            const ok = writable && existingRecord?.companyId === companyId && (
              perfHr || existingRecord.reportingManagerUid === auth.uid || existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid
            );
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_REVIEW_UPDATE' } : { allowed: false, reason: 'DENY_HRMS_REVIEW_UPDATE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_REVIEW_DELETE' };
        }

        if (hrmsCol === 'oneOnOnes' || hrmsCol === 'feedbackRequests' || hrmsCol === 'pips') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_3C_NOT_FOUND' };
            const ok = perfHr
              || existingRecord.ownerId === auth.uid
              || existingRecord.linkedUid === auth.uid
              || existingRecord.reportingManagerUid === auth.uid
              || existingRecord.requesterUid === auth.uid
              || existingRecord.reviewerUid === auth.uid
              || existingRecord.subjectUid === auth.uid;
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_PERF_COLLAB_READ' } : { allowed: false, reason: 'DENY_HRMS_PERF_COLLAB_SCOPE' };
          }
          if (op === 'create' || op === 'update') {
            return writable && (incomingData?.companyId === companyId || existingRecord?.companyId === companyId)
              ? { allowed: true, reason: 'ALLOW_HRMS_PERF_COLLAB_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_PERF_COLLAB_WRITE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_PERF_COLLAB_DELETE' };
        }

        if (hrmsCol === 'expensePolicies') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_EP_READ' };
          return writable && expenseFinance
            ? { allowed: true, reason: 'ALLOW_HRMS_EP_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_EP_WRITE' };
        }

        if (hrmsCol === 'expenseAdvances') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_ADV_NOT_FOUND' };
            return existingRecord.requesterUid === auth.uid || existingRecord.reportingManagerUid === auth.uid || expenseFinance
              ? { allowed: true, reason: 'ALLOW_HRMS_ADV_READ' }
              : { allowed: false, reason: 'DENY_HRMS_ADV_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.requesterUid === auth.uid && incomingData?.status === 'pending_manager'
              ? { allowed: true, reason: 'ALLOW_HRMS_ADV_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_ADV_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || existingRecord.requesterUid === auth.uid) {
              return { allowed: false, reason: 'DENY_HRMS_ADV_SELF_APPROVAL' };
            }
            const next = String(incomingData?.status || '');
            if (existingRecord.status === 'pending_manager' && ['pending_finance', 'rejected'].includes(next) && (expenseFinance || existingRecord.reportingManagerUid === auth.uid || hasPerm('hrms.expenses.approve_manager'))) {
              return { allowed: true, reason: 'ALLOW_HRMS_ADV_MGR_DECIDE' };
            }
            if (existingRecord.status === 'pending_finance' && ['disbursed', 'rejected'].includes(next) && expenseFinance) {
              return { allowed: true, reason: 'ALLOW_HRMS_ADV_FIN_DECIDE' };
            }
            if (existingRecord.status === 'disbursed' && next === 'settled' && expenseFinance) {
              return { allowed: true, reason: 'ALLOW_HRMS_ADV_SETTLE' };
            }
            return { allowed: false, reason: 'DENY_HRMS_ADV_TRANSITION' };
          }
          return { allowed: false, reason: 'DENY_HRMS_ADV_DELETE' };
        }

        if (hrmsCol === 'expenseClaims') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_EXP_NOT_FOUND' };
            const ok = existingRecord.requesterUid === auth.uid || existingRecord.reportingManagerUid === auth.uid || expenseFinance || hasPerm('hrms.expenses.approve_manager');
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_EXP_READ' } : { allowed: false, reason: 'DENY_HRMS_EXP_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.requesterUid === auth.uid && incomingData?.ownerId === auth.uid && ['draft', 'pending_manager'].includes(String(incomingData?.status))
              ? { allowed: true, reason: 'ALLOW_HRMS_EXP_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_EXP_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_EXP_UPDATE' };
            const nextStatus = String(incomingData?.status || '');
            if (existingRecord.requesterUid === auth.uid) {
              if (existingRecord.status === 'draft' && ['draft', 'pending_manager', 'cancelled'].includes(nextStatus)) {
                return { allowed: true, reason: 'ALLOW_HRMS_EXP_OWNER_EDIT' };
              }
              if (existingRecord.status === 'pending_manager' && nextStatus === 'cancelled') {
                return { allowed: true, reason: 'ALLOW_HRMS_EXP_OWNER_CANCEL' };
              }
              return { allowed: false, reason: 'DENY_HRMS_EXP_SELF_APPROVAL' };
            }
            if (existingRecord.status === 'pending_manager') {
              const isMgr = admin || existingRecord.reportingManagerUid === auth.uid || hasPerm('hrms.expenses.approve_manager');
              if (!isMgr) return { allowed: false, reason: 'DENY_HRMS_EXP_NOT_MANAGER' };
              if (nextStatus === 'rejected') return { allowed: true, reason: 'ALLOW_HRMS_EXP_MGR_REJECT' };
              if (existingRecord.requiresFinanceApproval === true && nextStatus === 'pending_finance') {
                return { allowed: true, reason: 'ALLOW_HRMS_EXP_MGR_TO_FINANCE' };
              }
              if (existingRecord.requiresFinanceApproval === false && nextStatus === 'approved') {
                return { allowed: true, reason: 'ALLOW_HRMS_EXP_MGR_APPROVE' };
              }
              return { allowed: false, reason: 'DENY_HRMS_EXP_SKIPPED_STEP' };
            }
            if (existingRecord.status === 'pending_finance') {
              if (!expenseFinance) return { allowed: false, reason: 'DENY_HRMS_EXP_NOT_FINANCE' };
              return ['approved', 'rejected'].includes(nextStatus)
                ? { allowed: true, reason: 'ALLOW_HRMS_EXP_FIN_DECIDE' }
                : { allowed: false, reason: 'DENY_HRMS_EXP_SKIPPED_STEP' };
            }
            if (existingRecord.status === 'approved' && nextStatus === 'paid') {
              return expenseFinance
                ? { allowed: true, reason: 'ALLOW_HRMS_EXP_PAY' }
                : { allowed: false, reason: 'DENY_HRMS_EXP_PAY' };
            }
            return { allowed: false, reason: 'DENY_HRMS_EXP_INVALID_TRANSITION' };
          }
          if (op === 'delete') {
            return writable && existingRecord?.requesterUid === auth.uid && existingRecord?.status === 'draft'
              ? { allowed: true, reason: 'ALLOW_HRMS_EXP_DELETE_DRAFT' }
              : { allowed: false, reason: 'DENY_HRMS_EXP_DELETE' };
          }
        }

        if (hrmsCol === 'helpdeskTickets') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_TICKET_NOT_FOUND' };
            const ok = existingRecord.requesterUid === auth.uid || existingRecord.ownerId === auth.uid || existingRecord.reportingManagerUid === auth.uid || existingRecord.assigneeUid === auth.uid || helpdeskAgent;
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_TICKET_READ' } : { allowed: false, reason: 'DENY_HRMS_TICKET_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.requesterUid === auth.uid && incomingData?.ownerId === auth.uid
              ? { allowed: true, reason: 'ALLOW_HRMS_TICKET_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_TICKET_CREATE' };
          }
          if (op === 'update') {
            const ok = writable && existingRecord?.companyId === companyId && (existingRecord.requesterUid === auth.uid || existingRecord.assigneeUid === auth.uid || existingRecord.reportingManagerUid === auth.uid || helpdeskAgent);
            return ok ? { allowed: true, reason: 'ALLOW_HRMS_TICKET_UPDATE' } : { allowed: false, reason: 'DENY_HRMS_TICKET_UPDATE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_TICKET_DELETE' };
        }

        if (hrmsCol === 'kbArticles' || hrmsCol === 'catalogueItems') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_HD_REF_READ' };
          return writable && helpdeskAgent
            ? { allowed: true, reason: 'ALLOW_HRMS_HD_REF_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_HD_REF_WRITE' };
        }

        if (hrmsCol === 'assets') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_ASSET_NOT_FOUND' };
            return assetMgr || hasPerm('hrms.assets.view') || existingRecord.assignedEmployeeUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_HRMS_ASSET_READ' }
              : { allowed: false, reason: 'DENY_HRMS_ASSET_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && assetMgr
              ? { allowed: true, reason: 'ALLOW_HRMS_ASSET_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_ASSET_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord?.companyId === companyId && (assetMgr || existingRecord.assignedEmployeeUid === auth.uid)
              ? { allowed: true, reason: 'ALLOW_HRMS_ASSET_UPDATE' }
              : { allowed: false, reason: 'DENY_HRMS_ASSET_UPDATE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_ASSET_DELETE' };
        }

        if (hrmsCol === 'courses') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_COURSE_READ' };
          return writable && learningMgr
            ? { allowed: true, reason: 'ALLOW_HRMS_COURSE_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_COURSE_WRITE' };
        }

        if (hrmsCol === 'courseAssignments') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_CA_NOT_FOUND' };
            return existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid || existingRecord.reportingManagerUid === auth.uid || learningMgr
              ? { allowed: true, reason: 'ALLOW_HRMS_CA_READ' }
              : { allowed: false, reason: 'DENY_HRMS_CA_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && learningMgr
              ? { allowed: true, reason: 'ALLOW_HRMS_CA_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_CA_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord?.companyId === companyId && (learningMgr || existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid)
              ? { allowed: true, reason: 'ALLOW_HRMS_CA_UPDATE' }
              : { allowed: false, reason: 'DENY_HRMS_CA_UPDATE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_CA_DELETE' };
        }

        if (hrmsCol === 'employeeSkills') {
          const existingRecord = db.records[path];
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) return { allowed: false, reason: 'DENY_HRMS_SKILL_NOT_FOUND' };
            return existingRecord.ownerId === auth.uid || existingRecord.linkedUid === auth.uid || existingRecord.reportingManagerUid === auth.uid || learningMgr || perfHr
              ? { allowed: true, reason: 'ALLOW_HRMS_SKILL_READ' }
              : { allowed: false, reason: 'DENY_HRMS_SKILL_SCOPE' };
          }
          if (op === 'create' || op === 'update') {
            return writable && (incomingData?.companyId === companyId || existingRecord?.companyId === companyId)
              ? { allowed: true, reason: 'ALLOW_HRMS_SKILL_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_SKILL_WRITE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_SKILL_DELETE' };
        }

        if (hrmsCol === 'surveys') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_SURVEY_READ' };
          if (op === 'create' || op === 'delete') {
            return writable && engagementMgr
              ? { allowed: true, reason: 'ALLOW_HRMS_SURVEY_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_SURVEY_WRITE' };
          }
          return writable && (engagementMgr || (db.records[path]?.status === 'open'))
            ? { allowed: true, reason: 'ALLOW_HRMS_SURVEY_UPDATE' }
            : { allowed: false, reason: 'DENY_HRMS_SURVEY_UPDATE' };
        }

        if (hrmsCol === 'surveyParticipation') {
          if (op === 'list' || op === 'update' || op === 'delete') {
            return { allowed: false, reason: 'DENY_HRMS_PARTICIPATION_TRACE' };
          }
          if (op === 'get') {
            return itemId.endsWith(`_${auth.uid}`)
              ? { allowed: true, reason: 'ALLOW_HRMS_PARTICIPATION_OWN' }
              : { allowed: false, reason: 'DENY_HRMS_PARTICIPATION_OTHER' };
          }
          const keys = Object.keys(incomingData || {}).sort();
          const expectedId = `${String(incomingData?.surveyId || '')}_${auth.uid}`;
          const validKeys = keys.length === 3 && keys[0] === 'companyId' && keys[1] === 'responded' && keys[2] === 'surveyId';
          return writable && itemId === expectedId && validKeys && incomingData?.companyId === companyId && incomingData?.responded === true
            ? { allowed: true, reason: 'ALLOW_HRMS_PARTICIPATION_CREATE' }
            : { allowed: false, reason: 'DENY_HRMS_PARTICIPATION_INVALID' };
        }

        if (hrmsCol === 'surveyResponses') {
          if (op === 'update' || op === 'delete') {
            return { allowed: false, reason: 'DENY_HRMS_SURVEY_RESPONSE_IMMUTABLE' };
          }
          if (op === 'get' || op === 'list') {
            return engagementMgr
              ? { allowed: true, reason: 'ALLOW_HRMS_SURVEY_AGG_READ' }
              : { allowed: false, reason: 'DENY_HRMS_SURVEY_RAW_READ' };
          }
          // STRICT ANONYMITY: allow ONLY ['answers', 'companyId', 'submittedDay', 'surveyId'] — ZERO user identifiers!
          const keys = Object.keys(incomingData || {}).sort();
          const expected = ['answers', 'companyId', 'submittedDay', 'surveyId'];
          const exactOnly = keys.length === expected.length && keys.every((k, i) => k === expected[i]);
          if (!exactOnly) {
            return { allowed: false, reason: 'DENY_HRMS_ANONYMOUS_IDENTITY_LEAK' };
          }
          return writable && incomingData?.companyId === companyId && typeof incomingData?.submittedDay === 'string' && typeof incomingData?.answers === 'object'
            ? { allowed: true, reason: 'ALLOW_HRMS_SURVEY_RESPONSE_CREATE' }
            : { allowed: false, reason: 'DENY_HRMS_SURVEY_RESPONSE_INVALID' };
        }

        if (hrmsCol === 'kudos') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_HRMS_KUDOS_READ' };
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && incomingData?.fromUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_HRMS_KUDOS_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_KUDOS_CREATE' };
          }
          if (op === 'update') {
            return writable ? { allowed: true, reason: 'ALLOW_HRMS_KUDOS_LIKE' } : { allowed: false, reason: 'DENY_HRMS_KUDOS_LIKE' };
          }
          return { allowed: false, reason: 'DENY_HRMS_KUDOS_DELETE' };
        }

        // Phase 3D: Payroll Foundations (strict salary isolation, maker-checker, locked-run immutability)
        const payrollViewer = admin || hasPerm('hrms.payroll.view') || hasPerm('hrms.payroll.manage') || hasPerm('hrms.payroll.approve');
        const payrollMaker = admin || hasPerm('hrms.payroll.manage');
        const payrollChecker = admin || hasPerm('hrms.payroll.approve');
        const salaryViewer = admin || hasPerm('hrms.salary.view') || hasPerm('hrms.payroll.manage') || hasPerm('hrms.payroll.approve');

        if (hrmsCol === 'payrollComponents' || hrmsCol === 'salaryTemplates') {
          if (op === 'get' || op === 'list') {
            return payrollViewer || salaryViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_CFG_READ' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_CFG_READ' };
          }
          return writable && payrollMaker
            ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_CFG_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_PAYROLL_CFG_WRITE' };
        }

        if (hrmsCol === 'statutoryConfig') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_HRMS_STATUTORY_DELETE' };
          if (op === 'get' || op === 'list') {
            return payrollViewer || salaryViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_STATUTORY_READ' }
              : { allowed: false, reason: 'DENY_HRMS_STATUTORY_READ' };
          }
          return writable && payrollMaker
            ? { allowed: true, reason: 'ALLOW_HRMS_STATUTORY_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_STATUTORY_WRITE' };
        }

        if (hrmsCol === 'salaryAssignments') {
          if (nestedCol === 'revisions') {
            if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_HRMS_SALARY_REV_IMMUTABLE' };
            if (op === 'get' || op === 'list') {
              return salaryViewer
                ? { allowed: true, reason: 'ALLOW_HRMS_SALARY_REV_READ' }
                : { allowed: false, reason: 'DENY_HRMS_SALARY_REV_READ' };
            }
            return writable && payrollMaker && incomingData?.companyId === companyId
              ? { allowed: true, reason: 'ALLOW_HRMS_SALARY_REV_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_SALARY_REV_CREATE' };
          }
          if (op === 'delete') return { allowed: false, reason: 'DENY_HRMS_SALARY_DELETE' };
          if (op === 'get' || op === 'list') {
            return salaryViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_SALARY_READ' }
              : { allowed: false, reason: 'DENY_HRMS_SALARY_READ' };
          }
          return writable && payrollMaker && incomingData?.companyId === companyId
            ? { allowed: true, reason: 'ALLOW_HRMS_SALARY_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_SALARY_WRITE' };
        }

        if (hrmsCol === 'payrollAdjustments') {
          if (op === 'get' || op === 'list') {
            return payrollViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_ADJ_READ' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_ADJ_READ' };
          }
          return writable && payrollMaker
            ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_ADJ_WRITE' }
            : { allowed: false, reason: 'DENY_HRMS_PAYROLL_ADJ_WRITE' };
        }

        if (hrmsCol === 'payrollRuns') {
          if (nestedCol === 'lines') {
            const parentRunPath = `companies/${companyId}/hrms/${hrmsRoot}/payrollRuns/${itemId}`;
            const parentRun = db.records[parentRunPath];
            if (op === 'get' || op === 'list') {
              return payrollViewer || salaryViewer
                ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_LINE_READ' }
                : { allowed: false, reason: 'DENY_HRMS_PAYROLL_LINE_READ' };
            }
            const parentEditable = parentRun?.status === 'draft' || parentRun?.status === 'pending_approval';
            if (!parentEditable) {
              return { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_LOCKED' };
            }
            return writable && payrollMaker
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_LINE_WRITE' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_LINE_WRITE' };
          }
          if (op === 'delete') return { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_DELETE' };
          if (op === 'get' || op === 'list') {
            return payrollViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_RUN_READ' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_READ' };
          }
          if (op === 'create') {
            const validInit = incomingData?.status === 'draft' || incomingData?.status === 'pending_approval';
            return writable && payrollMaker && incomingData?.companyId === companyId && incomingData?.preparedByUid === auth.uid && validInit
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_RUN_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || existingRecord.companyId !== companyId) {
              return { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_UPDATE' };
            }
            const prevStatus = String(existingRecord.status || '');
            const nextStatus = String(incomingData?.status ?? prevStatus);
            const preparedBy = String(existingRecord.preparedByUid || '');
            if (incomingData?.preparedByUid !== undefined && String(incomingData.preparedByUid) !== preparedBy) {
              return { allowed: false, reason: 'DENY_HRMS_PREPARER_SPOOF' };
            }
            // Locked run: ONLY checker unlocking to draft WITH logged reason (>= 5 chars)
            if (prevStatus === 'locked') {
              const reason = typeof incomingData?.unlockReason === 'string' ? incomingData.unlockReason.trim() : '';
              return nextStatus === 'draft' && payrollChecker && reason.length >= 5
                ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_UNLOCK_WITH_REASON' }
                : { allowed: false, reason: 'DENY_HRMS_PAYROLL_RUN_LOCKED' };
            }
            // Maker-checker approval: preparer can NEVER approve/reject/lock own pending run (even Admin!)
            if (prevStatus === 'pending_approval' && ['approved', 'locked', 'rejected'].includes(nextStatus)) {
              if (preparedBy === auth.uid) {
                return { allowed: false, reason: 'DENY_HRMS_SELF_APPROVAL_MAKER_CHECKER' };
              }
              return payrollChecker
                ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_APPROVE' }
                : { allowed: false, reason: 'DENY_HRMS_PAYROLL_APPROVE' };
            }
            if (prevStatus === 'approved' && nextStatus === 'locked') {
              return payrollChecker || payrollMaker
                ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_LOCK' }
                : { allowed: false, reason: 'DENY_HRMS_PAYROLL_LOCK' };
            }
            if (['draft', 'rejected'].includes(prevStatus) && ['draft', 'pending_approval'].includes(nextStatus)) {
              return payrollMaker
                ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_DRAFT_EDIT' }
                : { allowed: false, reason: 'DENY_HRMS_PAYROLL_DRAFT_EDIT' };
            }
            return { allowed: false, reason: 'DENY_HRMS_PAYROLL_INVALID_TRANSITION' };
          }
        }

        if (hrmsCol === 'payslips') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_HRMS_PAYSLIP_DELETE' };
          if (op === 'get' || op === 'list') {
            if (!existingRecord || existingRecord.companyId !== companyId) {
              return { allowed: false, reason: 'DENY_HRMS_PAYSLIP_NOT_FOUND' };
            }
            const allowed = salaryViewer || payrollViewer || existingRecord.linkedUid === auth.uid || existingRecord.ownerId === auth.uid;
            return allowed
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYSLIP_READ' }
              : { allowed: false, reason: 'DENY_HRMS_PAYSLIP_SCOPE' };
          }
          if (op === 'create') {
            return writable && (payrollMaker || payrollChecker) && incomingData?.companyId === companyId
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYSLIP_CREATE' }
              : { allowed: false, reason: 'DENY_HRMS_PAYSLIP_CREATE' };
          }
          if (op === 'update') {
            const changedKeys = Object.keys(incomingData || {}).filter((k) => existingRecord?.[k] !== incomingData?.[k]);
            const allowedKeys = new Set(['emailStatus', 'emailQueuedAt', 'updatedAt']);
            const onlyEmailFields = changedKeys.every((k) => allowedKeys.has(k));
            return writable && payrollMaker && onlyEmailFields
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYSLIP_EMAIL_FLAG' }
              : { allowed: false, reason: 'DENY_HRMS_PAYSLIP_MUTATION' };
          }
        }

        if (hrmsCol === 'payrollAudit') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_HRMS_PAYROLL_AUDIT_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return payrollViewer
              ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_AUDIT_READ' }
              : { allowed: false, reason: 'DENY_HRMS_PAYROLL_AUDIT_READ' };
          }
          return writable && (payrollMaker || payrollChecker || salaryViewer) && incomingData?.actorUid === auth.uid
            ? { allowed: true, reason: 'ALLOW_HRMS_PAYROLL_AUDIT_CREATE' }
            : { allowed: false, reason: 'DENY_HRMS_PAYROLL_AUDIT_CREATE' };
        }

        void itemId;
        return { allowed: false, reason: 'DENY_UNKNOWN_HRMS_SUBCOLLECTION' };
      }

      // Phase 4 BD deep subcollections: companies/{companyId}/bd/{companyId}_bd/{col}/...
      if (sub === 'bd' && parts.length >= 5) {
        const bdRoot = parts[3];
        const bdCol = parts[4];
        const nestedCol = parts[6];
        if (bdRoot !== `${companyId}_bd`) return { allowed: false, reason: 'DENY_INVALID_BD_ROOT' };
        if (vendor) return { allowed: false, reason: 'DENY_VENDOR_BD' };
        const existingRecord = db.records[path];
        const hasBdPerm = (p: string) => admin || Boolean(auth.permissions?.includes(p));

        if (bdCol === 'batches') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_BD_BATCH_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return admin || hasBdPerm('bd.leads.view') || hasBdPerm('bd.leads.upload') || hasBdPerm('bd.team.view')
              ? { allowed: true, reason: 'ALLOW_BD_BATCH_READ' }
              : { allowed: false, reason: 'DENY_BD_BATCH_READ' };
          }
          return writable && hasBdPerm('bd.leads.upload') && incomingData?.companyId === companyId && incomingData?.uploadedByUid === auth.uid
            ? { allowed: true, reason: 'ALLOW_BD_BATCH_CREATE' }
            : { allowed: false, reason: 'DENY_BD_BATCH_CREATE' };
        }

        if (bdCol === 'leads') {
          if (nestedCol === 'calls') {
            if (op === 'delete') return { allowed: false, reason: 'DENY_BD_CALL_DELETE' };
            if (op === 'get' || op === 'list') {
              if (!existingRecord) return { allowed: false, reason: 'DENY_BD_CALL_NOT_FOUND' };
              const permOk = hasBdPerm('bd.leads.view') || hasBdPerm('bd.leads.work') || hasBdPerm('bd.leads.manage') || hasBdPerm('bd.team.view');
              return permOk && hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_BD_CALL_READ' }
                : { allowed: false, reason: 'DENY_BD_CALL_SCOPE' };
            }
            if (op === 'create') {
              return writable && (hasBdPerm('bd.leads.work') || hasBdPerm('bd.leads.manage')) && incomingData?.companyId === companyId && incomingData?.calledByUid === auth.uid
                ? { allowed: true, reason: 'ALLOW_BD_CALL_CREATE' }
                : { allowed: false, reason: 'DENY_BD_CALL_CREATE' };
            }
            // Only Company Admin can correct call history, and reason >= 5 chars required
            if (op === 'update') {
              const reason = typeof incomingData?.adminCorrectionReason === 'string' ? incomingData.adminCorrectionReason.trim() : '';
              return writable && admin && incomingData?.adminCorrected === true && reason.length >= 5
                ? { allowed: true, reason: 'ALLOW_BD_ADMIN_CALL_CORRECTION' }
                : { allowed: false, reason: 'DENY_BD_CALL_IMMUTABLE' };
            }
          }
          if (nestedCol === 'assignments') {
            if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_BD_ASSIGN_HIST_IMMUTABLE' };
            if (op === 'get' || op === 'list') {
              return existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
                ? { allowed: true, reason: 'ALLOW_BD_ASSIGN_HIST_READ' }
                : { allowed: false, reason: 'DENY_BD_ASSIGN_HIST_SCOPE' };
            }
            return writable && (hasBdPerm('bd.leads.reassign') || hasBdPerm('bd.leads.upload')) && incomingData?.reassignedByUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_BD_ASSIGN_HIST_CREATE' }
              : { allowed: false, reason: 'DENY_BD_ASSIGN_HIST_CREATE' };
          }
          if (op === 'get' || op === 'list') {
            if (!existingRecord) return { allowed: false, reason: 'DENY_BD_LEAD_NOT_FOUND' };
            const permOk = hasBdPerm('bd.leads.view') || hasBdPerm('bd.leads.work') || hasBdPerm('bd.leads.manage');
            return permOk && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_BD_LEAD_READ' }
              : { allowed: false, reason: 'DENY_BD_LEAD_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && (hasBdPerm('bd.leads.upload') || hasBdPerm('bd.leads.work') || hasBdPerm('bd.leads.manage'))
              ? { allowed: true, reason: 'ALLOW_BD_LEAD_CREATE' }
              : { allowed: false, reason: 'DENY_BD_LEAD_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord) && (hasBdPerm('bd.leads.work') || hasBdPerm('bd.leads.manage') || hasBdPerm('bd.leads.reassign'))
              ? { allowed: true, reason: 'ALLOW_BD_LEAD_UPDATE' }
              : { allowed: false, reason: 'DENY_BD_LEAD_UPDATE' };
          }
          return writable && hasBdPerm('bd.leads.delete')
            ? { allowed: true, reason: 'ALLOW_BD_LEAD_DELETE' }
            : { allowed: false, reason: 'DENY_BD_LEAD_DELETE' };
        }

        if (bdCol === 'targets') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_BD_TARGET_DELETE' };
          if (op === 'get' || op === 'list') {
            return admin || hasBdPerm('bd.team.view') || hasBdPerm('bd.targets.manage') || existingRecord?.userUid === auth.uid
              ? { allowed: true, reason: 'ALLOW_BD_TARGET_READ' }
              : { allowed: false, reason: 'DENY_BD_TARGET_READ' };
          }
          return writable && hasBdPerm('bd.targets.manage')
            ? { allowed: true, reason: 'ALLOW_BD_TARGET_WRITE' }
            : { allowed: false, reason: 'DENY_BD_TARGET_WRITE' };
        }

        if (bdCol === 'audit') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_BD_AUDIT_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return admin || hasBdPerm('bd.team.view')
              ? { allowed: true, reason: 'ALLOW_BD_AUDIT_READ' }
              : { allowed: false, reason: 'DENY_BD_AUDIT_READ' };
          }
          return writable && incomingData?.actorUid === auth.uid
            ? { allowed: true, reason: 'ALLOW_BD_AUDIT_CREATE' }
            : { allowed: false, reason: 'DENY_BD_AUDIT_CREATE' };
        }
        return { allowed: false, reason: 'DENY_UNKNOWN_BD_SUBCOLLECTION' };
      }

      // Phase 5 CRM deep subcollections: companies/{companyId}/crm/{companyId}_crm/{col}/...
      if (sub === 'crm' && parts.length >= 5) {
        const crmRoot = parts[3];
        const crmCol = parts[4];
        if (crmRoot !== `${companyId}_crm`) return { allowed: false, reason: 'DENY_INVALID_CRM_ROOT' };
        if (vendor) return { allowed: false, reason: 'DENY_VENDOR_CRM' };
        const existingRecord = db.records[path];
        const hasCrmPerm = (p: string) => admin || Boolean(auth.permissions?.includes(p));

        if (crmCol === 'settings') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_CRM_SETTINGS_DELETE' };
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_CRM_SETTINGS_READ' };
          return writable && (admin || hasCrmPerm('crm.products.manage') || hasCrmPerm('crm.targets.manage'))
            ? { allowed: true, reason: 'ALLOW_CRM_SETTINGS_WRITE' }
            : { allowed: false, reason: 'DENY_CRM_SETTINGS_WRITE' };
        }
        if (crmCol === 'pipelines') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_CRM_PIPELINE_READ' };
          return writable && (admin || hasCrmPerm('crm.deals.edit'))
            ? { allowed: true, reason: 'ALLOW_CRM_PIPELINE_WRITE' }
            : { allowed: false, reason: 'DENY_CRM_PIPELINE_WRITE' };
        }
        if (crmCol === 'products' || crmCol === 'priceLists') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_CRM_CATALOG_READ' };
          return writable && hasCrmPerm('crm.products.manage')
            ? { allowed: true, reason: 'ALLOW_CRM_CATALOG_WRITE' }
            : { allowed: false, reason: 'DENY_CRM_CATALOG_WRITE' };
        }
        if (crmCol === 'targets') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_CRM_TARGET_DELETE' };
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_CRM_TARGET_READ' };
          return writable && hasCrmPerm('crm.targets.manage')
            ? { allowed: true, reason: 'ALLOW_CRM_TARGET_WRITE' }
            : { allowed: false, reason: 'DENY_CRM_TARGET_WRITE' };
        }
        if (crmCol === 'audit') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_CRM_AUDIT_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return admin || hasCrmPerm('crm.reports.view')
              ? { allowed: true, reason: 'ALLOW_CRM_AUDIT_READ' }
              : { allowed: false, reason: 'DENY_CRM_AUDIT_READ' };
          }
          return writable && incomingData?.actorUid === auth.uid
            ? { allowed: true, reason: 'ALLOW_CRM_AUDIT_CREATE' }
            : { allowed: false, reason: 'DENY_CRM_AUDIT_CREATE' };
        }
        if (crmCol === 'quotes') {
          if (op === 'get' || op === 'list') {
            if (!existingRecord) return { allowed: false, reason: 'DENY_CRM_QUOTE_NOT_FOUND' };
            const ok = hasCrmPerm('crm.quotes.view') || hasCrmPerm('crm.discount.approve') || hasCrmPerm('crm.quotations.approve');
            return ok && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_CRM_QUOTE_READ' }
              : { allowed: false, reason: 'DENY_CRM_QUOTE_SCOPE' };
          }
          if (op === 'create') {
            if (!writable || !hasCrmPerm('crm.quotes.create') || incomingData?.companyId !== companyId) {
              return { allowed: false, reason: 'DENY_CRM_QUOTE_CREATE' };
            }
            const status = String(incomingData?.status || '');
            if (incomingData?.requiresDiscountApproval === true && ['Approved', 'Sent', 'Accepted'].includes(status) && !admin) {
              return { allowed: false, reason: 'DENY_CRM_DISCOUNT_APPROVAL_REQUIRED' };
            }
            return { allowed: true, reason: 'ALLOW_CRM_QUOTE_CREATE' };
          }
          if (op === 'update') {
            if (!writable || !existingRecord || !hasScopeAccess(db, auth, companyId, existingRecord)) {
              return { allowed: false, reason: 'DENY_CRM_QUOTE_UPDATE_SCOPE' };
            }
            if (!(hasCrmPerm('crm.quotes.edit') || hasCrmPerm('crm.discount.approve') || hasCrmPerm('crm.quotations.approve'))) {
              return { allowed: false, reason: 'DENY_CRM_QUOTE_UPDATE_PERM' };
            }
            const reqAppr = incomingData?.requiresDiscountApproval === true;
            const nextStatus = String(incomingData?.status || '');
            const nextApprStatus = String(incomingData?.discountApprovalStatus || '');
            const alreadyApproved = existingRecord.discountApprovalStatus === 'approved' && nextApprStatus === 'approved';
            const advancingProtected = ['Approved', 'Sent', 'Accepted'].includes(nextStatus) || nextApprStatus === 'approved';
            if (reqAppr && advancingProtected && !alreadyApproved) {
              const canApprove = hasCrmPerm('crm.discount.approve') && nextApprStatus === 'approved' && (admin || existingRecord.ownerId !== auth.uid);
              if (!canApprove) {
                return { allowed: false, reason: 'DENY_CRM_DISCOUNT_APPROVAL_REQUIRED' };
              }
            }
            return { allowed: true, reason: 'ALLOW_CRM_QUOTE_UPDATE' };
          }
          return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord) && hasCrmPerm('crm.quotes.delete')
            ? { allowed: true, reason: 'ALLOW_CRM_QUOTE_DELETE' }
            : { allowed: false, reason: 'DENY_CRM_QUOTE_DELETE' };
        }
        if (crmCol === 'orders') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_CRM_ORDER_DELETE' };
          if (op === 'get' || op === 'list') {
            return existingRecord && hasCrmPerm('crm.quotes.view') && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_CRM_ORDER_READ' }
              : { allowed: false, reason: 'DENY_CRM_ORDER_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && (hasCrmPerm('crm.quotes.create') || hasCrmPerm('crm.quotes.edit'))
              ? { allowed: true, reason: 'ALLOW_CRM_ORDER_CREATE' }
              : { allowed: false, reason: 'DENY_CRM_ORDER_CREATE' };
          }
          return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord) && (hasCrmPerm('crm.quotes.edit') || hasCrmPerm('crm.invoices.create'))
            ? { allowed: true, reason: 'ALLOW_CRM_ORDER_UPDATE' }
            : { allowed: false, reason: 'DENY_CRM_ORDER_UPDATE' };
        }
        if (crmCol === 'activities') {
          if (op === 'get' || op === 'list') {
            return existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_CRM_ACTIVITY_READ' }
              : { allowed: false, reason: 'DENY_CRM_ACTIVITY_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId
              ? { allowed: true, reason: 'ALLOW_CRM_ACTIVITY_CREATE' }
              : { allowed: false, reason: 'DENY_CRM_ACTIVITY_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_CRM_ACTIVITY_UPDATE' }
              : { allowed: false, reason: 'DENY_CRM_ACTIVITY_UPDATE' };
          }
          return writable && existingRecord && (admin || existingRecord.ownerId === auth.uid)
            ? { allowed: true, reason: 'ALLOW_CRM_ACTIVITY_DELETE' }
            : { allowed: false, reason: 'DENY_CRM_ACTIVITY_DELETE' };
        }
        if (['accounts', 'contacts', 'leads', 'deals', 'invoices'].includes(crmCol)) {
          const permBase = crmCol;
          if (op === 'get' || op === 'list') {
            if (!existingRecord) return { allowed: false, reason: 'DENY_CRM_NOT_FOUND' };
            const legacyOk = permBase === 'deals' ? (hasCrmPerm('crm.deals.view_all') || hasCrmPerm('crm.deals.manage')) : permBase === 'accounts' ? hasCrmPerm('crm.deals.view_all') : false;
            return (hasCrmPerm(`crm.${permBase}.view`) || legacyOk) && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_CRM_READ' }
              : { allowed: false, reason: 'DENY_CRM_SCOPE' };
          }
          if (op === 'create') {
            const extraCreate =
              (permBase === 'accounts' || permBase === 'contacts') ? (hasCrmPerm('crm.leads.edit') || hasCrmPerm('bd.leads.work'))
              : permBase === 'deals' ? (hasCrmPerm('crm.leads.edit') || hasCrmPerm('crm.deals.manage'))
              : false;
            return writable && incomingData?.companyId === companyId && (hasCrmPerm(`crm.${permBase}.create`) || extraCreate)
              ? { allowed: true, reason: 'ALLOW_CRM_CREATE' }
              : { allowed: false, reason: 'DENY_CRM_CREATE' };
          }
          if (op === 'update') {
            const extraEdit = permBase === 'deals' && hasCrmPerm('crm.deals.manage');
            return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord) && (hasCrmPerm(`crm.${permBase}.edit`) || extraEdit)
              ? { allowed: true, reason: 'ALLOW_CRM_UPDATE' }
              : { allowed: false, reason: 'DENY_CRM_UPDATE' };
          }
          return writable && existingRecord && hasScopeAccess(db, auth, companyId, existingRecord) && hasCrmPerm(`crm.${permBase}.delete`)
            ? { allowed: true, reason: 'ALLOW_CRM_DELETE' }
            : { allowed: false, reason: 'DENY_CRM_DELETE' };
        }
        return { allowed: false, reason: 'DENY_UNKNOWN_CRM_SUBCOLLECTION' };
      }

      // Phase 6 Digital Marketing deep subcollections: companies/{companyId}/marketing/{companyId}_marketing/{mktCol}/{docId}
      if (sub === 'marketing' && parts.length >= 5) {
        const mktRoot = parts[3];
        const mktCol = parts[4];
        if (mktRoot !== `${companyId}_marketing`) {
          return { allowed: false, reason: 'DENY_INVALID_MARKETING_ROOT' };
        }
        if (vendor || isSuperAdmin(auth)) {
          return { allowed: false, reason: 'DENY_VENDOR_OR_SUPER_ADMIN_MARKETING' };
        }
        const existingRecord = db.records[path];
        const hasMktPerm = (p: string) =>
          admin || Boolean(auth.permissions?.includes(p) || auth.sensitivePermissions?.includes(p));

        if (mktCol === 'rateLimits') {
          return { allowed: false, reason: 'DENY_RATE_LIMITS_SERVER_ONLY' };
        }
        if (mktCol === 'settings') {
          if (op === 'get' || op === 'list') return { allowed: true, reason: 'ALLOW_MKT_SETTINGS_READ' };
          if (op === 'delete') return { allowed: false, reason: 'DENY_MKT_SETTINGS_DELETE' };
          return writable && incomingData?.companyId === companyId && (admin || hasMktPerm('marketing.campaigns.manage'))
            ? { allowed: true, reason: 'ALLOW_MKT_SETTINGS_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_SETTINGS_WRITE' };
        }
        if (mktCol === 'forms') {
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.forms.manage') || hasMktPerm('marketing.leads.view') || hasMktPerm('marketing.reports.view'))
              ? { allowed: true, reason: 'ALLOW_MKT_FORM_READ' }
              : { allowed: false, reason: 'DENY_MKT_FORM_READ' };
          }
          return writable && hasMktPerm('marketing.forms.manage') && (op === 'delete' || incomingData?.companyId === companyId)
            ? { allowed: true, reason: 'ALLOW_MKT_FORM_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_FORM_WRITE' };
        }
        if (mktCol === 'leads') {
          if (op === 'get' || op === 'list') {
            if (!existingRecord) return { allowed: false, reason: 'DENY_MKT_LEAD_NOT_FOUND' };
            return (admin || hasMktPerm('marketing.leads.view') || hasMktPerm('marketing.reports.view')) && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_MKT_LEAD_READ' }
              : { allowed: false, reason: 'DENY_MKT_LEAD_SCOPE' };
          }
          if (op === 'create') {
            return writable && incomingData?.companyId === companyId && hasMktPerm('marketing.leads.create')
              ? { allowed: true, reason: 'ALLOW_MKT_LEAD_CREATE' }
              : { allowed: false, reason: 'DENY_MKT_LEAD_CREATE' };
          }
          if (op === 'update') {
            return writable && existingRecord && incomingData?.companyId === companyId && hasMktPerm('marketing.leads.edit') && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_MKT_LEAD_UPDATE' }
              : { allowed: false, reason: 'DENY_MKT_LEAD_UPDATE' };
          }
          return writable && existingRecord && hasMktPerm('marketing.leads.delete') && hasScopeAccess(db, auth, companyId, existingRecord)
            ? { allowed: true, reason: 'ALLOW_MKT_LEAD_DELETE' }
            : { allowed: false, reason: 'DENY_MKT_LEAD_DELETE' };
        }
        if (['scoringRules', 'assignmentRules'].includes(mktCol)) {
          if (op === 'get' || op === 'list') return { allowed: Boolean(existingRecord), reason: existingRecord ? 'ALLOW_MKT_RULE_READ' : 'DENY_NOT_FOUND' };
          return writable && hasMktPerm('marketing.campaigns.manage')
            ? { allowed: true, reason: 'ALLOW_MKT_RULE_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_RULE_WRITE' };
        }
        if (mktCol === 'campaigns') {
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.campaigns.view') || hasMktPerm('marketing.campaigns.manage') || hasMktPerm('marketing.reports.view')) && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_MKT_CAMPAIGN_READ' }
              : { allowed: false, reason: 'DENY_MKT_CAMPAIGN_SCOPE' };
          }
          return writable && hasMktPerm('marketing.campaigns.manage')
            ? { allowed: true, reason: 'ALLOW_MKT_CAMPAIGN_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_CAMPAIGN_WRITE' };
        }
        if (mktCol === 'spend') {
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.spend.manage') || hasMktPerm('marketing.reports.view') || hasMktPerm('marketing.campaigns.view'))
              ? { allowed: true, reason: 'ALLOW_MKT_SPEND_READ' }
              : { allowed: false, reason: 'DENY_MKT_SPEND_READ' };
          }
          return writable && hasMktPerm('marketing.spend.manage')
            ? { allowed: true, reason: 'ALLOW_MKT_SPEND_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_SPEND_WRITE' };
        }
        if (['emailTemplates', 'channelTemplates'].includes(mktCol)) {
          if (op === 'get' || op === 'list') return { allowed: Boolean(existingRecord), reason: existingRecord ? 'ALLOW_MKT_TPL_READ' : 'DENY_NOT_FOUND' };
          return writable && hasMktPerm('marketing.sequences.manage')
            ? { allowed: true, reason: 'ALLOW_MKT_TPL_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_TPL_WRITE' };
        }
        if (mktCol === 'sequences') {
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.sequences.manage') || hasMktPerm('marketing.reports.view')) && hasScopeAccess(db, auth, companyId, existingRecord)
              ? { allowed: true, reason: 'ALLOW_MKT_SEQ_READ' }
              : { allowed: false, reason: 'DENY_MKT_SEQ_SCOPE' };
          }
          return writable && hasMktPerm('marketing.sequences.manage')
            ? { allowed: true, reason: 'ALLOW_MKT_SEQ_WRITE' }
            : { allowed: false, reason: 'DENY_MKT_SEQ_WRITE' };
        }
        if (mktCol === 'suppressionList') {
          if (op === 'delete') return { allowed: false, reason: 'DENY_SUPPRESSION_DELETE' };
          if (op === 'get' || op === 'list') return { allowed: Boolean(existingRecord), reason: existingRecord ? 'ALLOW_SUPPRESSION_READ' : 'DENY_NOT_FOUND' };
          return writable && incomingData?.companyId === companyId && (hasMktPerm('marketing.sequences.manage') || hasMktPerm('marketing.leads.edit'))
            ? { allowed: true, reason: 'ALLOW_SUPPRESSION_WRITE' }
            : { allowed: false, reason: 'DENY_SUPPRESSION_WRITE' };
        }
        if (mktCol === 'channelLogs') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_CHANNEL_LOG_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.sequences.manage') || hasMktPerm('marketing.reports.view'))
              ? { allowed: true, reason: 'ALLOW_CHANNEL_LOG_READ' }
              : { allowed: false, reason: 'DENY_CHANNEL_LOG_READ' };
          }
          return writable && incomingData?.companyId === companyId
            ? { allowed: true, reason: 'ALLOW_CHANNEL_LOG_CREATE' }
            : { allowed: false, reason: 'DENY_CHANNEL_LOG_CREATE' };
        }
        if (mktCol === 'socialPosts') {
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.content.manage') || hasMktPerm('marketing.campaigns.view'))
              ? { allowed: true, reason: 'ALLOW_SOCIAL_READ' }
              : { allowed: false, reason: 'DENY_SOCIAL_READ' };
          }
          return writable && hasMktPerm('marketing.content.manage')
            ? { allowed: true, reason: 'ALLOW_SOCIAL_WRITE' }
            : { allowed: false, reason: 'DENY_SOCIAL_WRITE' };
        }
        if (mktCol === 'audit') {
          if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_MKT_AUDIT_IMMUTABLE' };
          if (op === 'get' || op === 'list') {
            return existingRecord && (admin || hasMktPerm('marketing.reports.view'))
              ? { allowed: true, reason: 'ALLOW_MKT_AUDIT_READ' }
              : { allowed: false, reason: 'DENY_MKT_AUDIT_READ' };
          }
          return writable && incomingData?.companyId === companyId && incomingData?.actorUid === auth.uid
            ? { allowed: true, reason: 'ALLOW_MKT_AUDIT_CREATE' }
            : { allowed: false, reason: 'DENY_MKT_AUDIT_CREATE' };
        }
        return { allowed: false, reason: 'DENY_UNKNOWN_MKT_SUBCOLLECTION' };
      }

      const existingRecord = db.records[path];
      if (op === 'get' || op === 'list') {
        if (!existingRecord) return { allowed: false, reason: 'DENY_RECORD_NOT_FOUND' };
        return hasScopeAccess(db, auth, companyId, existingRecord)
          ? { allowed: true, reason: 'ALLOW_SCOPED_MODULE_READ' }
          : { allowed: false, reason: 'DENY_OUT_OF_SCOPE_MODULE_READ' };
      }
      if (op === 'create') {
        if (!writable) return { allowed: false, reason: 'DENY_COMPANY_EXPIRED_READ_ONLY' };
        if (!incomingData || incomingData.companyId !== companyId || incomingData.ownerId !== auth.uid) {
          return { allowed: false, reason: 'DENY_INVALID_MODULE_CREATE_PAYLOAD' };
        }
        return { allowed: true, reason: 'ALLOW_MODULE_CREATE' };
      }
      return { allowed: false, reason: 'DENY_MODULE_WRITE' };
    }

    // Scoped operational records: tasks, documents
    if (sub === 'tasks' || sub === 'documents') {
      const existingRecord = db.records[path];
      if (op === 'get' || op === 'list') {
        if (!existingRecord) return { allowed: false, reason: 'DENY_NOT_FOUND' };
        return hasScopeAccess(db, auth, companyId, existingRecord)
          ? { allowed: true, reason: 'ALLOW_SCOPED_READ' }
          : { allowed: false, reason: 'DENY_OUT_OF_SCOPE_READ' };
      }
      if (op === 'create') {
        if (!writable || vendor) return { allowed: false, reason: 'DENY_READ_ONLY_OR_VENDOR_CREATE' };
        const allowedTaskKeys = new Set([
          'companyId', 'title', 'description', 'status', 'priority', 'dueDate',
          'ownerId', 'assigneeId', 'teamId', 'departmentId',
          'linkedRecordType', 'linkedRecordId', 'sharedWithVendorId',
          'createdAt', 'updatedAt',
        ]);
        if (sub === 'tasks' && incomingData) {
          if (Object.keys(incomingData).some((k) => !allowedTaskKeys.has(k))) {
            return { allowed: false, reason: 'DENY_SHADOW_FIELD_INJECTION' };
          }
          if (incomingData.ownerId !== auth.uid || incomingData.companyId !== companyId) {
            return { allowed: false, reason: 'DENY_OWNER_OR_COMPANY_SPOOF' };
          }
        }
        return { allowed: true, reason: 'ALLOW_SCOPED_CREATE' };
      }
      if (op === 'delete') {
        if (!writable) return { allowed: false, reason: 'DENY_EXPIRED_DELETE' };
        if (sub === 'documents') {
          return admin ? { allowed: true, reason: 'ALLOW_ADMIN_DOC_DELETE' } : { allowed: false, reason: 'DENY_NON_ADMIN_DOC_DELETE' };
        }
        return admin || existingRecord?.ownerId === auth.uid
          ? { allowed: true, reason: 'ALLOW_TASK_DELETE' }
          : { allowed: false, reason: 'DENY_TASK_DELETE' };
      }
    }

    // Departments / Designations / Teams / CustomFields / CompanyConfigs
    if (['departments', 'designations', 'teams', 'customFields', 'companyConfigs'].includes(sub)) {
      if (op === 'get' || op === 'list') {
        if (sub !== 'companyConfigs' && vendor) {
          return { allowed: false, reason: 'DENY_VENDOR_INTERNAL_STRUCTURE' };
        }
        return { allowed: true, reason: 'ALLOW_TENANT_CONFIG_READ' };
      }
      return admin && writable
        ? { allowed: true, reason: 'ALLOW_ADMIN_CONFIG_WRITE' }
        : { allowed: false, reason: 'DENY_NON_ADMIN_OR_EXPIRED_CONFIG_WRITE' };
    }
  }

  return { allowed: false, reason: 'DENY_DEFAULT' };
}

function isSuperAdmin(auth: SimAuthToken | null): boolean {
  return Boolean(auth && auth.email_verified && auth.role === 'super_admin' && auth.status === 'active' && !auth.companyId);
}

function isActiveTenantMember(db: SimDatabaseState, auth: SimAuthToken | null, companyId: string): boolean {
  if (!auth || !auth.email_verified || !auth.companyId || auth.companyId !== companyId || auth.status !== 'active') {
    return false;
  }
  const company = db.companies[companyId];
  if (!company || !['trial', 'active', 'expired'].includes(company.status)) return false;
  const userDoc = db.companyUsers[companyId]?.[auth.uid];
  return Boolean(userDoc && userDoc.status === 'active' && !userDoc.hrmsExited && userDoc.companyId === companyId);
}

function isCompanyAdmin(db: SimDatabaseState, auth: SimAuthToken | null, companyId: string): boolean {
  if (!isActiveTenantMember(db, auth, companyId)) return false;
  const userDoc = db.companyUsers[companyId]?.[auth!.uid];
  return auth!.role === 'company_admin' && userDoc?.role === 'company_admin';
}

function isVendor(db: SimDatabaseState, auth: SimAuthToken | null, companyId: string): boolean {
  if (!isActiveTenantMember(db, auth, companyId)) return false;
  const userDoc = db.companyUsers[companyId]?.[auth!.uid];
  return (
    (auth!.role === 'vendor_admin' || auth!.role === 'vendor_user') &&
    Boolean(auth!.vendorId) &&
    userDoc?.vendorId === auth!.vendorId
  );
}

function isActiveVendor(db: SimDatabaseState, auth: SimAuthToken | null, companyId: string): boolean {
  if (!isVendor(db, auth, companyId)) return false;
  const vendorPath = `companies/${companyId}/vendors/${auth!.vendorId}`;
  const vendorDoc = db.records[vendorPath];
  if (!vendorDoc) return false;
  return vendorDoc.status === 'active' || vendorDoc.status === 'approved';
}

function hasScopeAccess(
  db: SimDatabaseState,
  auth: SimAuthToken,
  companyId: string,
  record: Record<string, unknown>
): boolean {
  if (record.companyId !== companyId) return false;
  if (isCompanyAdmin(db, auth, companyId)) return true;
  if (isVendor(db, auth, companyId)) {
    return Boolean(auth.vendorId && record.sharedWithVendorId === auth.vendorId);
  }
  const scope = auth.visibilityScope || 'own';
  if (scope === 'all_company') return true;
  if (scope === 'department' && auth.departmentId && record.departmentId === auth.departmentId) return true;
  if (scope === 'team' && auth.teamId && record.teamId === auth.teamId) return true;
  return record.ownerId === auth.uid || (Boolean(record.assigneeId) && record.assigneeId === auth.uid);
}

export function evaluateStorageRule(
  auth: SimAuthToken | null,
  op: 'read' | 'create' | 'update' | 'delete',
  objectPath: string,
  meta?: {
    sizeBytes?: number;
    contentType?: string;
    sharedWithVendorId?: string;
    ownerId?: string;
    reportingManagerUid?: string;
    assigneeUid?: string;
    teamId?: string;
    departmentId?: string;
    isSensitive?: boolean;
  }
): RuleDecision {
  // Phase 7A: Platform Support Ticket Attachments (Super Admin or owner Company Admin only)
  const supportMatch = objectPath.match(/^platform\/supportTickets\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)\/(.+)$/);
  if (supportMatch) {
    if (!auth || !auth.email_verified || auth.status !== 'active') {
      return { allowed: false, reason: 'DENY_SUPPORT_STORAGE_UNAUTH' };
    }
    const targetCompanyId = supportMatch[1];
    const isSA = auth.role === 'super_admin' && !auth.companyId;
    const isOwnerAdmin = auth.role === 'company_admin' && auth.companyId === targetCompanyId;
    if (op === 'read') {
      return isSA || isOwnerAdmin
        ? { allowed: true, reason: 'ALLOW_SUPPORT_ATTACHMENT_READ' }
        : { allowed: false, reason: 'DENY_SUPPORT_ATTACHMENT_READ' };
    }
    if (op === 'create') {
      const okType = !meta?.contentType || /^(application\/pdf|image\/(png|jpeg)|text\/(plain|csv)|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/.test(meta.contentType);
      const okSize = (meta?.sizeBytes || 0) <= 5 * 1024 * 1024;
      return isOwnerAdmin && okType && okSize
        ? { allowed: true, reason: 'ALLOW_SUPPORT_ATTACHMENT_CREATE' }
        : { allowed: false, reason: 'DENY_SUPPORT_ATTACHMENT_CREATE' };
    }
    return { allowed: false, reason: 'DENY_SUPPORT_ATTACHMENT_IMMUTABLE' };
  }

  if (!auth || !auth.email_verified || auth.status !== 'active' || auth.role === 'super_admin' || !auth.companyId) {
    return { allowed: false, reason: 'DENY_STORAGE_AUTH_OR_SUPER_ADMIN' };
  }
  const match = objectPath.match(/^companies\/([a-zA-Z0-9_-]+)\/(branding|documents|ats|hrms)\/(.+)$/);
  if (!match) {
    return { allowed: false, reason: 'DENY_STORAGE_OUTSIDE_COMPANY_PATH' };
  }
  const [, companyId, bucketType, restPath] = match;
  if (auth.companyId !== companyId) {
    return { allowed: false, reason: 'DENY_STORAGE_CROSS_TENANT' };
  }
  if (bucketType === 'branding') {
    if (op === 'read') return { allowed: true, reason: 'ALLOW_BRANDING_READ' };
    if (auth.role !== 'company_admin') return { allowed: false, reason: 'DENY_NON_ADMIN_BRANDING_WRITE' };
    if ((meta?.sizeBytes || 0) > 1 * 1024 * 1024) return { allowed: false, reason: 'DENY_LOGO_OVER_1MB' };
    return { allowed: true, reason: 'ALLOW_ADMIN_BRANDING_WRITE' };
  }
  if (bucketType === 'documents') {
    if (op === 'update') return { allowed: false, reason: 'DENY_ORIGINAL_FILE_MUTATION' };
    if (op === 'read') {
      if (auth.role === 'vendor_admin' || auth.role === 'vendor_user') {
        return meta?.sharedWithVendorId && meta.sharedWithVendorId === auth.vendorId
          ? { allowed: true, reason: 'ALLOW_VENDOR_SHARED_DOC_READ' }
          : { allowed: false, reason: 'DENY_VENDOR_UNSHARED_DOC_READ' };
      }
      return { allowed: true, reason: 'ALLOW_TENANT_DOC_READ' };
    }
    if (op === 'create') {
      if (auth.role === 'vendor_admin' || auth.role === 'vendor_user') {
        return { allowed: false, reason: 'DENY_VENDOR_DOC_UPLOAD' };
      }
      if ((meta?.sizeBytes || 0) > 5 * 1024 * 1024) return { allowed: false, reason: 'DENY_DOC_OVER_5MB' };
      return { allowed: true, reason: 'ALLOW_DOC_CREATE' };
    }
    if (op === 'delete') {
      return auth.role === 'company_admin'
        ? { allowed: true, reason: 'ALLOW_ADMIN_DOC_DELETE' }
        : { allowed: false, reason: 'DENY_NON_ADMIN_DOC_DELETE' };
    }
  }
  if (bucketType === 'ats') {
    const isVendorRole = auth.role === 'vendor_admin' || auth.role === 'vendor_user';
    if (restPath.startsWith('vendorResumes/')) {
      const vendorSegments = restPath.split('/');
      const targetVendorId = vendorSegments[1];
      if (op === 'update') return { allowed: false, reason: 'DENY_VENDOR_RESUME_MUTATION' };
      if (op === 'delete') {
        return auth.role === 'company_admin'
          ? { allowed: true, reason: 'ALLOW_ADMIN_VENDOR_RESUME_DELETE' }
          : { allowed: false, reason: 'DENY_NON_ADMIN_VENDOR_RESUME_DELETE' };
      }
      if (op === 'create') {
        if (!isVendorRole || auth.vendorId !== targetVendorId) {
          return { allowed: false, reason: 'DENY_VENDOR_RESUME_CROSS_VENDOR_UPLOAD' };
        }
        if ((meta?.sizeBytes || 0) > 2 * 1024 * 1024) {
          return { allowed: false, reason: 'DENY_ATS_FILE_OVER_2MB' };
        }
        return { allowed: true, reason: 'ALLOW_VENDOR_RESUME_CREATE' };
      }
      if (op === 'read') {
        if (!isVendorRole) return { allowed: true, reason: 'ALLOW_INTERNAL_VENDOR_RESUME_READ' };
        if (auth.vendorId !== targetVendorId) return { allowed: false, reason: 'DENY_OTHER_VENDOR_RESUME_READ' };
        return auth.role === 'vendor_admin' || meta?.ownerId === auth.uid
          ? { allowed: true, reason: 'ALLOW_VENDOR_OWN_RESUME_READ' }
          : { allowed: false, reason: 'DENY_VENDOR_RECRUITER_OTHER_RESUME' };
      }
    }
    if (isVendorRole) {
      return { allowed: false, reason: 'DENY_VENDOR_ATS_STORAGE' };
    }
    if (op === 'update') return { allowed: false, reason: 'DENY_ATS_ORIGINAL_FILE_MUTATION' };
    if (op === 'create') {
      if ((meta?.sizeBytes || 0) > 2 * 1024 * 1024) {
        return { allowed: false, reason: 'DENY_ATS_FILE_OVER_2MB' };
      }
      return { allowed: true, reason: 'ALLOW_ATS_FILE_CREATE' };
    }
    if (op === 'read') {
      const inScope =
        auth.role === 'company_admin' ||
        auth.visibilityScope === 'all_company' ||
        (auth.visibilityScope === 'department' && meta?.departmentId && meta.departmentId === auth.departmentId) ||
        (auth.visibilityScope === 'team' && meta?.teamId && meta.teamId === auth.teamId) ||
        meta?.ownerId === auth.uid ||
        restPath.startsWith('jobDescriptions/');
      if (!inScope) {
        return { allowed: false, reason: 'DENY_ATS_STORAGE_OUT_OF_SCOPE' };
      }
      if (restPath.startsWith('documents/') && meta?.isSensitive) {
        const hasSens =
          auth.role === 'company_admin' ||
          Boolean(
            auth.permissions?.includes('ats.documents.view_sensitive') ||
              auth.sensitivePermissions?.includes('ats.documents.view_sensitive')
          );
        if (!hasSens) return { allowed: false, reason: 'DENY_ATS_SENSITIVE_STORAGE_NO_PERM' };
      }
      return { allowed: true, reason: 'ALLOW_ATS_STORAGE_READ' };
    }
    if (op === 'delete') {
      return auth.role === 'company_admin'
        ? { allowed: true, reason: 'ALLOW_ADMIN_ATS_STORAGE_DELETE' }
        : { allowed: false, reason: 'DENY_NON_ADMIN_ATS_STORAGE_DELETE' };
    }
  }
  if (bucketType === 'hrms') {
    if (auth.role === 'vendor_admin' || auth.role === 'vendor_user') {
      return { allowed: false, reason: 'DENY_VENDOR_HRMS_STORAGE' };
    }
    if (restPath.startsWith('documents/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_DOC_MUTATION' };
      if (op === 'create') {
        return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_DOC_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_DOC_OVER_5MB' };
      }
      if (op === 'read') {
        const isMgr = auth.role === 'company_admin' || Boolean(auth.permissions?.includes('hrms.documents.manage'));
        if (isMgr) return { allowed: true, reason: 'ALLOW_HRMS_DOC_MGR_READ' };
        if (meta?.ownerId !== auth.uid) return { allowed: false, reason: 'DENY_HRMS_OTHER_DOC_READ' };
        if (meta?.isSensitive && !auth.sensitivePermissions?.includes('hrms.sensitive.view') && !auth.permissions?.includes('hrms.sensitive.view')) {
          return { allowed: false, reason: 'DENY_HRMS_SENSITIVE_STORAGE' };
        }
        return { allowed: true, reason: 'ALLOW_HRMS_OWN_DOC_READ' };
      }
      return auth.role === 'company_admin' || Boolean(auth.permissions?.includes('hrms.documents.manage'))
        ? { allowed: true, reason: 'ALLOW_HRMS_DOC_DELETE' }
        : { allowed: false, reason: 'DENY_HRMS_DOC_DELETE' };
    }
    if (restPath.startsWith('photos/')) {
      if (op === 'read') return { allowed: true, reason: 'ALLOW_HRMS_PHOTO_READ' };
      return (meta?.sizeBytes || 0) <= 2 * 1024 * 1024
        ? { allowed: true, reason: 'ALLOW_HRMS_PHOTO_WRITE' }
        : { allowed: false, reason: 'DENY_HRMS_PHOTO_OVER_2MB' };
    }
    if (restPath.startsWith('leave/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_LEAVE_FILE_MUTATION' };
      if (op === 'read') return { allowed: true, reason: 'ALLOW_HRMS_LEAVE_FILE_READ' };
      if (op === 'create') {
        return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_LEAVE_FILE_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_LEAVE_FILE_OVER_5MB' };
      }
      return auth.role === 'company_admin'
        ? { allowed: true, reason: 'ALLOW_HRMS_LEAVE_FILE_DELETE' }
        : { allowed: false, reason: 'DENY_HRMS_LEAVE_FILE_DELETE' };
    }
    if (restPath.startsWith('expenses/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_EXP_RECEIPT_MUTATION' };
      if (op === 'read') {
        const allowed = auth.role === 'company_admin'
          || meta?.ownerId === auth.uid
          || meta?.reportingManagerUid === auth.uid
          || Boolean(auth.permissions?.includes('hrms.expenses.approve_finance'));
        return allowed ? { allowed: true, reason: 'ALLOW_HRMS_EXP_RECEIPT_READ' } : { allowed: false, reason: 'DENY_HRMS_EXP_RECEIPT_SCOPE' };
      }
      if (op === 'create') {
        return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_EXP_RECEIPT_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_EXP_RECEIPT_OVER_5MB' };
      }
      return auth.role === 'company_admin' ? { allowed: true, reason: 'ALLOW_HRMS_EXP_RECEIPT_DELETE' } : { allowed: false, reason: 'DENY_HRMS_EXP_RECEIPT_DELETE' };
    }
    if (restPath.startsWith('helpdesk/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_HD_FILE_MUTATION' };
      if (op === 'read') {
        const allowed = auth.role === 'company_admin'
          || meta?.ownerId === auth.uid
          || meta?.assigneeUid === auth.uid
          || Boolean(auth.permissions?.includes('hrms.helpdesk.manage'));
        return allowed ? { allowed: true, reason: 'ALLOW_HRMS_HD_FILE_READ' } : { allowed: false, reason: 'DENY_HRMS_HD_FILE_SCOPE' };
      }
      if (op === 'create') {
        return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_HD_FILE_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_HD_FILE_OVER_5MB' };
      }
      return auth.role === 'company_admin' ? { allowed: true, reason: 'ALLOW_HRMS_HD_FILE_DELETE' } : { allowed: false, reason: 'DENY_HRMS_HD_FILE_DELETE' };
    }
    if (restPath.startsWith('learning/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_LEARNING_FILE_MUTATION' };
      if (op === 'read') return { allowed: true, reason: 'ALLOW_HRMS_LEARNING_FILE_READ' };
      if (op === 'create') {
        const isMgr = auth.role === 'company_admin' || Boolean(auth.permissions?.includes('hrms.learning.manage'));
        return isMgr && (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_LEARNING_FILE_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_LEARNING_FILE_UPLOAD' };
      }
      return auth.role === 'company_admin' ? { allowed: true, reason: 'ALLOW_HRMS_LEARNING_FILE_DELETE' } : { allowed: false, reason: 'DENY_HRMS_LEARNING_FILE_DELETE' };
    }
    if (restPath.startsWith('certificates/')) {
      if (op === 'update') return { allowed: false, reason: 'DENY_HRMS_CERT_MUTATION' };
      if (op === 'read') {
        const allowed = auth.role === 'company_admin'
          || meta?.ownerId === auth.uid
          || meta?.reportingManagerUid === auth.uid
          || Boolean(auth.permissions?.includes('hrms.learning.manage'));
        return allowed ? { allowed: true, reason: 'ALLOW_HRMS_CERT_READ' } : { allowed: false, reason: 'DENY_HRMS_CERT_SCOPE' };
      }
      if (op === 'create') {
        return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
          ? { allowed: true, reason: 'ALLOW_HRMS_CERT_UPLOAD' }
          : { allowed: false, reason: 'DENY_HRMS_CERT_OVER_5MB' };
      }
      return auth.role === 'company_admin' ? { allowed: true, reason: 'ALLOW_HRMS_CERT_DELETE' } : { allowed: false, reason: 'DENY_HRMS_CERT_DELETE' };
    }
    if (restPath.startsWith('payslips/')) {
      if (op === 'update' || op === 'delete') return { allowed: false, reason: 'DENY_HRMS_PAYSLIP_PDF_IMMUTABLE' };
      if (op === 'read') {
        const allowed = auth.role === 'company_admin'
          || meta?.ownerId === auth.uid
          || Boolean(auth.permissions?.includes('hrms.salary.view'))
          || Boolean(auth.permissions?.includes('hrms.payroll.manage'))
          || Boolean(auth.permissions?.includes('hrms.payroll.approve'));
        return allowed
          ? { allowed: true, reason: 'ALLOW_HRMS_PAYSLIP_PDF_READ' }
          : { allowed: false, reason: 'DENY_HRMS_PAYSLIP_PDF_SCOPE' };
      }
      const isMakerOrChecker = auth.role === 'company_admin'
        || Boolean(auth.permissions?.includes('hrms.payroll.manage'))
        || Boolean(auth.permissions?.includes('hrms.payroll.approve'));
      const validPdf = meta?.contentType === 'application/pdf' && (meta?.sizeBytes || 0) <= 5 * 1024 * 1024;
      return isMakerOrChecker && validPdf
        ? { allowed: true, reason: 'ALLOW_HRMS_PAYSLIP_PDF_UPLOAD' }
        : { allowed: false, reason: 'DENY_HRMS_PAYSLIP_PDF_UPLOAD' };
    }
    if (op === 'read') return { allowed: true, reason: 'ALLOW_HRMS_COMM_STORAGE_READ' };
    return (meta?.sizeBytes || 0) <= 5 * 1024 * 1024
      ? { allowed: true, reason: 'ALLOW_HRMS_COMM_STORAGE_WRITE' }
      : { allowed: false, reason: 'DENY_HRMS_COMM_OVER_5MB' };
  }
  return { allowed: false, reason: 'DENY_STORAGE_DEFAULT' };
}

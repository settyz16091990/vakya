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

  // 3. /platform/{docId}
  if (top === 'platform') {
    if ((op === 'get' || op === 'list') && isSuperAdmin(auth)) {
      return { allowed: true, reason: 'ALLOW_SUPER_ADMIN_PLATFORM_READ' };
    }
    return { allowed: false, reason: 'DENY_PLATFORM_NON_SUPER_ADMIN_OR_CLIENT_WRITE' };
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
        if (vendor) {
          return { allowed: false, reason: 'DENY_VENDOR_INTERNAL_ATS' };
        }
        const hasPerm = (p: string) =>
          admin ||
          Boolean(auth.permissions?.includes(p) || auth.sensitivePermissions?.includes(p));
        const existingRecord = db.records[path];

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
            return hasPerm('ats.submissions.edit') || hasPerm('ats.pipeline.move')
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
  return Boolean(userDoc && userDoc.status === 'active' && userDoc.companyId === companyId);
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
    teamId?: string;
    departmentId?: string;
    isSensitive?: boolean;
  }
): RuleDecision {
  if (!auth || !auth.email_verified || auth.status !== 'active' || auth.role === 'super_admin' || !auth.companyId) {
    return { allowed: false, reason: 'DENY_STORAGE_AUTH_OR_SUPER_ADMIN' };
  }
  const match = objectPath.match(/^companies\/([a-zA-Z0-9_-]+)\/(branding|documents|ats)\/(.+)$/);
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
    if (auth.role === 'vendor_admin' || auth.role === 'vendor_user') {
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
  return { allowed: false, reason: 'DENY_STORAGE_DEFAULT' };
}

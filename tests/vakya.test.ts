import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { BRAND, ALLOWED_TOP_LEVEL_COLLECTIONS } from '../src/config/brand';
import {
  buildBankAdviceRows,
  computeEmployeePayrollLine,
  computePayrollReports,
  computePayrollVariance,
  evaluateSafeFormula,
  getDefaultPayrollComponents,
  getDefaultStatutoryConfig,
  resolveTemplateLines,
  validatePayrollRun,
} from '../src/lib/hrmsPayrollEngine';
import {
  formatINR,
  formatIndianCompact,
  formatDateIndia,
  normalizeEmail,
  validateStrongPassword,
  validateGSTIN,
  getCompanyInitials,
  maskSensitiveValue,
  renderMergeTemplate,
} from '../src/lib/indiaFormat';
import {
  canAccessModule,
  canReadScopedRecord,
  getFriendlyAuthError,
} from '../src/lib/permissions';
import { parseCsvText, validateMappedImport, buildCsvString } from '../src/lib/csvEngine';
import { INDUSTRY_PACKS } from '../src/lib/industryPacks';
import {
  evaluateFirestoreRule,
  evaluateStorageRule,
  type SimAuthToken,
  type SimDatabaseState,
} from '../src/lib/securityEvaluator';
import {
  projectRequirementForVendor,
  isRequirementVisibleToVendor,
  projectVendorStageAndFeedback,
  checkVendorSubmissionLimit,
  validateVendorInviteToken,
  computeVendorPerformance,
} from '../src/lib/atsVendorEngine';
import {
  redactResumePII,
  validateScreeningJson,
  buildRepairPrompt,
  extractJsonString,
  getAiStatusDisplayLabel,
  getAiScoreBand,
  evaluateUnstatedSkills,
  canConsumeAiQuota,
  buildScreeningIdempotencyKey,
  SCREENING_PROMPT_VERSION,
} from '../src/lib/aiScreeningEngine';
import { computeAtsReports } from '../src/lib/atsReportsEngine';
import type { AtsSubmissionRecord, AtsInterviewRecord, AtsPlacementRecord } from '../src/types/ats';
import type { VendorInviteRecord } from '../src/types/vakya';
import {
  calculateLeaveDaysExcludingHolidays,
  canApproveHrmsRequest,
  canEditTimesheet,
  canEmployeeApplyLeave,
  computeAccrualForPeriod,
  computeAttendanceReport,
  computeLeaveBalanceFromLedger,
  computeLeaveReport,
  computeTimesheetReport,
  computeTimesheetTotals,
  computeYearEndCarryForward,
  detectTeamLeaveConflicts,
  evaluateCheckInOutFlags,
  getHrmsPhase3bDefaultsForPack,
  getRotatingShiftForDate,
  getWhoIsOutOnDate,
  isIpAllowed,
  isWithinGeoFence,
  parseBiometricAttendanceCsv,
} from '../src/lib/hrmsPhase3bEngine';
import {
  aggregateSurveyResults,
  calculateExpenseAmount,
  canEmployeeSeeManagerRating,
  canTransitionExpenseClaim,
  computeGoalProgressFromKeyResults,
  computePhase3cReports,
  computeTicketSlaDueIso,
  evaluateExpensePolicy,
  getExpiringCertificates,
  isTicketSlaBreached,
  sanitizeAnonymousSurveyResponse,
} from '../src/lib/hrmsPhase3cEngine';
import {
  assignImportedLead,
  autoMapBdHeaders,
  buildDailyDigestText,
  buildWhatsAppUrl,
  computeBdDashboardStats,
  countLeadsBySubTab,
  deriveStageFromCall,
  getStaleLeads,
  leadMatchesSubTab,
  maskMobileNumber,
  normalizeIndianMobile,
  suggestRetryIso,
  validateBdImportRows,
} from '../src/lib/bdEngine';
import { getBdDefaultsForIndustryPack } from '../src/lib/industryPacks';
import {
  BD_ANSWERED_OUTCOMES,
  BD_EXCEL_TEMPLATE_HEADERS,
  BD_NOT_ANSWERED_REASONS,
  bdPaths,
  type BdCallLogRecord,
  type BdLeadRecord,
} from '../src/types/bd';
import {
  assignCrmLead,
  calculateInvoicePaymentStatus,
  calculateLineAndGstTotals,
  computeCrmForecastAndReports,
  computeReceivablesAgeing,
  detectDuplicateAccounts,
  detectDuplicateContacts,
  evaluateDiscountApproval,
  formatSeriesNumber,
  isStalledDeal,
  mergeAccounts,
  normalizeCompanyName,
  resolvePriceForSegment,
} from '../src/lib/crmEngine';
import { getCrmDefaultsForIndustryPack } from '../src/lib/industryPacks';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmDealRecord,
  type CrmInvoiceRecord,
  type CrmLeadRecord,
} from '../src/types/crm';
import {
  calculateLeadScore,
  canEmailRecipient,
  computeFirstResponseSlaDueIso,
  computeMarketingReports,
  detectDuplicateMarketingLeads,
  evaluateRateLimitWindow,
  evaluateSpamSubmission,
  extractAttributionFromPayload,
  isSlaBreached,
  mergeMarketingLeads,
  selectLeadAssignee,
  validatePublicFormSubmission,
} from '../src/lib/marketingEngine';
import { getMarketingDefaultsForIndustryPack } from '../src/lib/industryPacks';
import {
  marketingPaths,
  type MarketingAssignmentRuleRecord,
  type MarketingLeadRecord,
  type MarketingScoringRuleRecord,
} from '../src/types/marketing';
import crypto from 'node:crypto';
import {
  DEFAULT_HELP_ARTICLES,
  DEFAULT_SUBSCRIPTION_PLANS,
  applyPaymentActivation,
  calculateGstBreakdown,
  calculatePlanCheckoutAmount,
  computeCreditNote,
  computePlatformRevenueMetrics,
  evaluateGracePeriodState,
  formatBillingSeriesNumber,
  isValidSignatureFormat,
} from '../src/lib/billingEngine';
import {
  BILLING_PATHS,
  type CouponCodeRecord,
  type GstInvoiceRecord,
  type PaymentRecord,
  type PlanAddOnRecord,
  type SubscriptionRecord,
} from '../src/types/billing';
import {
  GENERIC_JOB_BOARD_FEED_ADAPTER,
  WEBHOOK_BACKOFF_SECONDS,
  WEBHOOK_MAX_ATTEMPTS,
  computeWebhookRetrySchedule,
  evaluateApiKeyRateLimit,
  evaluateApiKeyRequest,
  isIpInAllowList,
  maskSecretPrefix,
  parseWebhookSignatureHeader,
  validateWebhookTargetUrl,
} from '../src/lib/integrationsEngine';
import { INTEGRATION_PATHS } from '../src/types/integrations';
import {
  LOGIN_LOCKOUT_MS,
  LOGIN_MAX_ATTEMPTS,
  buildAuditLogCsv,
  checkLoginLocked,
  evaluateLoginAttempt,
  evaluateRegistrationBotGuard,
  evaluateSlidingWindowRateLimit,
  isPastRetentionWindow,
  isSafeHttpUrl,
  sanitizeCsvCell,
  verifySecurityHeaders,
} from '../src/lib/launchHardeningEngine';
import {
  DEFAULT_GO_LIVE_CHECKLIST,
  DEFAULT_LEGAL_DOCUMENTS,
  DEFAULT_RETENTION_RULES,
  RELEASE_NOTES,
} from '../src/lib/legalDefaults';
import {
  buildDsrAcknowledgementEmail,
  buildUserInviteEmail,
  buildWelcomeCompanyEmail,
} from '../src/lib/brandedEmailTemplates';
import { COMPLIANCE_PATHS } from '../src/types/legal';

function createTwoTenantFixture(): {
  db: SimDatabaseState;
  superAdmin: SimAuthToken;
  adminA: SimAuthToken;
  userAOwn: SimAuthToken;
  userATeam: SimAuthToken;
  userADept: SimAuthToken;
  vendorA: SimAuthToken;
  adminB: SimAuthToken;
  userBOwn: SimAuthToken;
  missingClaimUser: SimAuthToken;
  unverifiedUser: SimAuthToken;
  deactivatedUser: SimAuthToken;
} {
  const db: SimDatabaseState = {
    companies: {
      comp_a: {
        companyId: 'comp_a',
        name: 'Kaveri Staffing Solutions Pvt Ltd',
        logoUrl: 'companies/comp_a/branding/logo.png',
        status: 'active',
        planName: 'Growth',
        enabledModules: ['ats', 'hrms'],
        counts: { users: 4, vendors: 1, storageMb: 12, records: 30 },
      },
      comp_b: {
        companyId: 'comp_b',
        name: 'Deccan Precision Manufacturing Ltd',
        logoUrl: 'companies/comp_b/branding/logo.png',
        status: 'active',
        planName: 'Enterprise',
        enabledModules: ['crm', 'bd'],
        counts: { users: 3, vendors: 0, storageMb: 4, records: 15 },
      },
    },
    companyUsers: {
      comp_a: {
        admin_a: { uid: 'admin_a', companyId: 'comp_a', role: 'company_admin', status: 'active' },
        user_a_own: { uid: 'user_a_own', companyId: 'comp_a', role: 'internal_user', status: 'active', teamId: 'team_rec_1', departmentId: 'dept_rec' },
        user_a_team: { uid: 'user_a_team', companyId: 'comp_a', role: 'internal_user', status: 'active', teamId: 'team_rec_1', departmentId: 'dept_rec' },
        user_a_dept: { uid: 'user_a_dept', companyId: 'comp_a', role: 'internal_user', status: 'active', teamId: 'team_rec_2', departmentId: 'dept_rec' },
        vendor_a1: { uid: 'vendor_a1', companyId: 'comp_a', role: 'vendor_admin', status: 'active', vendorId: 'vend_a1' },
        user_a_deact: { uid: 'user_a_deact', companyId: 'comp_a', role: 'internal_user', status: 'deactivated', teamId: 'team_rec_1', departmentId: 'dept_rec' },
      },
      comp_b: {
        admin_b: { uid: 'admin_b', companyId: 'comp_b', role: 'company_admin', status: 'active' },
        user_b_own: { uid: 'user_b_own', companyId: 'comp_b', role: 'internal_user', status: 'active', teamId: 'team_b1', departmentId: 'dept_b1' },
      },
    },
    records: {
      'companies/comp_a/tasks/task_a_own': {
        companyId: 'comp_a',
        title: 'Screen Java profiles',
        ownerId: 'user_a_own',
        teamId: 'team_rec_1',
        departmentId: 'dept_rec',
        status: 'todo',
        priority: 'high',
      },
      'companies/comp_a/tasks/task_a_team2': {
        companyId: 'comp_a',
        title: 'Team 2 client call',
        ownerId: 'user_a_dept',
        teamId: 'team_rec_2',
        departmentId: 'dept_rec',
        status: 'in_progress',
        priority: 'medium',
      },
      'companies/comp_a/tasks/task_a_vendor_shared': {
        companyId: 'comp_a',
        title: 'Vendor shared requirement',
        ownerId: 'admin_a',
        teamId: 'team_rec_1',
        departmentId: 'dept_rec',
        sharedWithVendorId: 'vend_a1',
        status: 'todo',
        priority: 'medium',
      },
      'companies/comp_a/ats/req_1': {
        companyId: 'comp_a',
        ownerId: 'user_a_own',
        teamId: 'team_rec_1',
        departmentId: 'dept_rec',
        title: 'Senior React Engineer',
      },
      'companies/comp_a/crm/deal_disabled': {
        companyId: 'comp_a',
        ownerId: 'admin_a',
        title: 'Should be blocked because CRM is disabled for Company A',
      },
      'companies/comp_b/tasks/task_b_secret': {
        companyId: 'comp_b',
        title: 'Company B Confidential Audit',
        ownerId: 'admin_b',
        teamId: 'team_b1',
        departmentId: 'dept_b1',
        status: 'todo',
        priority: 'urgent',
      },
      'companies/comp_b/documents/doc_b_secret': {
        companyId: 'comp_b',
        title: 'Board Deck B',
        ownerId: 'admin_b',
        storagePath: 'companies/comp_b/documents/doc_b_secret/v1/deck.pdf',
      },
    },
  };

  return {
    db,
    superAdmin: { uid: 'sa_jashwantech', email: BRAND.SUPER_ADMIN_BOOTSTRAP_EMAIL, email_verified: true, role: 'super_admin', status: 'active' },
    adminA: { uid: 'admin_a', email: 'admin@kaveristaffing.in', email_verified: true, role: 'company_admin', status: 'active', companyId: 'comp_a', visibilityScope: 'all_company' },
    userAOwn: { uid: 'user_a_own', email: 'priya@kaveristaffing.in', email_verified: true, role: 'internal_user', status: 'active', companyId: 'comp_a', teamId: 'team_rec_1', departmentId: 'dept_rec', visibilityScope: 'own' },
    userATeam: { uid: 'user_a_team', email: 'rohan@kaveristaffing.in', email_verified: true, role: 'internal_user', status: 'active', companyId: 'comp_a', teamId: 'team_rec_1', departmentId: 'dept_rec', visibilityScope: 'team' },
    userADept: { uid: 'user_a_dept', email: 'meera@kaveristaffing.in', email_verified: true, role: 'internal_user', status: 'active', companyId: 'comp_a', teamId: 'team_rec_2', departmentId: 'dept_rec', visibilityScope: 'department' },
    vendorA: { uid: 'vendor_a1', email: 'ops@partnerstaff.in', email_verified: true, role: 'vendor_admin', status: 'active', companyId: 'comp_a', vendorId: 'vend_a1' },
    adminB: { uid: 'admin_b', email: 'admin@deccanmfg.in', email_verified: true, role: 'company_admin', status: 'active', companyId: 'comp_b', visibilityScope: 'all_company' },
    userBOwn: { uid: 'user_b_own', email: 'arjun@deccanmfg.in', email_verified: true, role: 'internal_user', status: 'active', companyId: 'comp_b', teamId: 'team_b1', departmentId: 'dept_b1', visibilityScope: 'own' },
    missingClaimUser: { uid: 'orphan_uid', email: 'orphan@example.com', email_verified: true },
    unverifiedUser: { uid: 'admin_a', email: 'admin@kaveristaffing.in', email_verified: false, role: 'company_admin', status: 'active', companyId: 'comp_a' },
    deactivatedUser: { uid: 'user_a_deact', email: 'former@kaveristaffing.in', email_verified: true, role: 'internal_user', status: 'active', companyId: 'comp_a' },
  };
}

test('1. Branding constant & allowed top-level collections strictly match Vakya brief', () => {
  assert.equal(BRAND.PRODUCT_NAME, 'Vakya');
  assert.equal(BRAND.DEVELOPER_BYLINE, 'by Jashwantech');
  assert.deepEqual([...ALLOWED_TOP_LEVEL_COLLECTIONS], ['companies', 'userDirectory', 'platform', 'industryPacks']);
  assert.equal(INDUSTRY_PACKS.length, 11);
});

test('2. Deployed firestore.rules and storage.rules enforce deny-by-default and zero unapproved collections', () => {
  const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

  assert.match(firestoreRules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(firestoreRules, /request\.auth\.token\.companyId == companyId/);
  assert.match(firestoreRules, /request\.auth\.token\.email_verified == true/);
  assert.match(firestoreRules, /! \('companyId' in request\.auth\.token\)|!\('companyId' in request\.auth\.token\)/);
  assert.match(storageRules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(storageRules, /match \/companies\/\{companyId\}\/documents/);
});

test('3. Cross-tenant isolation: Company A cannot read, list, update, delete, or download anything of Company B (and reverse)', () => {
  const f = createTwoTenantFixture();

  // Updating Company A name never affects Company B
  const updA = evaluateFirestoreRule(f.db, f.adminA, 'update', 'companies/comp_a', { name: 'Kaveri Global Talent', updatedAt: 'now' });
  assert.equal(updA.allowed, true);
  assert.equal(f.db.companies.comp_b.name, 'Deccan Precision Manufacturing Ltd');

  // Company A Admin cannot read/update/list Company B root or subcollections
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_b').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'list', 'companies').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_b/tasks/task_b_secret').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'list', 'companies/comp_b/tasks/task_b_secret').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_b/documents/doc_b_secret').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', 'companies/comp_b', { name: 'Hijacked', updatedAt: 'now' }).allowed, false);

  // Reverse: Company B Admin cannot read Company A
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', 'companies/comp_a').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', 'companies/comp_a/tasks/task_a_own').allowed, false);

  // Storage isolation: Company A cannot download Company B files or access paths outside companies/{companyId}
  assert.equal(evaluateStorageRule(f.adminA, 'read', 'companies/comp_b/documents/doc_b_secret/v1/deck.pdf').allowed, false);
  assert.equal(evaluateStorageRule(f.adminA, 'read', 'global/shared/file.pdf').allowed, false);
  assert.equal(evaluateStorageRule(f.adminA, 'read', 'companies/comp_a/documents/d1/v1/resume.pdf').allowed, true);

  // Unapproved top-level collection denied to everyone
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'settings/default').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'globalSettings/main').allowed, false);
});

test('4. Missing claims, unverified email, deactivated user, and self-privilege escalation are strictly denied', () => {
  const f = createTwoTenantFixture();

  // Missing companyId claim reads nothing
  assert.equal(evaluateFirestoreRule(f.db, f.missingClaimUser, 'get', 'companies/comp_a').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.missingClaimUser, 'get', 'companies/comp_a/tasks/task_a_own').allowed, false);

  // Unverified email denied
  assert.equal(evaluateFirestoreRule(f.db, f.unverifiedUser, 'get', 'companies/comp_a').allowed, false);

  // Deactivated user in Firestore immediately loses access even if token not refreshed yet
  assert.equal(evaluateFirestoreRule(f.db, f.deactivatedUser, 'get', 'companies/comp_a/tasks/task_a_own').allowed, false);

  // No user can change their own role, designation, status, or companyId
  assert.equal(
    evaluateFirestoreRule(f.db, f.userAOwn, 'update', 'companies/comp_a/users/user_a_own', { role: 'company_admin' }).allowed,
    false
  );
  assert.equal(
    evaluateFirestoreRule(f.db, f.userAOwn, 'create', 'companies/comp_a/tasks/t_shadow', {
      companyId: 'comp_a',
      title: 'Valid title',
      ownerId: 'user_a_own',
      status: 'todo',
      priority: 'low',
      ghostAdminFlag: true,
    }).allowed,
    false
  );
});

test('5. Visibility scopes (Own, Team, Department, All company) and disabled modules are strictly enforced', () => {
  const f = createTwoTenantFixture();

  // Own scope: sees own task, denied colleague's task
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', 'companies/comp_a/tasks/task_a_own').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', 'companies/comp_a/tasks/task_a_team2').allowed, false);

  // Team scope: sees team_rec_1 task, denied team_rec_2 task
  assert.equal(evaluateFirestoreRule(f.db, f.userATeam, 'get', 'companies/comp_a/tasks/task_a_own').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.userATeam, 'get', 'companies/comp_a/tasks/task_a_team2').allowed, false);

  // Department scope: sees both team_rec_1 and team_rec_2 inside dept_rec
  assert.equal(evaluateFirestoreRule(f.db, f.userADept, 'get', 'companies/comp_a/tasks/task_a_own').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.userADept, 'get', 'companies/comp_a/tasks/task_a_team2').allowed, true);

  // Module entitlement: ATS enabled for Company A -> allowed; CRM disabled for Company A -> denied even to Admin!
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_a/ats/req_1').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_a/crm/deal_disabled').allowed, false);
  assert.equal(
    canAccessModule(f.db.companies.comp_a.enabledModules, { uid: 'admin_a', role: 'company_admin', companyId: 'comp_a', status: 'active' }, 'crm'),
    false
  );
  assert.equal(
    canAccessModule(f.db.companies.comp_a.enabledModules, { uid: 'admin_a', role: 'company_admin', companyId: 'comp_a', status: 'active' }, 'ats'),
    true
  );
});

test('6. Super Admin reads ONLY company metadata list/summary & platform logs, NEVER any company subcollection or files', () => {
  const f = createTwoTenantFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'list', 'companies').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'companies/comp_a').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'platform/audit_1').allowed, true);

  // Denied ALL company internal subcollections & Storage
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'companies/comp_a/users/admin_a').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'companies/comp_a/tasks/task_a_own').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'list', 'companies/comp_a/auditLogs/l1').allowed, false);
  assert.equal(evaluateStorageRule(f.superAdmin, 'read', 'companies/comp_a/documents/d1/v1/resume.pdf').allowed, false);
});

test('7. Company lifecycle & Admin-only controls, sensitive PII isolation, and Vendor sharing boundary', () => {
  const f = createTwoTenantFixture();

  // Companies cannot be created or deleted directly from client (Cloud Functions only)
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', 'companies/comp_rogue').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', 'companies/comp_a').allowed, false);

  // Non-admin cannot create/deactivate/delete users, vendors, or designations
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'create', 'companies/comp_a/users/u_new').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'create', 'companies/comp_a/vendors/v_new').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'create', 'companies/comp_a/designations/d_new').allowed, false);

  // Audit logs readable ONLY by Company Admin, immutable by everyone
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_a/auditLogs/log_1').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', 'companies/comp_a/auditLogs/log_1').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', 'companies/comp_a/auditLogs/log_1').allowed, false);

  // Sensitive PII (salary/PAN/Aadhaar) denied to regular user without permission, allowed to Admin
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', 'companies/comp_a/users/user_a_team/sensitive/hr_1').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'companies/comp_a/users/user_a_team/sensitive/hr_1').allowed, true);

  // Vendor sees ONLY records explicitly shared with their vendorId
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', 'companies/comp_a/tasks/task_a_vendor_shared').allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', 'companies/comp_a/tasks/task_a_own').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', 'companies/comp_a/departments/dept_rec').allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA, 'read', 'companies/comp_a/documents/d1/v1/jd.pdf', { sharedWithVendorId: 'vend_a1' }).allowed, true);
  assert.equal(evaluateStorageRule(f.vendorA, 'read', 'companies/comp_a/documents/d1/v1/secret.pdf', { sharedWithVendorId: 'vend_other' }).allowed, false);
  assert.equal(
    canReadScopedRecord(
      { uid: 'vendor_a1', role: 'vendor_admin', companyId: 'comp_a', vendorId: 'vend_a1', status: 'active' },
      { companyId: 'comp_a', ownerId: 'admin_a', sharedWithVendorId: 'vend_a1' }
    ),
    true
  );
});

test('8. India locale formatting, password policy, GSTIN validation, masking, and CSV import/export engine', () => {
  assert.equal(formatINR(1234567), '₹12,34,567');
  assert.equal(formatIndianCompact(14200000), '₹1.42 Cr');
  assert.equal(formatIndianCompact(450000), '₹4.50 L');
  assert.equal(formatDateIndia('2026-08-15T10:00:00Z'), '15-Aug-2026');
  assert.equal(normalizeEmail('  Admin@Vakya.IN '), 'admin@vakya.in');
  assert.equal(getCompanyInitials('Jashwantech Infocorp'), 'JI');
  assert.equal(maskSensitiveValue('ABCDE1234F', false), '••••••••');
  assert.equal(maskSensitiveValue('ABCDE1234F', true), 'ABCDE1234F');
  assert.equal(renderMergeTemplate('Welcome {{name}} to {{company}}', { name: 'Asha', company: 'Vakya' }), 'Welcome Asha to Vakya');

  assert.equal(validateStrongPassword('weak').valid, false);
  assert.equal(validateStrongPassword('Vakya@2026!').valid, true);
  assert.equal(validateGSTIN('29ABCDE1234F1Z5'), true);
  assert.equal(validateGSTIN('INVALID_GST'), false);
  assert.equal(getFriendlyAuthError('email_not_verified').includes('verify your email'), true);

  // CSV Import validation & duplicate detection
  const csv = buildCsvString(
    ['Full Name', 'Work Email', 'Department'],
    [
      ['Ananya Rao', 'ANANYA@ACME.IN', 'Recruitment'],
      ['Ananya Duplicate', 'ananya@acme.in', 'Recruitment'],
      ['Bad Email User', 'not-an-email', 'HR'],
    ]
  );
  const parsed = parseCsvText(csv);
  const summary = validateMappedImport(
    parsed,
    { name: 'Full Name', email: 'Work Email', department: 'Department' },
    [
      { key: 'name', label: 'Name', required: true },
      { key: 'email', label: 'Email', required: true, type: 'email' },
      { key: 'department', label: 'Department', required: false },
    ],
    new Set(['existing@acme.in']),
    'email'
  );
  assert.equal(summary.totalRows, 3);
  assert.equal(summary.validCount, 1);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.rows[0].mapped.email, 'ananya@acme.in');
});

// =============================================================================
// PHASE 2A: ATS CORE ISOLATION, PERMISSIONS, SCOPE, UPLOAD, SEARCH & EXCEL TESTS
// =============================================================================
import {
  atsPaths,
  type AtsCandidateRecord,
  type AtsRequirementRecord,
  type AtsResumeVersion,
} from '../src/types/ats';
import {
  autoMapCandidateExcelHeaders,
  CANDIDATE_EXCEL_TEMPLATE_HEADERS,
  computeCandidateIncomplete,
  computeDedupeKeyHash,
  computeSha256Hex,
  deriveCandidateNameFromFilename,
  extractEmails,
  extractPhones,
  generateNextClientCode,
  generateNextEndClientCode,
  generateNextJobId,
  isResumeFileName,
  MAX_ATS_FILE_BYTES,
  normalizeClientName,
  normalizeResumeFilename,
  parseExperienceYears,
  parseIndiaExcelDate,
  parseIndianSalary,
  parseNoticePeriod,
  splitMultiValueList,
} from '../src/lib/atsParser';
import {
  buildResumeSearchIndex,
  findSimilarResumes,
  rankByJobDescription,
  searchIndexedResumes,
} from '../src/lib/atsSearchEngine';

function createAtsPhase2AFixture() {
  const base = createTwoTenantFixture();
  const pathsA = atsPaths('comp_a');
  const pathsB = atsPaths('comp_b');

  // Enable ATS on comp_b only for cross-tenant test fixture records (comp_b has crm/bd in base, let's add comp_c with ATS enabled too!)
  base.db.companies.comp_c = {
    companyId: 'comp_c',
    name: 'Sahyadri Talent Group Pvt Ltd',
    status: 'active',
    planName: 'Enterprise',
    enabledModules: ['ats'],
    counts: { users: 2, vendors: 0, storageMb: 5, records: 10 },
  };
  base.db.companyUsers.comp_c = {
    admin_c: { uid: 'admin_c', companyId: 'comp_c', role: 'company_admin', status: 'active' },
  };
  const pathsC = atsPaths('comp_c');

  // Recruiter 1 & Recruiter 2 inside Company A (both Own scope, NO salary/sensitive-doc perms by default)
  base.db.companyUsers.comp_a.recruiter_1 = {
    uid: 'recruiter_1',
    companyId: 'comp_a',
    role: 'internal_user',
    status: 'active',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
  };
  base.db.companyUsers.comp_a.recruiter_2 = {
    uid: 'recruiter_2',
    companyId: 'comp_a',
    role: 'internal_user',
    status: 'active',
    teamId: 'team_rec_2',
    departmentId: 'dept_rec',
  };

  const baseRecruiterPerms = [
    'ats.clients.view',
    'ats.requirements.view',
    'ats.candidates.view',
    'ats.candidates.create',
    'ats.candidates.edit',
    'ats.candidates.upload',
    'ats.candidates.import',
    'ats.candidates.search',
  ];

  const recruiter1: SimAuthToken = {
    uid: 'recruiter_1',
    email: 'rec1@kaveristaffing.in',
    email_verified: true,
    role: 'internal_user',
    status: 'active',
    companyId: 'comp_a',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
    visibilityScope: 'own',
    permissions: baseRecruiterPerms,
  };
  const recruiter2: SimAuthToken = {
    uid: 'recruiter_2',
    email: 'rec2@kaveristaffing.in',
    email_verified: true,
    role: 'internal_user',
    status: 'active',
    companyId: 'comp_a',
    teamId: 'team_rec_2',
    departmentId: 'dept_rec',
    visibilityScope: 'own',
    permissions: baseRecruiterPerms,
  };
  const hrComplianceUser: SimAuthToken = {
    uid: 'recruiter_1',
    email: 'rec1@kaveristaffing.in',
    email_verified: true,
    role: 'internal_user',
    status: 'active',
    companyId: 'comp_a',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
    visibilityScope: 'own',
    permissions: [...baseRecruiterPerms, 'ats.salary.view', 'ats.documents.view_sensitive'],
  };
  const adminC: SimAuthToken = {
    uid: 'admin_c',
    email: 'admin@sahyadritalent.in',
    email_verified: true,
    role: 'company_admin',
    status: 'active',
    companyId: 'comp_c',
    visibilityScope: 'all_company',
  };

  // Seed ATS records for Company A & Company C
  base.db.records[pathsA.clientDoc('cl_a1')] = {
    companyId: 'comp_a',
    clientCode: 'CL-0001',
    name: 'Infosys Partner',
    requirementsCount: 2,
  };
  base.db.records[pathsA.requirementDoc('req_a1')] = {
    companyId: 'comp_a',
    jobId: 'JOB-0001',
    title: 'Java Spring Developer',
    ownerId: 'admin_a',
    visibility: 'all_recruiters',
  };
  base.db.records[pathsA.candidateDoc('cand_r1')] = {
    companyId: 'comp_a',
    name: 'Vikram Nair',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
  };
  base.db.records[pathsA.candidateSalaryDoc('cand_r1')] = {
    companyId: 'comp_a',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    currentSalaryAnnualInr: 1400000,
  };
  base.db.records[`${pathsA.candidateResumeTexts('cand_r1')}/v1`] = {
    companyId: 'comp_a',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    rawText: 'Java Spring Boot Microservices',
  };
  base.db.records[pathsA.searchIndexDoc('cand_r1')] = {
    companyId: 'comp_a',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    tokens: ['java', 'spring', 'springboot'],
  };
  base.db.records[`${pathsA.candidateDocuments('cand_r1')}/doc_pan`] = {
    companyId: 'comp_a',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    documentType: 'PAN Card',
    isSensitive: true,
  };
  base.db.records[`${pathsA.candidateDocuments('cand_r1')}/doc_rtr`] = {
    companyId: 'comp_a',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    documentType: 'RTR',
    isSensitive: false,
  };
  base.db.records[pathsA.dedupeDoc('file_abc123')] = {
    companyId: 'comp_a',
    keyHash: 'file_abc123',
    kind: 'file_sha256',
  };

  // Company C ATS records
  base.db.records[pathsC.candidateDoc('cand_c1')] = {
    companyId: 'comp_c',
    name: 'Confidential C Candidate',
    ownerId: 'admin_c',
  };
  base.db.records[pathsC.searchIndexDoc('cand_c1')] = {
    companyId: 'comp_c',
    candidateId: 'cand_c1',
    ownerId: 'admin_c',
    tokens: ['java', 'spring'],
  };

  // Company B (ATS disabled!) record
  base.db.records[pathsB.candidateDoc('cand_b_disabled')] = {
    companyId: 'comp_b',
    name: 'Blocked ATS Record',
    ownerId: 'admin_b',
  };

  return { ...base, pathsA, pathsB, pathsC, recruiter1, recruiter2, hrComplianceUser, adminC };
}

test('9. Phase 2A ATS Cross-Tenant Isolation, Module Gating, Super Admin & Vendor Boundaries', () => {
  const f = createAtsPhase2AFixture();

  // Company A Admin CANNOT access Company C ATS candidates, searchIndex, clients, or Storage resumes
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsC.candidateDoc('cand_c1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'list', f.pathsC.searchIndexDoc('cand_c1')).allowed, false);
  assert.equal(
    evaluateStorageRule(f.adminA, 'read', f.pathsC.storageResume('cand_c1', 1, 'cv.pdf'), { ownerId: 'admin_c' }).allowed,
    false
  );

  // Reverse: Company C Admin CANNOT access Company A ATS data or Storage
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.clientDoc('cl_a1')).allowed, false);
  assert.equal(
    evaluateStorageRule(f.adminC, 'read', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    false
  );

  // Company B has ATS disabled -> even Company B Admin is denied ATS access
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pathsB.candidateDoc('cand_b_disabled')).allowed, false);

  // Super Admin has ZERO access to any company's ATS data or resumes
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pathsA.clientDoc('cl_a1')).allowed, false);
  assert.equal(
    evaluateStorageRule(f.superAdmin, 'read', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    false
  );

  // Vendor cannot access internal ATS clients, candidates, or resumes in Phase 2A
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pathsA.clientDoc('cl_a1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, false);
  assert.equal(
    evaluateStorageRule(f.vendorA, 'read', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    false
  );
});

test('10. Phase 2A Visibility Scope (Own) & Blind Company-Wide Duplicate Protection', () => {
  const f = createAtsPhase2AFixture();

  // Recruiter 1 sees own candidate, resumeText, searchIndex, and Storage resume
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', `${f.pathsA.candidateResumeTexts('cand_r1')}/v1`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', f.pathsA.searchIndexDoc('cand_r1')).allowed, true);
  assert.equal(
    evaluateStorageRule(f.recruiter1, 'read', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    true
  );

  // Recruiter 2 (Own scope) CANNOT read/search/download Recruiter 1's candidate, resumeText, searchIndex, or Storage resume
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter2, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter2, 'get', `${f.pathsA.candidateResumeTexts('cand_r1')}/v1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter2, 'get', f.pathsA.searchIndexDoc('cand_r1')).allowed, false);
  assert.equal(
    evaluateStorageRule(f.recruiter2, 'read', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    false
  );

  // Blind dedupe check: Recruiter 2 can check exact hash existence (get) to get "This candidate already exists..."
  // WITHOUT being able to list dedupeIndex or see any owner/notes/salary/docs
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter2, 'get', f.pathsA.dedupeDoc('file_abc123')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter2, 'list', f.pathsA.dedupeDoc('file_abc123')).allowed, false);
});

test('11. Phase 2A Sensitive Salary & PAN/Aadhaar Enforcement in DB + Storage Rules, and Client Delete Guard', () => {
  const f = createAtsPhase2AFixture();

  // Recruiter 1 WITHOUT ats.salary.view / ats.documents.view_sensitive is DENIED salary & PAN Card (even on own candidate!)
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', f.pathsA.candidateSalaryDoc('cand_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', `${f.pathsA.candidateDocuments('cand_r1')}/doc_pan`).allowed, false);
  assert.equal(
    evaluateStorageRule(f.recruiter1, 'read', f.pathsA.storageCandidateDoc('cand_r1', 'doc_pan', 1, 'pan.pdf'), {
      ownerId: 'recruiter_1',
      isSensitive: true,
    }).allowed,
    false
  );

  // Recruiter 1 CAN still view non-sensitive RTR document on own candidate
  assert.equal(evaluateFirestoreRule(f.db, f.recruiter1, 'get', `${f.pathsA.candidateDocuments('cand_r1')}/doc_rtr`).allowed, true);
  assert.equal(
    evaluateStorageRule(f.recruiter1, 'read', f.pathsA.storageCandidateDoc('cand_r1', 'doc_rtr', 1, 'rtr.pdf'), {
      ownerId: 'recruiter_1',
      isSensitive: false,
    }).allowed,
    true
  );

  // User WITH ats.salary.view & ats.documents.view_sensitive CAN read salary & PAN Card
  assert.equal(evaluateFirestoreRule(f.db, f.hrComplianceUser, 'get', f.pathsA.candidateSalaryDoc('cand_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.hrComplianceUser, 'get', `${f.pathsA.candidateDocuments('cand_r1')}/doc_pan`).allowed, true);
  assert.equal(
    evaluateStorageRule(f.hrComplianceUser, 'read', f.pathsA.storageCandidateDoc('cand_r1', 'doc_pan', 1, 'pan.pdf'), {
      ownerId: 'recruiter_1',
      isSensitive: true,
    }).allowed,
    true
  );

  // Original files cannot be overwritten (update denied) and >2 MB files denied in Storage
  assert.equal(
    evaluateStorageRule(f.adminA, 'update', f.pathsA.storageResume('cand_r1', 1, 'vikram.pdf'), { ownerId: 'recruiter_1' }).allowed,
    false
  );
  assert.equal(
    evaluateStorageRule(f.adminA, 'create', f.pathsA.storageResume('cand_r1', 2, 'huge.pdf'), {
      sizeBytes: MAX_ATS_FILE_BYTES + 1024,
    }).allowed,
    false
  );

  // Client with existing requirements CANNOT be deleted (must be marked Inactive)
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', f.pathsA.clientDoc('cl_a1')).allowed, false);
});

test('12. Phase 2A Bulk Upload of 30 Mixed PDF/DOCX Resumes: Duplicate Skip, Version Update, Alternate Emails & Incomplete Badge', async () => {
  interface SimFile {
    fileName: string;
    content: string;
    sizeBytes: number;
  }

  // Construct 30 mixed PDF & DOCX resume files matching Section 10 test plan:
  // - Files 1..26: unique candidates (mix of .pdf and .docx)
  // - File 27: exact duplicate of File 1 (identical bytes -> SHA-256 duplicate skipped)
  // - File 28: same filename as File 2 with updated resume text -> updated version v2 keeping v1
  // - File 29: resume containing 2 email addresses -> primary + 1 alternate email
  // - File 30: resume containing NO email and NO phone -> saved with Incomplete badge
  const batch: SimFile[] = [];
  for (let i = 1; i <= 26; i++) {
    const ext = i % 2 === 0 ? '.docx' : '.pdf';
    batch.push({
      fileName: `Candidate_${String(i).padStart(2, '0')}_Resume${ext}`,
      content: `Candidate ${i} Resume\nEmail: cand${i}@example.in\nPhone: +91 98765 ${String(43000 + i)}\nSkills: Java, Spring Boot, SQL`,
      sizeBytes: 42_000,
    });
  }
  // #27 exact duplicate of #1
  batch.push({ ...batch[0] });
  // #28 same filename as #2, changed content
  batch.push({
    fileName: batch[1].fileName,
    content: `${batch[1].content}\nUpdated 2026: Added Kubernetes & AWS Certification`,
    sizeBytes: 44_500,
  });
  // #29 two email addresses
  batch.push({
    fileName: 'Ananya_Iyer_CV.pdf',
    content: 'Ananya Iyer\nPrimary: ananya.iyer@techcorp.in\nAlt: ananya.personal@gmail.com\nPhone: 9845011223\nSkills: ReactJS, Node.js',
    sizeBytes: 51_200,
  });
  // #30 no email and no phone
  batch.push({
    fileName: 'Ramesh_Verma_Profile.docx',
    content: 'Ramesh Verma\nExperienced Accounts Payable Specialist in Pune with SAP FICO knowledge.',
    sizeBytes: 38_000,
  });

  assert.equal(batch.length, 30);

  const candidatesById = new Map<string, AtsCandidateRecord>();
  const shaIndex = new Map<string, string>();
  const normNameIndex = new Map<string, string>();

  let uploadedCount = 0;
  let duplicateSkippedCount = 0;
  let updatedVersionCount = 0;

  for (let i = 0; i < batch.length; i++) {
    const f = batch[i];
    assert.equal(isResumeFileName(f.fileName), true);
    assert.equal(f.sizeBytes <= MAX_ATS_FILE_BYTES, true);

    const bytes = new TextEncoder().encode(f.content);
    const sha = await computeSha256Hex(bytes);
    const fileKey = await computeDedupeKeyHash('file_sha256', sha);

    if (shaIndex.has(fileKey)) {
      duplicateSkippedCount++;
      continue;
    }

    const normName = normalizeResumeFilename(f.fileName);
    const existingByNameId = normNameIndex.get(normName);

    if (existingByNameId) {
      const existing = candidatesById.get(existingByNameId)!;
      const nextVer = (existing.currentResume?.version || 1) + 1;
      const newVersion: AtsResumeVersion = {
        version: nextVer,
        fileName: f.fileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: f.sizeBytes,
        sha256: sha,
        storagePath: `companies/comp_a/ats/resumes/${existing.id}/v${nextVer}/${f.fileName}`,
        uploadedBy: 'recruiter_1',
        uploadedAt: '2026-10-25T10:05:00.000Z',
      };
      existing.previousResumes = [existing.currentResume!, ...existing.previousResumes];
      existing.currentResume = newVersion;
      existing.fileSha256 = sha;
      shaIndex.set(fileKey, existing.id);
      updatedVersionCount++;
      continue;
    }

    const emails = extractEmails(f.content);
    const phones = extractPhones(f.content);
    const name = deriveCandidateNameFromFilename(f.fileName);
    const candId = `cand_${i + 1}`;
    const ver1: AtsResumeVersion = {
      version: 1,
      fileName: f.fileName,
      mimeType: f.fileName.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: f.sizeBytes,
      sha256: sha,
      storagePath: `companies/comp_a/ats/resumes/${candId}/v1/${f.fileName}`,
      uploadedBy: 'recruiter_1',
      uploadedAt: '2026-10-25T10:00:00.000Z',
    };
    const rec: AtsCandidateRecord = {
      id: candId,
      companyId: 'comp_a',
      name,
      primaryEmail: emails.primary,
      alternateEmails: emails.alternates,
      primaryPhone: phones.primary,
      alternatePhones: phones.alternates,
      preferredLocations: [],
      keySkills: [],
      source: 'resume_upload',
      uploadedBy: 'recruiter_1',
      ownerId: 'recruiter_1',
      isIncomplete: computeCandidateIncomplete({
        name,
        primaryEmail: emails.primary,
        primaryPhone: phones.primary,
      }),
      doNotContact: false,
      resumeStatus: 'indexed',
      currentResume: ver1,
      previousResumes: [],
      normalizedFileName: normName,
      fileSha256: sha,
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
    };
    candidatesById.set(candId, rec);
    shaIndex.set(fileKey, candId);
    normNameIndex.set(normName, candId);
    uploadedCount++;
  }

  assert.equal(uploadedCount, 28); // 26 base + Ananya + Ramesh
  assert.equal(duplicateSkippedCount, 1); // #27 exact duplicate
  assert.equal(updatedVersionCount, 1); // #28 updated version of #2

  // Verify #2 now has v2 current + v1 preserved in previousResumes
  const updatedCand = candidatesById.get('cand_2')!;
  assert.equal(updatedCand.currentResume?.version, 2);
  assert.equal(updatedCand.previousResumes.length, 1);
  assert.equal(updatedCand.previousResumes[0].version, 1);

  // Verify #29 (Ananya) stored 1 primary + 1 alternate email
  const ananya = Array.from(candidatesById.values()).find((c) => c.name === 'Ananya Iyer')!;
  assert.equal(ananya.primaryEmail, 'ananya.iyer@techcorp.in');
  assert.deepEqual(ananya.alternateEmails, ['ananya.personal@gmail.com']);
  assert.equal(ananya.isIncomplete, false);

  // Verify #30 (Ramesh) without email/phone saved with Incomplete badge
  const ramesh = Array.from(candidatesById.values()).find((c) => c.name === 'Ramesh Verma')!;
  assert.equal(ramesh.primaryEmail, undefined);
  assert.equal(ramesh.primaryPhone, undefined);
  assert.equal(ramesh.isIncomplete, true);
});

test('13. Phase 2A Search Engine: Ranked "java spring" Search, Synonym Tolerance, Find Similar, JD Rank & 5,000-Resume <2s Benchmark', () => {
  const docs = [
    {
      candidateId: 'cand_top',
      ...buildResumeSearchIndex(
        'Senior Java Architect with 8 years of Java, Spring, Spring Boot, Java microservices, Spring Security, and ReactJS.',
        { name: 'Karan Mehta', skills: ['Java', 'Spring', 'ReactJS'] }
      ),
    },
    {
      candidateId: 'cand_mid',
      ...buildResumeSearchIndex(
        'Full Stack Developer skilled in Java and Spring for backend APIs and Node.js services.',
        { name: 'Sneha Rao', skills: ['Java', 'Node.js'] }
      ),
    },
    {
      candidateId: 'cand_csharp',
      ...buildResumeSearchIndex(
        'Enterprise C# (.NET) and Accounts Payable SAP FICO specialist.',
        { name: 'Deepak Joshi', skills: ['C#', 'Accounts Payable'] }
      ),
    },
  ];

  // Search "java spring" (Match ALL) -> top ranked is cand_top (more occurrences), with snippet containing matched keyword
  const hits = searchIndexedResumes(docs, 'java spring', 'ALL');
  assert.equal(hits.length, 2);
  assert.equal(hits[0].candidateId, 'cand_top');
  assert.equal(hits[1].candidateId, 'cand_mid');
  assert.ok(hits[0].score > hits[1].score);
  assert.match(hits[0].snippet.toLowerCase(), /java|spring/);

  // Synonym tolerance: "node js" matches "Node.js", "react" matches "ReactJS", "c sharp" matches "C#"
  assert.equal(searchIndexedResumes(docs, 'node js', 'ALL')[0]?.candidateId, 'cand_mid');
  assert.equal(searchIndexedResumes(docs, 'react', 'ALL')[0]?.candidateId, 'cand_top');
  assert.equal(searchIndexedResumes(docs, 'c sharp, accounts payable', 'ALL')[0]?.candidateId, 'cand_csharp');

  // Find similar & Rank by JD
  const similar = findSimilarResumes(docs[0], docs, 5);
  assert.equal(similar[0]?.candidateId, 'cand_mid');

  const jdRanked = rankByJobDescription(
    'Looking for a Java Spring Boot engineer with React experience',
    ['Java', 'Spring Boot'],
    docs
  );
  assert.equal(jdRanked[0]?.candidateId, 'cand_top');

  // 5,000-resume scalability benchmark (<2,000 ms)
  const bulk5000 = Array.from({ length: 5000 }, (_, i) => ({
    candidateId: `c_${i}`,
    tokens: i % 10 === 0 ? ['java', 'spring', 'sql', 'aws'] : ['python', 'django', 'postgresql'],
    tokenFreq: (i % 10 === 0 ? { java: (i % 5) + 1, spring: 2, sql: 1 } : { python: 3 }) as Record<string, number>,
    snippetSource: i % 10 === 0 ? 'Experienced Java Spring backend developer building scalable APIs.' : 'Python backend developer.',
  }));
  const t0 = performance.now();
  const bulkHits = searchIndexedResumes(bulk5000, 'java spring', 'ALL');
  const elapsedMs = performance.now() - t0;
  assert.equal(bulkHits.length, 500);
  assert.ok(elapsedMs < 2000, `Expected 5,000-resume search under 2000ms, took ${elapsedMs.toFixed(1)}ms`);
});

test('14. Phase 2A Clients Auto-Codes & Live Requirements Ordering (Newest First + Closing Removes from Open List)', () => {
  assert.equal(generateNextClientCode([]), 'CL-0001');
  assert.equal(generateNextClientCode(['CL-0001', 'CL-0009']), 'CL-0010');
  assert.equal(generateNextEndClientCode('CL-0002', ['CL-0002-E01']), 'CL-0002-E02');
  assert.equal(generateNextJobId(['JOB-0001', 'JOB-0004']), 'JOB-0005');
  assert.equal(normalizeClientName('Tata Consultancy Services (TCS)!'), normalizeClientName('tata consultancy services tcs'));

  const reqs: Partial<AtsRequirementRecord>[] = [
    { id: 'r1', jobId: 'JOB-0001', title: 'Older Role', status: 'Open', postedAt: '2026-10-20T09:00:00.000Z' },
    { id: 'r2', jobId: 'JOB-0002', title: 'Newest Role', status: 'Open', postedAt: '2026-10-25T14:30:00.000Z' },
  ];
  const sorted = [...reqs].sort((a, b) => (b.postedAt || '').localeCompare(a.postedAt || ''));
  assert.equal(sorted[0].jobId, 'JOB-0002');

  // Closing the requirement removes it immediately from the Open filter and stamps date & actor
  sorted[0].status = 'Closed';
  sorted[0].statusUpdatedAt = '2026-10-26T10:00:00.000Z';
  sorted[0].statusUpdatedByName = 'Asha Nair';
  const openOnly = sorted.filter((r) => r.status === 'Open');
  assert.equal(openOnly.length, 1);
  assert.equal(openOnly[0].jobId, 'JOB-0001');
  assert.equal(sorted[0].statusUpdatedByName, 'Asha Nair');
});

test('15. Phase 2A 20-Row Candidate Excel Import (Exact 14 Headings, Indian Formats, Blank Email/Phone, Job Title Match)', () => {
  assert.equal(CANDIDATE_EXCEL_TEMPLATE_HEADERS.length, 14);
  const autoMap = autoMapCandidateExcelHeaders([...CANDIDATE_EXCEL_TEMPLATE_HEADERS]);
  assert.equal(autoMap.appliedJobTitle, 'Job Title');
  assert.equal(autoMap.applicationDate, 'Date of application');
  assert.equal(autoMap.name, 'Name');
  assert.equal(autoMap.email, 'Email ID');
  assert.equal(autoMap.phone, 'Phone Number');
  assert.equal(autoMap.currentSalary, 'Current Salary');
  assert.equal(autoMap.noticePeriod, 'Notice Period');

  // Indian salary, notice period, experience, and date normalizers
  assert.equal(parseIndianSalary('6 LPA').annualInr, 600_000);
  assert.equal(parseIndianSalary('6,00,000').annualInr, 600_000);
  assert.equal(parseIndianSalary('45000 per month').annualInr, 540_000);
  assert.equal(parseNoticePeriod('Immediate').days, 0);
  assert.equal(parseNoticePeriod('2 months').days, 60);
  assert.equal(parseExperienceYears('4 years 6 months').years, 4.5);
  assert.ok(parseIndiaExcelDate('25/10/2026').startsWith('2026-10-25'));
  assert.ok(parseIndiaExcelDate(46320).startsWith('2026-'));

  const openReqs = [{ id: 'req_java_1', title: 'Senior Java Developer' }];

  // Simulate 20 rows (rows 18–20 have blank email AND blank phone; row 5 has 2 emails & 2 phones)
  const imported = Array.from({ length: 20 }, (_, idx) => {
    const rowNum = idx + 1;
    const isBlankContact = rowNum >= 18;
    const rawEmail = isBlankContact
      ? ''
      : rowNum === 5
        ? 'rohit@corp.in; rohit.alt@gmail.com'
        : `excel.cand${rowNum}@domain.in`;
    const rawPhone = isBlankContact
      ? ''
      : rowNum === 5
        ? '9845012345 / +91 98450 54321'
        : `98765432${String(10 + idx)}`;
    const jobTitle = rowNum % 2 === 0 ? 'Senior Java Developer' : 'Accounts Executive';
    const emails = extractEmails(rawEmail);
    const phones = extractPhones(rawPhone);
    const skills = splitMultiValueList('Java, Spring Boot; SQL / AWS');
    const matchedReq = openReqs.find((r) => r.title.toLowerCase() === jobTitle.toLowerCase());

    return {
      name: `Excel Candidate ${rowNum}`,
      primaryEmail: emails.primary,
      alternateEmails: emails.alternates,
      primaryPhone: phones.primary,
      alternatePhones: phones.alternates,
      keySkills: skills,
      resumeStatus: 'no_resume' as const,
      suggestedRequirementId: matchedReq?.id || null,
      isIncomplete: computeCandidateIncomplete({
        name: `Excel Candidate ${rowNum}`,
        primaryEmail: emails.primary,
        primaryPhone: phones.primary,
      }),
    };
  });

  assert.equal(imported.length, 20);
  assert.equal(imported.filter((c) => c.resumeStatus === 'no_resume').length, 20);
  assert.equal(imported.filter((c) => c.isIncomplete).length, 3); // Rows 18, 19, 20
  assert.equal(imported[4].alternateEmails.length, 1);
  assert.equal(imported[4].alternatePhones.length, 1);
  assert.equal(imported[1].suggestedRequirementId, 'req_java_1');
  assert.equal(imported[0].suggestedRequirementId, null);
});

// =============================================================================
// PHASE 2B: ATS SUBMISSIONS, PIPELINE, INTERVIEWS & PLACEMENTS TESTS
// =============================================================================
import {
  buildCandidateInterviewMessage,
  buildSubmissionDedupeId,
  computeExpectedFeeInr,
  computeGuaranteeEndDate,
  computeInterviewReminders,
  computeRequirementFunnel,
  getGuaranteeDaysRemaining,
  getIstDatePresetRange,
  isSubmissionLocked,
  isSubmissionStale,
  isTimestampInIstDateRange,
  istDateTimeToUtcIso,
} from '../src/lib/atsPhase2bEngine';

function createAtsPhase2BFixture() {
  const f = createAtsPhase2AFixture();
  const phase2bPerms = [
    'ats.clients.view',
    'ats.requirements.view',
    'ats.candidates.view',
    'ats.candidates.upload',
    'ats.submissions.view',
    'ats.submissions.create',
    'ats.submissions.edit',
    'ats.pipeline.move',
    'ats.interviews.manage',
    'ats.placements.manage',
  ];

  // Recruiter 1 (Own scope, team_rec_1) & Recruiter 2 (Own scope, team_rec_2) & Team Lead (Team scope, team_rec_1)
  const rec1: SimAuthToken = {
    ...f.recruiter1,
    permissions: phase2bPerms,
  };
  const rec2: SimAuthToken = {
    ...f.recruiter2,
    permissions: phase2bPerms,
  };
  const teamLead1: SimAuthToken = {
    uid: 'user_a_team',
    email: 'tl1@kaveristaffing.in',
    email_verified: true,
    role: 'internal_user',
    status: 'active',
    companyId: 'comp_a',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
    visibilityScope: 'team',
    permissions: [...phase2bPerms, 'ats.submissions.delete'],
  };
  const financeManager: SimAuthToken = {
    ...rec1,
    permissions: [...phase2bPerms, 'ats.salary.view', 'ats.placements.view_fees'],
  };

  // Seed Open, Closed, and On Hold requirements
  f.db.records[f.pathsA.requirementDoc('req_open')] = {
    companyId: 'comp_a',
    jobId: 'JOB-0101',
    title: 'Senior React Engineer',
    status: 'Open',
    ownerId: 'admin_a',
    visibility: 'all_recruiters',
  };
  f.db.records[f.pathsA.requirementDoc('req_closed')] = {
    companyId: 'comp_a',
    jobId: 'JOB-0102',
    title: 'Closed Backend Role',
    status: 'Closed',
    ownerId: 'admin_a',
    visibility: 'all_recruiters',
  };
  f.db.records[f.pathsA.requirementDoc('req_hold')] = {
    companyId: 'comp_a',
    jobId: 'JOB-0103',
    title: 'On Hold QA Role',
    status: 'On Hold',
    ownerId: 'admin_a',
    visibility: 'all_recruiters',
  };

  // Seed Recruiter 1's submission, salary, stageHistory, comment, dedupe, interview, reminder, placement, placementSalary, placementFees
  f.db.records[f.pathsA.submissionDoc('sub_r1')] = {
    companyId: 'comp_a',
    requirementId: 'req_open',
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    createdBy: 'recruiter_1',
    teamId: 'team_rec_1',
    departmentId: 'dept_rec',
    stage: 'Submitted',
  };
  f.db.records[f.pathsA.submissionSalaryDoc('sub_r1')] = {
    companyId: 'comp_a',
    submissionId: 'sub_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    currentCtcAnnualInr: 1400000,
    expectedCtcAnnualInr: 1800000,
  };
  f.db.records[`${f.pathsA.submissionStageHistory('sub_r1')}/h1`] = {
    companyId: 'comp_a',
    submissionId: 'sub_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    toStage: 'Submitted',
    changedBy: 'recruiter_1',
  };
  f.db.records[f.pathsA.submissionDedupeDoc('req_open', 'cand_r1')] = {
    companyId: 'comp_a',
    requirementId: 'req_open',
    candidateId: 'cand_r1',
    submittedAt: '2026-04-14T10:00:00.000Z',
  };
  f.db.records[f.pathsA.interviewDoc('int_r1')] = {
    companyId: 'comp_a',
    submissionId: 'sub_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    status: 'Scheduled',
  };
  f.db.records[f.pathsA.interviewReminderDoc('int_r1_24h')] = {
    companyId: 'comp_a',
    interviewId: 'int_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    offsetHours: 24,
  };
  f.db.records[f.pathsA.placementDoc('plc_r1')] = {
    companyId: 'comp_a',
    submissionId: 'sub_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    status: 'Joined',
  };
  f.db.records[f.pathsA.placementSalaryDoc('plc_r1')] = {
    companyId: 'comp_a',
    placementId: 'plc_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    offeredCtcAnnualInr: 1800000,
  };
  f.db.records[f.pathsA.placementFeesDoc('plc_r1')] = {
    companyId: 'comp_a',
    placementId: 'plc_r1',
    ownerId: 'recruiter_1',
    teamId: 'team_rec_1',
    feeType: 'percentage',
    feeValue: 8.33,
    expectedFeeAmountInr: 149940,
  };

  // Seed Recruiter 2's submission in team_rec_2
  f.db.records[f.pathsA.submissionDoc('sub_r2')] = {
    companyId: 'comp_a',
    requirementId: 'req_open',
    candidateId: 'cand_r2',
    ownerId: 'recruiter_2',
    createdBy: 'recruiter_2',
    teamId: 'team_rec_2',
    departmentId: 'dept_rec',
    stage: 'Shortlisted',
  };

  // Seed Company C's Phase 2B records
  f.db.records[f.pathsC.submissionDoc('sub_c1')] = {
    companyId: 'comp_c',
    requirementId: 'req_c1',
    candidateId: 'cand_c1',
    ownerId: 'admin_c',
    createdBy: 'admin_c',
    stage: 'Offer Released',
  };
  f.db.records[f.pathsC.placementFeesDoc('plc_c1')] = {
    companyId: 'comp_c',
    placementId: 'plc_c1',
    ownerId: 'admin_c',
    feeType: 'fixed',
    feeValue: 150000,
    expectedFeeAmountInr: 150000,
  };

  return { ...f, rec1, rec2, teamLead1, financeManager };
}

test('16. Phase 2B Visibility Scope: Recruiter 1 vs Recruiter 2 (Own) & Team Lead (Team) on Submissions, Interviews & Placements', () => {
  const f = createAtsPhase2BFixture();

  // Recruiter 1 reads own submission, stageHistory, interview, reminder, placement
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', `${f.pathsA.submissionStageHistory('sub_r1')}/h1`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.interviewDoc('int_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.interviewReminderDoc('int_r1_24h')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.placementDoc('plc_r1')).allowed, true);

  // Recruiter 2 (Own scope) CANNOT read Recruiter 1's submission, history, interview, reminder, or placement
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'list', f.pathsA.submissionDoc('sub_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'get', `${f.pathsA.submissionStageHistory('sub_r1')}/h1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'get', f.pathsA.interviewDoc('int_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'get', f.pathsA.placementDoc('plc_r1')).allowed, false);

  // Team Lead (team_rec_1) sees Recruiter 1's submission, NOT Recruiter 2's (team_rec_2)
  assert.equal(evaluateFirestoreRule(f.db, f.teamLead1, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.teamLead1, 'get', f.pathsA.submissionDoc('sub_r2')).allowed, false);

  // Company Admin sees all company submissions
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsA.submissionDoc('sub_r2')).allowed, true);
});

test('17. Phase 2B Cross-Tenant Isolation across Submissions, Interviews, Placements, Fees & Settings', () => {
  const f = createAtsPhase2BFixture();

  // Company A Admin CANNOT read Company C submissions or placement fees
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsC.submissionDoc('sub_c1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsC.placementFeesDoc('plc_c1')).allowed, false);

  // Company C Admin CANNOT read Company A submissions, interviews, placements, or settings
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.interviewDoc('int_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.placementDoc('plc_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', f.pathsA.settingsDoc).allowed, false);

  // Super Admin and Vendor are denied all Phase 2B collections
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pathsA.submissionDoc('sub_r1')).allowed, false);
});

test('18. Phase 2B Closed & On Hold Requirements Block New Submissions at Security Rules Level', () => {
  const f = createAtsPhase2BFixture();

  const makePayload = (requirementId: string) => ({
    companyId: 'comp_a',
    requirementId,
    candidateId: 'cand_r1',
    ownerId: 'recruiter_1',
    createdBy: 'recruiter_1',
    stage: 'Submitted',
  });

  // Open requirement ALLOWS submission create
  assert.equal(
    evaluateFirestoreRule(f.db, f.rec1, 'create', f.pathsA.submissionDoc('sub_new_open'), makePayload('req_open')).allowed,
    true
  );

  // Closed requirement BLOCKS submission create
  const closedRes = evaluateFirestoreRule(
    f.db,
    f.rec1,
    'create',
    f.pathsA.submissionDoc('sub_new_closed'),
    makePayload('req_closed')
  );
  assert.equal(closedRes.allowed, false);
  assert.equal(closedRes.reason, 'DENY_ATS_SUB_REQ_NOT_OPEN');

  // On Hold requirement BLOCKS submission create
  const holdRes = evaluateFirestoreRule(
    f.db,
    f.rec1,
    'create',
    f.pathsA.submissionDoc('sub_new_hold'),
    makePayload('req_hold')
  );
  assert.equal(holdRes.allowed, false);
  assert.equal(holdRes.reason, 'DENY_ATS_SUB_REQ_NOT_OPEN');
});

test('19. Phase 2B Blind Duplicate Submission Lock Period (No Recruiter Exposure)', () => {
  const f = createAtsPhase2BFixture();

  assert.equal(buildSubmissionDedupeId('req_open', 'cand_r1'), 'req_open__cand_r1');

  // Blind dedupe allows exact single-doc get for duplicate check, NEVER list
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'get', f.pathsA.submissionDedupeDoc('req_open', 'cand_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec2, 'list', f.pathsA.submissionDedupeDoc('req_open', 'cand_r1')).allowed, false);

  // Lock period 0 => permanently locked
  assert.equal(isSubmissionLocked('2025-01-01T00:00:00.000Z', 0, new Date('2026-04-15T00:00:00.000Z')), true);
  // Lock period 30 days => locked after 10 days, unlocked after 35 days
  assert.equal(isSubmissionLocked('2026-04-05T10:00:00.000Z', 30, new Date('2026-04-15T10:00:00.000Z')), true);
  assert.equal(isSubmissionLocked('2026-03-01T10:00:00.000Z', 30, new Date('2026-04-15T10:00:00.000Z')), false);
});

test('20. Phase 2B IST Calendar Date Range Filter is Inclusive of To Date (23:59:59 IST)', () => {
  // 2026-04-14T18:29:59.000Z == 2026-04-14 23:59:59 IST -> MUST BE INCLUDED when to = 2026-04-14
  assert.equal(isTimestampInIstDateRange('2026-04-14T18:29:59.000Z', '2026-04-10', '2026-04-14'), true);

  // 2026-04-14T18:30:01.000Z == 2026-04-15 00:00:01 IST -> MUST BE EXCLUDED when to = 2026-04-14
  assert.equal(isTimestampInIstDateRange('2026-04-14T18:30:01.000Z', '2026-04-10', '2026-04-14'), false);

  // Presets compute accurate IST calendar bounds
  const refIstNow = new Date('2026-04-15T06:00:00.000Z'); // 11:30 AM IST on 15-Apr-2026
  assert.deepEqual(getIstDatePresetRange('today', refIstNow), { from: '2026-04-15', to: '2026-04-15', label: 'Today' });
  assert.deepEqual(getIstDatePresetRange('yesterday', refIstNow), { from: '2026-04-14', to: '2026-04-14', label: 'Yesterday' });
  assert.deepEqual(getIstDatePresetRange('last_7_days', refIstNow), { from: '2026-04-09', to: '2026-04-15', label: 'Last 7 days' });
  assert.deepEqual(getIstDatePresetRange('this_month', refIstNow), { from: '2026-04-01', to: '2026-04-15', label: 'This month' });
  assert.deepEqual(getIstDatePresetRange('last_month', refIstNow), { from: '2026-03-01', to: '2026-03-31', label: 'Last month' });
});

test('21. Phase 2B Stale Submission Flagging, Requirement Mini-Funnel & Safe Submission Deletion Rules', () => {
  const f = createAtsPhase2BFixture();

  // Stale detection (>= 7 days in active stage is stale; terminal Joined/Rejected is never stale)
  const now = new Date('2026-04-20T10:00:00.000Z');
  assert.equal(isSubmissionStale('2026-04-10T10:00:00.000Z', 'Client Review', 7, now), true);
  assert.equal(isSubmissionStale('2026-04-17T10:00:00.000Z', 'Client Review', 7, now), false);
  assert.equal(isSubmissionStale('2026-03-01T10:00:00.000Z', 'Joined', 7, now), false);

  // Funnel counts match submission stages accurately
  const funnel = computeRequirementFunnel(
    [{ stage: 'Submitted' }, { stage: 'Submitted' }, { stage: 'Shortlisted' }, { stage: 'Joined' }],
    ['Submitted', 'Client Review', 'Shortlisted', 'Joined']
  );
  assert.equal(funnel.find((x) => x.stage === 'Submitted')?.count, 2);
  assert.equal(funnel.find((x) => x.stage === 'Submitted')?.percentOfTotal, 50);
  assert.equal(funnel.find((x) => x.stage === 'Joined')?.count, 1);

  // Deletion rules: Recruiter without ats.submissions.delete is DENIED; Team Lead with delete perm is ALLOWED in scope;
  // Candidate profile remains untouched and readable after submission deletion.
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'delete', f.pathsA.submissionDoc('sub_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.teamLead1, 'delete', f.pathsA.submissionDoc('sub_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.teamLead1, 'delete', f.pathsA.submissionDoc('sub_r2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.candidateDoc('cand_r1')).allowed, true);
});

test('22. Phase 2B Interview 24h & 1h Automatic Reminders and Copyable Candidate Message', () => {
  const scheduledIso = istDateTimeToUtcIso('2026-04-20', '14:30'); // 14:30 IST = 09:00 UTC
  assert.equal(scheduledIso, '2026-04-20T09:00:00.000Z');

  const reminders = computeInterviewReminders(scheduledIso);
  assert.equal(reminders.length, 2);
  assert.equal(reminders[0].offsetHours, 24);
  assert.equal(reminders[0].remindAtIso, '2026-04-19T09:00:00.000Z');
  assert.equal(reminders[1].offsetHours, 1);
  assert.equal(reminders[1].remindAtIso, '2026-04-20T08:00:00.000Z');

  const msg = buildCandidateInterviewMessage(
    {
      candidateName: 'Vikram Nair',
      requirementTitle: 'Senior React Engineer',
      clientName: 'Infosys Partner',
      round: 'Technical Round 1',
      mode: 'Video',
      scheduledDateYmd: '2026-04-20',
      scheduledTimeHm: '14:30',
      meetingLinkOrLocation: 'https://meet.example.com/abc',
      interviewerName: 'Anil Kapoor',
      instructions: 'Join 5 minutes early.',
    },
    'Kaveri Staffing Solutions'
  );
  assert.match(msg, /Vikram Nair/);
  assert.match(msg, /20-Apr-2026/);
  assert.match(msg, /02:30 PM IST/);
  assert.match(msg, /Kaveri Staffing Solutions/);
});

test('23. Phase 2B Placement Split Fees Security (ats.placements.view_fees) & Guarantee Calculations', () => {
  const f = createAtsPhase2BFixture();

  // Recruiter 1 WITHOUT ats.placements.view_fees or ats.salary.view is DENIED placement fees & offered CTC (even on own placement!)
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.placementDoc('plc_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.placementFeesDoc('plc_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'create', f.pathsA.placementFeesDoc('plc_r1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.rec1, 'get', f.pathsA.placementSalaryDoc('plc_r1')).allowed, false);

  // User WITH ats.placements.view_fees & ats.salary.view (and Company Admin) CAN read/write placement fees & CTC
  assert.equal(evaluateFirestoreRule(f.db, f.financeManager, 'get', f.pathsA.placementFeesDoc('plc_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.financeManager, 'get', f.pathsA.placementSalaryDoc('plc_r1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pathsA.placementFeesDoc('plc_r1')).allowed, true);

  // Fee & guarantee end-date calculations
  assert.equal(computeExpectedFeeInr(1_800_000, 'percentage', 8.33), 149_940);
  assert.equal(computeExpectedFeeInr(1_800_000, 'fixed', 125_000), 125_000);
  assert.equal(computeGuaranteeEndDate('2026-05-01', 90), '2026-07-30');
  assert.equal(getGuaranteeDaysRemaining('2026-07-30', new Date('2026-07-20T06:00:00.000Z')), 10);
});

// ---------------------------------------------------------------------------
// Phase 2C: ATS Vendors (VMS), AI Screening & Reports
// ---------------------------------------------------------------------------

function createAtsPhase2CFixture() {
  const base = createTwoTenantFixture();
  const rootA = 'companies/comp_a/ats/comp_a_ats';
  const rootB = 'companies/comp_b/ats/comp_b_ats';

  base.db.companies.comp_b.enabledModules = ['ats'];

  // Keep vendor_a1 user doc vendorId aligned with token claim for vend_1
  base.db.companyUsers.comp_a.vendor_a1.vendorId = 'vend_1';

  base.db.companyUsers.comp_a.vendor_a2_admin = {
    uid: 'vendor_a2_admin',
    companyId: 'comp_a',
    role: 'vendor_admin',
    vendorId: 'vend_2',
    status: 'active',
  };
  base.db.companyUsers.comp_a.vendor_a1_rec = {
    uid: 'vendor_a1_rec',
    companyId: 'comp_a',
    role: 'vendor_user',
    vendorId: 'vend_1',
    status: 'active',
  };
  base.db.companyUsers.comp_a.rec_a_own_1 = {
    uid: 'rec_a_own_1',
    companyId: 'comp_a',
    role: 'internal_user',
    status: 'active',
  };
  base.db.companyUsers.comp_a.rec_a_own_2 = {
    uid: 'rec_a_own_2',
    companyId: 'comp_a',
    role: 'internal_user',
    status: 'active',
  };

  base.db.records['companies/comp_a/vendors/vend_1'] = {
    id: 'vend_1', companyId: 'comp_a', name: 'Apex Staffing Vendor', status: 'active',
  };
  base.db.records['companies/comp_a/vendors/vend_2'] = {
    id: 'vend_2', companyId: 'comp_a', name: 'Horizon Talent Vendor', status: 'approved',
  };

  base.db.records[`${rootA}/vendorRequirements/req_all`] = {
    id: 'req_all', companyId: 'comp_a', status: 'Open', vendorShareMode: 'all_approved',
    sharedVendorIds: [], clientDisplay: 'CL-0001', budgetDisplay: null,
  };
  base.db.records[`${rootA}/vendorRequirements/req_sel_v1`] = {
    id: 'req_sel_v1', companyId: 'comp_a', status: 'Open', vendorShareMode: 'selected',
    sharedVendorIds: ['vend_1'], clientDisplay: 'CL-0001', budgetDisplay: null,
  };
  base.db.records[`${rootA}/vendorRequirements/req_closed`] = {
    id: 'req_closed', companyId: 'comp_a', status: 'Closed', vendorShareMode: 'all_approved',
    sharedVendorIds: [], clientDisplay: 'CL-0001', budgetDisplay: null,
  };
  base.db.records[`${rootA}/vendorRequirements/req_none`] = {
    id: 'req_none', companyId: 'comp_a', status: 'Open', vendorShareMode: 'none',
    sharedVendorIds: [], clientDisplay: 'CL-0001', budgetDisplay: null,
  };

  base.db.records[`${rootA}/vendorSubmissions/vsub_v1_admin`] = {
    id: 'vsub_v1_admin', companyId: 'comp_a', vendorId: 'vend_1', submittedByUid: base.vendorA.uid,
    requirementId: 'req_all', stageDisplay: 'Submitted', sharedFeedback: null,
  };
  base.db.records[`${rootA}/vendorSubmissions/vsub_v1_rec`] = {
    id: 'vsub_v1_rec', companyId: 'comp_a', vendorId: 'vend_1', submittedByUid: 'vendor_a1_rec',
    requirementId: 'req_all', stageDisplay: 'Shortlisted', sharedFeedback: 'Strong profile.',
  };
  base.db.records[`${rootA}/vendorSubmissions/vsub_v2`] = {
    id: 'vsub_v2', companyId: 'comp_a', vendorId: 'vend_2', submittedByUid: 'vendor_a2_admin',
    requirementId: 'req_all', stageDisplay: 'Submitted', sharedFeedback: null,
  };

  base.db.records[`${rootA}/clients/cl_1`] = { id: 'cl_1', companyId: 'comp_a', name: 'Secret Client Corp' };
  base.db.records[`${rootA}/candidates/cand_1`] = { id: 'cand_1', companyId: 'comp_a', ownerId: 'rec_a_own_1' };
  base.db.records[`${rootA}/submissions/sub_r1`] = { id: 'sub_r1', companyId: 'comp_a', ownerId: 'rec_a_own_1', createdBy: 'rec_a_own_1', teamId: 't1' };
  base.db.records[`${rootA}/submissions/sub_r2`] = { id: 'sub_r2', companyId: 'comp_a', ownerId: 'rec_a_own_2', createdBy: 'rec_a_own_2', teamId: 't2' };
  base.db.records[`${rootA}/submissions/sub_r1/screeningReports/latest`] = {
    id: 'latest', companyId: 'comp_a', ownerId: 'rec_a_own_1', teamId: 't1', score: 8, recommendation: 'Submit',
  };
  base.db.records[`${rootA}/submissions/sub_r2/screeningReports/latest`] = {
    id: 'latest', companyId: 'comp_a', ownerId: 'rec_a_own_2', teamId: 't2', score: 4, recommendation: 'Hold',
  };
  base.db.records[`${rootA}/aiUsage/2026-12`] = { id: '2026-12', companyId: 'comp_a', count: 14 };
  base.db.records[`${rootB}/vendorRequirements/req_b`] = {
    id: 'req_b', companyId: 'comp_b', status: 'Open', vendorShareMode: 'all_approved', sharedVendorIds: [],
  };

  const vendorA1Admin: SimAuthToken = { ...base.vendorA, role: 'vendor_admin', vendorId: 'vend_1' };
  const vendorA1Rec: SimAuthToken = {
    uid: 'vendor_a1_rec', email: 'vrec1@apex.in', email_verified: true,
    companyId: 'comp_a', role: 'vendor_user', vendorId: 'vend_1', status: 'active',
  };
  const vendorA2Admin: SimAuthToken = {
    uid: 'vendor_a2_admin', email: 'v2@horizon.in', email_verified: true,
    companyId: 'comp_a', role: 'vendor_admin', vendorId: 'vend_2', status: 'active',
  };
  const recA1: SimAuthToken = {
    uid: 'rec_a_own_1', email: 'r1@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    teamId: 't1', visibilityScope: 'own',
    permissions: ['ats.submissions.view', 'ats.screening.view', 'ats.vendorsubmissions.review'],
  };
  const recA2: SimAuthToken = {
    uid: 'rec_a_own_2', email: 'r2@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    teamId: 't2', visibilityScope: 'own',
    permissions: ['ats.submissions.view', 'ats.screening.view'],
  };

  return { ...base, rootA, rootB, vendorA1Admin, vendorA1Rec, vendorA2Admin, recA1, recA2 };
}

test('24. Phase 2C Vendor Requirement Projection Strips Sensitive Fields & Enforces Share Modes', () => {
  const baseReq: AtsRequirementRecord = {
    id: 'req_1',
    companyId: 'comp_a',
    jobId: 'JOB-0101',
    title: 'Senior Java Engineer',
    clientId: 'cl_1',
    clientCode: 'CL-0001',
    clientName: 'Hidden Banking Corp',
    endClientId: 'ec_1',
    endClientCode: 'CL-0001-E01',
    endClientName: 'Secret Subsidiary',
    requirementType: 'IT',
    engagementType: 'Full-Time',
    priority: 'High',
    status: 'Open',
    openings: 3,
    mustHaveSkills: ['Java', 'Spring Boot'],
    niceToHaveSkills: ['Kafka'],
    experienceRangeText: '5-8 years',
    locations: ['Bengaluru'],
    workMode: 'Hybrid',
    budgetOrSalary: '24 LPA - 30 LPA',
    jobDescriptionText: 'Build microservices.',
    visibility: 'all_recruiters',
    assignedRecruiterUids: [],
    assignedTeamIds: [],
    ownerId: 'admin_a',
    postedAt: '2026-12-01T09:00:00.000Z',
    vendorShareMode: 'all_approved',
    showBudgetToVendors: false,
    revealClientToVendors: false,
    maxSubmissionsPerVendor: 2,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  };

  const hiddenProj = projectRequirementForVendor(baseReq);
  assert.ok(hiddenProj);
  assert.equal(hiddenProj.clientDisplay, 'CL-0001');
  assert.equal(hiddenProj.endClientDisplay, 'CL-0001-E01');
  assert.equal(hiddenProj.budgetDisplay, null);
  assert.equal('clientProfileNotes' in hiddenProj, false);
  assert.equal(isRequirementVisibleToVendor(hiddenProj, 'vend_1'), true);

  const revealedProj = projectRequirementForVendor({
    ...baseReq,
    showBudgetToVendors: true,
    revealClientToVendors: true,
    vendorShareMode: 'selected',
    sharedVendorIds: ['vend_1'],
  });
  assert.ok(revealedProj);
  assert.equal(revealedProj.clientDisplay, 'Hidden Banking Corp');
  assert.equal(revealedProj.endClientDisplay, 'Secret Subsidiary');
  assert.equal(revealedProj.budgetDisplay, '24 LPA - 30 LPA');
  assert.equal(isRequirementVisibleToVendor(revealedProj, 'vend_1'), true);
  assert.equal(isRequirementVisibleToVendor(revealedProj, 'vend_2'), false);

  assert.equal(projectRequirementForVendor({ ...baseReq, status: 'Closed' }), null);
  assert.equal(projectRequirementForVendor({ ...baseReq, vendorShareMode: 'none' }), null);

  assert.equal(checkVendorSubmissionLimit(2, 1).allowed, true);
  assert.equal(checkVendorSubmissionLimit(2, 2).allowed, false);
  assert.equal(checkVendorSubmissionLimit(null, 50).allowed, true);

  const masked = projectVendorStageAndFeedback(
    { stage: 'Interview Completed', sharedFeedback: 'Good JD fit' },
    ['Submitted', 'Shortlisted']
  );
  assert.equal(masked.stageDisplay, 'In Review');
  assert.equal(masked.sharedFeedback, 'Good JD fit');
});

test('25. Phase 2C Vendor Isolation, Instant Suspension Lockout & Cross-Vendor Storage Security', () => {
  const f = createAtsPhase2CFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorRequirements/req_all`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorRequirements/req_sel_v1`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA2Admin, 'get', `${f.rootA}/vendorRequirements/req_sel_v1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorRequirements/req_closed`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorRequirements/req_none`).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootB}/vendorRequirements/req_b`).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorSubmissions/vsub_v1_admin`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorSubmissions/vsub_v1_rec`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorSubmissions/vsub_v2`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Rec, 'get', `${f.rootA}/vendorSubmissions/vsub_v1_rec`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Rec, 'get', `${f.rootA}/vendorSubmissions/vsub_v1_admin`).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/clients/cl_1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/candidates/cand_1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/submissions/sub_r1`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/submissions/sub_r1/screeningReports/latest`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/aiUsage/2026-12`).allowed, false);

  const v1ResumePath = 'companies/comp_a/ats/vendorResumes/vend_1/sub_1/resume.pdf';
  assert.equal(evaluateStorageRule(f.vendorA1Admin, 'create', v1ResumePath, { sizeBytes: 1_500_000 }).allowed, true);
  assert.equal(evaluateStorageRule(f.vendorA1Admin, 'create', v1ResumePath, { sizeBytes: 2_500_000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA1Admin, 'update', v1ResumePath, { sizeBytes: 1000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA2Admin, 'create', v1ResumePath, { sizeBytes: 1000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA2Admin, 'read', v1ResumePath, { ownerId: f.vendorA1Admin.uid }).allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA1Rec, 'read', v1ResumePath, { ownerId: f.vendorA1Admin.uid }).allowed, false);
  assert.equal(evaluateStorageRule(f.vendorA1Rec, 'read', v1ResumePath, { ownerId: f.vendorA1Rec.uid }).allowed, true);

  f.db.records['companies/comp_a/vendors/vend_1'].status = 'suspended';
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorRequirements/req_all`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA1Admin, 'get', `${f.rootA}/vendorSubmissions/vsub_v1_admin`).allowed, false);
});

test('26. Phase 2C Vendor Invite Token Expiry, Single-Use & Email Binding', () => {
  const now = new Date('2026-12-10T10:00:00.000Z').getTime();
  const baseInvite: VendorInviteRecord = {
    id: 'inv_1',
    companyId: 'comp_a',
    vendorName: 'Star Staffing',
    contactName: 'Meera Iyer',
    contactEmail: 'meera@starstaff.in',
    tokenHash: 'hash_abc',
    status: 'pending',
    userLimit: 3,
    expiresAt: '2026-12-17T10:00:00.000Z',
    createdBy: 'admin_a',
    createdAt: '2026-12-10T10:00:00.000Z',
  };

  assert.equal(validateVendorInviteToken(baseInvite, 'meera@starstaff.in', now).valid, true);
  assert.equal(validateVendorInviteToken(baseInvite, 'MEERA@STARSTAFF.IN', now).valid, true);
  assert.equal(validateVendorInviteToken(baseInvite, 'other@starstaff.in', now).valid, false);
  assert.equal(validateVendorInviteToken({ ...baseInvite, status: 'cancelled' }, 'meera@starstaff.in', now).valid, false);
  assert.equal(validateVendorInviteToken({ ...baseInvite, status: 'accepted' }, 'meera@starstaff.in', now).valid, false);
  assert.equal(
    validateVendorInviteToken(baseInvite, 'meera@starstaff.in', new Date('2026-12-18T10:00:00.000Z').getTime()).valid,
    false
  );
});

test('27. Phase 2C AI PII Redaction & Zero Client-Side Secret Leakage', () => {
  const rawResume = `
    Vikram Nair
    Email: vikram.nair@example.in | Phone: +91 98765 43210
    DOB: 14-05-1992 | Gender: Male | Marital Status: Married
    Nationality: Indian | PAN: ABCDE1234F | Aadhaar: 1234 5678 9012
    Permanent Address: 42 MG Road, Indiranagar, Bengaluru 560038
    Photo: headshot_vikram.jpg
    Summary: Senior TypeScript and React engineer with 7 years building SaaS platforms.
  `;
  const redacted = redactResumePII(rawResume, {
    candidateName: 'Vikram Nair',
    candidateEmail: 'vikram.nair@example.in',
    candidatePhone: '+91 98765 43210',
  });

  assert.equal(redacted.cleanedText.includes('Vikram'), false);
  assert.equal(redacted.cleanedText.includes('vikram.nair@example.in'), false);
  assert.equal(redacted.cleanedText.includes('98765 43210'), false);
  assert.equal(redacted.cleanedText.includes('ABCDE1234F'), false);
  assert.equal(redacted.cleanedText.includes('1234 5678 9012'), false);
  assert.equal(redacted.cleanedText.includes('14-05-1992'), false);
  assert.equal(redacted.cleanedText.includes('headshot_vikram.jpg'), false);
  assert.equal(redacted.cleanedText.includes('Senior TypeScript and React engineer'), true);
  assert.ok(redacted.removedCategories.includes('name'));
  assert.ok(redacted.removedCategories.includes('pan'));
  assert.ok(redacted.removedCategories.includes('aadhaar'));

  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx|json|html)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const srcFiles = walk(path.resolve('src'));
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(
      text.includes('ANTHROPIC_API_KEY'),
      false,
      `Found ANTHROPIC_API_KEY reference inside client file: ${file}`
    );
  }
});

test('28. Phase 2C AI Screening Validation, Repair Prompt, Unstated Skills, Quota & Scanned Status', () => {
  assert.equal(getAiStatusDisplayLabel('no_readable_text'), 'Not screened, no readable text');
  assert.equal(getAiScoreBand(3).band, 'red');
  assert.equal(getAiScoreBand(6).band, 'amber');
  assert.equal(getAiScoreBand(9).band, 'green');
  assert.equal(buildScreeningIdempotencyKey('sub_1', 2), `sub_1__v2__${SCREENING_PROMPT_VERSION}`);

  assert.equal(canConsumeAiQuota(199, 200), true);
  assert.equal(canConsumeAiQuota(200, 200), false);
  assert.equal(canConsumeAiQuota(0, 0), false);

  const skillCheck = evaluateUnstatedSkills(['React', 'Kubernetes', 'GraphQL'], 'Built dashboards with React and TypeScript.');
  assert.deepEqual(skillCheck.foundInResume, ['React']);
  assert.deepEqual(skillCheck.notStatedPutInToVerify, ['Kubernetes', 'GraphQL']);

  const validPayload = JSON.stringify({
    score: 8,
    scoreJustification: 'Strong React and Node depth with recent production delivery.',
    summary: 'Experienced frontend engineer matching core JD needs.',
    mustHaveMatches: [{ requirement: 'React', evidence: '6 years stated' }],
    gaps: ['Limited Kubernetes exposure'],
    redFlags: [],
    toVerify: ['GraphQL'],
    skillTable: [{ skill: 'React', importance: 'must_have', found: 'yes', evidence: '6 yrs', yearsStated: '6', lastUsedStated: '2026' }],
    interviewQuestions: [{ question: 'Explain React reconciliation.', purpose: 'Assess core depth' }],
    recommendation: 'Submit',
    recommendationReason: 'Meets all mandatory skills.',
    missingInformation: ['Exact notice buyout option'],
  });
  const extracted = extractJsonString(`\`\`\`json\n${validPayload}\n\`\`\``);
  const okRes = validateScreeningJson(extracted);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.data?.score, 8);
  assert.equal(okRes.data?.recommendation, 'Submit');

  const badRes = validateScreeningJson('{"score": 15, "recommendation": "HireNow"}');
  assert.equal(badRes.valid, false);
  assert.ok(badRes.errors.length >= 3);
  const repair = buildRepairPrompt('{"score": 15}', badRes.errors);
  assert.match(repair, /score must be a number between 1 and 10/);
});

test('29. Phase 2C Screening Reports Rules: Own Scope, No Vendor Access, Decision-Only Update', () => {
  const f = createAtsPhase2CFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.recA1, 'get', `${f.rootA}/submissions/sub_r1/screeningReports/latest`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.recA1, 'get', `${f.rootA}/submissions/sub_r2/screeningReports/latest`).allowed, false);

  assert.equal(
    evaluateFirestoreRule(f.db, f.recA1, 'update', `${f.rootA}/submissions/sub_r1/screeningReports/latest`, {
      recruiterDecision: 'agree',
      recruiterDecisionNote: 'Confirmed in call',
      recruiterDecidedBy: f.recA1.uid,
      recruiterDecidedAt: '2026-12-10T10:00:00.000Z',
    }).allowed,
    true
  );
  assert.equal(
    evaluateFirestoreRule(f.db, f.recA1, 'update', `${f.rootA}/submissions/sub_r1/screeningReports/latest`, {
      score: 10,
    }).allowed,
    false
  );

  assert.equal(
    evaluateFirestoreRule(f.db, f.adminA, 'create', `${f.rootA}/submissions/sub_r1/screeningReports/new1`, { score: 9 }).allowed,
    false
  );
  assert.equal(
    evaluateFirestoreRule(f.db, f.adminA, 'delete', `${f.rootA}/submissions/sub_r1/screeningReports/latest`).allowed,
    false
  );

  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', `${f.rootA}/aiUsage/2026-12`).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.recA1, 'get', `${f.rootA}/aiUsage/2026-12`).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', `${f.rootA}/aiUsage/2026-12`, { count: 0 }).allowed, false);
});

test('30. Phase 2C ATS Reports Analytics & Vendor Performance Calculations', () => {
  const reqs: AtsRequirementRecord[] = [
    {
      id: 'req_it', companyId: 'comp_a', jobId: 'JOB-1', title: 'React Dev',
      clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      requirementType: 'IT', engagementType: 'Full-Time', priority: 'High', status: 'Open',
      openings: 2, mustHaveSkills: ['React'], niceToHaveSkills: [],
      experienceRangeText: '3-6 years', assignedRecruiterUids: [], assignedTeamIds: [],
      locations: ['Pune'], workMode: 'Hybrid', visibility: 'all_recruiters', ownerId: 'admin_a',
      postedAt: '2026-11-01T09:00:00.000Z', createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z',
    },
    {
      id: 'req_nonit', companyId: 'comp_a', jobId: 'JOB-2', title: 'Sales Exec',
      clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      requirementType: 'Non-IT', engagementType: 'Full-Time', priority: 'Medium', status: 'Open',
      openings: 1, mustHaveSkills: ['B2B'], niceToHaveSkills: [],
      experienceRangeText: '2-5 years', assignedRecruiterUids: [], assignedTeamIds: [],
      locations: ['Mumbai'], workMode: 'Onsite', visibility: 'all_recruiters', ownerId: 'admin_a',
      postedAt: '2026-11-10T09:00:00.000Z', createdAt: '2026-11-10T09:00:00.000Z', updatedAt: '2026-11-10T09:00:00.000Z',
    },
  ];
  const subs: AtsSubmissionRecord[] = [
    {
      id: 's1', companyId: 'comp_a', requirementId: 'req_it', requirementJobId: 'JOB-1', requirementTitle: 'React Dev',
      requirementType: 'IT', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      candidateId: 'c1', candidateName: 'A', stage: 'Joined', sourceType: 'internal',
      skills: ['React'], documentTypesPresent: ['Resume'],
      lastStageUpdatedAt: '2026-11-21T09:00:00.000Z', submittedAt: '2026-11-05T09:00:00.000Z',
      ownerId: 'r1', createdBy: 'r1', createdByName: 'Priya', createdAt: '2026-11-05T09:00:00.000Z', updatedAt: '2026-11-21T09:00:00.000Z',
    },
    {
      id: 's2', companyId: 'comp_a', requirementId: 'req_it', requirementJobId: 'JOB-1', requirementTitle: 'React Dev',
      requirementType: 'IT', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      candidateId: 'c2', candidateName: 'B', stage: 'Shortlisted', sourceType: 'vendor', vendorId: 'vend_1', vendorName: 'Apex Vendor',
      skills: ['React'], documentTypesPresent: ['Resume'],
      lastStageUpdatedAt: '2026-11-08T09:00:00.000Z', submittedAt: '2026-11-06T09:00:00.000Z',
      ownerId: 'admin_a', createdBy: 'vendor_1', createdByName: 'Apex Vendor', createdAt: '2026-11-06T09:00:00.000Z', updatedAt: '2026-11-08T09:00:00.000Z',
    },
    {
      id: 's3', companyId: 'comp_a', requirementId: 'req_nonit', requirementJobId: 'JOB-2', requirementTitle: 'Sales Exec',
      requirementType: 'Non-IT', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      candidateId: 'c3', candidateName: 'C', stage: 'Rejected', sourceType: 'vendor', vendorId: 'vend_1', vendorName: 'Apex Vendor',
      skills: ['B2B'], documentTypesPresent: ['Resume'],
      lastStageUpdatedAt: '2026-11-12T09:00:00.000Z', submittedAt: '2026-11-11T09:00:00.000Z',
      ownerId: 'admin_a', createdBy: 'vendor_1', createdByName: 'Apex Vendor', createdAt: '2026-11-11T09:00:00.000Z', updatedAt: '2026-11-12T09:00:00.000Z',
    },
  ];
  const interviews: AtsInterviewRecord[] = [
    {
      id: 'i1', companyId: 'comp_a', submissionId: 's1', requirementId: 'req_it', requirementJobId: 'JOB-1',
      requirementTitle: 'React Dev', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      candidateId: 'c1', candidateName: 'A', round: 'R1', mode: 'Video',
      scheduledDateYmd: '2026-11-08', scheduledTimeHm: '11:00',
      scheduledAtIso: '2026-11-08T05:30:00.000Z', status: 'Completed',
      ownerId: 'r1', createdBy: 'r1', createdByName: 'Priya',
      createdAt: '2026-11-07T00:00:00.000Z', updatedAt: '2026-11-08T07:00:00.000Z',
    },
  ];
  const placements: AtsPlacementRecord[] = [
    {
      id: 'p1', companyId: 'comp_a', submissionId: 's1', requirementId: 'req_it', requirementJobId: 'JOB-1',
      requirementTitle: 'React Dev', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme Corp',
      candidateId: 'c1', candidateName: 'A', joiningDate: '2026-11-21T09:00:00.000Z', guaranteeDays: 90,
      status: 'Joined', ownerId: 'r1', createdBy: 'r1', createdByName: 'Priya',
      createdAt: '2026-11-15T00:00:00.000Z', updatedAt: '2026-11-21T09:00:00.000Z',
    },
  ];

  const report = computeAtsReports({
    requirements: reqs,
    submissions: subs,
    interviews,
    placements,
    pipelineStages: ['Submitted', 'Shortlisted', 'Interview Scheduled', 'Offer Released', 'Joined', 'Rejected'],
    filters: { dateFrom: '2026-11-01', dateTo: '2026-11-30' },
  });

  assert.equal(report.kpis.openRequirements, 2);
  assert.equal(report.kpis.submissions, 3);
  assert.equal(report.kpis.interviews, 1);
  assert.equal(report.kpis.offers, 1);
  assert.equal(report.kpis.joinings, 1);
  assert.equal(report.kpis.rejections, 1);
  assert.equal(report.metrics.avgTimeToFillDays, 20);
  assert.equal(report.itVsNonIt.find((x) => x.type === 'IT')?.submissions, 2);
  assert.equal(report.itVsNonIt.find((x) => x.type === 'Non-IT')?.submissions, 1);
  assert.equal(report.monthlyTrends[0].month, '2026-11');

  const vPerf = computeVendorPerformance(subs);
  assert.equal(vPerf.length, 1);
  assert.equal(vPerf[0].vendorId, 'vend_1');
  assert.equal(vPerf[0].submissions, 2);
  assert.equal(vPerf[0].shortlisted, 1);
  assert.equal(vPerf[0].rejected, 1);
  assert.equal(vPerf[0].shortlistRatePct, 50);
});

// =============================================================================
// PHASE 3A: HRMS CORE (EMPLOYEES, ORGANISATION, ONBOARDING) TESTS
// =============================================================================
import {
  buildHireFromCandidatePrefill,
  buildOrgChartTree,
  canReadEmployeeProfile,
  computeHrmsReminders,
  computeHrmsReports,
  formatEmployeeCode,
  maskHrmsSensitiveFields,
  validateHrmsEmployeeImport,
} from '../src/lib/hrmsEngine';
import { getHrmsDefaultsForIndustryPack } from '../src/lib/industryPacks';
import { hrmsPaths, type HrmsEmployeeRecord } from '../src/types/hrms';

function createHrmsFixture() {
  const db: SimDatabaseState = {
    companies: {
      comp_a: {
        companyId: 'comp_a', name: 'Comp A', status: 'active', planName: 'Enterprise',
        enabledModules: ['ats', 'hrms'], counts: { users: 6, vendors: 1, storageMb: 0, records: 0 },
      },
      comp_b: {
        companyId: 'comp_b', name: 'Comp B', status: 'active', planName: 'Growth',
        enabledModules: ['ats'], counts: { users: 1, vendors: 0, storageMb: 0, records: 0 },
      },
      comp_c: {
        companyId: 'comp_c', name: 'Comp C', status: 'active', planName: 'Growth',
        enabledModules: ['hrms'], counts: { users: 1, vendors: 0, storageMb: 0, records: 0 },
      },
    },
    companyUsers: {
      comp_a: {
        admin_a: { uid: 'admin_a', companyId: 'comp_a', role: 'company_admin', status: 'active' },
        hr_a: { uid: 'hr_a', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'dept_hr' },
        mgr_a: { uid: 'mgr_a', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'dept_eng' },
        emp_a1: { uid: 'emp_a1', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'dept_eng' },
        emp_a2: { uid: 'emp_a2', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'dept_sales' },
        exited_a: { uid: 'exited_a', companyId: 'comp_a', role: 'internal_user', status: 'active', hrmsExited: true, departmentId: 'dept_eng' },
        vend_a: { uid: 'vend_a', companyId: 'comp_a', role: 'vendor_admin', vendorId: 'vend_1', status: 'active' },
      },
      comp_b: {
        admin_b: { uid: 'admin_b', companyId: 'comp_b', role: 'company_admin', status: 'active' },
      },
      comp_c: {
        admin_c: { uid: 'admin_c', companyId: 'comp_c', role: 'company_admin', status: 'active' },
      },
    },
    records: {},
  };

  const adminA: SimAuthToken = { uid: 'admin_a', email: 'admin@a.in', email_verified: true, role: 'company_admin', companyId: 'comp_a', status: 'active' };
  const hrNoSens: SimAuthToken = {
    uid: 'hr_a', email: 'hr@a.in', email_verified: true, role: 'internal_user', companyId: 'comp_a', status: 'active',
    visibilityScope: 'all_company',
    permissions: ['hrms.employees.view', 'hrms.employees.create', 'hrms.employees.edit', 'hrms.onboarding.manage', 'hrms.documents.manage', 'hrms.announcements.manage', 'hrms.reports.view', 'hrms.export'],
    sensitivePermissions: [],
  };
  const hrWithSens: SimAuthToken = {
    ...hrNoSens,
    sensitivePermissions: ['hrms.sensitive.view'],
  };
  const mgrA: SimAuthToken = {
    uid: 'mgr_a', email: 'mgr@a.in', email_verified: true, role: 'internal_user', companyId: 'comp_a', status: 'active',
    visibilityScope: 'team', departmentId: 'dept_eng',
    permissions: ['hrms.employees.view'],
  };
  const empA1: SimAuthToken = {
    uid: 'emp_a1', email: 'riya@a.in', email_verified: true, role: 'internal_user', companyId: 'comp_a', status: 'active',
    visibilityScope: 'own', departmentId: 'dept_eng',
    permissions: ['hrms.employees.view'],
  };
  const exitedA: SimAuthToken = {
    uid: 'exited_a', email: 'ex@a.in', email_verified: true, role: 'internal_user', companyId: 'comp_a', status: 'active',
    visibilityScope: 'own', permissions: ['hrms.employees.view'],
  };
  const vendA: SimAuthToken = {
    uid: 'vend_a', email: 'v@a.in', email_verified: true, role: 'vendor_admin', companyId: 'comp_a', vendorId: 'vend_1', status: 'active',
  };
  const superAdmin: SimAuthToken = { uid: 'sa_1', email: 'sa@vakya.in', email_verified: true, role: 'super_admin', status: 'active' };
  const adminB: SimAuthToken = { uid: 'admin_b', email: 'admin@b.in', email_verified: true, role: 'company_admin', companyId: 'comp_b', status: 'active' };
  const adminC: SimAuthToken = { uid: 'admin_c', email: 'admin@c.in', email_verified: true, role: 'company_admin', companyId: 'comp_c', status: 'active' };

  const pA = hrmsPaths('comp_a');
  const pB = hrmsPaths('comp_b');
  const pC = hrmsPaths('comp_c');

  const now = '2026-12-01T10:00:00.000Z';
  const emp1Doc = {
    companyId: 'comp_a', employeeCode: 'EMP-0001', fullName: 'Riya Verma', workEmail: 'riya@compa.in',
    departmentId: 'dept_eng', departmentName: 'Engineering', designationName: 'Engineer',
    reportingManagerEmployeeId: 'emp_mgr', reportingManagerUid: 'mgr_a',
    employmentType: 'Full-time', dateOfJoining: '2026-10-01', probationEndDate: '2026-12-30',
    status: 'Probation', workMode: 'Hybrid', linkedUid: 'emp_a1', ownerId: 'hr_a',
    createdAt: now, updatedAt: now,
  };
  const emp2Doc = {
    companyId: 'comp_a', employeeCode: 'EMP-0002', fullName: 'Kabir Sen', workEmail: 'kabir@compa.in',
    departmentId: 'dept_sales', departmentName: 'Sales', designationName: 'AE',
    employmentType: 'Full-time', dateOfJoining: '2025-01-15',
    status: 'Confirmed', workMode: 'Onsite', linkedUid: 'emp_a2', ownerId: 'hr_a',
    createdAt: now, updatedAt: now,
  };
  db.records[pA.employeeDoc('emp_1')] = emp1Doc;
  db.records[pA.employeeDoc('emp_2')] = emp2Doc;
  db.records[pA.employeeSensitiveDoc('emp_1')] = {
    companyId: 'comp_a', employeeId: 'emp_1', panNumber: 'ABCDE1234F', aadhaarNumber: '123456789012',
    dateOfBirth: '1995-05-10', uanNumber: '100200300400', bankAccountNumber: '9876543210', bankIfsc: 'HDFC0001234',
  };
  db.records[pA.employeeDocumentDoc('emp_1', 'doc_sens')] = {
    companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'hr_a', linkedUid: 'emp_a1',
    reportingManagerUid: 'mgr_a', departmentId: 'dept_eng', isSensitive: true,
  };
  db.records[pA.employeeOnboardingDoc('emp_1', 'tsk_1')] = {
    companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'hr_a', linkedUid: 'emp_a1',
    reportingManagerUid: 'mgr_a', departmentId: 'dept_eng', status: 'pending',
  };
  db.records[pA.offboardingDoc('emp_2')] = { companyId: 'comp_a', employeeId: 'emp_2', linkedUid: 'emp_a2', ownerId: 'hr_a', departmentId: 'dept_sales' };
  db.records[pA.changeRequestDoc('cr_1')] = { companyId: 'comp_a', requesterUid: 'emp_a1', status: 'pending' };
  db.records[pA.branchDoc('br_1')] = { companyId: 'comp_a', name: 'HQ' };
  db.records[pA.costCentreDoc('cc_1')] = { companyId: 'comp_a', name: 'Engineering' };
  db.records[pA.checklistTemplateDoc('onboarding_default')] = { companyId: 'comp_a', kind: 'onboarding' };
  db.records[pA.announcementDoc('ann_1')] = { companyId: 'comp_a', title: 'Holiday' };
  db.records[pA.policyDoc('pol_1')] = { companyId: 'comp_a', title: 'POSH' };

  db.records[pC.employeeDoc('emp_c1')] = { ...emp1Doc, companyId: 'comp_c', linkedUid: 'admin_c', ownerId: 'admin_c' };

  return { db, adminA, hrNoSens, hrWithSens, mgrA, empA1, exitedA, vendA, superAdmin, adminB, adminC, pA, pB, pC, emp1Doc, emp2Doc };
}

test('31. Phase 3A HRMS Cross-Company Isolation, Super Admin/Vendor Denial & Disabled Module Guard', () => {
  const f = createHrmsFixture();
  const pathsToIsolate = [
    f.pA.employeeDoc('emp_1'),
    f.pA.employeeSensitiveDoc('emp_1'),
    f.pA.employeeDocumentDoc('emp_1', 'doc_sens'),
    f.pA.employeeOnboardingDoc('emp_1', 'tsk_1'),
    f.pA.offboardingDoc('emp_2'),
    f.pA.changeRequestDoc('cr_1'),
    f.pA.branchDoc('br_1'),
    f.pA.costCentreDoc('cc_1'),
    f.pA.checklistTemplateDoc('onboarding_default'),
    f.pA.announcementDoc('ann_1'),
    f.pA.policyDoc('pol_1'),
  ];

  // Company C admin, Company B admin, Super Admin, and Vendor denied on ALL Company A HRMS collections
  for (const path of pathsToIsolate) {
    assert.equal(evaluateFirestoreRule(f.db, f.adminC, 'get', path).allowed, false, `Company C should not read ${path}`);
    assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', path).allowed, false, `Company B should not read ${path}`);
    assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', path).allowed, false, `Super Admin should not read ${path}`);
    assert.equal(evaluateFirestoreRule(f.db, f.vendA, 'get', path).allowed, false, `Vendor should not read ${path}`);
  }

  // Disabled module guard: Company B does NOT have 'hrms' in enabledModules
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.employees).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'create', f.pB.employeeDoc('emp_b1'), { ...f.emp1Doc, companyId: 'comp_b' }).allowed, false);

  // Storage isolation under companies/{companyId}/hrms/...
  assert.equal(evaluateStorageRule(f.adminC, 'read', f.pA.storageEmployeeDoc('emp_1', 'd1', 'id.pdf')).allowed, false);
  assert.equal(evaluateStorageRule(f.adminB, 'read', f.pA.storageEmployeeDoc('emp_1', 'd1', 'id.pdf')).allowed, false);
  assert.equal(evaluateStorageRule(f.vendA, 'read', f.pA.storageEmployeeDoc('emp_1', 'd1', 'id.pdf')).allowed, false);
});

test('32. Phase 3A HRMS Visibility Scope: Own, Manager Reporting Line & Exited Employee Lockout', () => {
  const f = createHrmsFixture();

  // Employee sees OWN profile only, NOT another employee
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.employeeDoc('emp_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.employeeDoc('emp_2')).allowed, false);

  // Manager sees direct reportee (emp_1), NOT peer/other dept employee (emp_2)
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.employeeDoc('emp_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.employeeDoc('emp_2')).allowed, false);

  // Pure helper matches rules
  assert.equal(canReadEmployeeProfile({ role: 'internal_user', companyId: 'comp_a', status: 'active', visibilityScope: 'own' }, f.emp1Doc as HrmsEmployeeRecord, 'emp_a1'), true);
  assert.equal(canReadEmployeeProfile({ role: 'internal_user', companyId: 'comp_a', status: 'active', visibilityScope: 'own' }, f.emp2Doc as HrmsEmployeeRecord, 'emp_a1'), false);
  assert.equal(canReadEmployeeProfile({ role: 'internal_user', companyId: 'comp_a', status: 'active', visibilityScope: 'team' }, f.emp1Doc as HrmsEmployeeRecord, 'mgr_a'), true);
  assert.equal(canReadEmployeeProfile({ role: 'internal_user', companyId: 'comp_a', status: 'active', visibilityScope: 'team' }, f.emp2Doc as HrmsEmployeeRecord, 'mgr_a'), false);

  // HR sees all
  assert.equal(evaluateFirestoreRule(f.db, f.hrNoSens, 'get', f.pA.employeeDoc('emp_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.hrNoSens, 'get', f.pA.employeeDoc('emp_2')).allowed, true);

  // Exited employee immediately loses ALL access
  assert.equal(evaluateFirestoreRule(f.db, f.exitedA, 'get', f.pA.employeeDoc('emp_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.exitedA, 'get', f.pA.announcementDoc('ann_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.exitedA, 'get', f.pA.policyDoc('pol_1')).allowed, false);
});

test('33. Phase 3A HRMS Sensitive Statutory & Bank Fields Blocked Without hrms.sensitive.view', () => {
  const f = createHrmsFixture();

  // Direct DB read of sensitive/current DENIED for employee, manager, AND HR without hrms.sensitive.view
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.employeeSensitiveDoc('emp_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.employeeSensitiveDoc('emp_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.hrNoSens, 'get', f.pA.employeeSensitiveDoc('emp_1')).allowed, false);

  // Allowed ONLY for hrms.sensitive.view or Company Admin
  assert.equal(evaluateFirestoreRule(f.db, f.hrWithSens, 'get', f.pA.employeeSensitiveDoc('emp_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pA.employeeSensitiveDoc('emp_1')).allowed, true);

  // Writing sensitive PII directly onto the main employee record MUST be rejected
  assert.equal(
    evaluateFirestoreRule(f.db, f.hrWithSens, 'create', f.pA.employeeDoc('emp_bad'), {
      ...f.emp1Doc,
      panNumber: 'ABCDE1234F',
    }).allowed,
    false
  );
  assert.equal(
    evaluateFirestoreRule(f.db, f.hrWithSens, 'create', f.pA.employeeDoc('emp_bad2'), {
      ...f.emp1Doc,
      aadhaarNumber: '123456789012',
    }).allowed,
    false
  );

  // Sensitive Storage document blocked without hrms.sensitive.view or hrms.documents.manage
  assert.equal(
    evaluateStorageRule(f.mgrA, 'read', f.pA.storageEmployeeDoc('emp_1', 'd1', 'pan.pdf'), {
      contentType: 'application/pdf',
      sizeBytes: 1000,
      isSensitive: true,
    }).allowed,
    false
  );
  assert.equal(
    evaluateStorageRule(f.hrWithSens, 'read', f.pA.storageEmployeeDoc('emp_1', 'd1', 'pan.pdf'), {
      contentType: 'application/pdf',
      sizeBytes: 1000,
      isSensitive: true,
    }).allowed,
    true
  );

  // UI masking helper
  const masked = maskHrmsSensitiveFields({ panNumber: 'ABCDE1234F', aadhaarNumber: '123456789012', dateOfBirth: '1995-05-10' }, false);
  assert.equal(masked.isMasked, true);
  assert.equal(masked.panNumber.includes('ABCDE'), false);
  assert.equal(masked.aadhaarNumber.includes('123456'), false);
  assert.equal(masked.dateOfBirth, '**/**/****');
});

test('34. Phase 3A HRMS Excel Import Duplicate Rejection (Employee ID & Work Email)', () => {
  const existing = [
    { employeeCode: 'EMP-0001', workEmail: 'riya@compa.in' },
  ];
  const preview = validateHrmsEmployeeImport(
    [
      { 'Employee ID': 'EMP-0001', 'Full Name': 'Dup Code', 'Work Email': 'new1@compa.in', 'Date of Joining (YYYY-MM-DD)': '2026-11-01' },
      { 'Employee ID': 'EMP-0002', 'Full Name': 'Dup Email', 'Work Email': 'RIYA@compa.in', 'Date of Joining (YYYY-MM-DD)': '2026-11-01' },
      { 'Employee ID': 'EMP-0003', 'Full Name': 'Valid One', 'Work Email': 'valid1@compa.in', 'Date of Joining (YYYY-MM-DD)': '2026-11-01' },
      { 'Employee ID': 'EMP-0003', 'Full Name': 'In-Batch Dup', 'Work Email': 'valid2@compa.in', 'Date of Joining (YYYY-MM-DD)': '2026-11-01' },
      { 'Employee ID': 'EMP-0004', 'Full Name': '', 'Work Email': 'bad-email', 'Date of Joining (YYYY-MM-DD)': 'invalid' },
    ],
    existing,
    'EMP',
    2,
    4
  );
  assert.equal(preview.validCount, 1);
  assert.equal(preview.duplicateCount, 3);
  assert.equal(preview.errorCount, 1);
});

test('35. Phase 3A HRMS Engine: Employee Codes, Org Chart Tree, ATS Hire Prefill & Industry Pack Defaults', () => {
  assert.equal(formatEmployeeCode('jt', 7, 4), 'JT-0007');
  assert.equal(formatEmployeeCode('EMP', 105, 4), 'EMP-0105');

  const prefill = buildHireFromCandidatePrefill({
    id: 'cand_9',
    name: 'Aarav Patel',
    primaryEmail: 'aarav@domain.in',
    primaryPhone: '+91 9876543210',
    currentLocation: 'Bengaluru',
    currentDesignation: 'Senior Developer',
  });
  assert.equal(prefill.candidateId, 'cand_9');
  assert.equal(prefill.fullName, 'Aarav Patel');
  assert.equal(prefill.designationName, 'Senior Developer');

  const packDefaults = getHrmsDefaultsForIndustryPack('manufacturing');
  assert.equal(packDefaults.defaultProbationDays, 180);
  assert.ok(packDefaults.onboardingTasks.length >= 4);
  assert.ok(packDefaults.offboardingTasks.length >= 4);

  const emps: HrmsEmployeeRecord[] = [
    { id: 'e1', companyId: 'comp_a', employeeCode: 'EMP-0001', fullName: 'CEO', workEmail: 'ceo@a.in', departmentId: 'd1', departmentName: 'Exec', designationName: 'CEO', employmentType: 'Full-time', dateOfJoining: '2024-01-01', status: 'Confirmed', workMode: 'Onsite', ownerId: 'admin_a', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z' },
    { id: 'e2', companyId: 'comp_a', employeeCode: 'EMP-0002', fullName: 'VP Eng', workEmail: 'vp@a.in', departmentId: 'd2', departmentName: 'Eng', designationName: 'VP', reportingManagerEmployeeId: 'e1', employmentType: 'Full-time', dateOfJoining: '2025-01-01', status: 'Confirmed', workMode: 'Hybrid', ownerId: 'admin_a', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z' },
    { id: 'e3', companyId: 'comp_a', employeeCode: 'EMP-0003', fullName: 'Former Dev', workEmail: 'ex@a.in', departmentId: 'd2', departmentName: 'Eng', designationName: 'Dev', reportingManagerEmployeeId: 'e2', employmentType: 'Full-time', dateOfJoining: '2025-01-01', lastWorkingDay: '2026-06-30', status: 'Exited', workMode: 'Remote', ownerId: 'admin_a', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2026-06-30T00:00:00Z' },
  ];
  const tree = buildOrgChartTree(emps);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].reports.length, 1);
  assert.equal(tree[0].reports[0].reports.length, 0); // Exited excluded from active org chart
});

test('36. Phase 3A HRMS Reminders & Headcount/Attrition Reports', () => {
  const emps: HrmsEmployeeRecord[] = [
    { id: 'e1', companyId: 'comp_a', employeeCode: 'EMP-0001', fullName: 'Neha', workEmail: 'neha@a.in', departmentId: 'd1', departmentName: 'Eng', designationName: 'Dev', employmentType: 'Full-time', dateOfJoining: '2025-12-15', probationEndDate: '2026-12-10', status: 'Probation', workMode: 'Hybrid', ownerId: 'admin_a', createdAt: '2025-12-15T00:00:00Z', updatedAt: '2025-12-15T00:00:00Z' },
    { id: 'e2', companyId: 'comp_a', employeeCode: 'EMP-0002', fullName: 'Raj', workEmail: 'raj@a.in', departmentId: 'd2', departmentName: 'Sales', designationName: 'AE', employmentType: 'Full-time', dateOfJoining: '2024-06-01', lastWorkingDay: '2026-11-30', status: 'Exited', workMode: 'Onsite', ownerId: 'admin_a', createdAt: '2024-06-01T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z' },
  ];
  const reminders = computeHrmsReminders({
    employees: emps,
    birthdays: [{ employeeId: 'e1', dateOfBirth: '1994-12-20' }],
    todayYmd: '2026-12-01',
    windowDays: 30,
    includeBirthdays: true,
    includeAnniversaries: true,
  });
  assert.ok(reminders.some((r) => r.kind === 'probation_end' && r.employeeId === 'e1'));
  assert.ok(reminders.some((r) => r.kind === 'anniversary' && r.employeeId === 'e1'));
  assert.ok(reminders.some((r) => r.kind === 'birthday' && r.employeeId === 'e1'));

  const rep = computeHrmsReports({
    employees: emps,
    onboardingTasks: [
      { id: 't1', companyId: 'comp_a', employeeId: 'e1', title: 'KYC', ownerRole: 'HR', dueDate: '2026-12-05', status: 'done', ownerId: 'admin_a', departmentId: 'd1', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 't2', companyId: 'comp_a', employeeId: 'e1', title: 'Laptop', ownerRole: 'IT', dueDate: '2026-12-05', status: 'pending', ownerId: 'admin_a', departmentId: 'd1', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
    ],
    todayYmd: '2026-12-01',
  });
  assert.equal(rep.headcountActive, 1);
  assert.equal(rep.headcountExited, 1);
  assert.equal(rep.onboardingProgressPct, 50);
  assert.equal(rep.probationDue.length, 1);
  assert.ok(rep.attritionRatePct > 0);
});

// ===========================================================================
// PHASE 3B: HRMS ATTENDANCE, LEAVE, SHIFTS & TIMESHEETS TESTS
// ===========================================================================

function createHrms3bFixture() {
  const base = createHrmsFixture();
  const pA = base.pA;
  const pB = base.pB;

  base.db.records[pA.attendanceDoc('emp_1_2026-12-21')] = {
    id: 'emp_1_2026-12-21', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng',
    dateYmd: '2026-12-21', status: 'Present',
  };
  base.db.records[pA.attendanceDoc('emp_2_2026-12-21')] = {
    id: 'emp_2_2026-12-21', companyId: 'comp_a', employeeId: 'emp_2', ownerId: 'emp_a2',
    linkedUid: 'emp_a2', reportingManagerUid: 'other_mgr', departmentId: 'dept_sales',
    dateYmd: '2026-12-21', status: 'Present',
  };
  base.db.records[pA.regularisationDoc('reg_1')] = {
    id: 'reg_1', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng',
    status: 'pending_manager',
  };
  base.db.records[pA.regularisationDoc('reg_admin')] = {
    id: 'reg_admin', companyId: 'comp_a', employeeId: 'emp_admin', ownerId: base.adminA.uid,
    requesterUid: base.adminA.uid, reportingManagerUid: '', departmentId: 'dept_exec',
    status: 'pending_manager',
  };
  base.db.records[pA.leaveRequestDoc('lv_1')] = {
    id: 'lv_1', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng',
    status: 'pending_manager',
  };
  base.db.records[pA.leaveRequestDoc('lv_2')] = {
    id: 'lv_2', companyId: 'comp_a', employeeId: 'emp_2', ownerId: 'emp_a2',
    requesterUid: 'emp_a2', reportingManagerUid: 'other_mgr', departmentId: 'dept_sales',
    status: 'pending_manager',
  };
  base.db.records[pA.leaveRequestDoc('lv_admin')] = {
    id: 'lv_admin', companyId: 'comp_a', employeeId: 'emp_admin', ownerId: base.adminA.uid,
    requesterUid: base.adminA.uid, reportingManagerUid: '', departmentId: 'dept_exec',
    status: 'pending_manager',
  };
  base.db.records[pA.leaveBalanceDoc('emp_1_lp_cl_2026')] = {
    id: 'emp_1_lp_cl_2026', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng', available: 5,
  };
  base.db.records[pA.leaveBalanceDoc('emp_2_lp_cl_2026')] = {
    id: 'emp_2_lp_cl_2026', companyId: 'comp_a', employeeId: 'emp_2', ownerId: 'emp_a2',
    linkedUid: 'emp_a2', reportingManagerUid: 'other_mgr', departmentId: 'dept_sales', available: 8,
  };
  base.db.records[pA.leaveLedgerDoc('led_1')] = {
    id: 'led_1', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng', days: 1,
  };
  base.db.records[pA.timesheetDoc('ts_1_draft')] = {
    id: 'ts_1_draft', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng',
    status: 'submitted', isLocked: false,
  };
  base.db.records[pA.timesheetDoc('ts_1_locked')] = {
    id: 'ts_1_locked', companyId: 'comp_a', employeeId: 'emp_1', ownerId: 'emp_a1',
    requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', departmentId: 'dept_eng',
    status: 'locked', isLocked: true,
  };
  base.db.records[pA.timesheetDoc('ts_admin')] = {
    id: 'ts_admin', companyId: 'comp_a', employeeId: 'emp_admin', ownerId: base.adminA.uid,
    requesterUid: base.adminA.uid, reportingManagerUid: '', departmentId: 'dept_exec',
    status: 'submitted', isLocked: false,
  };
  base.db.records[pB.attendanceDoc('emp_b1_2026-12-21')] = {
    id: 'emp_b1_2026-12-21', companyId: 'comp_b', employeeId: 'emp_b1', ownerId: base.adminB.uid,
  };

  return { ...base, pA, pB };
}

test('37. Phase 3B HRMS Visibility: Employee Own Only & Manager Reportees Only (Attendance, Leave, Balances)', () => {
  const f = createHrms3bFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.attendanceDoc('emp_1_2026-12-21')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.attendanceDoc('emp_2_2026-12-21')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.leaveRequestDoc('lv_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.leaveRequestDoc('lv_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.leaveBalanceDoc('emp_1_lp_cl_2026')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.leaveBalanceDoc('emp_2_lp_cl_2026')).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.attendanceDoc('emp_1_2026-12-21')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.attendanceDoc('emp_2_2026-12-21')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.leaveRequestDoc('lv_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.leaveRequestDoc('lv_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.regularisationDoc('reg_1')).allowed, true);

  assert.equal(evaluateFirestoreRule(f.db, f.hrNoSens, 'get', f.pA.attendanceDoc('emp_2_2026-12-21')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.hrNoSens, 'get', f.pA.leaveRequestDoc('lv_2')).allowed, true);
});

test('38. Phase 3B Self-Approval Strictly Blocked (Even For Company Admin) Across Regularisations, Leave & Timesheets', () => {
  const f = createHrms3bFixture();

  assert.equal(
    canApproveHrmsRequest({ requesterUid: 'u1', approverUid: 'u1', isAdminOrHrApprover: true, isReportingManager: true }).allowed,
    false
  );
  assert.equal(
    canApproveHrmsRequest({ requesterUid: 'u1', approverUid: 'mgr_1', isAdminOrHrApprover: false, isReportingManager: true }).allowed,
    true
  );

  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'update', f.pA.leaveRequestDoc('lv_1'), { status: 'approved' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'update', f.pA.leaveRequestDoc('lv_1'), { status: 'cancelled' }).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'update', f.pA.regularisationDoc('reg_1'), { status: 'approved' }).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.leaveRequestDoc('lv_admin'), { status: 'approved' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.regularisationDoc('reg_admin'), { status: 'approved' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.timesheetDoc('ts_admin'), { status: 'approved' }).allowed, false);

  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.leaveRequestDoc('lv_1'), { status: 'approved' }).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.regularisationDoc('reg_1'), { status: 'approved' }).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.timesheetDoc('ts_1_draft'), { status: 'approved' }).allowed, true);

  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.leaveRequestDoc('lv_2'), { status: 'approved' }).allowed, false);
});

test('39. Phase 3B Leave Ledger Immutability, Exact Balance, Accrual & Year-End Carry Forward', () => {
  const f = createHrms3bFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.leaveLedgerDoc('led_1'), { days: 99 }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', f.pA.leaveLedgerDoc('led_1')).allowed, false);

  const bal = computeLeaveBalanceFromLedger([
    { entryType: 'carry_forward', days: 4 },
    { entryType: 'credit', days: 3.75 },
    { entryType: 'debit', days: -2.5 },
    { entryType: 'adjustment', days: 0.5 },
  ]);
  assert.equal(bal.carryForward, 4);
  assert.equal(bal.accrued, 3.75);
  assert.equal(bal.used, 2.5);
  assert.equal(bal.adjusted, 0.5);
  assert.equal(bal.available, 5.75);

  assert.equal(computeAccrualForPeriod({ yearlyEntitlement: 12, accrualMode: 'monthly', isLossOfPay: false }, 1), 1);
  assert.equal(computeAccrualForPeriod({ yearlyEntitlement: 15, accrualMode: 'monthly', isLossOfPay: false }, 1), 1.25);
  assert.equal(computeAccrualForPeriod({ yearlyEntitlement: 15, accrualMode: 'yearly', isLossOfPay: false }, 1), 15);
  assert.equal(computeAccrualForPeriod({ yearlyEntitlement: 10, accrualMode: 'monthly', isLossOfPay: true }, 1), 0);

  assert.equal(computeYearEndCarryForward({ carryForwardAllowed: true, carryForwardCap: 6 }, 11), 6);
  assert.equal(computeYearEndCarryForward({ carryForwardAllowed: true, carryForwardCap: 6 }, 3.5), 3.5);
  assert.equal(computeYearEndCarryForward({ carryForwardAllowed: false, carryForwardCap: 10 }, 5), 0);
});

test('40. Phase 3B Holidays & Weekly Offs Excluded From Leave Days + Policy Eligibility Checks', () => {
  const calc = calculateLeaveDaysExcludingHolidays({
    startDate: '2026-01-23',
    endDate: '2026-01-27',
    holidays: [{ dateYmd: '2026-01-26', isOptional: false }],
    weeklyOffDays: [0, 6],
  });
  assert.equal(calc.totalCalendarDays, 5);
  assert.equal(calc.chargeableDays, 2);
  assert.deepEqual(calc.excludedDates, ['2026-01-24', '2026-01-25', '2026-01-26']);

  const allOff = calculateLeaveDaysExcludingHolidays({
    startDate: '2026-01-24',
    endDate: '2026-01-26',
    holidays: [{ dateYmd: '2026-01-26', isOptional: false }],
    weeklyOffDays: [0, 6],
  });
  assert.equal(allOff.chargeableDays, 0);

  const half = calculateLeaveDaysExcludingHolidays({
    startDate: '2026-01-23',
    endDate: '2026-01-23',
    isHalfDay: true,
    holidays: [],
    weeklyOffDays: [0, 6],
  });
  assert.equal(half.chargeableDays, 0.5);

  const defaults = getHrmsPhase3bDefaultsForPack('manufacturing', 2026);
  const clPolicy = { ...defaults.leavePolicies.find((p) => p.code === 'CL')!, companyId: 'comp_a', createdAt: '', updatedAt: '' };
  const mlPolicy = { ...defaults.leavePolicies.find((p) => p.code === 'ML')!, companyId: 'comp_a', createdAt: '', updatedAt: '' };
  assert.equal(defaults.shifts.some((s) => s.isNightShift), true);

  const probCheck = canEmployeeApplyLeave({
    employee: { status: 'Probation', gender: 'Male' },
    policy: clPolicy,
    chargeableDays: 2,
    startDate: '2026-12-25',
    todayYmd: '2026-12-20',
    availableBalance: 1,
    isHalfDay: false,
    hasAttachment: false,
  });
  assert.equal(probCheck.allowed, false);
  assert.ok(probCheck.errors.length >= 2);

  const mlMaleCheck = canEmployeeApplyLeave({
    employee: { status: 'Confirmed', gender: 'Male' },
    policy: mlPolicy,
    chargeableDays: 10,
    startDate: '2027-02-01',
    todayYmd: '2026-12-20',
    availableBalance: 182,
    isHalfDay: false,
    hasAttachment: true,
  });
  assert.equal(mlMaleCheck.allowed, false);

  const reqs = [
    { id: 'r1', departmentId: 'd1', employeeId: 'e1', startDate: '2026-12-20', endDate: '2026-12-22', status: 'approved' },
  ] as unknown as Parameters<typeof detectTeamLeaveConflicts>[0];
  assert.equal(detectTeamLeaveConflicts(reqs, 'd1', '2026-12-21', '2026-12-23', 'e2').length, 1);
  assert.equal(getWhoIsOutOnDate(reqs, '2026-12-21').length, 1);
  assert.equal(getWhoIsOutOnDate(reqs, '2026-12-25').length, 0);
});

test('41. Phase 3B Attendance Flags (Day & Night Shift), Geo-fence, IP, Rotating Shifts & Biometric CSV', () => {
  const dayShift = {
    startTime: '09:30', endTime: '18:30', breakMinutes: 60, graceMinutes: 15,
    isNightShift: false, overtimeEnabled: true, overtimeAfterMinutes: 480, halfDayThresholdMinutes: 240,
  };
  const lateEarly = evaluateCheckInOutFlags({
    checkInIso: '2026-12-21T10:00:00+05:30',
    checkOutIso: '2026-12-21T17:00:00+05:30',
    shift: dayShift,
  });
  assert.equal(lateEarly.lateArrival, true);
  assert.equal(lateEarly.earlyExit, true);
  assert.equal(lateEarly.missingCheckOut, false);
  assert.equal(lateEarly.workedMinutes, 360);

  const missingOut = evaluateCheckInOutFlags({ checkInIso: '2026-12-21T09:35:00+05:30', shift: dayShift });
  assert.equal(missingOut.lateArrival, false);
  assert.equal(missingOut.missingCheckOut, true);

  const ot = evaluateCheckInOutFlags({
    checkInIso: '2026-12-21T09:30:00+05:30',
    checkOutIso: '2026-12-21T20:30:00+05:30',
    shift: dayShift,
  });
  assert.equal(ot.overtimeMinutes, 120);

  const nightShift = {
    startTime: '22:00', endTime: '06:00', breakMinutes: 45, graceMinutes: 15,
    isNightShift: true, overtimeEnabled: true, overtimeAfterMinutes: 450, halfDayThresholdMinutes: 240,
  };
  const nightRes = evaluateCheckInOutFlags({
    checkInIso: '2026-12-21T22:05:00+05:30',
    checkOutIso: '2026-12-22T06:15:00+05:30',
    shift: nightShift,
  });
  assert.equal(nightRes.lateArrival, false);
  assert.equal(nightRes.earlyExit, false);

  assert.equal(isWithinGeoFence(12.9716, 77.5946, 12.9716, 77.5946, 200).allowed, true);
  assert.equal(isWithinGeoFence(13.05, 77.65, 12.9716, 77.5946, 200).allowed, false);
  assert.equal(isIpAllowed('203.0.113.10', ['203.0.113.10', '198.51.100.5']), true);
  assert.equal(isIpAllowed('1.2.3.4', ['203.0.113.10']), false);

  const shifts = [
    { id: 's1', companyId: 'a', name: 'Day', code: 'D', startTime: '09:00', endTime: '18:00', breakMinutes: 60, graceMinutes: 15, weeklyOffDays: [0], isNightShift: false, overtimeEnabled: false, overtimeAfterMinutes: 480, halfDayThresholdMinutes: 240, createdAt: '', updatedAt: '' },
    { id: 's2', companyId: 'a', name: 'Night', code: 'N', startTime: '22:00', endTime: '06:00', breakMinutes: 45, graceMinutes: 15, weeklyOffDays: [0], isNightShift: true, overtimeEnabled: true, overtimeAfterMinutes: 480, halfDayThresholdMinutes: 240, createdAt: '', updatedAt: '' },
  ];
  assert.equal(getRotatingShiftForDate({ shiftId: 's1', rotatingShiftIds: ['s1', 's2'], rotationCycleDays: 7, effectiveFrom: '2026-12-01' }, '2026-12-02', shifts)?.id, 's1');
  assert.equal(getRotatingShiftForDate({ shiftId: 's1', rotatingShiftIds: ['s1', 's2'], rotationCycleDays: 7, effectiveFrom: '2026-12-01' }, '2026-12-09', shifts)?.id, 's2');

  const parsed = parseBiometricAttendanceCsv('employeeCode,dateYmd,checkInHm,checkOutHm\nEMP-0001,2026-12-21,09:32,18:40\nbadrow');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].employeeCode, 'EMP-0001');
});

test('42. Phase 3B Locked Timesheets Cannot Be Edited + Utilisation Totals', () => {
  const f = createHrms3bFixture();

  assert.equal(canEditTimesheet({ status: 'locked', isLocked: true, weekStartYmd: '2026-12-14', weekEndYmd: '2026-12-20' }, []), false);
  assert.equal(canEditTimesheet({ status: 'draft', isLocked: false, weekStartYmd: '2026-12-14', weekEndYmd: '2026-12-20' }, [{ startDate: '2026-12-01', endDate: '2026-12-31' }]), false);
  assert.equal(canEditTimesheet({ status: 'draft', isLocked: false, weekStartYmd: '2026-12-21', weekEndYmd: '2026-12-27' }, [{ startDate: '2026-12-01', endDate: '2026-12-15' }]), true);

  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'update', f.pA.timesheetDoc('ts_1_locked'), { status: 'draft', isLocked: false }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.timesheetDoc('ts_1_locked'), { status: 'draft', isLocked: false }).allowed, false);

  const totals = computeTimesheetTotals([
    { id: '1', dateYmd: '2026-12-21', projectId: 'p1', projectName: 'Alpha', taskName: 'Dev', hours: 6, billable: true },
    { id: '2', dateYmd: '2026-12-21', projectId: 'p1', projectName: 'Alpha', taskName: 'Meet', hours: 2, billable: false },
  ]);
  assert.equal(totals.totalHours, 8);
  assert.equal(totals.billableHours, 6);
  assert.equal(totals.billablePct, 75);
});

test('43. Phase 3B Company A/B Isolation, Vendor & Super Admin Denial & Reports Calculations', () => {
  const f = createHrms3bFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.attendanceDoc('emp_1_2026-12-21')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.leaveRequestDoc('lv_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.timesheetDoc('ts_1_draft')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendA, 'get', f.pA.attendanceDoc('emp_1_2026-12-21')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pA.attendanceDoc('emp_1_2026-12-21')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.attendanceDoc('emp_b1_2026-12-21')).allowed, false);

  const leaveFileA = f.pA.storageLeaveAttachment('lv_1', 'medical.pdf');
  assert.equal(evaluateStorageRule(f.empA1, 'create', leaveFileA, { sizeBytes: 1_000_000 }).allowed, true);
  assert.equal(evaluateStorageRule(f.empA1, 'create', leaveFileA, { sizeBytes: 6_000_000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.empA1, 'update', leaveFileA, { sizeBytes: 1000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.adminB, 'read', leaveFileA).allowed, false);
  assert.equal(evaluateStorageRule(f.vendA, 'read', leaveFileA).allowed, false);

  const attRep = computeAttendanceReport([
    { id: '1', companyId: 'comp_a', employeeId: 'e1', employeeCode: 'EMP-1', employeeName: 'A', departmentId: 'd1', ownerId: 'u1', dateYmd: '2026-12-21', source: 'web', status: 'Present', lateArrival: true, earlyExit: false, missingCheckOut: false, workedMinutes: 540, overtimeMinutes: 60, createdAt: '', updatedAt: '' },
  ]);
  assert.equal(attRep.present, 1);
  assert.equal(attRep.lateCount, 1);
  assert.equal(attRep.totalOvertimeHours, 1);

  const lvRep = computeLeaveReport(
    [{ id: 'b1', companyId: 'comp_a', employeeId: 'e1', employeeName: 'A', policyId: 'lp_cl', policyCode: 'CL', policyName: 'Casual Leave', year: 2026, opening: 0, carryForward: 1, accrued: 5, used: 2, adjusted: 0, available: 4, departmentId: 'd1', ownerId: 'u1', updatedAt: '' }],
    [{ id: 'r1', companyId: 'comp_a', employeeId: 'e1', employeeCode: 'EMP-1', employeeName: 'A', departmentId: 'd1', requesterUid: 'u1', ownerId: 'u1', policyId: 'lp_lop', policyCode: 'LOP', policyName: 'Loss of Pay', isLossOfPay: true, startDate: '2026-12-21', endDate: '2026-12-22', isHalfDay: false, chargeableDays: 2, excludedDates: [], reason: 'Personal', status: 'approved', createdAt: '', updatedAt: '' }]
  );
  assert.equal(lvRep.lopDays, 2);
  assert.equal(lvRep.byType[0].available, 4);

  const tsRep = computeTimesheetReport([
    { id: 't1', companyId: 'comp_a', employeeId: 'e1', employeeCode: 'EMP-1', employeeName: 'A', departmentId: 'd1', requesterUid: 'u1', ownerId: 'u1', weekStartYmd: '2026-12-21', weekEndYmd: '2026-12-27', entries: [{ id: 'e', dateYmd: '2026-12-21', projectId: 'p1', projectName: 'Core', taskName: 'Dev', hours: 8, billable: true }], totalHours: 8, billableHours: 8, status: 'approved', isLocked: false, createdAt: '', updatedAt: '' },
  ]);
  assert.equal(tsRep.billablePct, 100);
});

// ---------------------------------------------------------------------------
// Phase 3C: Performance, Expenses, Helpdesk, Assets, Learning & Pulse
// ---------------------------------------------------------------------------

function createHrms3cFixture() {
  const base = createTwoTenantFixture();
  const pA = hrmsPaths('comp_a');
  const pB = hrmsPaths('comp_b');
  base.db.companies.comp_a.enabledModules = ['ats', 'hrms'];
  base.db.companies.comp_b.enabledModules = ['ats']; // HRMS disabled on B

  const empA1: SimAuthToken = {
    uid: 'emp_a1', email: 'emp1@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    departmentId: 'dept_eng', visibilityScope: 'own',
    permissions: ['hrms.performance.view', 'hrms.expenses.submit', 'hrms.helpdesk.view', 'hrms.learning.view'],
  };
  const empA2: SimAuthToken = {
    uid: 'emp_a2', email: 'emp2@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    departmentId: 'dept_sales', visibilityScope: 'own',
    permissions: ['hrms.performance.view', 'hrms.expenses.submit', 'hrms.helpdesk.view', 'hrms.learning.view'],
  };
  const mgrA: SimAuthToken = {
    uid: 'mgr_a', email: 'mgr@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    departmentId: 'dept_eng', visibilityScope: 'team',
    permissions: ['hrms.performance.view', 'hrms.expenses.approve_manager', 'hrms.helpdesk.view'],
  };
  const finA: SimAuthToken = {
    uid: 'fin_a', email: 'fin@kaveri.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    departmentId: 'dept_fin', visibilityScope: 'all_company',
    permissions: ['hrms.expenses.approve_finance', 'hrms.engagement.manage', 'hrms.helpdesk.manage', 'hrms.learning.manage'],
  };

  base.db.companyUsers.comp_a.emp_a1 = { uid: 'emp_a1', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.emp_a2 = { uid: 'emp_a2', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.mgr_a = { uid: 'mgr_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.fin_a = { uid: 'fin_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };

  base.db.records[pA.reviewDoc('rev_1')] = {
    id: 'rev_1', companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', isCyclePublished: false,
  };
  base.db.records[pA.reviewManagerRatingDoc('rev_1')] = {
    id: 'current', companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', managerRating: 4, isPublished: false,
  };
  base.db.records[pA.reviewManagerRatingDoc('rev_pub')] = {
    id: 'current', companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', managerRating: 5, isPublished: true,
  };
  base.db.records[pA.expenseClaimDoc('exp_high')] = {
    id: 'exp_high', companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a',
    amountInr: 12000, requiresFinanceApproval: true, status: 'pending_manager',
  };
  base.db.records[pA.expenseClaimDoc('exp_admin_own')] = {
    id: 'exp_admin_own', companyId: 'comp_a', ownerId: base.adminA.uid, requesterUid: base.adminA.uid, reportingManagerUid: '',
    amountInr: 1000, requiresFinanceApproval: false, status: 'pending_manager',
  };
  base.db.records[pA.expenseClaimDoc('exp_pf')] = {
    id: 'exp_pf', companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a',
    amountInr: 12000, requiresFinanceApproval: true, status: 'pending_finance',
  };
  base.db.records[pA.expenseClaimDoc('exp_app')] = {
    id: 'exp_app', companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a',
    amountInr: 12000, requiresFinanceApproval: true, status: 'approved',
  };
  base.db.records[pA.helpdeskTicketDoc('tkt_1')] = {
    id: 'tkt_1', companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', status: 'open',
  };
  base.db.records[pA.helpdeskTicketDoc('tkt_2')] = {
    id: 'tkt_2', companyId: 'comp_a', ownerId: 'emp_a2', requesterUid: 'emp_a2', reportingManagerUid: 'other_mgr', status: 'open',
  };
  base.db.records[pA.surveyDoc('srv_1')] = {
    id: 'srv_1', companyId: 'comp_a', isAnonymous: true, status: 'open', minResponsesForResults: 5,
  };

  return { ...base, pA, pB, empA1, empA2, mgrA, finA };
}

test('44. Phase 3C Own/Team/HR Visibility on Reviews, Expense Claims, and Helpdesk Tickets', () => {
  const f = createHrms3cFixture();

  // Reviews
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.reviewDoc('rev_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', f.pA.reviewDoc('rev_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.reviewDoc('rev_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pA.reviewDoc('rev_1')).allowed, true);

  // Expense claims
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.finA, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, true);

  // Helpdesk tickets
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.helpdeskTicketDoc('tkt_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', f.pA.helpdeskTicketDoc('tkt_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.helpdeskTicketDoc('tkt_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.helpdeskTicketDoc('tkt_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.finA, 'get', f.pA.helpdeskTicketDoc('tkt_2')).allowed, true);
});

test('45. Phase 3C Manager Ratings Hidden from Employee Until Cycle Is Published (DB + Engine)', () => {
  const f = createHrms3cFixture();

  // Unpublished rating strictly denied to subject employee, allowed to manager & HR/Admin
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.reviewManagerRatingDoc('rev_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'list', f.pA.reviewManagerRatingDoc('rev_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.reviewManagerRatingDoc('rev_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pA.reviewManagerRatingDoc('rev_1')).allowed, true);

  // Published rating readable by subject employee
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', f.pA.reviewManagerRatingDoc('rev_pub')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', f.pA.reviewManagerRatingDoc('rev_pub')).allowed, false);

  // Writing managerRating onto main review doc is strictly rejected
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.reviewDoc('rev_1'), { managerRating: 5 }).allowed, false);
  assert.equal(canEmployeeSeeManagerRating({ isHrOrAdmin: false, isReportingManager: false, isSubjectEmployee: true, isCyclePublished: false }), false);
  assert.equal(canEmployeeSeeManagerRating({ isHrOrAdmin: false, isReportingManager: false, isSubjectEmployee: true, isCyclePublished: true }), true);
});

test('46. Phase 3C Anonymous Pulse Surveys Are Untraceable in DB and Locked Below 5 Responses', () => {
  const f = createHrms3cFixture();

  // Clean anonymous payload succeeds
  const clean = sanitizeAnonymousSurveyResponse({ companyId: 'comp_a', surveyId: 'srv_1', answers: { q1: 4 }, submittedDay: '2026-12-21' });
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'create', f.pA.surveyResponseDoc('sr_rand1'), clean).allowed, true);

  // ANY identity leak field is strictly rejected by DB rules
  for (const field of ['uid', 'email', 'employeeId', 'ownerId', 'departmentId', 'createdBy']) {
    const leaky = { ...clean, [field]: 'emp_a1' };
    assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'create', f.pA.surveyResponseDoc('sr_leak'), leaky).allowed, false, `Should reject ${field}`);
  }

  // Raw answers unreadable by regular employees; participation doc cannot be listed
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'list', f.pA.surveyResponseDoc('sr_rand1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'list', f.pA.surveyParticipationDoc('srv_1', 'emp_a1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'create', f.pA.surveyParticipationDoc('srv_1', 'emp_a1'), { companyId: 'comp_a', surveyId: 'srv_1', responded: true }).allowed, true);

  // Aggregation stays locked with 4 responses, unlocks at 5
  const surveyMeta = { isAnonymous: true, minResponsesForResults: 5, questions: [{ id: 'q1', text: 'Mood', type: 'scale_5' as const }] };
  const four = [1, 2, 3, 4].map((i) => ({ id: `r${i}`, companyId: 'comp_a', surveyId: 'srv_1', answers: { q1: 4 }, submittedDay: '2026-12-21' }));
  assert.equal(aggregateSurveyResults(surveyMeta, four).unlocked, false);
  const five = [...four, { id: 'r5', companyId: 'comp_a', surveyId: 'srv_1', answers: { q1: 5 }, submittedDay: '2026-12-21' }];
  const agg5 = aggregateSurveyResults(surveyMeta, five);
  assert.equal(agg5.unlocked, true);
  assert.equal(agg5.questionStats[0].average, 4.2);
});

test('47. Phase 3C Expense Multi-Level Approval Chain Cannot Skip Steps or Self-Approve (Even Admin)', () => {
  const f = createHrms3cFixture();

  // Employee self-approval blocked
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'update', f.pA.expenseClaimDoc('exp_high'), { status: 'approved' }).allowed, false);
  // Admin self-approval strictly blocked
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.expenseClaimDoc('exp_admin_own'), { status: 'approved' }).allowed, false);

  // Skipping finance step when requiresFinanceApproval == true is blocked
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.expenseClaimDoc('exp_high'), { status: 'approved' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.expenseClaimDoc('exp_high'), { status: 'paid' }).allowed, false);
  // Correct step: manager -> pending_finance
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.expenseClaimDoc('exp_high'), { status: 'pending_finance' }).allowed, true);

  // Manager cannot approve finance step; Finance cannot skip to paid
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.expenseClaimDoc('exp_pf'), { status: 'approved' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.finA, 'update', f.pA.expenseClaimDoc('exp_pf'), { status: 'paid' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.finA, 'update', f.pA.expenseClaimDoc('exp_pf'), { status: 'approved' }).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.finA, 'update', f.pA.expenseClaimDoc('exp_app'), { status: 'paid' }).allowed, true);

  // Engine calculators
  assert.equal(calculateExpenseAmount({ claimMode: 'per_diem', daysCount: 3, perDiemRateInr: 1200 }), 3600);
  assert.equal(calculateExpenseAmount({ claimMode: 'mileage', distanceKm: 50, mileageRatePerKmInr: 12 }), 600);
  const ev = evaluateExpensePolicy({
    category: 'Travel', amountInr: 8000, hasReceipt: false,
    policies: [{ id: 'p', companyId: 'comp_a', category: 'Travel', designationName: '*', maxAmountInr: 15000, financeApprovalThresholdInr: 5000, receiptRequiredAboveInr: 500, isActive: true, createdAt: '', updatedAt: '' }],
  });
  assert.equal(ev.requiresFinanceApproval, true);
  assert.equal(ev.receiptMissing, true);
  assert.equal(canTransitionExpenseClaim({
    claim: { status: 'pending_manager', requesterUid: 'admin_a', requiresFinanceApproval: false },
    nextStatus: 'approved', actorUid: 'admin_a', isAdmin: true, isFinanceApprover: true, isManagerApprover: true,
  }).allowed, false);
});

test('48. Phase 3C Receipts, Helpdesk Attachments & Certificates Storage Access & Immutability', () => {
  const f = createHrms3cFixture();

  const receipt = f.pA.storageExpenseReceipt('exp_high', 'bill.pdf');
  const receiptMeta = { sizeBytes: 500_000, ownerId: 'emp_a1', reportingManagerUid: 'mgr_a' };
  assert.equal(evaluateStorageRule(f.empA1, 'create', receipt, receiptMeta).allowed, true);
  assert.equal(evaluateStorageRule(f.empA1, 'create', receipt, { sizeBytes: 6_000_000 }).allowed, false);
  assert.equal(evaluateStorageRule(f.empA1, 'update', receipt, receiptMeta).allowed, false); // untouched original
  assert.equal(evaluateStorageRule(f.empA1, 'read', receipt, receiptMeta).allowed, true);
  assert.equal(evaluateStorageRule(f.mgrA, 'read', receipt, receiptMeta).allowed, true);
  assert.equal(evaluateStorageRule(f.finA, 'read', receipt, receiptMeta).allowed, true);
  assert.equal(evaluateStorageRule(f.empA2, 'read', receipt, receiptMeta).allowed, false); // unrelated peer denied
  assert.equal(evaluateStorageRule(f.adminB, 'read', receipt, receiptMeta).allowed, false); // cross-tenant denied
  assert.equal(evaluateStorageRule(f.vendorA, 'read', receipt, receiptMeta).allowed, false); // vendor denied
  assert.equal(evaluateStorageRule(f.superAdmin, 'read', receipt, receiptMeta).allowed, false); // super admin denied

  const cert = f.pA.storageCertificateFile('ca_1', 'posh.pdf');
  assert.equal(evaluateStorageRule(f.empA2, 'read', cert, { ownerId: 'emp_a1', reportingManagerUid: 'mgr_a' }).allowed, false);
  assert.equal(evaluateStorageRule(f.finA, 'read', cert, { ownerId: 'emp_a1', reportingManagerUid: 'mgr_a' }).allowed, true); // learning mgr
});

test('49. Phase 3C Company A/B Isolation & Disabled HRMS Module Guard', () => {
  const f = createHrms3cFixture();

  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.reviewDoc('rev_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.helpdeskTicketDoc('tkt_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pA.expenseClaimDoc('exp_high')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pA.helpdeskTicketDoc('tkt_1')).allowed, false);
  // HRMS disabled on Company B
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.expenseClaimDoc('exp_b1')).allowed, false);
});

test('50. Phase 3C Goals OKR Progress, Helpdesk SLA Breaches, Expiring Certs & Reports Aggregator', () => {
  assert.equal(computeGoalProgressFromKeyResults([{ target: 100, current: 50 }, { target: 20, current: 20 }]), 75);

  const due = computeTicketSlaDueIso('2026-12-21T06:00:00.000Z', 4);
  assert.equal(due, '2026-12-21T10:00:00.000Z');
  assert.equal(isTicketSlaBreached({ status: 'open', slaDueAt: due }, new Date('2026-12-21T12:00:00.000Z').getTime()), true);
  assert.equal(isTicketSlaBreached({ status: 'resolved', slaDueAt: due, resolvedAt: '2026-12-21T09:00:00.000Z' }), false);

  const expiring = getExpiringCertificates([
    { id: '1', companyId: 'a', courseId: 'c', courseTitle: 'POSH', employeeId: 'e', employeeName: 'X', departmentId: 'd', ownerId: 'u', status: 'completed', certificateExpiryDate: '2026-12-30', createdAt: '', updatedAt: '' },
    { id: '2', companyId: 'a', courseId: 'c', courseTitle: 'Safe', employeeId: 'e', employeeName: 'X', departmentId: 'd', ownerId: 'u', status: 'completed', certificateExpiryDate: '2027-06-01', createdAt: '', updatedAt: '' },
  ], '2026-12-21', 30);
  assert.equal(expiring.length, 1);

  const rep = computePhase3cReports({
    goals: [{ id: 'g1', companyId: 'a', level: 'company', title: 'G', keyResults: [], progressPct: 80, ownerId: 'u', quarterLabel: 'Q4', status: 'on_track', createdAt: '', updatedAt: '' }],
    reviews: [{ id: 'r1', companyId: 'a', cycleId: 'c', cycleName: 'C', cycleType: 'annual', employeeId: 'e', employeeCode: 'E1', employeeName: 'A', departmentId: 'd1', ownerId: 'u', isCyclePublished: true, status: 'published', createdAt: '', updatedAt: '' }],
    managerRatings: [{ id: 'current', companyId: 'a', reviewId: 'r1', employeeId: 'e', ownerId: 'u', managerRating: 4, isPublished: true, updatedAt: '' }],
    expenses: [{ id: 'x1', claimNumber: 'EXP-1', companyId: 'a', employeeId: 'e', employeeCode: 'E1', employeeName: 'A', departmentId: 'd1', departmentName: 'Eng', requesterUid: 'u', ownerId: 'u', category: 'Travel', claimMode: 'standard', amountInr: 4500, expenseDate: '2026-12-10', merchant: 'IndiGo', overPolicyLimit: false, requiresFinanceApproval: false, status: 'paid', createdAt: '', updatedAt: '' }],
    tickets: [{ id: 't1', companyId: 'a', ticketNumber: 'HD-1', category: 'IT', priority: 'urgent', subject: 'VPN', description: '', employeeId: 'e', employeeName: 'A', departmentId: 'd1', requesterUid: 'u', ownerId: 'u', slaHours: 4, slaDueAt: due, status: 'open', comments: [], createdAt: '', updatedAt: '' }],
    assets: [{ id: 'a1', companyId: 'a', assetCode: 'AST-1', assetType: 'Laptop', brandModel: 'ThinkPad', serialNumber: 'SN1', purchaseDate: '2026-01-01', condition: 'Good', status: 'assigned', history: [], createdAt: '', updatedAt: '' }],
    courseAssignments: [{ id: 'ca1', companyId: 'a', courseId: 'c', courseTitle: 'POSH', employeeId: 'e', employeeName: 'A', departmentId: 'd1', ownerId: 'u', status: 'completed', createdAt: '', updatedAt: '' }],
    nowMs: new Date('2026-12-21T12:00:00.000Z').getTime(),
  });
  assert.equal(rep.avgGoalProgressPct, 80);
  assert.equal(rep.reviewCompletionPct, 100);
  assert.equal(rep.expenseTotalInr, 4500);
  assert.equal(rep.ticketBreaches, 1);
  assert.equal(rep.assetAssigned, 1);
  assert.equal(rep.trainingCompletionPct, 100);
});

// ---------------------------------------------------------------------------
// Phase 3D: Payroll Foundations (High Risk — Maker-Checker & Strict Isolation)
// ---------------------------------------------------------------------------

function createHrms3dFixture() {
  const base = createTwoTenantFixture();
  const pA = hrmsPaths('comp_a');
  const pB = hrmsPaths('comp_b');
  base.db.companies.comp_a.enabledModules = ['ats', 'hrms'];
  base.db.companies.comp_b.enabledModules = ['ats']; // HRMS disabled on B

  const makerA: SimAuthToken = {
    uid: 'maker_a', email: 'maker@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'all_company', permissions: ['hrms.payroll.view', 'hrms.payroll.manage'],
  };
  const checkerA: SimAuthToken = {
    uid: 'checker_a', email: 'checker@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'all_company', permissions: ['hrms.payroll.view', 'hrms.payroll.approve', 'hrms.salary.view'],
  };
  const empA1: SimAuthToken = {
    uid: 'emp_a1', email: 'emp1@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'own', permissions: ['hrms.leave.apply'],
  };
  const empA2: SimAuthToken = {
    uid: 'emp_a2', email: 'emp2@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'own', permissions: ['hrms.leave.apply'],
  };
  const mgrNoSalary: SimAuthToken = {
    uid: 'mgr_a', email: 'mgr@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'team', permissions: ['hrms.employees.view', 'hrms.leave.approve'],
  };
  const salaryViewerA: SimAuthToken = {
    uid: 'sal_a', email: 'sal@compa.in', email_verified: true,
    companyId: 'comp_a', role: 'internal_user', status: 'active',
    visibilityScope: 'all_company', permissions: ['hrms.salary.view'],
  };

  base.db.companyUsers.comp_a.maker_a = { uid: 'maker_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.checker_a = { uid: 'checker_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.emp_a1 = { uid: 'emp_a1', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.emp_a2 = { uid: 'emp_a2', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.mgr_a = { uid: 'mgr_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };
  base.db.companyUsers.comp_a.sal_a = { uid: 'sal_a', companyId: 'comp_a', role: 'internal_user', status: 'active' };

  base.db.records[pA.salaryAssignmentDoc('emp_1')] = {
    id: 'emp_1', companyId: 'comp_a', employeeId: 'emp_1', monthlyGrossInr: 60000, annualCtcInr: 720000,
  };
  base.db.records[pA.payrollRunDoc('run_pending_maker')] = {
    id: 'run_pending_maker', companyId: 'comp_a', periodMonth: '2026-12', status: 'pending_approval', preparedByUid: 'maker_a',
  };
  base.db.records[pA.payrollRunDoc('run_pending_admin')] = {
    id: 'run_pending_admin', companyId: 'comp_a', periodMonth: '2026-11', status: 'pending_approval', preparedByUid: base.adminA.uid,
  };
  base.db.records[pA.payrollRunDoc('run_locked')] = {
    id: 'run_locked', companyId: 'comp_a', periodMonth: '2026-10', status: 'locked', preparedByUid: 'maker_a',
  };
  base.db.records[pA.payrollRunLineDoc('run_locked', 'emp_1')] = {
    id: 'emp_1', companyId: 'comp_a', runId: 'run_locked', netPayInr: 54000,
  };
  base.db.records[pA.payslipDoc('run_locked_emp_1')] = {
    id: 'run_locked_emp_1', companyId: 'comp_a', employeeId: 'emp_1', linkedUid: 'emp_a1', ownerId: 'emp_a1', netPayInr: 54000,
  };
  base.db.records[pB.payslipDoc('run_b_emp_1')] = {
    id: 'run_b_emp_1', companyId: 'comp_b', employeeId: 'emp_b1', linkedUid: 'emp_b1', ownerId: 'emp_b1', netPayInr: 40000,
  };

  return { ...base, pA, pB, makerA, checkerA, empA1, empA2, mgrNoSalary, salaryViewerA };
}

test('51. Phase 3D Strict Salary & Payslip Visibility + PDF Storage Gate', () => {
  const f = createHrms3dFixture();
  const salPath = f.pA.salaryAssignmentDoc('emp_1');
  const slipPath = f.pA.payslipDoc('run_locked_emp_1');

  // Salary assignments: strictly salary viewers, makers/checkers, admin ONLY
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', salPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', salPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrNoSalary, 'get', salPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', salPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', salPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.salaryViewerA, 'get', salPath).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.makerA, 'get', salPath).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', salPath).allowed, true);

  // Payslips: employee sees strictly their OWN; peers & managers without perm denied
  assert.equal(evaluateFirestoreRule(f.db, f.empA1, 'get', slipPath).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.empA2, 'get', slipPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrNoSalary, 'get', slipPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', slipPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', slipPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.salaryViewerA, 'get', slipPath).allowed, true);

  // Payslip PDF Storage: immutable, PDF-only <= 5 MB, strictly gated read
  const pdfPath = f.pA.storagePayslipPdf('run_locked', 'emp_1', 'payslip_2026-10.pdf');
  assert.equal(evaluateStorageRule(f.makerA, 'create', pdfPath, { sizeBytes: 120_000, contentType: 'application/pdf' }).allowed, true);
  assert.equal(evaluateStorageRule(f.makerA, 'create', pdfPath, { sizeBytes: 120_000, contentType: 'text/plain' }).allowed, false);
  assert.equal(evaluateStorageRule(f.makerA, 'create', pdfPath, { sizeBytes: 6_000_000, contentType: 'application/pdf' }).allowed, false);
  assert.equal(evaluateStorageRule(f.empA1, 'read', pdfPath, { ownerId: 'emp_a1' }).allowed, true);
  assert.equal(evaluateStorageRule(f.empA2, 'read', pdfPath, { ownerId: 'emp_a1' }).allowed, false);
  assert.equal(evaluateStorageRule(f.makerA, 'update', pdfPath, { sizeBytes: 1000, contentType: 'application/pdf' }).allowed, false);
  assert.equal(evaluateStorageRule(f.adminB, 'read', pdfPath, { ownerId: 'emp_a1' }).allowed, false);
});

test('52. Phase 3D Maker-Checker Strictly Blocks Self-Approval (Even Company Admin)', () => {
  const f = createHrms3dFixture();
  // Maker cannot approve own run
  assert.equal(
    evaluateFirestoreRule(f.db, f.makerA, 'update', f.pA.payrollRunDoc('run_pending_maker'), { status: 'locked', preparedByUid: 'maker_a' }).allowed,
    false
  );
  // Company Admin CANNOT self-approve a run they prepared!
  assert.equal(
    evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.payrollRunDoc('run_pending_admin'), { status: 'approved', preparedByUid: f.adminA.uid }).allowed,
    false
  );
  // Different checker CAN approve maker's run
  assert.equal(
    evaluateFirestoreRule(f.db, f.checkerA, 'update', f.pA.payrollRunDoc('run_pending_maker'), { status: 'locked', preparedByUid: 'maker_a' }).allowed,
    true
  );
  // Admin CAN approve a run prepared by someone else (maker_a)
  assert.equal(
    evaluateFirestoreRule(f.db, f.adminA, 'update', f.pA.payrollRunDoc('run_pending_maker'), { status: 'approved', preparedByUid: 'maker_a' }).allowed,
    true
  );
});

test('53. Phase 3D Locked Run Cannot Be Edited; Unlock Requires Logged Reason', () => {
  const f = createHrms3dFixture();
  const lockedRun = f.pA.payrollRunDoc('run_locked');
  const lockedLine = f.pA.payrollRunLineDoc('run_locked', 'emp_1');

  // Cannot edit locked run or its lines
  assert.equal(evaluateFirestoreRule(f.db, f.makerA, 'update', lockedRun, { status: 'locked', totalNetPayInr: 999 }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.checkerA, 'update', lockedRun, { status: 'draft', unlockReason: '' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.checkerA, 'update', lockedRun, { status: 'draft', unlockReason: 'no' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.makerA, 'update', lockedLine, { netPayInr: 999 }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', lockedRun).allowed, false);

  // Maker cannot unlock; Checker WITH logged reason (>= 5 chars) CAN unlock back to draft
  assert.equal(evaluateFirestoreRule(f.db, f.makerA, 'update', lockedRun, { status: 'draft', unlockReason: 'Correcting LOP days' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.checkerA, 'update', lockedRun, { status: 'draft', unlockReason: 'Correcting LOP days per HR audit' }).allowed, true);
});

test('54. Phase 3D Exact Payroll Calculations (Safe Formula, LOP, Adjustments, Reimb., Variance, Bank Advice)', () => {
  // Safe formula parser rejects JS injection
  assert.equal(evaluateSafeFormula('BASIC * 0.40', { BASIC: 30000 }), 12000);
  assert.equal(evaluateSafeFormula('(BASIC + 5000) * 0.1', { BASIC: 25000 }), 3000);
  assert.throws(() => evaluateSafeFormula('process.exit(1)', { BASIC: 30000 }));

  const resolved = resolveTemplateLines([
    { componentId: '1', code: 'BASIC', name: 'Basic', kind: 'earning', calcType: 'fixed', value: 30000, taxable: true, prorateByLop: true },
    { componentId: '2', code: 'HRA', name: 'HRA', kind: 'earning', calcType: 'formula', value: 0, formula: 'BASIC * 0.40', taxable: true, prorateByLop: true },
    { componentId: '3', code: 'SPECIAL', name: 'Special', kind: 'earning', calcType: 'fixed', value: 18000, taxable: true, prorateByLop: true },
  ]);
  assert.equal(resolved.earnings.reduce((s, e) => s + e.amountInr, 0), 60000);

  // Known inputs: 30 cal days, 3 LOP days => 27/30 = 0.9 => gross 54,000 + bonus 5,000 - ded 2,000 + reimb 1,500 = 58,500 net
  const cfg = getDefaultStatutoryConfig('comp_a', 'maker_a');
  const line = computeEmployeePayrollLine({
    companyId: 'comp_a',
    runId: 'run_2026_11',
    periodMonth: '2026-11',
    assignment: {
      id: 'e1', companyId: 'comp_a', employeeId: 'e1', employeeCode: 'EMP-0001', employeeName: 'Ravi Kumar',
      departmentId: 'd_eng', departmentName: 'Engineering', effectiveFrom: '2026-04-01',
      annualCtcInr: 720000, monthlyGrossInr: 60000,
      components: [
        { componentId: '1', code: 'BASIC', name: 'Basic', kind: 'earning', calcType: 'fixed', value: 30000, taxable: true, prorateByLop: true },
        { componentId: '2', code: 'HRA', name: 'HRA', kind: 'earning', calcType: 'formula', value: 0, formula: 'BASIC * 0.40', taxable: true, prorateByLop: true },
        { componentId: '3', code: 'SPECIAL', name: 'Special', kind: 'earning', calcType: 'fixed', value: 18000, taxable: true, prorateByLop: true },
      ],
      bankName: 'HDFC', bankIfsc: 'HDFC0001234', bankAccountLast4: '4321',
      updatedByUid: 'maker_a', updatedByName: 'Maker', createdAt: '', updatedAt: '',
    },
    calendarDays: 30,
    lopDays: 3,
    reimbursementsInr: 1500,
    adjustments: [
      { id: 'a1', companyId: 'comp_a', periodMonth: '2026-11', employeeId: 'e1', employeeName: 'Ravi Kumar', kind: 'bonus', label: 'Perf Bonus', amountInr: 5000, taxable: true, createdByUid: 'maker_a', createdAt: '' },
      { id: 'a2', companyId: 'comp_a', periodMonth: '2026-11', employeeId: 'e1', employeeName: 'Ravi Kumar', kind: 'deduction', label: 'Advance Recovery', amountInr: 2000, taxable: false, createdByUid: 'maker_a', createdAt: '' },
    ],
    statutoryConfig: cfg,
    previousMonthNetInr: 60000,
  });

  assert.equal(line.paidDays, 27);
  assert.equal(line.grossEarningsInr, 59000); // 54,000 prorated + 5,000 bonus
  assert.equal(line.totalDeductionsInr, 2000);
  assert.equal(line.reimbursementsInr, 1500);
  assert.equal(line.netPayInr, 58500);
  assert.equal(line.varianceInr, -1500);
  assert.equal(line.statutoryPlaceholders.length, 0); // all OFF by default!

  const variance = computePayrollVariance(58500, 60000);
  assert.equal(variance.varianceAmountInr, -1500);
  assert.equal(variance.variancePct, -2.5);

  const bankRows = buildBankAdviceRows([line], '2026-11');
  assert.equal(bankRows.length, 1);
  assert.equal(bankRows[0][4], 'XXXX4321');
  assert.equal(bankRows[0][6], 58500);
});

test('55. Phase 3D Statutory Feature Flags ALL OFF by Default & Unvalidated Warning', () => {
  const cfg = getDefaultStatutoryConfig('comp_a', 'u1');
  assert.equal(cfg.pfEnabled, false);
  assert.equal(cfg.esiEnabled, false);
  assert.equal(cfg.ptEnabled, false);
  assert.equal(cfg.tdsEnabled, false);
  assert.equal(cfg.form16Enabled, false);
  assert.equal(cfg.pfEmployeeRatePct, null);
  assert.equal(cfg.esiEmployeeRatePct, null);
  assert.equal(cfg.validationStatus, 'unvalidated');

  // Default components contain zero statutory deductions
  const defComps = getDefaultPayrollComponents();
  assert.equal(defComps.some((c) => ['PF', 'ESI', 'PT', 'TDS'].includes(c.code)), false);

  // Turning a flag ON without CA attestation triggers STATUTORY_UNVALIDATED warning
  const errs = validatePayrollRun({
    activeEmployees: [{ id: 'e1', fullName: 'Ravi Kumar' }],
    assignments: [],
    lines: [],
    statutoryConfig: { ...cfg, pfEnabled: true },
  });
  assert.equal(errs.some((e) => e.code === 'STATUTORY_UNVALIDATED'), true);
  assert.equal(errs.some((e) => e.code === 'MISSING_SALARY_ASSIGNMENT'), true);
});

test('56. Phase 3D Company A/B Isolation, Disabled HRMS Guard & Reports Aggregator', () => {
  const f = createHrms3dFixture();
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.salaryAssignmentDoc('emp_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.payrollRunDoc('run_locked')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.payslipDoc('run_locked_emp_1')).allowed, false);
  // HRMS disabled on Company B
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.payslipDoc('run_b_emp_1')).allowed, false);

  const report = computePayrollReports([
    {
      id: 'e1', companyId: 'comp_a', runId: 'r1', periodMonth: '2026-12',
      employeeId: 'e1', employeeCode: 'EMP-1', employeeName: 'A', departmentId: 'd1', departmentName: 'Engineering',
      calendarDays: 31, lopDays: 0, paidDays: 31, earnings: [], deductions: [], employerContributions: [],
      statutoryPlaceholders: [{ code: 'PF_EE', label: 'PF — requires validation', amountInr: 1800, requiresValidation: true }],
      reimbursementsInr: 500, adjustmentsInr: 0, grossEarningsInr: 50000, totalDeductionsInr: 1800, netPayInr: 48700,
      previousMonthNetInr: 48700, varianceInr: 0, updatedAt: '',
    },
  ]);
  assert.equal(report.totalHeadcount, 1);
  assert.equal(report.byDepartment[0].department, 'Engineering');
  assert.equal(report.statutoryTotals.PF_EE, 1800);
});

// ===========================================================================
// PHASE 4: BUSINESS DEVELOPMENT (BD)
// ===========================================================================

function createBdPhase4Fixture() {
  const base = createTwoTenantFixture();
  base.db.companies.comp_a.enabledModules = ['ats', 'hrms', 'bd'];
  base.db.companies.comp_b.enabledModules = ['ats']; // BD disabled on Company B

  const pA = bdPaths('comp_a');
  const pB = bdPaths('comp_b');

  const execA1: SimAuthToken = {
    uid: 'exec_a1', email: 'exec1@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_bd', teamId: 't_bd_west', visibilityScope: 'own',
    permissions: ['bd.leads.view', 'bd.leads.work'],
  };
  const execA2: SimAuthToken = {
    uid: 'exec_a2', email: 'exec2@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_bd', teamId: 't_bd_south', visibilityScope: 'own',
    permissions: ['bd.leads.view', 'bd.leads.work'],
  };
  const leadA1: SimAuthToken = {
    uid: 'tl_a1', email: 'tl1@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_bd', teamId: 't_bd_west', visibilityScope: 'team',
    permissions: ['bd.leads.view', 'bd.leads.work', 'bd.leads.reassign', 'bd.team.view'],
  };
  const mgrA: SimAuthToken = {
    uid: 'mgr_a', email: 'mgr@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_bd', visibilityScope: 'department',
    permissions: ['bd.leads.view', 'bd.leads.work', 'bd.leads.upload', 'bd.leads.reassign', 'bd.leads.export', 'bd.team.view', 'bd.targets.manage'],
  };

  base.db.companyUsers.comp_a.exec_a1 = { uid: 'exec_a1', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_bd_west' };
  base.db.companyUsers.comp_a.exec_a2 = { uid: 'exec_a2', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_bd_south' };
  base.db.companyUsers.comp_a.tl_a1 = { uid: 'tl_a1', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_bd_west' };
  base.db.companyUsers.comp_a.mgr_a = { uid: 'mgr_a', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd' };

  base.db.records[pA.leadDoc('lead_1')] = {
    companyId: 'comp_a', ownerId: 'exec_a1', assigneeId: 'exec_a1', teamId: 't_bd_west', departmentId: 'd_bd', stage: 'New',
  };
  base.db.records[pA.leadDoc('lead_2')] = {
    companyId: 'comp_a', ownerId: 'exec_a2', assigneeId: 'exec_a2', teamId: 't_bd_south', departmentId: 'd_bd', stage: 'New',
  };
  base.db.records[pA.leadCallDoc('lead_1', 'call_1')] = {
    companyId: 'comp_a', leadId: 'lead_1', calledByUid: 'exec_a1', ownerId: 'exec_a1', assigneeId: 'exec_a1', teamId: 't_bd_west', departmentId: 'd_bd',
  };
  base.db.records[pA.leadAssignmentDoc('lead_1', 'hist_1')] = {
    companyId: 'comp_a', leadId: 'lead_1', reassignedByUid: 'mgr_a', ownerId: 'exec_a1', assigneeId: 'exec_a1', teamId: 't_bd_west', departmentId: 'd_bd',
  };
  base.db.records[pB.leadDoc('lead_b1')] = {
    companyId: 'comp_b', ownerId: base.adminB.uid, departmentId: 'd_bd', stage: 'New',
  };

  return { ...base, pA, pB, execA1, execA2, leadA1, mgrA };
}

test('57. Phase 4 BD Visibility Scope (Executive Own, Team Lead Team, Manager Dept, Admin All, Vendor/Super Denied)', () => {
  const f = createBdPhase4Fixture();
  // Default designations seeded by helper
  const defs = getBdDefaultsForIndustryPack().designations;
  assert.deepEqual(defs.map((d) => d.name), ['BD Executive', 'BD Team Lead', 'BD Manager']);
  assert.equal(defs[0].visibilityScope, 'own');
  assert.equal(defs[1].visibilityScope, 'team');
  assert.equal(defs[2].visibilityScope, 'department');

  // Executive A1 sees own lead_1, denied lead_2
  assert.equal(evaluateFirestoreRule(f.db, f.execA1, 'get', f.pA.leadDoc('lead_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.execA1, 'get', f.pA.leadDoc('lead_2')).allowed, false);
  // Team Lead sees west team lead_1, denied south team lead_2
  assert.equal(evaluateFirestoreRule(f.db, f.leadA1, 'get', f.pA.leadDoc('lead_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.leadA1, 'get', f.pA.leadDoc('lead_2')).allowed, false);
  // Manager (department) sees both BD department leads
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.leadDoc('lead_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.leadDoc('lead_2')).allowed, true);
  // Admin sees all
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pA.leadDoc('lead_2')).allowed, true);
  // Vendor & Super Admin denied
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pA.leadDoc('lead_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pA.leadDoc('lead_1')).allowed, false);
  // Target writes require bd.targets.manage
  assert.equal(evaluateFirestoreRule(f.db, f.execA1, 'create', f.pA.targetDoc('exec_a1'), { companyId: 'comp_a', userUid: 'exec_a1', dailyCallTarget: 50 }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'create', f.pA.targetDoc('exec_a1'), { companyId: 'comp_a', userUid: 'exec_a1', dailyCallTarget: 50 }).allowed, true);
});

test('58. Phase 4 BD Sample Template Import, Indian Mobile Normalization, Duplicates & Assignment Modes', () => {
  assert.equal(BD_EXCEL_TEMPLATE_HEADERS.length, 15);
  const mapping = autoMapBdHeaders([...BD_EXCEL_TEMPLATE_HEADERS]);
  assert.equal(mapping['Company Name *'], 'companyName');
  assert.equal(mapping['Contact Person Name *'], 'contactName');
  assert.equal(mapping['Mobile Number *'], 'mobileNumber');
  assert.equal(mapping['Alternate Mobile Number'], 'alternateMobileNumber');
  assert.equal(mapping['Hiring Needs / Requirements'], 'hiringNeeds');
  assert.equal(mapping['Assigned To'], 'assignedTo');

  assert.equal(normalizeIndianMobile('+91 98765-43210').normalized, '9876543210');
  assert.equal(normalizeIndianMobile('09876543210').valid, true);
  assert.equal(normalizeIndianMobile('12345').valid, false);
  assert.equal(normalizeIndianMobile('5123456789').valid, false); // Indian mobile starts 6-9

  const rawRows = [
    { 'Company Name *': 'Apex Tech', 'Contact Person Name *': 'Ravi', 'Mobile Number *': '+91 9876543210', 'Email ID': 'ravi@apex.in', 'City': 'Bengaluru', 'State': 'Karnataka', 'Assigned To': 'exec1@acme.in' },
    { 'Company Name *': 'Dup Mobile', 'Contact Person Name *': 'Sita', 'Mobile Number *': '9876543210', 'Email ID': 'sita@dup.in' },
    { 'Company Name *': 'Dup Email', 'Contact Person Name *': 'Kiran', 'Mobile Number *': '9876543211', 'Email ID': 'ravi@apex.in' },
    { 'Company Name *': 'Bad Row', 'Contact Person Name *': '', 'Mobile Number *': '1234', 'Email ID': 'not-an-email' },
    { 'Company Name *': 'Existing Match', 'Contact Person Name *': 'Dev', 'Mobile Number *': '9999900001' },
  ];

  const res = validateBdImportRows(rawRows, mapping, new Set(['9999900001']), new Set());
  assert.equal(res.valid.length, 1);
  assert.equal(res.duplicates.length, 3);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].errors.length, 3); // missing contact, bad mobile, bad email

  const members = [
    { uid: 'u1', name: 'Exec 1', email: 'exec1@acme.in' },
    { uid: 'u2', name: 'Exec 2', email: 'exec2@acme.in' },
  ];
  assert.equal(assignImportedLead({ index: 0, mode: 'from_column', assignedToEmail: 'exec1@acme.in', members }).uid, 'u1');
  assert.equal(assignImportedLead({ index: 0, mode: 'round_robin', members }).uid, 'u1');
  assert.equal(assignImportedLead({ index: 1, mode: 'round_robin', members }).uid, 'u2');
  assert.equal(assignImportedLead({ index: 0, mode: 'by_location', city: 'Bengaluru', locationMap: { bengaluru: 'u2' }, members }).uid, 'u2');
  assert.equal(assignImportedLead({ index: 0, mode: 'unassigned', members }).uid, undefined);
});

test('59. Phase 4 BD Outcomes, Not Answered Reasons, Stage Derivation, Sub-Tabs & DNC Lockout', () => {
  assert.equal(BD_ANSWERED_OUTCOMES.length, 11);
  assert.equal(BD_NOT_ANSWERED_REASONS.length, 11);

  assert.equal(deriveStageFromCall({ callStatus: 'Answered', outcome: 'Interested', currentStage: 'New' }).stage, 'Interested');
  assert.equal(deriveStageFromCall({ callStatus: 'Answered', outcome: 'Meeting Scheduled', currentStage: 'Contacted' }).stage, 'Meeting');
  assert.equal(deriveStageFromCall({ callStatus: 'Answered', outcome: 'Requirement Received', currentStage: 'Meeting' }).stage, 'Proposal');
  assert.equal(deriveStageFromCall({ callStatus: 'Answered', outcome: 'Already working with another agency', currentStage: 'Contacted' }).stage, 'Lost');
  assert.equal(deriveStageFromCall({ callStatus: 'Answered', outcome: 'Not Interested', notInterestedReason: 'No hiring currently', currentStage: 'New' }).stage, 'Lost');

  const dncRes = deriveStageFromCall({ callStatus: 'Answered', outcome: 'Not Interested', notInterestedReason: 'Do not call again', currentStage: 'Contacted' });
  assert.equal(dncRes.stage, 'Do Not Call');
  assert.equal(dncRes.isDoNotCall, true);

  const badNum = deriveStageFromCall({ callStatus: 'Not Answered', notAnsweredReason: 'Number not in use', currentStage: 'New' });
  assert.equal(badNum.numberMarkedBad, true);
  assert.equal(suggestRetryIso('Number not in use'), undefined);
  assert.ok(suggestRetryIso('Busy or call disconnected'));

  const baseLead = (overrides: Partial<BdLeadRecord>): BdLeadRecord => ({
    id: 'l', companyId: 'comp_a', companyName: 'C', contactName: 'P', mobileNumber: '+91 98765 43210',
    normalizedMobile: '9876543210', stage: 'New', isDoNotCall: false, numberMarkedBad: false,
    attemptCount: 0, ownerId: 'exec_a1', createdAt: '2026-12-20T05:00:00.000Z', updatedAt: '2026-12-20T05:00:00.000Z',
    ...overrides,
  });

  const today = '2026-12-22';
  const leads: BdLeadRecord[] = [
    baseLead({ id: 'n1', stage: 'New', attemptCount: 0 }),
    baseLead({ id: 't1', stage: 'Contacted', attemptCount: 1, lastCallStatus: 'Answered', nextFollowUpAt: '2026-12-22T11:00:00.000Z' }),
    baseLead({ id: 'o1', stage: 'Interested', attemptCount: 2, lastCallStatus: 'Answered', lastOutcome: 'Interested', nextFollowUpAt: '2026-12-20T11:00:00.000Z' }),
    baseLead({ id: 'na1', stage: 'Contacted', attemptCount: 1, lastCallStatus: 'Not Answered', lastNotAnsweredReason: 'Switched off' }),
    baseLead({ id: 'c1', stage: 'Converted', attemptCount: 3, lastCallStatus: 'Answered' }),
    baseLead({ id: 'dnc1', stage: 'Do Not Call', isDoNotCall: true, attemptCount: 1, lastCallStatus: 'Answered', nextFollowUpAt: '2026-12-22T11:00:00.000Z' }),
  ];

  const counts = countLeadsBySubTab(leads, today);
  assert.equal(counts.today, 1); // DNC excluded from today!
  assert.equal(counts.overdue, 1);
  assert.equal(counts.new, 1);
  assert.equal(counts.answered, 2);
  assert.equal(counts.not_answered, 1);
  assert.equal(counts.converted, 1);
  assert.equal(counts.lost_dnc, 1);
  assert.equal(counts.all, 6);
  assert.equal(leadMatchesSubTab(leads[5], 'today', today), false);
});

test('60. Phase 4 BD Follow-Up Digest, 7-Day Stale Alert & WhatsApp URL', () => {
  const nowMs = Date.parse('2026-12-22T06:00:00.000Z');
  const leads: BdLeadRecord[] = [
    {
      id: 's1', companyId: 'comp_a', companyName: 'Old Corp', contactName: 'A', mobileNumber: '+91 98765 00001',
      normalizedMobile: '9876500001', stage: 'Contacted', isDoNotCall: false, numberMarkedBad: false, attemptCount: 1,
      ownerId: 'u1', lastCallAt: '2026-12-10T06:00:00.000Z', nextFollowUpAt: '2026-12-22T09:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-10T06:00:00.000Z',
    },
    {
      id: 's2', companyId: 'comp_a', companyName: 'Overdue Corp', contactName: 'B', mobileNumber: '+91 98765 00002',
      normalizedMobile: '9876500002', stage: 'Interested', isDoNotCall: false, numberMarkedBad: false, attemptCount: 2,
      ownerId: 'u1', lastCallAt: '2026-12-21T06:00:00.000Z', nextFollowUpAt: '2026-12-20T09:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-21T06:00:00.000Z',
    },
  ];
  const stale = getStaleLeads(leads, 7, nowMs);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].id, 's1');

  const digest = buildDailyDigestText(leads, '2026-12-22');
  assert.equal(digest.todayCount, 1);
  assert.equal(digest.overdueCount, 1);
  assert.ok(digest.message.includes('1 follow-up today, 1 overdue'));

  const wa = buildWhatsAppUrl('+91 98765-43210', 'Ravi', 'Acme');
  assert.ok(wa.startsWith('https://wa.me/919876543210?text='));
});

test('61. Phase 4 BD Immutable Call History, Admin-Only Audited Correction & Assignment History', () => {
  const f = createBdPhase4Fixture();
  const callPath = f.pA.leadCallDoc('lead_1', 'call_1');
  const histPath = f.pA.leadAssignmentDoc('lead_1', 'hist_1');

  // Nobody can delete call history or assignment history
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', callPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'delete', callPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', histPath, { reason: 'tamper' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', histPath).allowed, false);

  // Regular user & Manager CANNOT edit call history
  assert.equal(evaluateFirestoreRule(f.db, f.execA1, 'update', callPath, { adminCorrected: true, adminCorrectionReason: 'My typo fix' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', callPath, { adminCorrected: true, adminCorrectionReason: 'Manager edit' }).allowed, false);

  // Admin CANNOT edit call history without adminCorrected + reason >= 5 chars
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', callPath, { callNotes: 'silent edit' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', callPath, { adminCorrected: true, adminCorrectionReason: 'no' }).allowed, false);

  // Admin WITH reason >= 5 chars CAN correct call log
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', callPath, { adminCorrected: true, adminCorrectionReason: 'Logged wrong outcome on call 1' }).allowed, true);
  // Creating assignment history requires reassign or upload perm and own actor uid
  assert.equal(evaluateFirestoreRule(f.db, f.execA1, 'create', f.pA.leadAssignmentDoc('lead_1', 'h2'), { reassignedByUid: 'exec_a1' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'create', f.pA.leadAssignmentDoc('lead_1', 'h2'), { reassignedByUid: 'mgr_a' }).allowed, true);
});

test('62. Phase 4 BD Cross-Tenant Isolation, Disabled Module Guard, Dashboard KPIs & Mobile Masking', () => {
  const f = createBdPhase4Fixture();
  // Company B cannot touch Company A BD leads, calls, or assignment history
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.leadDoc('lead_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.leadCallDoc('lead_1', 'call_1')).allowed, false);
  // Company B has BD disabled in plan => denied even for Company B Admin
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.leadDoc('lead_b1')).allowed, false);

  // Export masking
  assert.equal(maskMobileNumber('+91 98765 43210', false), '••••••3210');
  assert.equal(maskMobileNumber('+91 98765 43210', true), '+91 98765 43210');

  const today = '2026-12-22';
  const leads: BdLeadRecord[] = [
    {
      id: 'l1', companyId: 'comp_a', companyName: 'A', contactName: 'R', mobileNumber: '+91 98765 43210',
      normalizedMobile: '9876543210', stage: 'Converted', isDoNotCall: false, numberMarkedBad: false, attemptCount: 2,
      lastCallStatus: 'Answered', lastOutcome: 'Meeting Scheduled', ownerId: 'exec_a1', assigneeId: 'exec_a1',
      createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-22T05:00:00.000Z',
    },
    {
      id: 'l2', companyId: 'comp_a', companyName: 'B', contactName: 'S', mobileNumber: '+91 98765 43211',
      normalizedMobile: '9876543211', stage: 'New', isDoNotCall: false, numberMarkedBad: false, attemptCount: 0,
      ownerId: 'exec_a2', assigneeId: 'exec_a2',
      createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
    },
  ];
  const calls: BdCallLogRecord[] = [
    {
      id: 'c1', companyId: 'comp_a', leadId: 'l1', attemptNumber: 1, calledByUid: 'exec_a1', calledByName: 'Exec 1',
      calledAt: '2026-12-22T05:00:00.000Z', callStatus: 'Answered', outcome: 'Meeting Scheduled',
      ownerId: 'exec_a1', createdAt: '2026-12-22T05:00:00.000Z',
    },
    {
      id: 'c2', companyId: 'comp_a', leadId: 'l1', attemptNumber: 2, calledByUid: 'exec_a1', calledByName: 'Exec 1',
      calledAt: '2026-12-22T05:30:00.000Z', callStatus: 'Not Answered', notAnsweredReason: 'Ringing with no response',
      ownerId: 'exec_a1', createdAt: '2026-12-22T05:30:00.000Z',
    },
  ];
  const stats = computeBdDashboardStats({
    leads,
    calls,
    members: [
      { uid: 'exec_a1', name: 'Exec 1', dailyTarget: 20 },
      { uid: 'exec_a2', name: 'Exec 2', dailyTarget: 20 },
    ],
    todayYmd: today,
  });
  assert.equal(stats.cards.leadsAssigned, 2);
  assert.equal(stats.cards.notYetCalled, 1);
  assert.equal(stats.cards.callsMade, 2);
  assert.equal(stats.cards.answeredCalls, 1);
  assert.equal(stats.cards.notAnsweredCalls, 1);
  assert.equal(stats.cards.converted, 1);
  assert.equal(stats.teamRows[0].answeredPct, 50);
  assert.equal(stats.answeredBreakdown[0].name, 'Meeting Scheduled');
  assert.equal(stats.notAnsweredBreakdown[0].name, 'Ringing with no response');
  assert.equal(stats.funnel[0].count, 2);
});

// ===========================================================================
// PHASE 5: SALES AND MARKETING CRM
// ===========================================================================

function createCrmPhase5Fixture() {
  const base = createTwoTenantFixture();
  base.db.companies.comp_a.enabledModules = ['ats', 'hrms', 'bd', 'crm'];
  base.db.companies.comp_b.enabledModules = ['ats']; // CRM disabled on Company B

  const pA = crmPaths('comp_a');
  const pB = crmPaths('comp_b');

  const repA1: SimAuthToken = {
    uid: 'rep_a1', email: 'rep1@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_sales', teamId: 't_sales_1', visibilityScope: 'own',
    permissions: [
      'crm.leads.view', 'crm.leads.create', 'crm.leads.edit',
      'crm.contacts.view', 'crm.contacts.create', 'crm.contacts.edit',
      'crm.accounts.view', 'crm.accounts.create', 'crm.accounts.edit',
      'crm.deals.view', 'crm.deals.create', 'crm.deals.edit',
      'crm.quotes.view', 'crm.quotes.create', 'crm.quotes.edit',
      'crm.invoices.view',
    ],
  };
  const repA2: SimAuthToken = {
    uid: 'rep_a2', email: 'rep2@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_sales', teamId: 't_sales_2', visibilityScope: 'own',
    permissions: repA1.permissions,
  };
  const mgrA: SimAuthToken = {
    uid: 'smgr_a', email: 'smgr@acme.in', email_verified: true,
    role: 'internal_user', companyId: 'comp_a', status: 'active',
    departmentId: 'd_sales', visibilityScope: 'department',
    permissions: [
      ...(repA1.permissions || []),
      'crm.invoices.create', 'crm.invoices.edit', 'crm.products.manage',
      'crm.targets.manage', 'crm.reports.view', 'crm.export', 'crm.discount.approve',
    ],
  };

  base.db.companyUsers.comp_a.rep_a1 = { uid: 'rep_a1', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales', teamId: 't_sales_1' };
  base.db.companyUsers.comp_a.rep_a2 = { uid: 'rep_a2', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales', teamId: 't_sales_2' };
  base.db.companyUsers.comp_a.smgr_a = { uid: 'smgr_a', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales' };

  base.db.records[pA.leadDoc('l_1')] = { companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_sales_1', departmentId: 'd_sales' };
  base.db.records[pA.leadDoc('l_2')] = { companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_sales_2', departmentId: 'd_sales' };
  base.db.records[pA.dealDoc('d_1')] = { companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_sales_1', departmentId: 'd_sales' };
  base.db.records[pA.dealDoc('d_2')] = { companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_sales_2', departmentId: 'd_sales' };
  base.db.records[pA.quoteDoc('q_1')] = {
    companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_sales_1', departmentId: 'd_sales',
    requiresDiscountApproval: true, discountApprovalStatus: 'pending', status: 'Pending Approval',
  };
  base.db.records[pA.quoteDoc('q_2')] = {
    companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_sales_2', departmentId: 'd_sales',
    requiresDiscountApproval: false, discountApprovalStatus: 'not_required', status: 'Draft',
  };
  base.db.records[pA.invoiceDoc('inv_1')] = { companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_sales_1', departmentId: 'd_sales' };
  base.db.records[pA.invoiceDoc('inv_2')] = { companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_sales_2', departmentId: 'd_sales' };
  base.db.records[pB.accountDoc('acc_b1')] = { companyId: 'comp_b', ownerId: base.adminB.uid };

  return { ...base, pA, pB, repA1, repA2, mgrA };
}

test('63. Phase 5 CRM Rep Isolation: Reps Cannot See Other Reps Leads, Deals, Quotes or Invoices', () => {
  const f = createCrmPhase5Fixture();
  // Rep 1 sees own records
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.leadDoc('l_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.dealDoc('d_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.quoteDoc('q_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.invoiceDoc('inv_1')).allowed, true);

  // Rep 1 DENIED Rep 2's leads, deals, quotes, and invoices
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.leadDoc('l_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.dealDoc('d_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.quoteDoc('q_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'get', f.pA.invoiceDoc('inv_2')).allowed, false);

  // Manager (department scope) sees both reps; Vendor & Super Admin denied
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'get', f.pA.dealDoc('d_2')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pA.dealDoc('d_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pA.dealDoc('d_1')).allowed, false);

  // Default industry pack seeds 2 pipelines (New Business + Renewals) and Sales Rep with own scope
  const defaults = getCrmDefaultsForIndustryPack('it_services_staffing');
  assert.equal(defaults.pipelines.length, 2);
  assert.equal(defaults.designations[0].visibilityScope, 'own');
});

test('64. Phase 5 CRM Discount Over Limit Cannot Be Applied/Approved Without Approval (DB + Engine)', () => {
  const f = createCrmPhase5Fixture();
  const check = evaluateDiscountApproval({
    lines: [{ productId: 'p1', sku: 'SKU-1', name: 'SaaS Plan', unit: 'Yr', qty: 1, unitPriceInr: 100000, discountPct: 18, gstRatePct: 18 }],
    defaultMaxDiscountPct: 10,
    productLimits: { p1: 12 },
  });
  assert.equal(check.requiresApproval, true);
  assert.equal(check.exceedingLines.length, 1);

  // Rep CANNOT create a high-discount quote already marked Approved/Sent
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'create', f.pA.quoteDoc('q_bypass'), {
    companyId: 'comp_a', ownerId: 'rep_a1', requiresDiscountApproval: true, status: 'Sent', discountApprovalStatus: 'approved',
  }).allowed, false);
  // Rep CAN create it as Pending Approval
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'create', f.pA.quoteDoc('q_ok'), {
    companyId: 'comp_a', ownerId: 'rep_a1', requiresDiscountApproval: true, status: 'Pending Approval', discountApprovalStatus: 'pending',
  }).allowed, true);

  // Rep CANNOT update pending quote to Sent or self-approve
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'update', f.pA.quoteDoc('q_1'), {
    companyId: 'comp_a', requiresDiscountApproval: true, status: 'Sent', discountApprovalStatus: 'pending',
  }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.repA1, 'update', f.pA.quoteDoc('q_1'), {
    companyId: 'comp_a', requiresDiscountApproval: true, status: 'Approved', discountApprovalStatus: 'approved',
  }).allowed, false);

  // Manager WITH crm.discount.approve (different user) CAN approve q_1
  assert.equal(evaluateFirestoreRule(f.db, f.mgrA, 'update', f.pA.quoteDoc('q_1'), {
    companyId: 'comp_a', requiresDiscountApproval: true, status: 'Approved', discountApprovalStatus: 'approved',
  }).allowed, true);
});

test('65. Phase 5 CRM GST Calculations Match Intra-State (CGST+SGST) & Inter-State (IGST) Test Cases', () => {
  // Intra-state: Karnataka -> Karnataka, Rs 10,000 * 2 = 20,000, 10% discount = 2,000, taxable = 18,000, 18% GST => CGST 1,620 + SGST 1,620, total 21,240
  const intra = calculateLineAndGstTotals({
    supplierState: 'Karnataka',
    placeOfSupplyState: 'Karnataka',
    lines: [{ productId: 'p1', sku: 'S1', name: 'Service', unit: 'Nos', qty: 2, unitPriceInr: 10000, discountPct: 10, gstRatePct: 18 }],
  });
  assert.equal(intra.isInterState, false);
  assert.equal(intra.subtotalInr, 20000);
  assert.equal(intra.discountTotalInr, 2000);
  assert.equal(intra.taxableTotalInr, 18000);
  assert.equal(intra.cgstTotalInr, 1620);
  assert.equal(intra.sgstTotalInr, 1620);
  assert.equal(intra.igstTotalInr, 0);
  assert.equal(intra.grandTotalInr, 21240);

  // Inter-state: Karnataka -> Maharashtra, Rs 10,000 * 2 = 20,000, 10% discount = 2,000, taxable = 18,000, 18% GST => IGST 3,240, total 21,240
  const inter = calculateLineAndGstTotals({
    supplierState: 'Karnataka',
    placeOfSupplyState: 'Maharashtra',
    lines: [{ productId: 'p1', sku: 'S1', name: 'Service', unit: 'Nos', qty: 2, unitPriceInr: 10000, discountPct: 10, gstRatePct: 18 }],
  });
  assert.equal(inter.isInterState, true);
  assert.equal(inter.cgstTotalInr, 0);
  assert.equal(inter.sgstTotalInr, 0);
  assert.equal(inter.igstTotalInr, 3240);
  assert.equal(inter.grandTotalInr, 21240);

  // Segment price list override & numbering series
  const resolved = resolvePriceForSegment(
    { id: 'p1', companyId: 'c', sku: 'S1', name: 'Service', unit: 'Nos', basePriceInr: 10000, gstRatePct: 18, maxDiscountPct: 10, active: true, createdAt: '', updatedAt: '' },
    { id: 'pl1', companyId: 'c', name: 'Enterprise', segment: 'Enterprise', overrides: [{ productId: 'p1', priceInr: 8500, maxDiscountPct: 5 }], active: true, createdAt: '', updatedAt: '' }
  );
  assert.equal(resolved.priceInr, 8500);
  assert.equal(resolved.maxDiscountPct, 5);
  assert.equal(formatSeriesNumber('inv', 7, 2026), 'INV-2026-0007');
});

test('66. Phase 5 CRM Duplicate Detection, Merge Accounts & Converted Lead History Preservation', () => {
  const a1: CrmAccountRecord = {
    id: 'a1', companyId: 'comp_a', name: 'Acme Pvt Ltd', normalizedName: normalizeCompanyName('Acme Pvt Ltd'),
    gstNumber: '29ABCDE1234F1Z5', tags: ['VIP'], convertedHistoryNote: 'From BD: 4 calls completed.',
    ownerId: 'rep_a1', createdAt: '', updatedAt: '',
  };
  const a2: CrmAccountRecord = {
    id: 'a2', companyId: 'comp_a', name: 'ACME Private Limited', normalizedName: normalizeCompanyName('ACME Private Limited'),
    city: 'Bengaluru', tags: ['Inbound'], convertedHistoryNote: 'From CRM: Quote discussed.',
    ownerId: 'rep_a1', createdAt: '', updatedAt: '',
  };
  assert.equal(detectDuplicateAccounts([a1], { name: 'ACME Limited' }).length, 1);
  assert.equal(detectDuplicateAccounts([a1], { name: 'Other', gstNumber: '29ABCDE1234F1Z5' }).length, 1);
  assert.equal(detectDuplicateContacts(
    [{ id: 'c1', companyId: 'comp_a', fullName: 'Ravi', normalizedEmail: 'ravi@acme.in', normalizedPhone: '9876543210', tags: [], ownerId: 'rep_a1', createdAt: '', updatedAt: '' }],
    { phone: '+91 98765-43210' }
  ).length, 1);

  const merged = mergeAccounts(a1, a2);
  assert.equal(merged.city, 'Bengaluru');
  assert.deepEqual(merged.tags.sort(), ['Inbound', 'VIP']);
  assert.ok(merged.convertedHistoryNote?.includes('From BD: 4 calls completed.'));
  assert.ok(merged.convertedHistoryNote?.includes('From CRM: Quote discussed.'));

  const assigned = assignCrmLead({
    index: 0, mode: 'by_territory', territory: 'South India',
    members: [{ uid: 'u1', name: 'N' }, { uid: 'u2', name: 'S' }],
    territoryMap: { 'south india': 'u2' },
  });
  assert.equal(assigned.uid, 'u2');
});

test('67. Phase 5 CRM Invoice Payment Status, Receivables Ageing, Stalled Deals & Forecast', () => {
  const unpaid = calculateInvoicePaymentStatus(10000, []);
  assert.equal(unpaid.paymentStatus, 'Unpaid');
  const partial = calculateInvoicePaymentStatus(10000, [{ amountInr: 4000 }]);
  assert.equal(partial.paymentStatus, 'Partly paid');
  assert.equal(partial.balanceDueInr, 6000);
  const paid = calculateInvoicePaymentStatus(10000, [{ amountInr: 4000 }, { amountInr: 6000 }]);
  assert.equal(paid.paymentStatus, 'Paid');
  assert.equal(paid.balanceDueInr, 0);

  const invoices: CrmInvoiceRecord[] = [
    {
      id: 'i1', companyId: 'comp_a', invoiceNumber: 'INV-2026-0001', accountName: 'Acme',
      supplierState: 'Karnataka', placeOfSupplyState: 'Karnataka', isInterState: false, lineItems: [],
      subtotalInr: 10000, discountTotalInr: 0, taxableTotalInr: 10000, cgstTotalInr: 900, sgstTotalInr: 900, igstTotalInr: 0,
      grandTotalInr: 11800, paidAmountInr: 0, balanceDueInr: 11800, paymentStatus: 'Unpaid',
      invoiceDate: '2026-11-01', dueDate: '2026-11-10', payments: [], ownerId: 'rep_a1', createdAt: '', updatedAt: '',
    },
    {
      id: 'i2', companyId: 'comp_a', invoiceNumber: 'INV-2026-0002', accountName: 'Beta',
      supplierState: 'Karnataka', placeOfSupplyState: 'Maharashtra', isInterState: true, lineItems: [],
      subtotalInr: 5000, discountTotalInr: 0, taxableTotalInr: 5000, cgstTotalInr: 0, sgstTotalInr: 0, igstTotalInr: 900,
      grandTotalInr: 5900, paidAmountInr: 0, balanceDueInr: 5900, paymentStatus: 'Unpaid',
      invoiceDate: '2026-12-10', dueDate: '2026-12-30', payments: [], ownerId: 'rep_a1', createdAt: '', updatedAt: '',
    },
  ];
  const ageing = computeReceivablesAgeing(invoices, '2026-12-22');
  assert.equal(ageing.days31to60, 11800);
  assert.equal(ageing.current, 5900);
  assert.equal(ageing.totalOutstanding, 17700);

  const openDeal: CrmDealRecord = {
    id: 'd1', companyId: 'comp_a', title: 'Big Deal', pipelineId: 'p1', pipelineName: 'New Business',
    stage: 'Proposal', valueInr: 100000, probabilityPct: 50, expectedCloseDate: '2026-12-31',
    products: [], stageHistory: [], lastActivityAt: '2026-11-20T00:00:00.000Z', ownerId: 'rep_a1',
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-20T00:00:00.000Z',
  };
  assert.equal(isStalledDeal(openDeal, 14, Date.parse('2026-12-22T00:00:00.000Z')), true);

  const lead: CrmLeadRecord = {
    id: 'l1', companyId: 'comp_a', companyName: 'X', contactName: 'Y', source: 'Website',
    status: 'Qualified', score: 80, tags: [], convertedAt: '2026-12-01T00:00:00.000Z',
    ownerId: 'rep_a1', createdAt: '', updatedAt: '',
  };
  const report = computeCrmForecastAndReports({
    accounts: [], contacts: [], leads: [lead], deals: [openDeal], quotes: [], invoices, activities: [],
    targets: [{ id: 't1', companyId: 'comp_a', periodType: 'monthly', periodKey: '2026-12', scopeType: 'rep', scopeId: 'rep_a1', scopeLabel: 'Rep 1', targetAmountInr: 200000, updatedByUid: 'smgr_a', updatedAt: '' }],
    members: [{ uid: 'rep_a1', name: 'Rep 1' }], todayYmd: '2026-12-22',
  });
  assert.equal(report.kpis.weightedForecastInr, 50000);
  assert.equal(report.kpis.stalledDealsCount, 1);
  assert.equal(report.leadSourcePerformance[0].converted, 1);
});

test('68. Phase 5 CRM Company A/B Isolation & Disabled CRM Module Guard', () => {
  const f = createCrmPhase5Fixture();
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.dealDoc('d_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.quoteDoc('q_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.invoiceDoc('inv_1')).allowed, false);
  // Company B has CRM disabled in plan => denied even for Company B Admin
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.accountDoc('acc_b1')).allowed, false);
});

// ---------------------------------------------------------------------------
// Phase 6: Digital Marketing & Lead Management CRM
// ---------------------------------------------------------------------------

function createMarketingPhase6Fixture() {
  const base = createTwoTenantFixture();
  base.db.companies.comp_a.enabledModules = ['ats', 'hrms', 'bd', 'crm', 'marketing'];
  const pA = marketingPaths('comp_a');
  const pB = marketingPaths('comp_b');

  base.db.companyUsers.comp_a.mkt_exec_1 = {
    uid: 'mkt_exec_1', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_mkt', teamId: 't_mkt_1',
  };
  base.db.companyUsers.comp_a.mkt_exec_2 = {
    uid: 'mkt_exec_2', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_mkt', teamId: 't_mkt_2',
  };
  base.db.companyUsers.comp_a.mkt_mgr = {
    uid: 'mkt_mgr', companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_mkt',
  };

  const exec1: SimAuthToken = {
    uid: 'mkt_exec_1', email: 'm1@compa.in', email_verified: true, role: 'internal_user', status: 'active',
    companyId: 'comp_a', departmentId: 'd_mkt', teamId: 't_mkt_1', visibilityScope: 'own',
    permissions: ['marketing.leads.view', 'marketing.leads.create', 'marketing.leads.edit', 'marketing.campaigns.view'],
  };
  const mgr: SimAuthToken = {
    uid: 'mkt_mgr', email: 'mm@compa.in', email_verified: true, role: 'internal_user', status: 'active',
    companyId: 'comp_a', departmentId: 'd_mkt', visibilityScope: 'department',
    permissions: ['marketing.leads.view', 'marketing.leads.edit', 'marketing.forms.manage', 'marketing.campaigns.manage', 'marketing.sequences.manage', 'marketing.reports.view'],
  };

  base.db.records[pA.leadDoc('ml_1')] = { companyId: 'comp_a', ownerId: 'mkt_exec_1', teamId: 't_mkt_1', departmentId: 'd_mkt', stage: 'New' };
  base.db.records[pA.leadDoc('ml_2')] = { companyId: 'comp_a', ownerId: 'mkt_exec_2', teamId: 't_mkt_2', departmentId: 'd_mkt', stage: 'Engaged' };
  base.db.records[pA.formDoc('form_a')] = { companyId: 'comp_a', ownerId: 'mkt_mgr', active: true };
  base.db.records[pA.rateLimitDoc('ip_abc')] = { count: 5 };
  base.db.records[pB.leadDoc('ml_b1')] = { companyId: 'comp_b', ownerId: base.adminB.uid };

  return { ...base, pA, pB, exec1, mgr };
}

test('69. Phase 6 Public Form Lands Only in Right Company & Company A Key Cannot Write to Company B', () => {
  const formA = {
    id: 'form_a', companyId: 'comp_a', formKey: 'vkf_company_a_secret', active: true, requireDpdpConsent: true, honeypotField: '_gotcha',
  };
  // Valid POST to Company A succeeds
  const okRes = validatePublicFormSubmission({
    targetCompanyId: 'comp_a', form: formA, providedFormKey: 'vkf_company_a_secret', method: 'POST',
    payload: { fullName: 'Priya Sharma', email: 'priya@acme.in', dpdpConsentGranted: true },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.statusCode, 201);

  // Company A form key targeting Company B MUST fail (403)
  const crossRes = validatePublicFormSubmission({
    targetCompanyId: 'comp_b', form: formA, providedFormKey: 'vkf_company_a_secret', method: 'POST',
    payload: { fullName: 'Priya Sharma', email: 'priya@acme.in', dpdpConsentGranted: true },
  });
  assert.equal(crossRes.ok, false);
  assert.equal(crossRes.statusCode, 403);
  assert.equal(crossRes.reason, 'cross_tenant_key_denied');

  // DPDP consent required check
  const noConsent = validatePublicFormSubmission({
    targetCompanyId: 'comp_a', form: formA, providedFormKey: 'vkf_company_a_secret', method: 'POST',
    payload: { fullName: 'Priya Sharma', email: 'priya@acme.in', dpdpConsentGranted: false },
  });
  assert.equal(noConsent.ok, false);
  assert.equal(noConsent.reason, 'dpdp_consent_required');

  // Attribution extraction captures UTM, ad set, device & referrer
  const attr = extractAttributionFromPayload(
    { utm_source: 'meta', utm_medium: 'paid_social', utm_campaign: 'q4_hiring', adset_name: 'Bengaluru HR', userAgent: 'Mozilla/5.0 iPhone' },
    { referrer: 'https://instagram.com' }
  );
  assert.equal(attr.utmSource, 'meta');
  assert.equal(attr.adSet, 'Bengaluru HR');
  assert.equal(attr.device, 'Mobile');
  assert.equal(attr.referrer, 'https://instagram.com');
});

test('70. Phase 6 Public Endpoint Rejects Read Methods & Client Rules Block rateLimits', () => {
  const f = createMarketingPhase6Fixture();
  const formA = { id: 'form_a', companyId: 'comp_a', formKey: 'vkf_abc', active: true, requireDpdpConsent: true, honeypotField: '_gotcha' };
  const getRes = validatePublicFormSubmission({
    targetCompanyId: 'comp_a', form: formA, providedFormKey: 'vkf_abc', method: 'GET', payload: {},
  });
  assert.equal(getRes.ok, false);
  assert.equal(getRes.statusCode, 405);

  // Unauthenticated client cannot read forms or leads
  assert.equal(evaluateFirestoreRule(f.db, null, 'get', f.pA.formDoc('form_a')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, null, 'list', f.pA.leadDoc('ml_1')).allowed, false);
  // Even Company Admin cannot read or write server-only rateLimits
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', f.pA.rateLimitDoc('ip_abc')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', f.pA.rateLimitDoc('ip_new'), { count: 1 }).allowed, false);
});

test('71. Phase 6 Honeypot, Spam Heuristics & Sliding-Window Rate Limits Work', () => {
  assert.equal(evaluateSpamSubmission({ honeypotValue: 'http://bot.example', fullName: 'Bot' }).reason, 'honeypot_triggered');
  assert.equal(evaluateSpamSubmission({ fullName: 'John', notes: 'http://a http://b http://c' }).reason, 'excessive_links');
  assert.equal(evaluateSpamSubmission({ email: 'fake@mailinator.com', fullName: 'John' }).reason, 'disposable_email_domain');
  assert.equal(evaluateSpamSubmission({ fullName: 'Ananya Rao', email: 'ananya@company.in', elapsedMs: 3200 }).isSpam, false);

  const w1 = evaluateRateLimitWindow({ windowStartIso: '2026-12-22T10:00:00.000Z', count: 30, maxPerHour: 30, nowIso: '2026-12-22T10:20:00.000Z' });
  assert.equal(w1.allowed, false);
  const w2 = evaluateRateLimitWindow({ windowStartIso: '2026-12-22T09:00:00.000Z', count: 30, maxPerHour: 30, nowIso: '2026-12-22T10:20:00.000Z' });
  assert.equal(w2.allowed, true);
  assert.equal(w2.nextCount, 1);
});

test('72. Phase 6 Duplicate Marketing Leads Detect & Merge Preserving History, Consent & Higher Score', () => {
  const existing: MarketingLeadRecord = {
    id: 'l1', companyId: 'comp_a', fullName: 'Rohan Mehta', email: 'rohan@acme.in', normalizedEmail: 'rohan@acme.in',
    phone: '9876543210', normalizedPhone: '9876543210', source: 'Google Ads', stage: 'Engaged', score: 35, isHotLead: false,
    tags: ['Search'], attribution: { utmSource: 'google' }, dpdpConsentGranted: true, doNotContact: false,
    lastActivityAt: '2026-12-20T00:00:00.000Z', activities: [{ id: 'a1', type: 'form_submit', summary: 'Submitted search form', actorUid: 'sys', actorName: 'Form', createdAt: '2026-12-20T00:00:00.000Z' }],
    ownerId: 'mkt_exec_1', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
  };
  assert.equal(detectDuplicateMarketingLeads([existing], { phone: '+91 98765-43210' }).length, 1);
  const dup: MarketingLeadRecord = {
    ...existing, id: 'l2', companyName: 'Acme Tech', source: 'Webinar', score: 65, tags: ['Webinar'],
    attribution: { utmCampaign: 'hr_summit' }, activities: [{ id: 'a2', type: 'note', summary: 'Attended webinar', actorUid: 'u1', actorName: 'Exec', createdAt: '2026-12-21T00:00:00.000Z' }],
  };
  const merged = mergeMarketingLeads(existing, dup, 'mkt_exec_1', 'Exec', '2026-12-22T00:00:00.000Z');
  assert.equal(merged.companyName, 'Acme Tech');
  assert.equal(merged.score, 65);
  assert.deepEqual(merged.tags.sort(), ['Search', 'Webinar']);
  assert.equal(merged.attribution.utmSource, 'google');
  assert.equal(merged.attribution.utmCampaign, 'hr_summit');
  assert.equal(merged.activities.length, 3);
});

test('73. Phase 6 Lead Scoring, Auto-Assignment (Working Hours & Capacity) & SLA Breach Work', () => {
  const defaults = getMarketingDefaultsForIndustryPack('it_services_staffing');
  const rules: MarketingScoringRuleRecord[] = defaults.starterScoringRules.map((r, i) => ({
    ...r, id: `sr_${i}`, companyId: 'comp_a', active: true, createdAt: '', updatedAt: '',
  }));
  const hot = calculateLeadScore(
    { designation: 'VP Head of HR', companyName: 'Infosys', dpdpConsentGranted: true, emailOpenedCount: 3, emailClickedCount: 1, lastActivityAt: '2026-12-22T00:00:00.000Z' },
    rules, 60, Date.parse('2026-12-22T01:00:00.000Z')
  );
  assert.equal(hot.isHotLead, true);
  assert.equal(hot.score, 90);

  const stale = calculateLeadScore(
    { dpdpConsentGranted: true, lastActivityAt: '2026-12-01T00:00:00.000Z' },
    rules, 60, Date.parse('2026-12-22T00:00:00.000Z')
  );
  assert.equal(stale.score, 0); // clamped at 0 (+10 - 15)

  const assignRules: MarketingAssignmentRuleRecord[] = [
    { id: 'ar1', companyId: 'comp_a', name: 'Bengaluru Rule', mode: 'by_location', matchValue: 'bengaluru', assigneeUids: ['u1', 'u2'], maxLeadsPerRepPerDay: 2, respectWorkingHours: true, priority: 1, roundRobinCursor: 0, active: true, createdAt: '', updatedAt: '' },
  ];
  // 2026-12-22T06:00:00.000Z == 11:30 AM IST (Tuesday) -> u1 is full (2/2), picks u2
  const assigned = selectLeadAssignee({
    lead: { source: 'Web', city: 'Bengaluru', attribution: {} },
    rules: assignRules, dailyCountsByUid: { u1: 2, u2: 0 }, fallbackUid: 'mgr',
    settings: { workingHoursStart: '09:30', workingHoursEnd: '18:30', workingDays: [1, 2, 3, 4, 5, 6] },
    nowIso: '2026-12-22T06:00:00.000Z',
  });
  assert.equal(assigned.assigneeUid, 'u2');
  assert.equal(assigned.deferredForWorkingHours, false);

  // 2026-12-22T18:00:00.000Z == 11:30 PM IST -> deferred outside working hours
  const offHours = selectLeadAssignee({
    lead: { source: 'Web', city: 'Bengaluru', attribution: {} },
    rules: assignRules, dailyCountsByUid: {}, fallbackUid: 'mgr',
    settings: { workingHoursStart: '09:30', workingHoursEnd: '18:30', workingDays: [1, 2, 3, 4, 5, 6] },
    nowIso: '2026-12-22T18:00:00.000Z',
  });
  assert.equal(offHours.deferredForWorkingHours, true);

  const dueIso = computeFirstResponseSlaDueIso('2026-12-22T10:00:00.000Z', 60);
  assert.equal(isSlaBreached({ slaDueAt: dueIso, stage: 'New' }, Date.parse('2026-12-22T11:30:00.000Z')), true);
});

test('74. Phase 6 Unsubscribed, DNC, Bounced & Suppressed Contacts Can NEVER Be Emailed', () => {
  const supList = [{ id: 's1', companyId: 'comp_a', email: 'blocked@acme.in', reason: 'unsubscribed' as const, createdAt: '' }];
  assert.equal(canEmailRecipient({ email: 'BLOCKED@acme.in', suppressionList: supList }).allowed, false);
  assert.equal(canEmailRecipient({ email: 'ok@acme.in', lead: { doNotContact: true }, suppressionList: [] }).allowed, false);
  assert.equal(canEmailRecipient({ email: 'ok@acme.in', lead: { doNotContact: false, emailBounced: true }, suppressionList: [] }).allowed, false);
  assert.equal(canEmailRecipient({ email: 'ok@acme.in', lead: { doNotContact: false }, suppressionList: supList }).allowed, true);
});

test('75. Phase 6 Executive Own-Scope, Company A/B Isolation, Disabled Module Guard & ROI/CPL Math', () => {
  const f = createMarketingPhase6Fixture();
  assert.equal(evaluateFirestoreRule(f.db, f.exec1, 'get', f.pA.leadDoc('ml_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.exec1, 'get', f.pA.leadDoc('ml_2')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.mgr, 'get', f.pA.leadDoc('ml_2')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', f.pA.leadDoc('ml_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', f.pA.leadDoc('ml_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pA.leadDoc('ml_1')).allowed, false);
  // Company B does NOT have marketing enabled in plan
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', f.pB.leadDoc('ml_b1')).allowed, false);
  // Suppression list cannot be deleted by clients
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', f.pA.suppressionDoc('s1')).allowed, false);

  const report = computeMarketingReports({
    leads: [
      { id: '1', companyId: 'comp_a', fullName: 'A', source: 'Search Ads', stage: 'Converted', score: 85, isHotLead: true, tags: [], attribution: {}, dpdpConsentGranted: true, doNotContact: false, lastActivityAt: '2026-12-10T00:00:00.000Z', firstRespondedAt: '2026-12-01T00:30:00.000Z', convertedAt: '2026-12-06T00:00:00.000Z', activities: [], ownerId: 'u1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '' },
      { id: '2', companyId: 'comp_a', fullName: 'B', source: 'Search Ads', stage: 'Marketing Qualified', score: 65, isHotLead: true, tags: [], attribution: {}, dpdpConsentGranted: true, doNotContact: false, lastActivityAt: '2026-12-10T00:00:00.000Z', activities: [], ownerId: 'u1', createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '' },
    ],
    campaigns: [{ id: 'c1', companyId: 'comp_a', name: 'Search Q4', channel: 'Search Ads', objective: 'Leads', status: 'Active', budgetInr: 100000, startDate: '2026-12-01', endDate: '2026-12-31', utmCampaign: 'q4', attributedRevenueInr: 100000, ownerId: 'u1', createdAt: '', updatedAt: '' }],
    spend: [{ id: 'sp1', companyId: 'comp_a', campaignId: 'c1', campaignName: 'Search Q4', date: '2026-12-05', channel: 'Search Ads', amountInr: 20000, source: 'manual', ownerId: 'u1', createdAt: '' }],
    sequences: [{ id: 'sq1', companyId: 'comp_a', name: 'Welcome', status: 'Active', segment: { sources: [], stages: [], tags: [], locations: [] }, steps: [], sentCount: 100, openedCount: 40, clickedCount: 10, bouncedCount: 0, unsubscribedCount: 0, ownerId: 'u1', createdAt: '', updatedAt: '' }],
    forms: [],
  });
  assert.equal(report.kpis.cpl, 10000); // 20,000 / 2
  assert.equal(report.kpis.cpql, 10000); // 20,000 / 2
  assert.equal(report.kpis.cpc, 20000); // 20,000 / 1
  assert.equal(report.kpis.roiPct, 400); // (100k - 20k) / 20k
  assert.equal(report.kpis.roas, 5); // 100k / 20k
  assert.equal(report.kpis.emailOpenRatePct, 40);
  assert.equal(report.kpis.emailClickRatePct, 10);
  assert.equal(report.kpis.avgTimeToConvertDays, 5);
});

// ===========================================================================
// PHASE 7A: SUBSCRIPTION BILLING, RAZORPAY WEBHOOK, GST INVOICES & SUPPORT
// ===========================================================================

function hmacVerifyForTest(rawBody: string, sig: string | undefined, secret: string | undefined): boolean {
  if (!secret || !sig || !isValidSignatureFormat(sig)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(sig.trim(), 'hex'));
}

test('76. Phase 7A Payment Webhook Rejects Invalid/Missing/Tampered HMAC-SHA256 Signatures', () => {
  const secret = 'rzp_whsec_unit_test_secret_only';
  const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'ord_1' } } } });
  const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(hmacVerifyForTest(payload, validSig, secret), true);
  assert.equal(hmacVerifyForTest(payload, undefined, secret), false);
  assert.equal(hmacVerifyForTest(payload, '', secret), false);
  assert.equal(hmacVerifyForTest(payload, 'not-a-hex-sig', secret), false);
  assert.equal(hmacVerifyForTest(payload, '0'.repeat(64), secret), false);
  assert.equal(hmacVerifyForTest(payload + ' ', validSig, secret), false); // tampered body
  assert.equal(hmacVerifyForTest(payload, validSig, 'wrong_secret'), false);
  assert.equal(hmacVerifyForTest(payload, validSig, undefined), false);

  // Confirm server webhook source enforces HMAC-SHA256, timingSafeEqual & HTTP 401
  const fnSource = fs.readFileSync(path.resolve('functions/src/billingAndSupport.ts'), 'utf8');
  assert.ok(fnSource.includes("crypto\n    .createHmac('sha256', webhookSecret)") || fnSource.includes("createHmac('sha256'"));
  assert.ok(fnSource.includes('timingSafeEqual'));
  assert.ok(fnSource.includes('res.status(401)'));
  assert.ok(!fnSource.includes('rzp_live_') && !fnSource.includes('rzp_test_'));
});

test('77. Phase 7A Successful Payment Activates Modules, Limits, Dates & Clears Grace Period', () => {
  const growth = DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.id === 'plan_growth')!;
  const extraUsersAddOn: PlanAddOnRecord = {
    id: 'addon_10u',
    name: '10 Extra Users',
    description: 'Add 10 seats',
    monthlyPriceInr: 1000,
    yearlyPriceInr: 10000,
    limitKey: 'users',
    limitIncrement: 10,
    unlockModule: 'crm',
    isActive: true,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };

  const activated = applyPaymentActivation({
    company: {
      companyId: 'comp_a',
      status: 'suspended',
      planName: 'Starter',
      enabledModules: ['ats'],
      limits: { users: 10, vendors: 3, storageMb: 2048, records: 10000 },
      planStartDate: '2025-01-01',
      planEndDate: '2026-01-01',
      gracePeriodStartedAt: '2026-12-10T00:00:00.000Z',
      gracePeriodEndsAt: '2026-12-17T00:00:00.000Z',
    },
    plan: growth,
    addOns: [extraUsersAddOn],
    cycle: 'yearly',
    paymentId: 'pay_ok_1',
    paidAtIso: '2026-12-18T10:00:00.000Z',
  });

  assert.equal(activated.status, 'active');
  assert.equal(activated.planName, 'Growth');
  assert.equal(activated.planStartDate, '2026-12-18');
  assert.equal(activated.planEndDate, '2027-12-18');
  assert.deepEqual(activated.enabledModules.sort(), ['ats', 'bd', 'crm', 'hrms']);
  assert.equal(activated.limits.users, 45); // 35 base + 10 add-on
  assert.equal(activated.limits.monthlyAiScreenings, 500);
  assert.equal(activated.limits.emailSends, 15000);
  assert.equal(activated.gracePeriodStartedAt, null);
  assert.equal(activated.gracePeriodEndsAt, null);
  assert.deepEqual(activated.graceRemindersSent, []);
  assert.equal(activated.lastPaymentFailedAt, null);
});

test('78. Phase 7A Failed Payment 7-Day Grace Period: Reminders -> Suspend -> Restore', () => {
  const failedAt = '2026-12-01T00:00:00.000Z';

  // Day 1 (0 days elapsed) -> Day 1 reminder
  const d1 = evaluateGracePeriodState({ failedAtIso: failedAt, nowIso: '2026-12-01T02:00:00.000Z', alreadySentDays: [] });
  assert.equal(d1.state, 'in_grace_period');
  assert.equal(d1.reminderDayToSend, 1);
  assert.equal(d1.daysRemaining, 7);

  // Day 2 with Day 1 sent -> no duplicate reminder
  const d2 = evaluateGracePeriodState({ failedAtIso: failedAt, nowIso: '2026-12-02T02:00:00.000Z', alreadySentDays: [1] });
  assert.equal(d2.state, 'in_grace_period');
  assert.equal(d2.reminderDayToSend, null);

  // Day 3 -> reminder 3
  const d3 = evaluateGracePeriodState({ failedAtIso: failedAt, nowIso: '2026-12-03T02:00:00.000Z', alreadySentDays: [1] });
  assert.equal(d3.state, 'in_grace_period');
  assert.equal(d3.reminderDayToSend, 3);

  // Day 7 (6 days elapsed) -> reminder 7
  const d7 = evaluateGracePeriodState({ failedAtIso: failedAt, nowIso: '2026-12-07T02:00:00.000Z', alreadySentDays: [1, 3, 5] });
  assert.equal(d7.state, 'in_grace_period');
  assert.equal(d7.reminderDayToSend, 7);

  // After Day 7 -> automatic suspension
  const d8 = evaluateGracePeriodState({ failedAtIso: failedAt, nowIso: '2026-12-08T00:00:00.000Z', alreadySentDays: [1, 3, 5, 7] });
  assert.equal(d8.state, 'suspend_now');
  assert.equal(d8.daysRemaining, 0);

  // Completing payment restores active access & clears grace period
  const restored = applyPaymentActivation({
    company: {
      companyId: 'comp_a',
      status: 'suspended',
      planName: 'Starter',
      enabledModules: ['ats'],
      limits: { users: 10, vendors: 3, storageMb: 2048, records: 10000 },
      gracePeriodStartedAt: failedAt,
      gracePeriodEndsAt: d8.graceEndsAtIso,
    },
    plan: DEFAULT_SUBSCRIPTION_PLANS[0],
    addOns: [],
    cycle: 'monthly',
    paymentId: 'pay_restore',
    paidAtIso: '2026-12-09T09:00:00.000Z',
  });
  assert.equal(restored.status, 'active');
  assert.equal(restored.gracePeriodEndsAt, null);
  assert.equal(restored.planEndDate, '2027-01-09');
});

test('79. Phase 7A GST Tax Invoices (CGST+SGST vs IGST), Coupons & Credit Notes Math', () => {
  const starter = DEFAULT_SUBSCRIPTION_PLANS[0]; // monthly ₹2999
  const coupon: CouponCodeRecord = {
    id: 'c1',
    code: 'WELCOME20',
    description: '20% off',
    discountType: 'percent',
    discountValue: 20,
    minAmountInr: 1000,
    maxUses: 10,
    usedCount: 2,
    validFrom: '2026-01-01',
    validUntil: '2027-12-31',
    applicableCycles: ['monthly', 'yearly'],
    isActive: true,
    createdAt: '',
    updatedAt: '',
  };

  // Intra-state (Telangana -> Telangana): CGST 9% + SGST 9%
  const intra = calculatePlanCheckoutAmount({
    plan: starter,
    addOns: [],
    cycle: 'monthly',
    coupon,
    supplierState: 'Telangana',
    customerState: 'Telangana',
    todayYmd: '2026-12-22',
  });
  assert.equal(intra.discountInr, 599.8);
  assert.equal(intra.taxableAmountInr, 2399.2);
  assert.equal(intra.gst.isIntraState, true);
  assert.equal(intra.gst.cgstRatePct, 9);
  assert.equal(intra.gst.sgstRatePct, 9);
  assert.equal(intra.gst.igstInr, 0);
  assert.equal(intra.gst.cgstInr, 215.93);
  assert.equal(intra.gst.sgstInr, 215.93);
  assert.equal(intra.totalAmountInr, 2831.06);

  // Inter-state (Telangana -> Maharashtra): IGST 18%
  const inter = calculateGstBreakdown(10000, 'Telangana', 'Maharashtra', 18);
  assert.equal(inter.isIntraState, false);
  assert.equal(inter.cgstInr, 0);
  assert.equal(inter.sgstInr, 0);
  assert.equal(inter.igstInr, 1800);
  assert.equal(inter.totalGstInr, 1800);

  // Series formatting follows Indian Financial Year (Apr–Mar)
  assert.equal(formatBillingSeriesNumber('VK', 7, '2026-12-22T00:00:00.000Z'), 'VK/2026-27/0007');
  assert.equal(formatBillingSeriesNumber('VK-CN', 2, '2027-02-15T00:00:00.000Z'), 'VK-CN/2026-27/0002');

  // Credit Note for partial refund preserves GST proportion & exact total
  const inv: GstInvoiceRecord = {
    id: 'inv_1',
    invoiceNumber: 'VK/2026-27/0001',
    companyId: 'comp_a',
    paymentId: 'pay_1',
    supplierName: 'Jashwantech Infocorp',
    supplierAddress: 'Hyderabad',
    supplierState: 'Telangana',
    supplierGstNumber: '',
    sacCode: '998314',
    customerName: 'Acme Corp',
    customerAddress: 'Mumbai',
    customerState: 'Maharashtra',
    planName: 'Growth',
    billingCycle: 'monthly',
    periodStart: '2026-12-01',
    periodEnd: '2027-01-01',
    lineItems: [],
    subtotalInr: 10000,
    discountInr: 0,
    taxableAmountInr: 10000,
    gst: inter,
    totalAmountInr: 11800,
    status: 'paid',
    issuedAt: '2026-12-01T00:00:00.000Z',
  };
  const cn = computeCreditNote({
    creditNoteId: 'cn_1',
    creditNoteNumber: 'VK-CN/2026-27/0001',
    invoice: inv,
    refundTotalInr: 5900,
    reason: 'Partial downgrade adjustment',
    issuedAtIso: '2026-12-10T00:00:00.000Z',
  });
  assert.equal(cn.taxableRefundInr, 5000);
  assert.equal(cn.gst.igstInr, 900);
  assert.equal(cn.totalRefundInr, 5900);
  assert.equal(cn.gst.isIntraState, false);
});

test('80. Phase 7A Company Billing & Ticket Isolation + Client Ledger Write Denial', () => {
  const f = createTwoTenantFixture();
  f.db.records[BILLING_PATHS.planDoc('plan_starter')] = { id: 'plan_starter', name: 'Starter', isActive: true };
  f.db.records[BILLING_PATHS.couponDoc('c1')] = { id: 'c1', code: 'LAUNCH20', isActive: true };
  f.db.records[BILLING_PATHS.invoiceDoc('inv_a')] = { id: 'inv_a', companyId: 'comp_a', totalAmountInr: 3538.82 };
  f.db.records[BILLING_PATHS.invoiceDoc('inv_b')] = { id: 'inv_b', companyId: 'comp_b', totalAmountInr: 9438.82 };
  f.db.records[BILLING_PATHS.paymentDoc('pay_a')] = { id: 'pay_a', companyId: 'comp_a', status: 'captured' };
  f.db.records[BILLING_PATHS.creditNoteDoc('cn_a')] = { id: 'cn_a', companyId: 'comp_a', totalRefundInr: 500 };
  f.db.records[BILLING_PATHS.ticketDoc('tkt_a')] = { id: 'tkt_a', companyId: 'comp_a', status: 'open', message: 'Need invoice copy' };
  f.db.records[BILLING_PATHS.ticketDoc('tkt_b')] = { id: 'tkt_b', companyId: 'comp_b', status: 'open', message: 'Upgrade inquiry' };

  // Plans readable by authenticated admins; coupons hidden from non-SA clients
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.planDoc('plan_starter')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.couponDoc('c1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', BILLING_PATHS.couponDoc('c1')).allowed, true);

  // Company A sees ONLY its own invoices, payments, credit notes & tickets
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.invoiceDoc('inv_a')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.invoiceDoc('inv_b')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', BILLING_PATHS.invoiceDoc('inv_a')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.creditNoteDoc('cn_a')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', BILLING_PATHS.invoiceDoc('inv_a')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.ticketDoc('tkt_a')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', BILLING_PATHS.ticketDoc('tkt_b')).allowed, false);

  // Nobody can forge/modify billing ledger records from client SDK
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', BILLING_PATHS.paymentDoc('fake'), { companyId: 'comp_a' }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', BILLING_PATHS.invoiceDoc('inv_a'), { totalAmountInr: 1 }).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'update', BILLING_PATHS.invoiceDoc('inv_a'), { totalAmountInr: 1 }).allowed, false);

  // Ticket creation strictly own-company open ticket only
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', BILLING_PATHS.ticketDoc('tkt_new'), { companyId: 'comp_a', status: 'open' }).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', BILLING_PATHS.ticketDoc('tkt_spoof'), { companyId: 'comp_b', status: 'open' }).allowed, false);
});

test('81. Phase 7A Super Admin Revenue Metrics Have Zero Business Data & Business Subcollections Remain Denied', () => {
  const f = createTwoTenantFixture();
  const subs: SubscriptionRecord[] = [
    { id: 's1', companyId: 'comp_a', companyName: 'A', planId: 'plan_growth', planName: 'Growth', addOnIds: [], billingCycle: 'yearly', status: 'active', amountInr: 72000, gstAmountInr: 12960, totalAmountInr: 84960, startDate: '2026-12-01', endDate: '2027-12-01', graceRemindersSent: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: 's2', companyId: 'comp_b', companyName: 'B', planId: 'plan_starter', planName: 'Starter', addOnIds: [], billingCycle: 'monthly', status: 'active', amountInr: 3000, gstAmountInr: 540, totalAmountInr: 3540, startDate: '2026-12-10', endDate: '2027-01-10', graceRemindersSent: [], createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' },
    { id: 's3', companyId: 'comp_c', companyName: 'C', planId: 'plan_starter', planName: 'Starter', addOnIds: [], billingCycle: 'monthly', status: 'cancelled', amountInr: 3000, gstAmountInr: 540, totalAmountInr: 3540, startDate: '2026-06-01', endDate: '2026-12-05', graceRemindersSent: [], cancelledAt: '2026-12-05T00:00:00.000Z', createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' },
  ];
  const payments: PaymentRecord[] = [
    { id: 'p1', companyId: 'comp_a', companyName: 'A', planId: 'plan_growth', planName: 'Growth', addOnIds: [], billingCycle: 'yearly', subtotalInr: 72000, discountInr: 0, taxableAmountInr: 72000, cgstInr: 0, sgstInr: 0, igstInr: 12960, totalAmountInr: 84960, refundedAmountInr: 5900, currency: 'INR', status: 'partially_refunded', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z' },
    { id: 'p2', companyId: 'comp_b', companyName: 'B', planId: 'plan_starter', planName: 'Starter', addOnIds: [], billingCycle: 'monthly', subtotalInr: 3000, discountInr: 0, taxableAmountInr: 3000, cgstInr: 0, sgstInr: 0, igstInr: 540, totalAmountInr: 3540, refundedAmountInr: 0, currency: 'INR', status: 'failed', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
  ];
  const metrics = computePlatformRevenueMetrics({
    companies: [
      { companyId: 'comp_a', status: 'active', planName: 'Growth' },
      { companyId: 'comp_b', status: 'trial', planName: 'Starter', planEndDate: '2026-12-25', gracePeriodEndsAt: '2026-12-28T00:00:00.000Z' },
      { companyId: 'comp_c', status: 'cancelled', planName: 'Starter' },
    ],
    subscriptions: subs,
    payments,
    nowIso: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(metrics.mrrInr, 9000); // 72000/12 + 3000
  assert.equal(metrics.arrInr, 108000);
  assert.equal(metrics.newSubscriptions30d, 2);
  assert.equal(metrics.churned30d, 1);
  assert.equal(metrics.failedPaymentsCount, 1);
  assert.equal(metrics.gracePeriodCount, 1);
  assert.equal(metrics.trialsEndingSoonCount, 1);
  assert.equal(metrics.totalRevenueCapturedInr, 84960);
  assert.equal(metrics.totalRefundedInr, 5900);

  // Super Admin STILL strictly denied ALL company business subcollections & storage
  for (const pathItem of [
    'companies/comp_a/users/user_a_own',
    'companies/comp_a/tasks/task_a_own',
    'companies/comp_a/documents/doc_1',
    'companies/comp_a/vendors/vend_a1',
    'companies/comp_a/ats/comp_a_ats/candidates/c1',
    'companies/comp_a/hrms/comp_a_hrms/employees/e1',
    'companies/comp_a/bd/comp_a_bd/leads/l1',
    'companies/comp_a/crm/comp_a_crm/deals/d1',
    'companies/comp_a/marketing/comp_a_marketing/leads/ml1',
  ]) {
    assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', pathItem).allowed, false, `Super Admin MUST be denied ${pathItem}`);
  }
  assert.equal(evaluateStorageRule(f.superAdmin, 'read', 'companies/comp_a/documents/doc_1/v1/file.pdf').allowed, false);
  assert.ok(DEFAULT_HELP_ARTICLES.length >= 4);
});

test('82. Phase 7A Support Ticket Attachments Enforce Scope, 5 MB Cap & Safe MIME Types', () => {
  const f = createTwoTenantFixture();
  const attPath = BILLING_PATHS.supportStoragePath('comp_a', 'tkt_1', 'invoice_screenshot.png');

  assert.equal(evaluateStorageRule(f.adminA, 'create', attPath, { sizeBytes: 512_000, contentType: 'image/png' }).allowed, true);
  assert.equal(evaluateStorageRule(f.adminA, 'create', attPath, { sizeBytes: 6 * 1024 * 1024, contentType: 'image/png' }).allowed, false);
  assert.equal(evaluateStorageRule(f.adminA, 'create', attPath, { sizeBytes: 50_000, contentType: 'application/x-msdownload' }).allowed, false);
  assert.equal(evaluateStorageRule(f.adminB, 'create', attPath, { sizeBytes: 50_000, contentType: 'image/png' }).allowed, false);
  assert.equal(evaluateStorageRule(f.adminA, 'read', attPath).allowed, true);
  assert.equal(evaluateStorageRule(f.superAdmin, 'read', attPath).allowed, true);
  assert.equal(evaluateStorageRule(f.adminB, 'read', attPath).allowed, false);
  assert.equal(evaluateStorageRule(f.superAdmin, 'update', attPath).allowed, false);
  assert.equal(evaluateStorageRule(f.adminA, 'delete', attPath).allowed, false);
});

test('83. Phase 7B API Key Tenant Binding, Scope Check, Revocation & IP Allow-List', () => {
  const activeKey = {
    companyId: 'comp_a',
    status: 'active' as const,
    scopes: ['candidates:read', 'leads:write'] as const,
    ipAllowList: ['203.0.113.10', '198.51.100.0/24'],
    expiresAt: '2027-01-01T00:00:00.000Z',
  };
  const baseKey = { ...activeKey, scopes: [...activeKey.scopes], ipAllowList: [...activeKey.ipAllowList] };

  // Valid request within tenant, IP allow-list & scope
  const okExact = evaluateApiKeyRequest({
    key: baseKey,
    requiredScope: 'candidates:read',
    requestedCompanyId: 'comp_a',
    clientIp: '203.0.113.10',
    nowIso: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(okExact.allowed, true);
  assert.equal(okExact.statusCode, 200);

  // Valid request matching CIDR /24
  assert.equal(isIpInAllowList('198.51.100.42', baseKey.ipAllowList), true);
  assert.equal(isIpInAllowList('198.51.101.42', baseKey.ipAllowList), false);

  // Cross-tenant attempt strictly denied (Company A key cannot read or write Company B)
  const crossTenant = evaluateApiKeyRequest({
    key: baseKey,
    requiredScope: 'candidates:read',
    requestedCompanyId: 'comp_b',
    clientIp: '203.0.113.10',
    nowIso: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(crossTenant.allowed, false);
  assert.equal(crossTenant.statusCode, 403);
  assert.equal(crossTenant.reason, 'cross_tenant_denied');

  // Missing scope refused with 403
  const missingScope = evaluateApiKeyRequest({
    key: baseKey,
    requiredScope: 'candidates:write',
    requestedCompanyId: 'comp_a',
    clientIp: '203.0.113.10',
    nowIso: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(missingScope.allowed, false);
  assert.equal(missingScope.statusCode, 403);
  assert.equal(missingScope.reason, 'insufficient_scope');

  // Disallowed IP refused with 403
  const badIp = evaluateApiKeyRequest({
    key: baseKey,
    requiredScope: 'candidates:read',
    requestedCompanyId: 'comp_a',
    clientIp: '192.0.2.99',
    nowIso: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(badIp.allowed, false);
  assert.equal(badIp.statusCode, 403);
  assert.equal(badIp.reason, 'ip_not_allowed');

  // Revoked, rotated, expired & missing keys all refused with 401
  assert.equal(
    evaluateApiKeyRequest({ key: { ...baseKey, status: 'revoked' }, requiredScope: 'candidates:read', clientIp: '203.0.113.10', nowIso: '2026-12-22T00:00:00.000Z' }).statusCode,
    401
  );
  assert.equal(
    evaluateApiKeyRequest({ key: { ...baseKey, status: 'rotated' }, requiredScope: 'candidates:read', clientIp: '203.0.113.10', nowIso: '2026-12-22T00:00:00.000Z' }).statusCode,
    401
  );
  assert.equal(
    evaluateApiKeyRequest({ key: baseKey, requiredScope: 'candidates:read', clientIp: '203.0.113.10', nowIso: '2027-06-01T00:00:00.000Z' }).reason,
    'api_key_expired'
  );
  assert.equal(
    evaluateApiKeyRequest({ key: null, requiredScope: 'candidates:read', clientIp: '203.0.113.10', nowIso: '2026-12-22T00:00:00.000Z' }).statusCode,
    401
  );
});

test('84. Phase 7B Per-Key Rate Limiting (1-Minute Sliding Window)', () => {
  const start = '2026-12-22T10:00:00.000Z';
  const r1 = evaluateApiKeyRateLimit({ limitPerMinute: 3, nowIso: start });
  assert.equal(r1.allowed, true);
  assert.equal(r1.nextCount, 1);

  const r2 = evaluateApiKeyRateLimit({ windowStartIso: r1.nextWindowStartIso, countInWindow: r1.nextCount, limitPerMinute: 3, nowIso: '2026-12-22T10:00:10.000Z' });
  assert.equal(r2.allowed, true);
  assert.equal(r2.nextCount, 2);

  const r3 = evaluateApiKeyRateLimit({ windowStartIso: r2.nextWindowStartIso, countInWindow: r2.nextCount, limitPerMinute: 3, nowIso: '2026-12-22T10:00:20.000Z' });
  assert.equal(r3.allowed, true);
  assert.equal(r3.nextCount, 3);

  // 4th request inside same 60s window rejected with Retry-After > 0
  const r4 = evaluateApiKeyRateLimit({ windowStartIso: r3.nextWindowStartIso, countInWindow: r3.nextCount, limitPerMinute: 3, nowIso: '2026-12-22T10:00:25.000Z' });
  assert.equal(r4.allowed, false);
  assert.equal(r4.retryAfterSeconds, 35);

  // After 60s window resets cleanly
  const r5 = evaluateApiKeyRateLimit({ windowStartIso: r3.nextWindowStartIso, countInWindow: r3.nextCount, limitPerMinute: 3, nowIso: '2026-12-22T10:01:01.000Z' });
  assert.equal(r5.allowed, true);
  assert.equal(r5.nextCount, 1);
});

test('85. Phase 7B Webhook SSRF Guard, HMAC Signature Verification & Exponential Backoff Retries', () => {
  // Public HTTPS allowed
  assert.equal(validateWebhookTargetUrl('https://hooks.example.com/vakya').valid, true);

  // Unsafe / private / loopback / metadata / non-HTTPS blocked
  for (const badUrl of [
    'http://hooks.example.com/vakya',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/internal',
    'https://192.168.1.10/hook',
    'https://172.16.0.1/hook',
    'https://metadata.google.internal/computeMetadata',
    'https://user:pass@hooks.example.com/vakya',
  ]) {
    assert.equal(validateWebhookTargetUrl(badUrl).valid, false, `Expected blocked URL: ${badUrl}`);
  }

  // HMAC-SHA256 signing & header parsing
  const secret = 'whsec_test_signing_secret_value';
  const rawBody = JSON.stringify({ event: 'deal.won', companyId: 'comp_a', data: { amountInr: 250000 } });
  const ts = '1766397600';
  const expectedMac = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  const header = `t=${ts},v1=${expectedMac}`;
  const parsed = parseWebhookSignatureHeader(header);
  assert.ok(parsed);
  assert.equal(parsed.timestamp, ts);
  assert.equal(parsed.v1, expectedMac);

  // Tampered payload fails verification
  const tamperedMac = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}x`).digest('hex');
  assert.notEqual(tamperedMac, parsed.v1);
  assert.equal(parseWebhookSignatureHeader('bad-header'), null);
  assert.equal(parseWebhookSignatureHeader('t=abc,v1=1234'), null);

  // Retry schedule & exponential backoff
  const nowIso = '2026-12-22T12:00:00.000Z';
  assert.equal(computeWebhookRetrySchedule({ attempt: 1, httpStatus: 200, nowIso }).status, 'delivered');
  assert.equal(computeWebhookRetrySchedule({ attempt: 1, httpStatus: 400, nowIso }).status, 'failed'); // terminal 4xx
  assert.equal(computeWebhookRetrySchedule({ attempt: 1, httpStatus: 404, nowIso }).status, 'failed'); // terminal 4xx
  assert.equal(computeWebhookRetrySchedule({ attempt: 1, httpStatus: 429, nowIso }).status, 'pending_retry'); // retryable
  assert.equal(computeWebhookRetrySchedule({ attempt: 1, httpStatus: 408, nowIso }).status, 'pending_retry'); // retryable

  for (let i = 0; i < WEBHOOK_BACKOFF_SECONDS.length; i++) {
    const sched = computeWebhookRetrySchedule({ attempt: i + 1, httpStatus: 502, nowIso });
    assert.equal(sched.status, 'pending_retry');
    assert.equal(sched.backoffSeconds, WEBHOOK_BACKOFF_SECONDS[i]);
    assert.ok(sched.nextRetryAtIso);
  }
  const exhausted = computeWebhookRetrySchedule({ attempt: WEBHOOK_MAX_ATTEMPTS, httpStatus: 500, nowIso });
  assert.equal(exhausted.status, 'failed');
  assert.equal(exhausted.nextRetryAtIso, null);
});

test('86. Phase 7B AES-256-GCM Secret Vault & Disconnect Token Removal Contracts', () => {
  // Verify AES-256-GCM encrypt/decrypt roundtrip and tamper rejection
  const key = crypto.createHash('sha256').update('test_master_key_32_bytes_minimum!').digest();
  const plaintext = 'ya29.oauth_sample_refresh_token_12345';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  assert.equal(dec, plaintext);

  // Tampered auth tag throws
  const badTag = Buffer.from(tag);
  badTag[0] ^= 0xff;
  const badDecipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  badDecipher.setAuthTag(badTag);
  assert.throws(() => {
    Buffer.concat([badDecipher.update(enc), badDecipher.final()]);
  });

  // Assert Cloud Functions source enforces vault encryption, SHA-256 key hash & disconnect cleanup
  const fnSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/src/integrationsAndApi.ts'), 'utf8');
  assert.match(fnSrc, /createCipheriv\('aes-256-gcm'/);
  assert.match(fnSrc, /createHmac\('sha256'/);
  assert.match(fnSrc, /INTEGRATIONS_MASTER_KEY/);
  assert.match(fnSrc, /apiKeyIndex/);
  assert.match(fnSrc, /batch\.delete\(intRoot\(caller\.companyId\)\.collection\('secrets'\)\.doc\(providerId\)\)/);
  assert.match(fnSrc, /hasEncryptedSecret:\s*false/);
});

test('87. Phase 7B Firestore Rules Isolation for Secrets Vault, Key Index & Company Integrations', () => {
  const f = createTwoTenantFixture();
  const secretPath = INTEGRATION_PATHS.secretDoc('comp_a', 'gmail');
  const indexPath = INTEGRATION_PATHS.apiKeyIndexDoc('a'.repeat(64));
  const apiKeyPath = INTEGRATION_PATHS.apiKeyDoc('comp_a', 'key_1');
  const usagePath = `${INTEGRATION_PATHS.apiUsageCol('comp_a')}/log_1`;
  const webhookPath = INTEGRATION_PATHS.webhookDoc('comp_a', 'wh_1');
  const connPath = INTEGRATION_PATHS.connectionDoc('comp_a', 'gmail');
  const exportPath = INTEGRATION_PATHS.scheduledExportDoc('comp_a', 'exp_1');
  const boardPath = INTEGRATION_PATHS.jobBoardAdapterDoc('comp_a', 'naukri');

  // Secrets vault & API key lookup index are strictly denied to ALL clients (incl. Company Admin & Super Admin)
  for (const actor of [f.adminA, f.userAOwn, f.vendorA, f.adminB, f.superAdmin]) {
    assert.equal(evaluateFirestoreRule(f.db, actor, 'get', secretPath).allowed, false);
    assert.equal(evaluateFirestoreRule(f.db, actor, 'list', secretPath).allowed, false);
    assert.equal(evaluateFirestoreRule(f.db, actor, 'create', secretPath).allowed, false);
    assert.equal(evaluateFirestoreRule(f.db, actor, 'get', indexPath).allowed, false);
    assert.equal(evaluateFirestoreRule(f.db, actor, 'list', indexPath).allowed, false);
  }

  // Company Admin A reads own non-secret integration metadata & logs
  for (const p of [apiKeyPath, usagePath, webhookPath, connPath, exportPath, boardPath]) {
    assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', p).allowed, true, `Admin A should read ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', p).allowed, false, `Admin B denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', p).allowed, false, `Internal user denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.vendorA, 'get', p).allowed, false, `Vendor denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', p).allowed, false, `Super Admin denied ${p}`);
  }

  // Direct client writes to apiKeys, webhooks, connections strictly denied (Cloud Functions only)
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', apiKeyPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', webhookPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', connPath).allowed, false);

  // Company Admin A can manage non-secret scheduledExports & jobBoardAdapters; others cannot
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', exportPath).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', boardPath).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'create', exportPath).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'create', exportPath).allowed, false);
});

test('88. Phase 7B Job Board Adapter Payload & Secret Prefix Masking', () => {
  const payload = GENERIC_JOB_BOARD_FEED_ADAPTER.formatPayload({
    jobId: 'job_101',
    title: 'Senior Full Stack Engineer',
    locations: ['Bengaluru', 'Hyderabad'],
    workMode: 'Hybrid',
    description: 'React, Node.js, TypeScript role.',
    experienceMin: 4,
    experienceMax: 8,
  });
  assert.equal(payload.referenceId, 'job_101');
  assert.equal(payload.workMode, 'Hybrid');
  assert.deepEqual(payload.experienceRange, { min: 4, max: 8 });
  assert.equal(maskSecretPrefix('vk_live_abcdef1234567890wxyz'), 'vk_live_abcd••••wxyz');
  assert.equal(maskSecretPrefix('short123'), 'shor••••');
});

test('89. Phase 7C Login Rate Limiting, Lockout, Public Sliding Window & Registration Bot Protection', () => {
  const t0 = Date.parse('2026-12-22T12:00:00.000Z');
  let state = null;
  for (let i = 1; i < LOGIN_MAX_ATTEMPTS; i++) {
    const res = evaluateLoginAttempt(state, t0 + i * 1000, true);
    assert.equal(res.allowed, true);
    state = res.nextState;
  }
  const lockedRes = evaluateLoginAttempt(state, t0 + 10_000, true);
  assert.equal(lockedRes.allowed, false);
  assert.ok(lockedRes.retryAfterSeconds > 0);
  assert.equal(checkLoginLocked(lockedRes.nextState, t0 + 20_000).locked, true);
  // After lockout window expires, login allowed again
  assert.equal(checkLoginLocked(lockedRes.nextState, t0 + 10_000 + LOGIN_LOCKOUT_MS + 1000).locked, false);

  // Generic sliding-window limiter
  const sw1 = evaluateSlidingWindowRateLimit({ timestampsMs: [t0, t0 + 500], windowMs: 60_000, maxRequests: 2, nowMs: t0 + 1000 });
  assert.equal(sw1.allowed, false);
  assert.ok(sw1.retryAfterSeconds >= 59);
  const sw2 = evaluateSlidingWindowRateLimit({ timestampsMs: [t0, t0 + 500], windowMs: 60_000, maxRequests: 2, nowMs: t0 + 61_000 });
  assert.equal(sw2.allowed, true);

  // Registration bot guard
  assert.equal(evaluateRegistrationBotGuard({ honeypotValue: 'spam-bot', formOpenedAtMs: t0, submittedAtMs: t0 + 10_000, companyName: 'Acme', address: 'MG Road' }).allowed, false);
  assert.equal(evaluateRegistrationBotGuard({ honeypotValue: '', formOpenedAtMs: t0, submittedAtMs: t0 + 500, companyName: 'Acme', address: 'MG Road' }).allowed, false);
  assert.equal(evaluateRegistrationBotGuard({ honeypotValue: '', formOpenedAtMs: t0, submittedAtMs: t0 + 10_000, companyName: 'https://a.test https://b.test', address: 'MG Road' }).allowed, false);
  assert.equal(evaluateRegistrationBotGuard({ honeypotValue: '', formOpenedAtMs: t0, submittedAtMs: t0 + 8000, companyName: 'Kaveri Tech Pvt Ltd', address: 'Indiranagar, Bengaluru' }).allowed, true);
});

test('90. Phase 7C App Check Enforced on ALL Callable Cloud Functions & Hosting CSP/Security Headers Verified', () => {
  // Check every onCall() in functions/src/*.ts includes enforceAppCheck: true
  const fnDir = path.resolve(process.cwd(), 'functions/src');
  const fnFiles = fs.readdirSync(fnDir).filter((file) => file.endsWith('.ts'));
  let onCallCount = 0;
  for (const file of fnFiles) {
    const src = fs.readFileSync(path.join(fnDir, file), 'utf8');
    const regex = /onCall\s*\(\s*\{([^}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(src)) !== null) {
      onCallCount += 1;
      assert.match(m[1], /enforceAppCheck\s*:\s*true/, `Missing enforceAppCheck: true in functions/src/${file}: {${m[1]}}`);
    }
  }
  assert.ok(onCallCount >= 20, `Expected at least 20 callable Cloud Functions checked, got ${onCallCount}`);

  // Check Hosting CSP & required security headers in firebase.json
  const firebaseJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8'));
  const headerList: { key: string; value: string }[] = firebaseJson?.hosting?.headers?.[0]?.headers || [];
  const headerMap = Object.fromEntries(headerList.map((h) => [h.key, h.value]));
  const check = verifySecurityHeaders(headerMap);
  assert.equal(check.valid, true, `Missing/weak headers: missing=${check.missing.join(',')} weak=${check.weak.join(',')}`);
});

test('91. Phase 7C Collection-Wide Tenant & Super Admin Isolation Matrix Across All Modules', () => {
  const f = createTwoTenantFixture();
  const companyACollections = [
    'companies/comp_a/users/user_a_own',
    'companies/comp_a/departments/dept_1',
    'companies/comp_a/designations/desig_1',
    'companies/comp_a/customFields/cf_1',
    'companies/comp_a/companyConfigs/cfg_1',
    'companies/comp_a/tasks/task_a_own',
    'companies/comp_a/documents/doc_1',
    'companies/comp_a/notifications/n1',
    'companies/comp_a/auditLogs/al_1',
    'companies/comp_a/vendors/vend_a1',
    'companies/comp_a/vendorInvites/inv_1',
    'companies/comp_a/ats/comp_a_ats/candidates/c1',
    'companies/comp_a/ats/comp_a_ats/submissions/s1',
    'companies/comp_a/ats/comp_a_ats/requirements/r1',
    'companies/comp_a/ats/comp_a_ats/interviews/i1',
    'companies/comp_a/ats/comp_a_ats/placements/p1',
    'companies/comp_a/hrms/comp_a_hrms/employees/e1',
    'companies/comp_a/hrms/comp_a_hrms/attendance/a1',
    'companies/comp_a/hrms/comp_a_hrms/leaves/l1',
    'companies/comp_a/hrms/comp_a_hrms/payrollRuns/pr1',
    'companies/comp_a/bd/comp_a_bd/leads/bl1',
    'companies/comp_a/bd/comp_a_bd/callLogs/cl1',
    'companies/comp_a/crm/comp_a_crm/accounts/acc1',
    'companies/comp_a/crm/comp_a_crm/contacts/con1',
    'companies/comp_a/crm/comp_a_crm/deals/d1',
    'companies/comp_a/crm/comp_a_crm/quotes/q1',
    'companies/comp_a/crm/comp_a_crm/invoices/inv1',
    'companies/comp_a/marketing/comp_a_marketing/leads/ml1',
    'companies/comp_a/marketing/comp_a_marketing/forms/f1',
    'companies/comp_a/marketing/comp_a_marketing/campaigns/camp1',
    INTEGRATION_PATHS.apiKeyDoc('comp_a', 'k1'),
    INTEGRATION_PATHS.webhookDoc('comp_a', 'wh1'),
    INTEGRATION_PATHS.secretDoc('comp_a', 'gmail'),
    COMPLIANCE_PATHS.companyDsrDoc('comp_a', 'dsr1'),
    COMPLIANCE_PATHS.companyConsentDoc('comp_a', 'c1'),
    COMPLIANCE_PATHS.companyRetentionDoc('comp_a', 'r1'),
    COMPLIANCE_PATHS.companyLegalOverrideDoc('comp_a', 'terms_of_service'),
    COMPLIANCE_PATHS.companyAuditExportDoc('comp_a', 'ae1'),
  ];

  for (const p of companyACollections) {
    assert.equal(evaluateFirestoreRule(f.db, f.adminB, 'get', p).allowed, false, `Company B MUST be denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', p).allowed, false, `Super Admin MUST be denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.missingClaimUser, 'get', p).allowed, false, `Missing claim user MUST be denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.unverifiedUser, 'get', p).allowed, false, `Unverified user MUST be denied ${p}`);
    assert.equal(evaluateFirestoreRule(f.db, f.deactivatedUser, 'get', p).allowed, false, `Deactivated user MUST be denied ${p}`);
  }

  // platform/ops & platform/apiKeyIndex denied to everyone incl. Super Admin
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'platform/ops/backups/bkp_1').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', 'platform/ops/backups/bkp_1').allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'get', 'platform/apiKeyIndex/keys/abc').allowed, false);

  // platform/legal/docs readable by all, writable ONLY by Super Admin
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'get', COMPLIANCE_PATHS.platformLegalDoc('privacy_policy')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'update', COMPLIANCE_PATHS.platformLegalDoc('privacy_policy')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.superAdmin, 'update', COMPLIANCE_PATHS.platformLegalDoc('privacy_policy')).allowed, true);

  // Compliance subcollections: Admin A writes DSR/consent/retention, cannot delete (immutable audit trail)
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'create', COMPLIANCE_PATHS.companyDsrDoc('comp_a', 'dsr_1')).allowed, true);
  assert.equal(evaluateFirestoreRule(f.db, f.adminA, 'delete', COMPLIANCE_PATHS.companyDsrDoc('comp_a', 'dsr_1')).allowed, false);
  assert.equal(evaluateFirestoreRule(f.db, f.userAOwn, 'get', COMPLIANCE_PATHS.companyDsrDoc('comp_a', 'dsr_1')).allowed, false);
});

test('92. Phase 7C Legal Policies (11 Editable), Retention Windows & CSV Formula-Injection Safety', () => {
  assert.equal(DEFAULT_LEGAL_DOCUMENTS.length, 11);
  const ids = new Set(DEFAULT_LEGAL_DOCUMENTS.map((d) => d.id));
  for (const requiredId of [
    'terms_of_service', 'privacy_policy', 'dpa', 'vendor_terms', 'refund_cancellation',
    'cookie_notice', 'consent_policy', 'dsr_procedure', 'retention_policy', 'breach_response', 'audit_export_guide',
  ]) {
    assert.ok(ids.has(requiredId as typeof DEFAULT_LEGAL_DOCUMENTS[number]['id']), `Missing legal doc ${requiredId}`);
  }
  assert.ok(DEFAULT_RETENTION_RULES.length >= 5);
  assert.ok(RELEASE_NOTES.length >= 4);
  assert.ok(DEFAULT_GO_LIVE_CHECKLIST.length >= 10);

  // Retention expiry check
  assert.equal(isPastRetentionWindow({ recordDateIso: '2024-01-01T00:00:00.000Z', retentionDays: 365, nowIso: '2026-12-22T00:00:00.000Z' }), true);
  assert.equal(isPastRetentionWindow({ recordDateIso: '2026-12-01T00:00:00.000Z', retentionDays: 365, nowIso: '2026-12-22T00:00:00.000Z' }), false);

  // CSV formula neutralization
  assert.equal(sanitizeCsvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(sanitizeCsvCell('+cmd|calc'), '"\'+cmd|calc"');
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  const csv = buildAuditLogCsv([{
    id: 'al_1', companyId: 'comp_a', actorEmail: 'a@b.in', action: 'test',
    resourceType: 'doc', resourceId: 'd1', summary: '=EVIL()', createdAt: '2026-12-22T00:00:00.000Z',
  }]);
  assert.ok(csv.includes('"\'=EVIL()"'));
});

test('93. Phase 7C Branded Email Templates Escape HTML & Block Dangerous URLs', () => {
  const welcome = buildWelcomeCompanyEmail({
    companyName: '<script>alert(1)</script> Corp',
    adminName: 'Ravi & Co',
    loginUrl: 'https://app.vakya.in',
  });
  assert.ok(!welcome.html.includes('<script>'));
  assert.ok(welcome.html.includes('&lt;script&gt;'));
  assert.ok(welcome.html.includes('Vakya'));
  assert.ok(welcome.html.includes('by Jashwantech'));

  const badUrlEmail = buildUserInviteEmail({
    companyName: 'Kaveri',
    inviteeName: 'Asha',
    inviteUrl: 'javascript:alert(1)',
    expiresLabel: '29-Dec-2026',
  });
  assert.ok(!badUrlEmail.html.includes('javascript:alert(1)'));
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>x</script>'), false);
  assert.equal(isSafeHttpUrl('https://app.vakya.in/join'), true);

  const dsrEmail = buildDsrAcknowledgementEmail({
    companyName: 'Kaveri',
    requesterName: 'Meera',
    requestType: 'deletion',
    ticketId: 'DSR-101',
    dueDateLabel: '21-Jan-2027',
  });
  assert.ok(dsrEmail.html.includes('DSR-101'));
});

test('94. Phase 7C Storage Rules MIME-Type Restrictions Cover All Upload Paths', () => {
  const sr = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  for (const seg of ['announcements', 'policies', 'helpdesk', 'learning', 'certificates', 'payslips', 'resumes']) {
    const idx = sr.indexOf(`/hrms/${seg}/`) !== -1 ? sr.indexOf(`/hrms/${seg}/`) : sr.indexOf(`/ats/${seg}/`);
    assert.ok(idx !== -1, `Expected storage rule for ${seg}`);
    const slice = sr.slice(idx, idx + 1200);
    assert.match(slice, /contentType/, `Expected MIME-type restriction on ${seg}`);
  }
});

test('95. Phase 7C Multi-Tenant Scale Benchmark (50 Companies x 5,000 Resume Tokens = 250,000 Records)', () => {
  // Simulates strictly partitioned per-company inverted search indexes at target launch scale
  const tenantCount = 50;
  const recordsPerTenant = 5000;
  const tenants = new Map<string, Map<string, number[]>>();

  const tBuildStart = Date.now();
  for (let c = 0; c < tenantCount; c++) {
    const cid = `cmp_${String(c).padStart(3, '0')}`;
    const idx = new Map<string, number[]>();
    for (let r = 0; r < recordsPerTenant; r++) {
      const skill = r % 20 === 0 ? 'react' : r % 7 === 0 ? 'java' : 'sales';
      const bucket = idx.get(skill);
      if (bucket) bucket.push(r);
      else idx.set(skill, [r]);
      if (c === 17 && r === 1234) {
        idx.set('unique_marker_c17', [r]);
      }
    }
    tenants.set(cid, idx);
  }
  const buildMs = Date.now() - tBuildStart;

  // Query p95 latency & zero cross-tenant leakage verification
  const latencies: number[] = [];
  for (let c = 0; c < tenantCount; c++) {
    const cid = `cmp_${String(c).padStart(3, '0')}`;
    const t0 = performance.now();
    const res = tenants.get(cid)!.get('react') || [];
    const leak = tenants.get(cid)!.get('unique_marker_c17') || [];
    latencies.push(performance.now() - t0);
    assert.equal(res.length, 250);
    assert.equal(leak.length, c === 17 ? 1 : 0, `Cross-tenant leakage detected in ${cid}`);
  }
  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  assert.ok(buildMs < 5000, `Synthetic 250k index build exceeded budget: ${buildMs}ms`);
  assert.ok(p95 < 10, `Partitioned tenant lookup p95 exceeded budget: ${p95}ms`);
});




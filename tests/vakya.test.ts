import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { BRAND, ALLOWED_TOP_LEVEL_COLLECTIONS } from '../src/config/brand';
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



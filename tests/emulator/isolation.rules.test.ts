/**
 * Firebase Emulator Suite Integration Test (@firebase/rules-unit-testing)
 * Run on any environment with Java + Firebase CLI via:
 *   firebase emulators:exec --only firestore "npx tsx --test tests/emulator/isolation.rules.test.ts"
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dynamic import guard so TypeScript checking in the frontend never fails if @firebase/rules-unit-testing isn't installed in preview
async function loadRulesUnitTesting() {
  const modName = '@firebase/rules-unit-testing';
  return await import(modName);
}

test('Vakya Multi-Tenant Firestore Rules Emulator Suite', async (t) => {
  let testing: any;
  try {
    testing = await loadRulesUnitTesting();
  } catch {
    t.skip('Install @firebase/rules-unit-testing and run under `firebase emulators:exec` with Java installed.');
    return;
  }

  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const testEnv = await testing.initializeTestEnvironment({
    projectId: 'vakya-isolation-test',
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });

  // Seed Super Admin + Company A + Company B via admin bypass
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    const now = new Date();

    await db.doc('companies/comp_a').set({
      companyId: 'comp_a', name: 'Apex Staffing Pvt Ltd', status: 'active',
      enabledModules: ['ats'], counts: { users: 3 }, createdAt: now, updatedAt: now,
    });
    await db.doc('companies/comp_b').set({
      companyId: 'comp_b', name: 'Bharat Logistics Ltd', status: 'active',
      enabledModules: ['hrms'], counts: { users: 3 }, createdAt: now, updatedAt: now,
    });

    await db.doc('companies/comp_a/users/admin_a').set({ uid: 'admin_a', companyId: 'comp_a', role: 'company_admin', status: 'active' });
    await db.doc('companies/comp_a/users/user_a_own').set({ uid: 'user_a_own', companyId: 'comp_a', role: 'internal_user', status: 'active', teamId: 'team_1' });
    await db.doc('companies/comp_a/users/user_a_team').set({ uid: 'user_a_team', companyId: 'comp_a', role: 'internal_user', status: 'active', teamId: 'team_1' });
    await db.doc('companies/comp_a/users/vendor_a1').set({ uid: 'vendor_a1', companyId: 'comp_a', role: 'vendor_admin', vendorId: 'vend_a1', status: 'active' });
    await db.doc('companies/comp_b/users/admin_b').set({ uid: 'admin_b', companyId: 'comp_b', role: 'company_admin', status: 'active' });

    await db.doc('companies/comp_a/tasks/task_a_1').set({ companyId: 'comp_a', title: 'Own task', ownerId: 'user_a_own', teamId: 'team_1', status: 'todo', priority: 'high' });
    await db.doc('companies/comp_a/tasks/task_a_2').set({ companyId: 'comp_a', title: 'Other team task', ownerId: 'admin_a', teamId: 'team_2', status: 'todo', priority: 'low' });
    await db.doc('companies/comp_a/tasks/task_a_vendor').set({ companyId: 'comp_a', title: 'Shared with vendor', ownerId: 'admin_a', sharedWithVendorId: 'vend_a1', status: 'todo', priority: 'medium' });
    await db.doc('companies/comp_b/tasks/task_b_1').set({ companyId: 'comp_b', title: 'Company B secret', ownerId: 'admin_b', status: 'todo', priority: 'high' });
    await db.doc('companies/comp_a/hrms/rec_disabled').set({ companyId: 'comp_a', ownerId: 'admin_a', title: 'Disabled module record' });
  });

  const superAdminDb = testEnv.authenticatedContext('sa_1', { role: 'super_admin', status: 'active', email_verified: true }).firestore();
  const adminADb = testEnv.authenticatedContext('admin_a', { role: 'company_admin', companyId: 'comp_a', status: 'active', visibilityScope: 'all_company', email_verified: true }).firestore();
  const userAOwnDb = testEnv.authenticatedContext('user_a_own', { role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_1', visibilityScope: 'own', email_verified: true }).firestore();
  const userATeamDb = testEnv.authenticatedContext('user_a_team', { role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_1', visibilityScope: 'team', email_verified: true }).firestore();
  const vendorADb = testEnv.authenticatedContext('vendor_a1', { role: 'vendor_admin', companyId: 'comp_a', vendorId: 'vend_a1', status: 'active', email_verified: true }).firestore();
  const noClaimDb = testEnv.authenticatedContext('orphan_1', { email_verified: true }).firestore();

  // 1. Cross-tenant isolation
  await testing.assertFails(adminADb.doc('companies/comp_b').get());
  await testing.assertFails(adminADb.doc('companies/comp_b/tasks/task_b_1').get());
  await testing.assertSucceeds(adminADb.doc('companies/comp_a').get());

  // 2. Missing claims denied
  await testing.assertFails(noClaimDb.doc('companies/comp_a').get());
  await testing.assertFails(noClaimDb.doc('companies/comp_a/tasks/task_a_1').get());

  // 3. Super Admin reads ONLY root metadata, NEVER subcollections
  await testing.assertSucceeds(superAdminDb.doc('companies/comp_a').get());
  await testing.assertFails(superAdminDb.doc('companies/comp_a/tasks/task_a_1').get());
  await testing.assertFails(superAdminDb.doc('companies/comp_a/users/admin_a').get());

  // 4. Visibility scopes (Own vs Team)
  await testing.assertSucceeds(userAOwnDb.doc('companies/comp_a/tasks/task_a_1').get());
  await testing.assertFails(userAOwnDb.doc('companies/comp_a/tasks/task_a_2').get());
  await testing.assertSucceeds(userATeamDb.doc('companies/comp_a/tasks/task_a_1').get());
  await testing.assertFails(userATeamDb.doc('companies/comp_a/tasks/task_a_2').get());

  // 5. Disabled module inaccessible even to Company Admin
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/rec_disabled').get());

  // 6. Vendor sees ONLY records shared with them
  await testing.assertSucceeds(vendorADb.doc('companies/comp_a/tasks/task_a_vendor').get());
  await testing.assertFails(vendorADb.doc('companies/comp_a/tasks/task_a_1').get());

  // 7. No self-escalation on user doc
  await testing.assertFails(userAOwnDb.doc('companies/comp_a/users/user_a_own').update({ role: 'company_admin' }));

  // 8. Phase 2A ATS: Seed ATS records and assert cross-tenant, scope, salary, PAN/Aadhaar, and blind dedupe rules
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    const nowIso = new Date().toISOString();
    await db.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1').set({
      companyId: 'comp_a', name: 'Vikram Nair', source: 'resume_upload',
      uploadedBy: 'user_a_own', ownerId: 'user_a_own', teamId: 'team_1',
      isIncomplete: false, doNotContact: false, resumeStatus: 'indexed',
      createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1/salary/current').set({
      companyId: 'comp_a', candidateId: 'cand_1', ownerId: 'user_a_own',
      currentSalaryAnnualInr: 1400000, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1/documents/doc_pan').set({
      companyId: 'comp_a', candidateId: 'cand_1', ownerId: 'user_a_own',
      documentType: 'PAN Card', isSensitive: true, fileName: 'pan.pdf',
      mimeType: 'application/pdf', sizeBytes: 10240, version: 1,
      storagePath: 'companies/comp_a/ats/documents/cand_1/doc_pan/v1/pan.pdf',
      uploadedBy: 'user_a_own', createdAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/dedupeIndex/file_abc').set({
      companyId: 'comp_a', keyHash: 'file_abc', kind: 'file_sha256', createdAt: nowIso,
    });
  });

  const recOwnNoSensDb = testEnv.authenticatedContext('user_a_own', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_1',
    visibilityScope: 'own', email_verified: true,
    permissions: ['ats.candidates.view', 'ats.candidates.upload', 'ats.candidates.search'],
  }).firestore();
  const recOtherOwnDb = testEnv.authenticatedContext('user_a_team', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_2',
    visibilityScope: 'own', email_verified: true,
    permissions: ['ats.candidates.view', 'ats.candidates.upload', 'ats.candidates.search'],
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active',
    visibilityScope: 'all_company', email_verified: true,
  }).firestore();

  // Recruiter 1 reads own candidate, denied salary & PAN Card without sensitive permissions
  await testing.assertSucceeds(recOwnNoSensDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1').get());
  await testing.assertFails(recOwnNoSensDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1/salary/current').get());
  await testing.assertFails(recOwnNoSensDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1/documents/doc_pan').get());

  // Recruiter 2 (Own scope) denied Recruiter 1's candidate, allowed blind single-doc dedupe check, denied dedupe list
  await testing.assertFails(recOtherOwnDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1').get());
  await testing.assertSucceeds(recOtherOwnDb.doc('companies/comp_a/ats/comp_a_ats/dedupeIndex/file_abc').get());
  await testing.assertFails(recOtherOwnDb.collection('companies/comp_a/ats/comp_a_ats/dedupeIndex').get());

  // Company B Admin & Super Admin denied Company A ATS candidate
  await testing.assertFails(adminBDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1').get());
  await testing.assertFails(superAdminDb.doc('companies/comp_a/ats/comp_a_ats/candidates/cand_1').get());

  // 9. Phase 2B ATS: Submissions scope, Closed requirement block, split placement fees & cross-tenant isolation
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    const nowIso = new Date().toISOString();
    await db.doc('companies/comp_a/ats/comp_a_ats/requirements/req_closed').set({
      companyId: 'comp_a', jobId: 'JOB-0099', title: 'Closed Role', status: 'Closed',
      ownerId: 'admin_a', visibility: 'all_recruiters', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1').set({
      companyId: 'comp_a', requirementId: 'req_open', requirementJobId: 'JOB-0001',
      requirementTitle: 'React Dev', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme',
      candidateId: 'cand_1', candidateName: 'Vikram Nair', stage: 'Submitted',
      lastStageUpdatedAt: nowIso, submittedAt: nowIso, ownerId: 'user_a_own',
      createdBy: 'user_a_own', createdByName: 'Recruiter 1', teamId: 'team_1',
      createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/placements/plc_1').set({
      companyId: 'comp_a', submissionId: 'sub_1', requirementId: 'req_open',
      requirementJobId: 'JOB-0001', requirementTitle: 'React Dev',
      clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme',
      candidateId: 'cand_1', candidateName: 'Vikram Nair', guaranteeDays: 90,
      status: 'Joined', ownerId: 'user_a_own', createdBy: 'user_a_own',
      createdByName: 'Recruiter 1', teamId: 'team_1', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/placements/plc_1/fees/current').set({
      companyId: 'comp_a', placementId: 'plc_1', ownerId: 'user_a_own',
      feeType: 'percentage', feeValue: 8.33, expectedFeeAmountInr: 149940, updatedAt: nowIso,
    });
  });

  const rec1SubDb = testEnv.authenticatedContext('user_a_own', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_1',
    visibilityScope: 'own', email_verified: true,
    permissions: ['ats.submissions.view', 'ats.submissions.create', 'ats.placements.manage'],
  }).firestore();
  const rec2SubDb = testEnv.authenticatedContext('user_a_team', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', teamId: 'team_2',
    visibilityScope: 'own', email_verified: true,
    permissions: ['ats.submissions.view', 'ats.submissions.create'],
  }).firestore();

  // Recruiter 1 sees own submission, denied placement fees without ats.placements.view_fees
  await testing.assertSucceeds(rec1SubDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1').get());
  await testing.assertFails(rec1SubDb.doc('companies/comp_a/ats/comp_a_ats/placements/plc_1/fees/current').get());

  // Recruiter 2 (Own scope) denied Recruiter 1's submission
  await testing.assertFails(rec2SubDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1').get());

  // Closed requirement blocks new submission creation in Firestore rules
  await testing.assertFails(
    rec1SubDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_blocked').set({
      companyId: 'comp_a', requirementId: 'req_closed', requirementJobId: 'JOB-0099',
      requirementTitle: 'Closed Role', clientId: 'cl_1', clientCode: 'CL-0001', clientName: 'Acme',
      candidateId: 'cand_1', candidateName: 'Vikram Nair', stage: 'Submitted',
      lastStageUpdatedAt: new Date().toISOString(), submittedAt: new Date().toISOString(),
      ownerId: 'user_a_own', createdBy: 'user_a_own', createdByName: 'Recruiter 1',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })
  );

  // Company B Admin denied Company A submissions & placement fees
  await testing.assertFails(adminBDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/ats/comp_a_ats/placements/plc_1/fees/current').get());

  // 10. Phase 2C ATS: Vendor isolation, instant suspension lockout & AI screening report security
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    const nowIso = new Date().toISOString();
    await db.doc('companies/comp_a/vendors/vend_1').set({
      companyId: 'comp_a', name: 'Apex Vendor', status: 'active', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/users/vend1_admin').set({
      companyId: 'comp_a', role: 'vendor_admin', vendorId: 'vend_1', status: 'active',
    });
    await db.doc('companies/comp_a/users/vend1_rec').set({
      companyId: 'comp_a', role: 'vendor_user', vendorId: 'vend_1', status: 'active',
    });
    await db.doc('companies/comp_a/users/vend2_admin').set({
      companyId: 'comp_a', role: 'vendor_admin', vendorId: 'vend_2', status: 'active',
    });
    await db.doc('companies/comp_a/vendors/vend_2').set({
      companyId: 'comp_a', name: 'Other Vendor', status: 'approved', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/vendorRequirements/req_shared').set({
      companyId: 'comp_a', status: 'Open', vendorShareMode: 'all_approved', sharedVendorIds: [], updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/vendorRequirements/req_closed').set({
      companyId: 'comp_a', status: 'Closed', vendorShareMode: 'all_approved', sharedVendorIds: [], updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/vendorSubmissions/vsub_1').set({
      companyId: 'comp_a', vendorId: 'vend_1', submittedByUid: 'vend1_rec',
      requirementId: 'req_shared', stageDisplay: 'Submitted', updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1/screeningReports/latest').set({
      companyId: 'comp_a', ownerId: 'user_a_own', teamId: 'team_1', score: 8, recommendation: 'Submit',
    });
  });

  const vend1AdminDb = testEnv.authenticatedContext('vend1_admin', {
    role: 'vendor_admin', companyId: 'comp_a', vendorId: 'vend_1', status: 'active', email_verified: true,
  }).firestore();
  const vend1RecDb = testEnv.authenticatedContext('vend1_rec', {
    role: 'vendor_user', companyId: 'comp_a', vendorId: 'vend_1', status: 'active', email_verified: true,
  }).firestore();
  const vend2AdminDb = testEnv.authenticatedContext('vend2_admin', {
    role: 'vendor_admin', companyId: 'comp_a', vendorId: 'vend_2', status: 'active', email_verified: true,
  }).firestore();

  // Active vendor reads shared Open requirement & own vendor submission; denied Closed & internal records
  await testing.assertSucceeds(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/vendorRequirements/req_shared').get());
  await testing.assertFails(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/vendorRequirements/req_closed').get());
  await testing.assertSucceeds(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/vendorSubmissions/vsub_1').get());
  await testing.assertSucceeds(vend1RecDb.doc('companies/comp_a/ats/comp_a_ats/vendorSubmissions/vsub_1').get());
  await testing.assertFails(vend2AdminDb.doc('companies/comp_a/ats/comp_a_ats/vendorSubmissions/vsub_1').get());
  await testing.assertFails(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1').get());
  await testing.assertFails(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/submissions/sub_1/screeningReports/latest').get());

  // Instant suspension blocks access immediately
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    await ctx.firestore().doc('companies/comp_a/vendors/vend_1').update({ status: 'suspended' });
  });
  await testing.assertFails(vend1AdminDb.doc('companies/comp_a/ats/comp_a_ats/vendorRequirements/req_shared').get());
  await testing.assertFails(vend1RecDb.doc('companies/comp_a/ats/comp_a_ats/vendorSubmissions/vsub_1').get());

  // 11. Phase 3A HRMS: Cross-company isolation, sensitive PII denial, manager reporting-line scope, exited employee lockout & disabled module guard
  await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    const nowIso = new Date().toISOString();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms'] });
    await db.doc('companies/comp_b').update({ enabledModules: ['ats'] });
    await db.doc('companies/comp_a/users/hrms_hr_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/hrms_mgr_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/hrms_emp_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/hrms_exited_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', hrmsExited: true });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1').set({
      companyId: 'comp_a', employeeCode: 'EMP-0001', fullName: 'Riya Verma', workEmail: 'riya@compa.in',
      departmentId: 'dept_eng', departmentName: 'Engineering', designationName: 'Engineer',
      reportingManagerUid: 'hrms_mgr_a', linkedUid: 'hrms_emp_a',
      employmentType: 'Full-time', dateOfJoining: '2026-10-01', status: 'Probation', workMode: 'Hybrid',
      ownerId: 'hrms_hr_a', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_2').set({
      companyId: 'comp_a', employeeCode: 'EMP-0002', fullName: 'Kabir Sen', workEmail: 'kabir@compa.in',
      departmentId: 'dept_sales', departmentName: 'Sales', designationName: 'AE',
      employmentType: 'Full-time', dateOfJoining: '2025-01-15', status: 'Confirmed', workMode: 'Onsite',
      ownerId: 'hrms_hr_a', createdAt: nowIso, updatedAt: nowIso,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1/sensitive/current').set({
      companyId: 'comp_a', employeeId: 'emp_1', panNumber: 'ABCDE1234F', aadhaarNumber: '123456789012', dateOfBirth: '1995-05-10',
    });
  });

  const hrmsEmpDb = testEnv.authenticatedContext('hrms_emp_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.employees.view'],
  }).firestore();
  const hrmsMgrDb = testEnv.authenticatedContext('hrms_mgr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'team', permissions: ['hrms.employees.view'],
  }).firestore();
  const hrmsHrNoSensDb = testEnv.authenticatedContext('hrms_hr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'all_company', permissions: ['hrms.employees.view', 'hrms.employees.create'],
  }).firestore();
  const hrmsHrSensDb = testEnv.authenticatedContext('hrms_hr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'all_company', permissions: ['hrms.employees.view'], sensitivePermissions: ['hrms.sensitive.view'],
  }).firestore();
  const hrmsExitedDb = testEnv.authenticatedContext('hrms_exited_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.employees.view'],
  }).firestore();

  // Own & manager reporting-line scope
  await testing.assertSucceeds(hrmsEmpDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1').get());
  await testing.assertFails(hrmsEmpDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_2').get());
  await testing.assertSucceeds(hrmsMgrDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1').get());
  await testing.assertFails(hrmsMgrDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_2').get());

  // Sensitive statutory & bank data blocked without hrms.sensitive.view
  await testing.assertFails(hrmsEmpDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1/sensitive/current').get());
  await testing.assertFails(hrmsHrNoSensDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1/sensitive/current').get());
  await testing.assertSucceeds(hrmsHrSensDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1/sensitive/current').get());

  // Exited employee loses access immediately; Company B denied (cross-tenant + module disabled)
  await testing.assertFails(hrmsExitedDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/hrms/comp_a_hrms/employees/emp_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_b/hrms/comp_b_hrms/employees/emp_b1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 12. Phase 3B: HRMS Attendance, Leave, Immutable Ledger & Locked Timesheets
// ---------------------------------------------------------------------------
test('Emulator 12: Phase 3B HRMS enforces Own/Team scope, blocks self-approval (even Admin), immutable leaveLedger, locked timesheets & Company A/B isolation', async () => {
  const testEnv = await setupTestEnv();
  const { adminADb, adminBDb } = await seedTwoCompanies(testEnv);
  const nowIso = '2026-12-21T06:00:00.000Z';

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms'] });
    await db.doc('companies/comp_b').update({ enabledModules: ['ats'] });
    await db.doc('companies/comp_a/users/mgr_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/emp_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/emp_a2').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_1').set({
      companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', status: 'Present',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_2').set({
      companyId: 'comp_a', ownerId: 'emp_a2', linkedUid: 'emp_a2', reportingManagerUid: 'other_mgr', status: 'Present',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/leaveRequests/lv_1').set({
      companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', status: 'pending_manager',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/leaveRequests/lv_admin').set({
      companyId: 'comp_a', ownerId: 'admin_a', requesterUid: 'admin_a', reportingManagerUid: '', status: 'pending_manager',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/leaveLedger/led_1').set({
      companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', days: 1,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/timesheets/ts_locked').set({
      companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a', status: 'locked', isLocked: true,
    });
  });

  const emp1Db = testEnv.authenticatedContext('emp_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.attendance.view', 'hrms.leave.apply'],
  }).firestore();
  const mgrDb = testEnv.authenticatedContext('mgr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'team', permissions: ['hrms.attendance.view', 'hrms.leave.approve', 'hrms.timesheets.approve'],
  }).firestore();

  // Own & manager reportee visibility
  await testing.assertSucceeds(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_1').get());
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_2').get());
  await testing.assertSucceeds(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_1').get());
  await testing.assertFails(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_2').get());

  // Self-approval strictly blocked (even Admin!), manager allowed for reportee
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/leaveRequests/lv_1').update({ status: 'approved', updatedAt: nowIso }));
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/leaveRequests/lv_admin').update({ status: 'approved', updatedAt: nowIso }));
  await testing.assertSucceeds(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/leaveRequests/lv_1').update({ status: 'approved', updatedAt: nowIso }));

  // Immutable leave ledger & locked timesheet
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/leaveLedger/led_1').update({ days: 5 }));
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/leaveLedger/led_1').delete());
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/timesheets/ts_locked').update({ status: 'draft', isLocked: false }));
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/timesheets/ts_locked').update({ status: 'draft', isLocked: false }));

  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/hrms/comp_a_hrms/attendance/att_1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 13. Phase 3C: Hidden Manager Ratings, Anonymous Surveys & Multi-Level Expenses
// ---------------------------------------------------------------------------
test('13. Phase 3C: Manager Rating Gate, Anonymous Survey Rules, Expense Approval Chain & Cross-Tenant Isolation', async () => {
  const testEnv = await setupEmulator();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const nowIso = '2026-12-21T06:00:00.000Z';

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms'] });
    await db.doc('companies/comp_a/users/emp_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/mgr_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/fin_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });

    await db.doc('companies/comp_a/hrms/comp_a_hrms/reviews/rev_1').set({
      companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', isCyclePublished: false,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/reviews/rev_1/managerRating/current').set({
      companyId: 'comp_a', ownerId: 'emp_a1', linkedUid: 'emp_a1', reportingManagerUid: 'mgr_a', managerRating: 4, isPublished: false,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').set({
      companyId: 'comp_a', ownerId: 'emp_a1', requesterUid: 'emp_a1', reportingManagerUid: 'mgr_a',
      requiresFinanceApproval: true, status: 'pending_manager',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_admin_own').set({
      companyId: 'comp_a', ownerId: 'admin_a', requesterUid: 'admin_a',
      requiresFinanceApproval: false, status: 'pending_manager',
    });
  });

  const emp1Db = testEnv.authenticatedContext('emp_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.performance.view', 'hrms.expenses.submit'],
  }).firestore();
  const mgrDb = testEnv.authenticatedContext('mgr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'team', permissions: ['hrms.expenses.approve_manager'],
  }).firestore();
  const finDb = testEnv.authenticatedContext('fin_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'all_company', permissions: ['hrms.expenses.approve_finance'],
  }).firestore();

  // Hidden manager rating blocked for employee until published
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/reviews/rev_1/managerRating/current').get());
  await testing.assertSucceeds(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/reviews/rev_1/managerRating/current').get());
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/reviews/rev_1/managerRating/current').get());

  // Anonymous survey strictly rejects user identity fields
  await testing.assertSucceeds(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/surveyResponses/sr_ok').set({
    companyId: 'comp_a', surveyId: 'srv_1', answers: { q1: 5 }, submittedDay: '2026-12-21',
  }));
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/surveyResponses/sr_bad').set({
    companyId: 'comp_a', surveyId: 'srv_1', answers: { q1: 5 }, submittedDay: '2026-12-21', uid: 'emp_a1',
  }));

  // Expense approval chain: no self-approval (even Admin), no skipping finance
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_admin_own').update({ status: 'approved', updatedAt: nowIso }));
  await testing.assertFails(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').update({ status: 'approved', updatedAt: nowIso }));
  await testing.assertSucceeds(mgrDb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').update({ status: 'pending_finance', updatedAt: nowIso }));
  await testing.assertFails(finDb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').update({ status: 'paid', updatedAt: nowIso }));
  await testing.assertSucceeds(finDb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').update({ status: 'approved', updatedAt: nowIso }));

  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/hrms/comp_a_hrms/expenseClaims/exp_high').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 14. PHASE 3D: PAYROLL FOUNDATIONS (MAKER-CHECKER, LOCKS & STRICT ISOLATION)
// ---------------------------------------------------------------------------
test('Emulator 14: Phase 3D salary isolation, maker-checker self-approval ban & locked payroll', async () => {
  const testEnv = await createEnv();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const nowIso = '2026-12-22T06:00:00.000Z';

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms'] });
    await db.doc('companies/comp_a/users/maker_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/checker_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/emp_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });
    await db.doc('companies/comp_a/users/emp_a2').set({ companyId: 'comp_a', role: 'internal_user', status: 'active' });

    await db.doc('companies/comp_a/hrms/comp_a_hrms/salaryAssignments/emp_1').set({
      companyId: 'comp_a', employeeId: 'emp_1', monthlyGrossInr: 60000, annualCtcInr: 720000,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_admin').set({
      companyId: 'comp_a', periodMonth: '2026-12', status: 'pending_approval', preparedByUid: 'admin_a',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_locked').set({
      companyId: 'comp_a', periodMonth: '2026-11', status: 'locked', preparedByUid: 'maker_a',
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_locked/lines/emp_1').set({
      companyId: 'comp_a', runId: 'run_locked', netPayInr: 54000,
    });
    await db.doc('companies/comp_a/hrms/comp_a_hrms/payslips/run_locked_emp_1').set({
      companyId: 'comp_a', employeeId: 'emp_1', linkedUid: 'emp_a1', ownerId: 'emp_a1', netPayInr: 54000,
    });
  });

  const makerDb = testEnv.authenticatedContext('maker_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'all_company', permissions: ['hrms.payroll.view', 'hrms.payroll.manage'],
  }).firestore();
  const checkerDb = testEnv.authenticatedContext('checker_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'all_company', permissions: ['hrms.payroll.view', 'hrms.payroll.approve', 'hrms.salary.view'],
  }).firestore();
  const emp1Db = testEnv.authenticatedContext('emp_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.leave.apply'],
  }).firestore();
  const emp2Db = testEnv.authenticatedContext('emp_a2', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    visibilityScope: 'own', permissions: ['hrms.leave.apply'],
  }).firestore();

  // Salary & payslip strict visibility
  await testing.assertFails(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/salaryAssignments/emp_1').get());
  await testing.assertSucceeds(checkerDb.doc('companies/comp_a/hrms/comp_a_hrms/salaryAssignments/emp_1').get());
  await testing.assertSucceeds(emp1Db.doc('companies/comp_a/hrms/comp_a_hrms/payslips/run_locked_emp_1').get());
  await testing.assertFails(emp2Db.doc('companies/comp_a/hrms/comp_a_hrms/payslips/run_locked_emp_1').get());

  // Maker-checker: even Company Admin cannot self-approve own run; different checker can
  await testing.assertFails(adminADb.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_admin').update({ status: 'approved', updatedAt: nowIso }));
  await testing.assertSucceeds(checkerDb.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_admin').update({ status: 'approved', updatedAt: nowIso }));

  // Locked run & lines immutable unless checker unlocks with logged reason >= 5 chars
  await testing.assertFails(makerDb.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_locked/lines/emp_1').update({ netPayInr: 99999 }));
  await testing.assertFails(checkerDb.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_locked').update({ status: 'draft', unlockReason: 'no', updatedAt: nowIso }));
  await testing.assertSucceeds(checkerDb.doc('companies/comp_a/hrms/comp_a_hrms/payrollRuns/run_locked').update({ status: 'draft', unlockReason: 'Reopening for LOP fix', updatedAt: nowIso }));

  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/hrms/comp_a_hrms/salaryAssignments/emp_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/hrms/comp_a_hrms/payslips/run_locked_emp_1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 15. PHASE 4: BUSINESS DEVELOPMENT (VISIBILITY, IMMUTABLE CALLS & ISOLATION)
// ---------------------------------------------------------------------------
test('Emulator 15: Phase 4 BD lead visibility, immutable call history, admin correction & tenant isolation', async () => {
  const testEnv = await createEnv();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const nowIso = '2026-12-22T06:00:00.000Z';

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms', 'bd'] });
    await db.doc('companies/comp_a/users/exec_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_west' });
    await db.doc('companies/comp_a/users/exec_a2').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_south' });
    await db.doc('companies/comp_a/users/tl_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_bd', teamId: 't_west' });

    await db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1').set({
      companyId: 'comp_a', companyName: 'Apex', ownerId: 'exec_a1', assigneeId: 'exec_a1', teamId: 't_west', departmentId: 'd_bd', stage: 'New',
    });
    await db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_2').set({
      companyId: 'comp_a', companyName: 'Zenith', ownerId: 'exec_a2', assigneeId: 'exec_a2', teamId: 't_south', departmentId: 'd_bd', stage: 'New',
    });
    await db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').set({
      companyId: 'comp_a', leadId: 'lead_1', calledByUid: 'exec_a1', callStatus: 'Answered', outcome: 'Interested',
      ownerId: 'exec_a1', assigneeId: 'exec_a1', teamId: 't_west', departmentId: 'd_bd', createdAt: nowIso,
    });
  });

  const exec1Db = testEnv.authenticatedContext('exec_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    departmentId: 'd_bd', teamId: 't_west', visibilityScope: 'own', permissions: ['bd.leads.view', 'bd.leads.work'],
  }).firestore();
  const tl1Db = testEnv.authenticatedContext('tl_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    departmentId: 'd_bd', teamId: 't_west', visibilityScope: 'team', permissions: ['bd.leads.view', 'bd.leads.work', 'bd.team.view', 'bd.leads.reassign'],
  }).firestore();

  // Executive sees own only; Team Lead sees team only
  await testing.assertSucceeds(exec1Db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1').get());
  await testing.assertFails(exec1Db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_2').get());
  await testing.assertSucceeds(tl1Db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1').get());
  await testing.assertFails(tl1Db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_2').get());

  // Call history immutable: no delete, no non-admin update, admin requires >= 5 char reason
  await testing.assertFails(exec1Db.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').update({ adminCorrected: true, adminCorrectionReason: 'Fixing outcome' }));
  await testing.assertFails(adminADb.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').delete());
  await testing.assertFails(adminADb.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').update({ adminCorrected: true, adminCorrectionReason: 'bad' }));
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').update({ adminCorrected: true, adminCorrectionReason: 'Corrected outcome per QA review' }));

  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/bd/comp_a_bd/leads/lead_1/calls/call_1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 16. PHASE 5: SALES & MARKETING CRM (ISOLATION & DISCOUNT APPROVAL GATE)
// ---------------------------------------------------------------------------
test('Emulator 16: Phase 5 CRM rep isolation, discount approval gate & tenant isolation', async () => {
  const testEnv = await createEnv();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms', 'bd', 'crm'] });
    await db.doc('companies/comp_a/users/rep_a1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales', teamId: 't_1' });
    await db.doc('companies/comp_a/users/rep_a2').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales', teamId: 't_2' });
    await db.doc('companies/comp_a/users/smgr_a').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_sales' });

    await db.doc('companies/comp_a/crm/comp_a_crm/deals/d_1').set({ companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_1', departmentId: 'd_sales', title: 'Deal 1' });
    await db.doc('companies/comp_a/crm/comp_a_crm/deals/d_2').set({ companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_2', departmentId: 'd_sales', title: 'Deal 2' });
    await db.doc('companies/comp_a/crm/comp_a_crm/quotes/q_1').set({
      companyId: 'comp_a', ownerId: 'rep_a1', teamId: 't_1', departmentId: 'd_sales',
      requiresDiscountApproval: true, discountApprovalStatus: 'pending', status: 'Pending Approval',
    });
    await db.doc('companies/comp_a/crm/comp_a_crm/invoices/inv_2').set({ companyId: 'comp_a', ownerId: 'rep_a2', teamId: 't_2', departmentId: 'd_sales' });
  });

  const rep1Db = testEnv.authenticatedContext('rep_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    departmentId: 'd_sales', teamId: 't_1', visibilityScope: 'own',
    permissions: ['crm.deals.view', 'crm.quotes.view', 'crm.quotes.create', 'crm.quotes.edit', 'crm.invoices.view'],
  }).firestore();
  const mgrDb = testEnv.authenticatedContext('smgr_a', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    departmentId: 'd_sales', visibilityScope: 'department',
    permissions: ['crm.deals.view', 'crm.quotes.view', 'crm.quotes.edit', 'crm.discount.approve'],
  }).firestore();

  // Rep 1 sees own deal, denied Rep 2 deal & invoice
  await testing.assertSucceeds(rep1Db.doc('companies/comp_a/crm/comp_a_crm/deals/d_1').get());
  await testing.assertFails(rep1Db.doc('companies/comp_a/crm/comp_a_crm/deals/d_2').get());
  await testing.assertFails(rep1Db.doc('companies/comp_a/crm/comp_a_crm/invoices/inv_2').get());

  // Rep 1 cannot approve/send high-discount quote; Manager can approve it
  await testing.assertFails(rep1Db.doc('companies/comp_a/crm/comp_a_crm/quotes/q_1').update({ requiresDiscountApproval: true, status: 'Approved', discountApprovalStatus: 'approved' }));
  await testing.assertSucceeds(mgrDb.doc('companies/comp_a/crm/comp_a_crm/quotes/q_1').update({ requiresDiscountApproval: true, status: 'Approved', discountApprovalStatus: 'approved' }));

  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/crm/comp_a_crm/deals/d_1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/crm/comp_a_crm/quotes/q_1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 17. PHASE 6: DIGITAL MARKETING & LEAD MANAGEMENT CRM
// ---------------------------------------------------------------------------
test('Emulator 17: Phase 6 marketing own-scope, server-only rateLimits, suppression safety & tenant isolation', async () => {
  const testEnv = await createEnv();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').update({ enabledModules: ['ats', 'hrms', 'bd', 'crm', 'marketing'] });
    await db.doc('companies/comp_a/users/mkt_e1').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_mkt', teamId: 't_1' });
    await db.doc('companies/comp_a/users/mkt_e2').set({ companyId: 'comp_a', role: 'internal_user', status: 'active', departmentId: 'd_mkt', teamId: 't_2' });
    await db.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_1').set({ companyId: 'comp_a', ownerId: 'mkt_e1', teamId: 't_1', departmentId: 'd_mkt' });
    await db.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_2').set({ companyId: 'comp_a', ownerId: 'mkt_e2', teamId: 't_2', departmentId: 'd_mkt' });
    await db.doc('companies/comp_a/marketing/comp_a_marketing/forms/form_1').set({ companyId: 'comp_a', active: true });
    await db.doc('companies/comp_a/marketing/comp_a_marketing/rateLimits/ip_hash').set({ count: 10 });
    await db.doc('companies/comp_a/marketing/comp_a_marketing/suppressionList/sup_1').set({ companyId: 'comp_a', email: 'unsub@acme.in', reason: 'unsubscribed' });
  });

  const exec1Db = testEnv.authenticatedContext('mkt_e1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
    departmentId: 'd_mkt', teamId: 't_1', visibilityScope: 'own',
    permissions: ['marketing.leads.view', 'marketing.leads.edit'],
  }).firestore();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();

  // Executive sees own lead, denied other executive's lead
  await testing.assertSucceeds(exec1Db.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_1').get());
  await testing.assertFails(exec1Db.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_2').get());
  // Unauthenticated public reads ALWAYS denied
  await testing.assertFails(unauthDb.doc('companies/comp_a/marketing/comp_a_marketing/forms/form_1').get());
  await testing.assertFails(unauthDb.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_1').get());
  // Server-only rateLimits denied even for Company Admin
  await testing.assertFails(adminADb.doc('companies/comp_a/marketing/comp_a_marketing/rateLimits/ip_hash').get());
  // Suppression list delete denied
  await testing.assertFails(adminADb.doc('companies/comp_a/marketing/comp_a_marketing/suppressionList/sup_1').delete());
  // Cross-tenant isolation
  await testing.assertFails(adminBDb.doc('companies/comp_a/marketing/comp_a_marketing/leads/ml_1').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// 18. PHASE 7A: SUBSCRIPTION BILLING & SUPPORT ISOLATION
// ---------------------------------------------------------------------------
test('Emulator 18: Phase 7A billing isolation, ticket privacy & Super Admin business-data denial', async () => {
  const testEnv = await createEnv();
  const saDb = testEnv.authenticatedContext('sa_uid', {
    role: 'super_admin', status: 'active', email_verified: true,
  }).firestore();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const userADb = testEnv.authenticatedContext('user_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('platform/billing/plans/starter').set({ name: 'Starter', isActive: true });
    await db.doc('platform/billing/coupons/c1').set({ code: 'LAUNCH20', isActive: true });
    await db.doc('platform/billing/invoices/inv_a').set({ companyId: 'comp_a', totalAmountInr: 3538.82 });
    await db.doc('platform/billing/invoices/inv_b').set({ companyId: 'comp_b', totalAmountInr: 9438.82 });
    await db.doc('platform/billing/payments/pay_a').set({ companyId: 'comp_a', status: 'captured' });
    await db.doc('platform/billing/tickets/tkt_a').set({ companyId: 'comp_a', status: 'open', subject: 'Invoice question' });
    await db.doc('platform/billing/tickets/tkt_b').set({ companyId: 'comp_b', status: 'open', subject: 'Plan question' });
    await db.doc('companies/comp_a/tasks/secret_task').set({ companyId: 'comp_a', title: 'Confidential' });
  });

  // Catalog readable by authenticated users; coupons restricted to Super Admin only
  await testing.assertSucceeds(adminADb.doc('platform/billing/plans/starter').get());
  await testing.assertFails(adminADb.doc('platform/billing/coupons/c1').get());
  await testing.assertSucceeds(saDb.doc('platform/billing/coupons/c1').get());

  // Company A Admin sees ONLY Company A invoices, payments & tickets
  await testing.assertSucceeds(adminADb.doc('platform/billing/invoices/inv_a').get());
  await testing.assertFails(adminADb.doc('platform/billing/invoices/inv_b').get());
  await testing.assertFails(adminBDb.doc('platform/billing/invoices/inv_a').get());
  await testing.assertFails(userADb.doc('platform/billing/invoices/inv_a').get());
  await testing.assertSucceeds(adminADb.doc('platform/billing/tickets/tkt_a').get());
  await testing.assertFails(adminADb.doc('platform/billing/tickets/tkt_b').get());

  // Client writes to billing ledger strictly denied (Cloud Functions only)
  await testing.assertFails(adminADb.doc('platform/billing/payments/pay_fake').set({ companyId: 'comp_a', status: 'captured' }));
  await testing.assertFails(adminADb.doc('platform/billing/invoices/inv_a').update({ totalAmountInr: 1 }));
  await testing.assertFails(saDb.doc('platform/billing/invoices/inv_a').update({ totalAmountInr: 1 }));

  // Super Admin reads submitted ticket text, NEVER company business data
  await testing.assertSucceeds(saDb.doc('platform/billing/tickets/tkt_a').get());
  await testing.assertFails(saDb.doc('companies/comp_a/tasks/secret_task').get());

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// Emulator 19: Phase 7B API key index, encrypted secrets & integration rules
// ---------------------------------------------------------------------------
test('Emulator 19: Phase 7B secrets vault & apiKeyIndex strictly server-only; admin-only metadata', async () => {
  const testEnv = await createEnv();
  const saDb = testEnv.authenticatedContext('sa_uid', {
    role: 'super_admin', status: 'active', email_verified: true,
  }).firestore();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const userADb = testEnv.authenticatedContext('user_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();

  const keyHash = 'a'.repeat(64);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').set({ companyId: 'comp_a', status: 'active', name: 'Comp A' });
    await db.doc(`platform/apiKeyIndex/keys/${keyHash}`).set({ companyId: 'comp_a', keyId: 'k1', status: 'active' });
    await db.doc('companies/comp_a/integrations/config/secrets/gmail').set({ encryptedValue: 'iv:tag:cipher' });
    await db.doc('companies/comp_a/integrations/config/apiKeys/k1').set({ companyId: 'comp_a', name: 'Zapier', status: 'active' });
    await db.doc('companies/comp_a/integrations/config/webhooks/wh1').set({ companyId: 'comp_a', url: 'https://hooks.example.com/v1' });
  });

  // Encrypted vault secrets & API key lookup index DENIED to everyone incl. Super Admin & Company Admin
  await testing.assertFails(adminADb.doc('companies/comp_a/integrations/config/secrets/gmail').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/integrations/config/secrets/gmail').get());
  await testing.assertFails(saDb.doc('companies/comp_a/integrations/config/secrets/gmail').get());
  await testing.assertFails(adminADb.doc(`platform/apiKeyIndex/keys/${keyHash}`).get());
  await testing.assertFails(saDb.doc(`platform/apiKeyIndex/keys/${keyHash}`).get());
  await testing.assertFails(saDb.doc('platform/apiKeyIndex').get());

  // Company A Admin reads own metadata; Company B, internal user & Super Admin denied
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/integrations/config/apiKeys/k1').get());
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/integrations/config/webhooks/wh1').get());
  await testing.assertFails(adminBDb.doc('companies/comp_a/integrations/config/apiKeys/k1').get());
  await testing.assertFails(userADb.doc('companies/comp_a/integrations/config/apiKeys/k1').get());
  await testing.assertFails(saDb.doc('companies/comp_a/integrations/config/apiKeys/k1').get());

  // Direct client writes to apiKeys/webhooks denied; non-secret scheduledExports allowed for Company A Admin
  await testing.assertFails(adminADb.doc('companies/comp_a/integrations/config/apiKeys/k2').set({ name: 'Fake' }));
  await testing.assertFails(adminADb.doc('companies/comp_a/integrations/config/webhooks/wh2').set({ url: 'https://evil.test' }));
  await testing.assertSucceeds(
    adminADb.doc('companies/comp_a/integrations/config/scheduledExports/exp1').set({
      companyId: 'comp_a', name: 'Weekly Leads', dataset: 'leads', format: 'excel', frequency: 'weekly', isActive: true,
    })
  );
  await testing.assertFails(
    adminBDb.doc('companies/comp_a/integrations/config/scheduledExports/exp2').set({ name: 'Cross-tenant' })
  );

  await testEnv.cleanup();
  assert.ok(true);
});

// ---------------------------------------------------------------------------
// Emulator 20: Phase 7C legal templates, platform/ops & compliance isolation
// ---------------------------------------------------------------------------
test('Emulator 20: Phase 7C legal docs read/SA-write, ops server-only & company compliance isolation', async () => {
  const testEnv = await createEnv();
  const saDb = testEnv.authenticatedContext('sa_uid', {
    role: 'super_admin', status: 'active', email_verified: true,
  }).firestore();
  const adminADb = testEnv.authenticatedContext('admin_a', {
    role: 'company_admin', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();
  const adminBDb = testEnv.authenticatedContext('admin_b', {
    role: 'company_admin', companyId: 'comp_b', status: 'active', email_verified: true,
  }).firestore();
  const userADb = testEnv.authenticatedContext('user_a1', {
    role: 'internal_user', companyId: 'comp_a', status: 'active', email_verified: true,
  }).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('companies/comp_a').set({ companyId: 'comp_a', status: 'active', name: 'Comp A' });
    await db.doc('platform/legal/docs/privacy_policy').set({ title: 'Privacy Policy', content: 'Draft' });
    await db.doc('platform/ops/backups/bkp_20261222').set({ status: 'started' });
    await db.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').set({ companyId: 'comp_a', requestType: 'access', status: 'open' });
  });

  // Public legal policy docs readable by anyone; writable only by Super Admin
  await testing.assertSucceeds(adminADb.doc('platform/legal/docs/privacy_policy').get());
  await testing.assertFails(adminADb.doc('platform/legal/docs/privacy_policy').update({ content: 'Hack' }));
  await testing.assertSucceeds(saDb.doc('platform/legal/docs/privacy_policy').update({ content: 'Updated draft' }));

  // Operational backup metadata strictly server-only
  await testing.assertFails(saDb.doc('platform/ops').get());
  await testing.assertFails(saDb.doc('platform/ops/backups/bkp_20261222').get());
  await testing.assertFails(adminADb.doc('platform/ops/backups/bkp_20261222').get());

  // Company compliance DSRs isolated to Company A Admin; delete denied (immutable trail)
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').get());
  await testing.assertSucceeds(adminADb.doc('companies/comp_a/compliance/config/dsrRequests/dsr2').set({ companyId: 'comp_a', requestType: 'deletion', status: 'open' }));
  await testing.assertFails(adminADb.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').delete());
  await testing.assertFails(adminBDb.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').get());
  await testing.assertFails(userADb.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').get());
  await testing.assertFails(saDb.doc('companies/comp_a/compliance/config/dsrRequests/dsr1').get());

  await testEnv.cleanup();
  assert.ok(true);
});




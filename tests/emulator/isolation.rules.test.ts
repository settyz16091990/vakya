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

  await testEnv.cleanup();
  assert.ok(true);
});

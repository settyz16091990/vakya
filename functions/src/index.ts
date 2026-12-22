import * as admin from 'firebase-admin';
import { onCall, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as crypto from 'crypto';

admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();
const storage = admin.storage();

const REGION = 'asia-south1'; // Mumbai (India-first)

export interface VakyaClaims {
  role: 'super_admin' | 'company_admin' | 'internal_user' | 'vendor_admin' | 'vendor_user';
  status: 'active' | 'deactivated' | 'suspended' | 'pending_approval';
  companyId?: string;
  designationId?: string;
  departmentId?: string;
  teamId?: string;
  vendorId?: string;
  visibilityScope?: 'own' | 'team' | 'department' | 'all_company';
  sensitivePermissions?: string[];
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function requireVerifiedAuth(req: CallableRequest): { uid: string; email: string; token: admin.auth.DecodedIdToken } {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Please sign in to continue.');
  }
  if (!req.auth.token.email_verified) {
    throw new HttpsError('failed-precondition', 'Please verify your email address before continuing.');
  }
  return {
    uid: req.auth.uid,
    email: normalizeEmail(req.auth.token.email || ''),
    token: req.auth.token,
  };
}

function requireSuperAdmin(req: CallableRequest) {
  const caller = requireVerifiedAuth(req);
  if (caller.token.role !== 'super_admin' || caller.token.status !== 'active' || caller.token.companyId) {
    throw new HttpsError('permission-denied', 'Only the Vakya platform administrator can perform this action.');
  }
  return caller;
}

function requireCompanyAdmin(req: CallableRequest): { uid: string; email: string; companyId: string } {
  const caller = requireVerifiedAuth(req);
  const companyId = caller.token.companyId as string | undefined;
  if (caller.token.role !== 'company_admin' || caller.token.status !== 'active' || !companyId) {
    throw new HttpsError('permission-denied', 'Only an active Company Admin can perform this action.');
  }
  return { uid: caller.uid, email: caller.email, companyId };
}

async function writePlatformAudit(actorUid: string, actorEmail: string, action: string, summary: string, targetCompanyId?: string) {
  const id = `pa_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.collection('platform').doc(id).set({
    recordType: 'audit_log',
    action,
    actorUid,
    actorEmail,
    targetCompanyId: targetCompanyId || null,
    summary,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

async function writeCompanyAudit(companyId: string, actorUid: string, actorEmail: string, action: string, resourceType: string, resourceId: string, summary: string) {
  const id = `al_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.collection('companies').doc(companyId).collection('auditLogs').doc(id).set({
    companyId,
    actorUid,
    actorEmail,
    action,
    resourceType,
    resourceId,
    summary,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * 1. ONE-TIME SUPER ADMIN BOOTSTRAP
 * Creates the single Jashwantech Super Admin claim using SUPER_ADMIN_EMAIL env secret.
 */
export const bootstrapSuperAdmin = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const configuredEmail = normalizeEmail(process.env.VAKYA_SUPER_ADMIN_EMAIL || '');
  if (!configuredEmail || caller.email !== configuredEmail) {
    throw new HttpsError('permission-denied', 'Unauthorized bootstrap request.');
  }
  const existingAdmins = await db.collection('userDirectory').where('role', '==', 'super_admin').limit(1).get();
  if (!existingAdmins.empty && existingAdmins.docs[0].id !== caller.uid) {
    throw new HttpsError('already-exists', 'Super Admin has already been bootstrapped.');
  }
  const claims: VakyaClaims = { role: 'super_admin', status: 'active' };
  await auth.setCustomUserClaims(caller.uid, claims);
  await db.collection('userDirectory').doc(caller.uid).set({
    uid: caller.uid,
    email: caller.email,
    role: 'super_admin',
    status: 'active',
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await writePlatformAudit(caller.uid, caller.email, 'super_admin.bootstrapped', 'Super Admin initialized.');
  return { ok: true };
});

/**
 * 2. PUBLIC COMPANY REGISTRATION (Status: pending_approval until Super Admin approves)
 */
export const submitCompanyRegistration = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const data = req.data || {};
  const name = String(data.name || '').trim();
  const industryPackId = String(data.industryPackId || '').trim();
  if (name.length < 2 || name.length > 160 || !industryPackId) {
    throw new HttpsError('invalid-argument', 'Company name and industry are required.');
  }
  if (!data.dpdpConsentAccepted) {
    throw new HttpsError('invalid-argument', 'DPDP data processing consent is required.');
  }
  if (String(data.botTrap || '').trim().length > 0) {
    throw new HttpsError('invalid-argument', 'Automated registration attempt blocked.');
  }
  const combinedRegText = `${name} ${String(data.address || '')}`;
  if ((combinedRegText.match(/https?:\/\//gi) || []).length >= 2) {
    throw new HttpsError('invalid-argument', 'Please remove excessive links from the registration form.');
  }

  // Enforce 1 email = 1 company
  const existingDir = await db.collection('userDirectory').doc(caller.uid).get();
  if (existingDir.exists) {
    throw new HttpsError('already-exists', 'This email address is already linked to a company.');
  }

  const companyId = `cmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = admin.firestore.FieldValue.serverTimestamp();

  await db.collection('companies').doc(companyId).set({
    companyId,
    name,
    companyType: String(data.companyType || '').slice(0, 64),
    companySize: String(data.companySize || '').slice(0, 64),
    industryPackId,
    website: String(data.website || '').slice(0, 256),
    address: String(data.address || '').slice(0, 400),
    city: String(data.city || '').slice(0, 100),
    state: String(data.state || '').slice(0, 100),
    country: String(data.country || 'India').slice(0, 100),
    phone: String(data.phone || '').slice(0, 32),
    gstNumber: String(data.gstNumber || '').slice(0, 20),
    logoUrl: String(data.logoUrl || '').slice(0, 1024),
    contactName: String(data.contactName || '').slice(0, 120),
    adminUid: caller.uid,
    adminEmail: caller.email,
    status: 'pending_approval',
    planName: 'Pending',
    enabledModules: [],
    limits: { users: 0, vendors: 0, storageMb: 0, records: 0 },
    counts: { users: 0, vendors: 0, storageMb: 0, records: 0 },
    dpdpConsentAcceptedAt: new Date().toISOString(),
    createdAt: now,
    updatedAt: now,
  });

  await db.collection('userDirectory').doc(caller.uid).set({
    uid: caller.uid,
    email: caller.email,
    companyId,
    role: 'company_admin',
    status: 'pending_approval',
    updatedAt: now,
  });

  await auth.setCustomUserClaims(caller.uid, {
    role: 'company_admin',
    companyId,
    status: 'pending_approval',
  });

  await writePlatformAudit(caller.uid, caller.email, 'company.registration_submitted', `New company registration: ${name}`, companyId);
  return { companyId, status: 'pending_approval' };
});

/**
 * 3. SUPER ADMIN: APPROVE COMPANY & INITIALIZE FRESH EMPTY SUBTREE + INDUSTRY PACK
 */
export const approveCompany = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const superAdmin = requireSuperAdmin(req);
  const { companyId, enabledModules, planName, status, planStartDate, planEndDate, limits } = req.data || {};
  if (!companyId || !['trial', 'active'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Valid companyId and active/trial status are required.');
  }

  const companyRef = db.collection('companies').doc(companyId);
  const companySnap = await companyRef.get();
  if (!companySnap.exists) {
    throw new HttpsError('not-found', 'Company record not found.');
  }
  const company = companySnap.data()!;
  if (company.status !== 'pending_approval') {
    throw new HttpsError('failed-precondition', 'Only pending companies can be approved.');
  }

  const packSnap = await db.collection('industryPacks').doc(company.industryPackId).get();
  const pack = packSnap.exists ? packSnap.data()! : { departments: [], designations: [], suggestedCustomFields: [] };

  const batch = db.batch();
  const now = admin.firestore.FieldValue.serverTimestamp();

  // 1. Activate company root metadata
  batch.update(companyRef, {
    status,
    planName: String(planName || 'Standard'),
    planStartDate: String(planStartDate || new Date().toISOString().slice(0, 10)),
    planEndDate: String(planEndDate || ''),
    enabledModules: Array.isArray(enabledModules) ? enabledModules : [],
    limits: {
      users: Number(limits?.users || 25),
      vendors: Number(limits?.vendors || 10),
      storageMb: Number(limits?.storageMb || 5120),
      records: Number(limits?.records || 50000),
    },
    counts: { users: 1, vendors: 0, storageMb: 0, records: 0 },
    updatedAt: now,
  });

  // 2. Copy industry pack departments, designations, and suggested custom fields into THIS company's isolated subtree
  const deptIdMap: Record<string, string> = {};
  for (const dept of pack.departments || []) {
    const deptId = `dept_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    deptIdMap[dept.name] = deptId;
    batch.set(companyRef.collection('departments').doc(deptId), {
      companyId,
      name: dept.name,
      code: dept.code || dept.name.slice(0, 3).toUpperCase(),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const desig of pack.designations || []) {
    const desigId = `desig_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const deptId = deptIdMap[desig.departmentName] || Object.values(deptIdMap)[0] || 'general';
    batch.set(companyRef.collection('designations').doc(desigId), {
      companyId,
      departmentId: deptId,
      name: desig.name,
      templateType: desig.templateType || 'Executive',
      visibilityScope: desig.visibilityScope || 'own',
      permissions: desig.permissions || [],
      sensitivePermissions: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const cf of pack.suggestedCustomFields || []) {
    const fieldId = `cf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    batch.set(companyRef.collection('customFields').doc(fieldId), {
      companyId,
      moduleKey: cf.moduleKey || 'shared',
      label: cf.label,
      fieldKey: cf.fieldKey,
      fieldType: cf.fieldType || 'text',
      options: cf.options || [],
      required: Boolean(cf.required),
      visibleToRoles: ['company_admin', 'internal_user'],
      createdAt: now,
    });
  }

  // 3. Create Company Admin user doc inside companies/{companyId}/users/{adminUid}
  batch.set(companyRef.collection('users').doc(company.adminUid), {
    uid: company.adminUid,
    companyId,
    name: company.contactName || 'Company Admin',
    email: company.adminEmail,
    role: 'company_admin',
    status: 'active',
    mustChangePassword: false,
    hasRecords: false,
    createdAt: now,
    updatedAt: now,
  });

  // 4. Create unique companyConfig doc (never a fixed singleton ID like 'default' or 'settings')
  const configId = `cfg_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  batch.set(companyRef.collection('companyConfigs').doc(configId), {
    companyId,
    currency: 'INR',
    dateFormat: 'DD-MMM-YYYY',
    timezone: 'Asia/Kolkata',
    numberFormat: 'en-IN',
    inactivityTimeoutMinutes: 30,
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    holidays: [
      { date: '2026-01-26', name: 'Republic Day' },
      { date: '2026-08-15', name: 'Independence Day' },
      { date: '2026-10-02', name: 'Gandhi Jayanti' },
    ],
    maxDocumentSizeMb: 5,
    dailyDigestEnabled: true,
    updatedAt: now,
  });

  // 5. Update userDirectory
  batch.update(db.collection('userDirectory').doc(company.adminUid), {
    status: 'active',
    updatedAt: now,
  });

  await batch.commit();

  // 6. Set secure server-only custom claims on Company Admin
  await auth.setCustomUserClaims(company.adminUid, {
    role: 'company_admin',
    companyId,
    status: 'active',
    visibilityScope: 'all_company',
  });

  await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.approved', `Approved ${company.name} on plan ${planName}`, companyId);
  return { ok: true, companyId };
});

/**
 * 4. SUPER ADMIN: REJECT / SUSPEND / REACTIVATE / SOFT-DELETE / IMMEDIATE DELETE
 */
export const updateCompanyLifecycle = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const superAdmin = requireSuperAdmin(req);
  const { companyId, action, reason, confirmName, plan } = req.data || {};
  const companyRef = db.collection('companies').doc(companyId);
  const snap = await companyRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Company not found.');
  const company = snap.data()!;

  const now = admin.firestore.FieldValue.serverTimestamp();

  if (action === 'reject') {
    if (!reason || String(reason).trim().length < 5) {
      throw new HttpsError('invalid-argument', 'A rejection reason is required.');
    }
    await companyRef.update({ status: 'rejected', rejectionReason: String(reason).trim(), updatedAt: now });
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.rejected', `Rejected ${company.name}: ${reason}`, companyId);
    return { ok: true };
  }

  if (action === 'suspend') {
    await companyRef.update({ status: 'suspended', updatedAt: now });
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.suspended', `Suspended ${company.name}`, companyId);
    return { ok: true };
  }

  if (action === 'reactivate') {
    await companyRef.update({ status: 'active', softDeletedAt: null, purgeScheduledAt: null, updatedAt: now });
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.reactivated', `Reactivated ${company.name}`, companyId);
    return { ok: true };
  }

  if (action === 'update_plan') {
    await companyRef.update({
      planName: String(plan.planName || company.planName),
      status: plan.status || company.status,
      planStartDate: plan.planStartDate || company.planStartDate,
      planEndDate: plan.planEndDate || company.planEndDate,
      enabledModules: Array.isArray(plan.enabledModules) ? plan.enabledModules : company.enabledModules,
      limits: plan.limits || company.limits,
      updatedAt: now,
    });
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.plan_updated', `Updated plan for ${company.name}`, companyId);
    return { ok: true };
  }

  if (action === 'soft_delete') {
    if (company.status !== 'suspended') {
      throw new HttpsError('failed-precondition', 'Only suspended companies can be deleted.');
    }
    if (confirmName !== company.name || !reason) {
      throw new HttpsError('invalid-argument', 'Exact company name confirmation and reason are required.');
    }
    const purgeDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await companyRef.update({
      status: 'soft_deleted',
      softDeletedAt: new Date().toISOString(),
      purgeScheduledAt: purgeDate,
      updatedAt: now,
    });
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.soft_deleted', `Soft-deleted ${company.name} (purge scheduled ${purgeDate}): ${reason}`, companyId);
    return { ok: true, purgeScheduledAt: purgeDate };
  }

  if (action === 'delete_immediately') {
    if (!company.isTestCompany || company.status !== 'suspended' || confirmName !== company.name) {
      throw new HttpsError('failed-precondition', 'Immediate deletion is allowed only for suspended test companies with exact confirmation.');
    }
    await permanentlyEraseCompany(companyId);
    await writePlatformAudit(superAdmin.uid, superAdmin.email, 'company.permanently_erased', `Immediately erased test company ${company.name}`, companyId);
    return { ok: true };
  }

  throw new HttpsError('invalid-argument', 'Unknown lifecycle action.');
});

async function permanentlyEraseCompany(companyId: string) {
  const usersSnap = await db.collection('companies').doc(companyId).collection('users').get();
  for (const userDoc of usersSnap.docs) {
    const uid = userDoc.id;
    try {
      await auth.revokeRefreshTokens(uid);
      await auth.deleteUser(uid);
    } catch {
      // User may already be removed
    }
    await db.collection('userDirectory').doc(uid).delete().catch(() => {});
  }
  await db.recursiveDelete(db.collection('companies').doc(companyId));
  await storage.bucket().deleteFiles({ prefix: `companies/${companyId}/` }).catch(() => {});
}

/**
 * 5. COMPANY ADMIN: INVITE USER, DEACTIVATE/REVOKE, DELETE UNUSED ACCOUNT
 */
export const manageCompanyUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const adminCaller = requireCompanyAdmin(req);
  const { action, targetUid, email, name, departmentId, designationId, teamId, reportingManagerUid, reassignToUid, inviteMode } = req.data || {};
  const companyRef = db.collection('companies').doc(adminCaller.companyId);

  if (action === 'invite') {
    const normalized = normalizeEmail(email);
    const inviteId = `inv_${crypto.randomUUID().replace(/-/g, '')}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const companySnap = await companyRef.get();
    const companyData = companySnap.data()!;

    if ((companyData.counts?.users || 0) >= (companyData.limits?.users || 0)) {
      throw new HttpsError('resource-exhausted', 'User limit reached for your plan. Contact Jashwantech to upgrade.');
    }

    await companyRef.collection('userInvites').doc(inviteId).set({
      companyId: adminCaller.companyId,
      companyName: companyData.name,
      email: normalized,
      name: String(name || '').trim(),
      departmentId: departmentId || '',
      designationId: designationId || '',
      teamId: teamId || '',
      reportingManagerUid: reportingManagerUid || '',
      inviteMode: inviteMode === 'temp_password' ? 'temp_password' : 'email_link',
      status: 'pending',
      expiresAt,
      createdBy: adminCaller.uid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'user.invited', 'userInvite', inviteId, `Invited ${normalized}`);
    return { ok: true, inviteId, expiresAt };
  }

  if (action === 'deactivate') {
    if (!targetUid || targetUid === adminCaller.uid) {
      throw new HttpsError('failed-precondition', 'You cannot deactivate your own Company Admin account.');
    }
    const userRef = companyRef.collection('users').doc(targetUid);
    const snap = await userRef.get();
    if (!snap.exists || snap.data()!.companyId !== adminCaller.companyId) {
      throw new HttpsError('not-found', 'User not found in your company.');
    }
    await userRef.update({ status: 'deactivated', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    await db.collection('userDirectory').doc(targetUid).update({ status: 'deactivated', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    await auth.setCustomUserClaims(targetUid, {
      ...(await auth.getUser(targetUid)).customClaims,
      status: 'deactivated',
    });
    await auth.revokeRefreshTokens(targetUid);
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'user.deactivated', 'user', targetUid, `Deactivated user ${snap.data()!.email}`);
    return { ok: true };
  }

  if (action === 'delete_unused') {
    if (!targetUid || targetUid === adminCaller.uid) {
      throw new HttpsError('failed-precondition', 'You cannot delete yourself.');
    }
    const userRef = companyRef.collection('users').doc(targetUid);
    const snap = await userRef.get();
    if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
    const userData = snap.data()!;
    if (userData.hasRecords && !reassignToUid) {
      throw new HttpsError('failed-precondition', 'This user has existing records. Reassign records before deleting or deactivate instead.');
    }
    await auth.revokeRefreshTokens(targetUid).catch(() => {});
    await auth.deleteUser(targetUid).catch(() => {});
    await db.collection('userDirectory').doc(targetUid).delete().catch(() => {});
    await userRef.delete();
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'user.deleted', 'user', targetUid, `Deleted user account ${userData.email}`);
    return { ok: true };
  }

  throw new HttpsError('invalid-argument', 'Unsupported user management action.');
});

/**
 * 6. COMPANY ADMIN: VENDOR INVITATIONS, DIRECT ADD, APPROVAL, SUSPENSION & REMOVAL
 */
export const manageVendor = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const adminCaller = requireCompanyAdmin(req);
  const { action, vendorId, inviteId, vendorName, contactName, contactEmail, userLimit, reason } = req.data || {};
  const companyRef = db.collection('companies').doc(adminCaller.companyId);

  if (action === 'invite_vms') {
    const emailNorm = normalizeEmail(contactEmail);
    const id = `vms_${crypto.randomUUID().replace(/-/g, '')}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const tokenHash = crypto.createHash('sha256').update(id).digest('hex');
    await companyRef.collection('vendorInvites').doc(id).set({
      companyId: adminCaller.companyId,
      vendorName: String(vendorName || '').trim(),
      contactName: String(contactName || '').trim(),
      contactEmail: emailNorm,
      userLimit: Math.max(1, Math.min(50, Number(userLimit || 5))),
      tokenHash,
      singleUse: true,
      resendCount: 0,
      status: 'pending',
      expiresAt,
      createdBy: adminCaller.uid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'vendor.invited', 'vendorInvite', id, `Sent VMS link to ${emailNorm}`);
    return { ok: true, inviteId: id, expiresAt };
  }

  if (action === 'resend_invite' && inviteId) {
    const invRef = companyRef.collection('vendorInvites').doc(String(inviteId));
    const snap = await invRef.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Invitation not found.');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await invRef.update({
      status: 'pending',
      expiresAt,
      resendCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'vendor.invite_resent', 'vendorInvite', String(inviteId), `Resent VMS link for ${snap.data()!.contactEmail}`);
    return { ok: true, expiresAt };
  }

  if (action === 'cancel_invite' && inviteId) {
    const invRef = companyRef.collection('vendorInvites').doc(String(inviteId));
    await invRef.update({ status: 'cancelled', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'vendor.invite_cancelled', 'vendorInvite', String(inviteId), `Cancelled VMS link`);
    return { ok: true };
  }

  if (action === 'add_direct') {
    const emailNorm = normalizeEmail(contactEmail);
    const id = `vend_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const now = new Date().toISOString();
    await companyRef.collection('vendors').doc(id).set({
      id,
      companyId: adminCaller.companyId,
      vendorName: String(vendorName || '').trim(),
      contactName: String(contactName || '').trim(),
      contactEmail: emailNorm,
      userLimit: Math.max(1, Math.min(50, Number(userLimit || 5))),
      activeUserCount: 0,
      sharedModules: ['ats'],
      status: 'active',
      addedDirectly: true,
      createdAt: now,
      updatedAt: now,
    });
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, 'vendor.added_direct', 'vendor', id, `Added vendor ${vendorName} directly`);
    return { ok: true, vendorId: id };
  }

  if (['approve', 'reject', 'suspend', 'reactivate', 'remove'].includes(action)) {
    const vendorRef = companyRef.collection('vendors').doc(vendorId);
    const snap = await vendorRef.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Vendor not found.');
    const vData = snap.data()!;
    if (action === 'reject' && (!reason || String(reason).trim().length < 3)) {
      throw new HttpsError('invalid-argument', 'A rejection reason is required.');
    }
    const statusMap: Record<string, string> = {
      approve: 'active',
      reactivate: 'active',
      reject: 'rejected',
      suspend: 'suspended',
      remove: 'removed',
    };
    const newStatus = statusMap[action];
    await vendorRef.update({
      status: newStatus,
      rejectionReason: action === 'reject' ? String(reason).trim() : vData.rejectionReason || null,
      suspensionReason: action === 'suspend' ? String(reason || '').trim() : null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Immediately update & revoke tokens for ALL users belonging to this vendor
    const vendorUsersSnap = await companyRef.collection('users').where('vendorId', '==', vendorId).get();
    for (const uDoc of vendorUsersSnap.docs) {
      const uid = uDoc.id;
      const uRole = uDoc.data().role || 'vendor_user';
      const uStatus = newStatus === 'active' ? 'active' : 'suspended';
      await auth.setCustomUserClaims(uid, {
        role: uRole,
        companyId: adminCaller.companyId,
        vendorId,
        status: uStatus,
      });
      await uDoc.ref.update({ status: uStatus === 'active' ? 'active' : 'deactivated', updatedAt: new Date().toISOString() });
      await db.collection('userDirectory').doc(uid).update({ status: uStatus, updatedAt: new Date().toISOString() }).catch(() => {});
      if (uStatus !== 'active') {
        await auth.revokeRefreshTokens(uid);
      }
    }
    await writeCompanyAudit(adminCaller.companyId, adminCaller.uid, adminCaller.email, `vendor.${action}`, 'vendor', vendorId, `Vendor ${vData.vendorName} set to ${newStatus}${reason ? `: ${reason}` : ''}`);
    return { ok: true, status: newStatus };
  }

  throw new HttpsError('invalid-argument', 'Unsupported vendor action.');
});

/**
 * 6B. COMPLETE VENDOR VMS REGISTRATION (single-use, email-bound, 7-day token)
 */
export const completeVendorRegistration = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const { companyId, inviteToken, vendorName, contactName, phone, address, city, state, website, gstNumber, panNumber, documents, termsAccepted } = req.data || {};
  if (!companyId || !inviteToken || !termsAccepted) {
    throw new HttpsError('invalid-argument', 'Invitation details and vendor terms acceptance are required.');
  }
  const companyRef = db.collection('companies').doc(String(companyId));
  const invRef = companyRef.collection('vendorInvites').doc(String(inviteToken));
  const invSnap = await invRef.get();
  if (!invSnap.exists) throw new HttpsError('not-found', 'Invalid VMS invitation link.');
  const inv = invSnap.data()!;
  if (inv.status !== 'pending' || new Date(inv.expiresAt) < new Date() || normalizeEmail(inv.contactEmail) !== caller.email) {
    throw new HttpsError('failed-precondition', 'This VMS link is expired, already used, or bound to a different email.');
  }

  const vendorId = `vend_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const now = new Date().toISOString();
  await companyRef.collection('vendors').doc(vendorId).set({
    id: vendorId,
    companyId: String(companyId),
    vendorName: String(vendorName || inv.vendorName).trim(),
    contactName: String(contactName || inv.contactName || '').trim(),
    contactEmail: caller.email,
    phone: String(phone || '').slice(0, 32),
    address: String(address || '').slice(0, 300),
    city: String(city || '').slice(0, 80),
    state: String(state || '').slice(0, 80),
    website: String(website || '').slice(0, 200),
    gstNumber: String(gstNumber || '').slice(0, 20),
    panNumber: String(panNumber || '').slice(0, 12),
    vendorAdminUid: caller.uid,
    userLimit: Number(inv.userLimit || 5),
    activeUserCount: 1,
    sharedModules: ['ats'],
    status: 'pending_approval',
    termsAcceptedAt: now,
    documents: Array.isArray(documents) ? documents.slice(0, 10) : [],
    createdAt: now,
    updatedAt: now,
  });

  await companyRef.collection('users').doc(caller.uid).set({
    uid: caller.uid,
    companyId: String(companyId),
    name: String(contactName || '').trim() || 'Vendor Admin',
    email: caller.email,
    role: 'vendor_admin',
    vendorId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  await db.collection('userDirectory').doc(caller.uid).set({
    uid: caller.uid,
    email: caller.email,
    companyId: String(companyId),
    role: 'vendor_admin',
    vendorId,
    status: 'pending_approval',
    updatedAt: now,
  });
  await auth.setCustomUserClaims(caller.uid, {
    role: 'vendor_admin',
    companyId: String(companyId),
    vendorId,
    status: 'pending_approval',
  });
  await invRef.update({ status: 'accepted', updatedAt: now });

  const compSnap = await companyRef.get();
  if (compSnap.exists) {
    await companyRef.collection('notifications').add({
      companyId: String(companyId),
      recipientUid: compSnap.data()!.adminUid,
      title: `New Vendor Registration: ${vendorName || inv.vendorName}`,
      message: `${caller.email} completed VMS onboarding and awaits your approval.`,
      category: 'vendor_registration',
      isRead: false,
      createdAt: now,
    });
  }
  return { ok: true, vendorId, status: 'pending_approval' };
});

/**
 * 6C. VENDOR ADMIN: INVITE VENDOR RECRUITER (enforces company-set seat limit)
 */
export const inviteVendorRecruiter = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const { role, status, companyId, vendorId } = caller.token as unknown as VakyaClaims;
  if (role !== 'vendor_admin' || status !== 'active' || !companyId || !vendorId) {
    throw new HttpsError('permission-denied', 'Only an active Vendor Admin can invite vendor recruiters.');
  }
  const { name, email } = req.data || {};
  const normEmail = normalizeEmail(email);
  const vendorRef = db.collection('companies').doc(companyId).collection('vendors').doc(vendorId);
  const vendorSnap = await vendorRef.get();
  if (!vendorSnap.exists || vendorSnap.data()!.status !== 'active') {
    throw new HttpsError('failed-precondition', 'Your vendor account is not active.');
  }
  const v = vendorSnap.data()!;
  if ((v.activeUserCount || 0) >= (v.userLimit || 0)) {
    throw new HttpsError('resource-exhausted', `Vendor recruiter seat limit reached (${v.userLimit}).`);
  }
  const invId = `vinv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await db.collection('companies').doc(companyId).collection('vendorInvites').doc(invId).set({
    companyId,
    vendorId,
    vendorName: v.vendorName,
    contactName: String(name || '').trim(),
    contactEmail: normEmail,
    userLimit: 1,
    status: 'pending',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    createdBy: caller.uid,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { ok: true, message: `Invitation created for ${normEmail}.` };
});

/**
 * 6D. VENDOR PORTAL: SUBMIT CANDIDATE (blind cross-company/cross-vendor dedupe + limits)
 */
export const submitVendorCandidate = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireVerifiedAuth(req);
  const { role, status, companyId, vendorId } = caller.token as unknown as VakyaClaims;
  if (!['vendor_admin', 'vendor_user'].includes(role) || status !== 'active' || !companyId || !vendorId) {
    throw new HttpsError('permission-denied', 'Only active vendor users can submit candidates.');
  }
  const d = req.data || {};
  const companyRef = db.collection('companies').doc(companyId);
  const vendorSnap = await companyRef.collection('vendors').doc(vendorId).get();
  if (!vendorSnap.exists || vendorSnap.data()!.status !== 'active') {
    throw new HttpsError('permission-denied', 'Your vendor account is suspended or inactive.');
  }
  const vendor = vendorSnap.data()!;
  const rootRef = companyRef.collection('ats').doc(`${companyId}_ats`);
  const reqSnap = await rootRef.collection('requirements').doc(String(d.requirementId || '')).get();
  if (!reqSnap.exists) throw new HttpsError('not-found', 'Requirement not found.');
  const reqData = reqSnap.data()!;
  if (reqData.status !== 'Open') {
    throw new HttpsError('failed-precondition', 'Submissions are closed for this requirement.');
  }
  const mode = reqData.vendorShareMode || 'none';
  if (mode === 'none' || (mode === 'selected' && !(reqData.sharedVendorIds || []).includes(vendorId))) {
    throw new HttpsError('permission-denied', 'This requirement is not shared with your vendor organization.');
  }

  // Enforce optional Max Submissions per Vendor
  if (reqData.maxSubmissionsPerVendor && reqData.maxSubmissionsPerVendor > 0) {
    const existingForVendor = await rootRef
      .collection('vendorSubmissions')
      .where('vendorId', '==', vendorId)
      .where('requirementId', '==', reqSnap.id)
      .get();
    if (existingForVendor.size >= reqData.maxSubmissionsPerVendor) {
      throw new HttpsError('resource-exhausted', `Submission limit reached for this requirement (${reqData.maxSubmissionsPerVendor} per vendor).`);
    }
  }

  // Blind duplicate check across BOTH company candidates & all vendor submissions
  const emailHash = d.candidateEmail ? crypto.createHash('sha256').update(`email:${normalizeEmail(d.candidateEmail)}`).digest('hex') : null;
  const phoneDigits = String(d.candidatePhone || '').replace(/\D/g, '').slice(-10);
  const phoneHash = phoneDigits.length === 10 ? crypto.createHash('sha256').update(`phone:${phoneDigits}`).digest('hex') : null;
  const shaHash = d.fileSha256 ? crypto.createHash('sha256').update(`sha:${d.fileSha256}`).digest('hex') : null;

  for (const h of [shaHash, emailHash, phoneHash].filter(Boolean) as string[]) {
    const dd = await rootRef.collection('submissionDedupeIndex').doc(`${reqSnap.id}__${h}`).get();
    if (dd.exists) {
      throw new HttpsError('already-exists', 'This candidate has already been submitted for this requirement.');
    }
  }

  const now = new Date().toISOString();
  const subId = `vsub_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const candId = `vcand_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const batch = db.batch();

  // Internal candidate stub + resume text for AI screening
  batch.set(rootRef.collection('candidates').doc(candId), {
    companyId,
    name: String(d.candidateName || '').trim(),
    primaryEmail: normalizeEmail(d.candidateEmail || ''),
    primaryPhone: String(d.candidatePhone || ''),
    currentLocation: String(d.currentLocation || ''),
    totalExperienceText: String(d.totalExperienceText || ''),
    keySkills: Array.isArray(d.skills) ? d.skills.slice(0, 40) : [],
    noticePeriodText: String(d.noticePeriodText || ''),
    source: 'resume_upload',
    uploadedBy: reqData.ownerId,
    ownerId: reqData.ownerId,
    isIncomplete: false,
    doNotContact: false,
    resumeStatus: d.resumeStatus || 'no_resume',
    currentResume: {
      version: 1,
      fileName: String(d.resumeFileName || 'resume.pdf'),
      mimeType: String(d.resumeMimeType || 'application/pdf'),
      sizeBytes: Number(d.resumeSizeBytes || 0),
      sha256: String(d.fileSha256 || ''),
      storagePath: String(d.resumeStoragePath || ''),
      uploadedBy: caller.uid,
      uploadedByName: vendor.vendorName,
      uploadedAt: now,
    },
    previousResumes: [],
    createdAt: now,
    updatedAt: now,
  });

  if (d.resumeText) {
    batch.set(rootRef.collection('candidates').doc(candId).collection('resumeTexts').doc('v1'), {
      id: 'v1',
      companyId,
      candidateId: candId,
      ownerId: reqData.ownerId,
      version: 1,
      rawText: String(d.resumeText).slice(0, 200000),
      lowercaseText: String(d.resumeText).toLowerCase().slice(0, 200000),
      extractionStatus: d.resumeStatus || 'indexed',
      updatedAt: now,
    });
  }

  // Company-side submission record (labeled by vendor; AI screening runs here inside company workspace)
  batch.set(rootRef.collection('submissions').doc(subId), {
    companyId,
    requirementId: reqSnap.id,
    requirementJobId: reqData.jobId,
    requirementTitle: reqData.title,
    requirementType: reqData.requirementType || 'IT',
    clientId: reqData.clientId,
    clientCode: reqData.clientCode,
    clientName: reqData.clientName,
    endClientId: reqData.endClientId || null,
    endClientCode: reqData.endClientCode || '',
    endClientName: reqData.endClientName || '',
    candidateId: candId,
    candidateName: String(d.candidateName || '').trim(),
    candidateEmail: normalizeEmail(d.candidateEmail || ''),
    candidatePhone: String(d.candidatePhone || ''),
    noticePeriodText: String(d.noticePeriodText || ''),
    currentLocation: String(d.currentLocation || ''),
    totalExperienceText: String(d.totalExperienceText || ''),
    relevantExperienceText: String(d.relevantExperienceText || ''),
    skills: Array.isArray(d.skills) ? d.skills.slice(0, 40) : [],
    recruiterNotes: String(d.vendorNotes || ''),
    documentTypesPresent: ['Resume'],
    stage: 'Submitted',
    lastStageUpdatedAt: now,
    submittedAt: now,
    createdBy: reqData.ownerId,
    createdByName: vendor.vendorName,
    ownerId: reqData.ownerId,
    teamId: reqData.teamId || '',
    departmentId: reqData.departmentId || '',
    sourceType: 'vendor',
    vendorId,
    vendorName: vendor.vendorName,
    vendorSubmittedByUid: caller.uid,
    vendorSubmittedByName: String(caller.token.name || caller.email),
    resumeFileName: String(d.resumeFileName || ''),
    resumeStoragePath: String(d.resumeStoragePath || ''),
    aiScreeningStatus: d.resumeText ? 'queued' : 'no_readable_text',
    createdAt: now,
    updatedAt: now,
  });

  // Vendor-safe projection (ZERO internal notes, ZERO AI screening fields, ZERO clientProfileNotes)
  const clientDisplay = reqData.revealClientToVendors
    ? reqData.clientName
    : reqData.clientCode || 'Confidential client';
  batch.set(rootRef.collection('vendorSubmissions').doc(subId), {
    id: subId,
    companyId,
    vendorId,
    vendorName: vendor.vendorName,
    requirementId: reqSnap.id,
    requirementJobId: reqData.jobId,
    requirementTitle: reqData.title,
    clientDisplay,
    candidateName: String(d.candidateName || '').trim(),
    candidateEmail: normalizeEmail(d.candidateEmail || ''),
    candidatePhone: String(d.candidatePhone || ''),
    currentCtcText: String(d.currentCtcText || ''),
    expectedCtcText: String(d.expectedCtcText || ''),
    noticePeriodText: String(d.noticePeriodText || ''),
    currentLocation: String(d.currentLocation || ''),
    totalExperienceText: String(d.totalExperienceText || ''),
    relevantExperienceText: String(d.relevantExperienceText || ''),
    skills: Array.isArray(d.skills) ? d.skills.slice(0, 40) : [],
    vendorNotes: String(d.vendorNotes || ''),
    resumeFileName: String(d.resumeFileName || ''),
    resumeMimeType: String(d.resumeMimeType || 'application/pdf'),
    resumeSizeBytes: Number(d.resumeSizeBytes || 0),
    resumeStoragePath: String(d.resumeStoragePath || ''),
    stageDisplay: 'Submitted',
    sharedFeedback: null,
    submittedByUid: caller.uid,
    submittedByName: String(caller.token.name || caller.email),
    submittedAt: now,
    updatedAt: now,
  });

  // Write blind dedupe keys (no vendor or recruiter names stored!)
  for (const h of [shaHash, emailHash, phoneHash].filter(Boolean) as string[]) {
    batch.set(rootRef.collection('submissionDedupeIndex').doc(`${reqSnap.id}__${h}`), {
      companyId,
      requirementId: reqSnap.id,
      candidateId: candId,
      submittedAt: now,
    });
  }

  // Notify requirement owner
  batch.set(companyRef.collection('notifications').doc(`vn_${subId}`), {
    companyId,
    recipientUid: reqData.ownerId,
    title: `New Vendor Submission from ${vendor.vendorName}`,
    message: `${String(d.candidateName || '').trim()} submitted for ${reqData.jobId} (${reqData.title}).`,
    category: 'vendor_submission',
    isRead: false,
    createdAt: now,
  });

  await batch.commit();
  return { ok: true, submissionId: subId, message: 'Candidate submitted successfully.' };
});

// Phase 2C AI Screening & Weekly Summary Cloud Function exports
export {
  screenSubmissionOnCreate,
  screenSubmissionOnResumeReady,
  runAiScreening,
  bulkScreenCandidates,
  weeklyAtsSummary,
} from './aiScreening';

// Phase 6 Digital Marketing & Lead Capture Cloud Function exports
export {
  submitMarketingLead,
  marketingUnsubscribe,
  sendMarketingEmailStep,
} from './marketing';

// Phase 7A Subscription Billing, Razorpay Webhook & Platform Support exports
import { processBillingGracePeriods } from './billingAndSupport';
export {
  createRazorpayOrder,
  razorpayWebhook,
  createSupportTicket,
  replySupportTicket,
  updateSupportTicketStatus,
} from './billingAndSupport';

// Phase 7B Public REST API, Signed Webhooks & Encrypted Integrations exports
export {
  createCompanyApiKey,
  rotateCompanyApiKey,
  revokeCompanyApiKey,
  apiV1,
  createCompanyWebhook,
  testCompanyWebhook,
  deleteCompanyWebhook,
  connectCompanyIntegration,
  disconnectCompanyIntegration,
} from './integrationsAndApi';

// Phase 7C Launch Hardening: Daily Backups, DPDP DSRs & Audit-Log Export
export {
  scheduledDailyFirestoreBackup,
  submitDataSubjectRequest,
  exportCompanyAuditLogs,
} from './launchHardening';

/**
 * 7. SCHEDULED AUTOMATION: PLAN EXPIRY REMINDERS (7/3/1 DAYS), AUTO READ-ONLY,
 *    7-DAY PAYMENT GRACE PERIOD REMINDERS/AUTO-SUSPEND, EXPIRED INVITE CLEANUP,
 *    AND 30-DAY SOFT-DELETED COMPANY ERASURE
 */
export const dailyPlatformMaintenance = onSchedule({ schedule: 'every day 01:00', timeZone: 'Asia/Kolkata', region: REGION }, async () => {
  const now = new Date();
  await processBillingGracePeriods(now);
  const companiesSnap = await db.collection('companies').get();

  for (const docSnap of companiesSnap.docs) {
    const company = docSnap.data();
    const companyId = docSnap.id;

    // 1. Purge soft-deleted companies past 30-day retention
    if (company.status === 'soft_deleted' && company.purgeScheduledAt && new Date(company.purgeScheduledAt) <= now) {
      await permanentlyEraseCompany(companyId);
      await writePlatformAudit('system', 'system@vakya', 'company.auto_purged', `Permanently erased soft-deleted company ${company.name}`, companyId);
      continue;
    }

    // 2. Enforce plan expiry automatically (switch to read-only 'expired')
    if (['trial', 'active'].includes(company.status) && company.planEndDate) {
      const endDate = new Date(company.planEndDate);
      const diffDays = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays <= 0) {
        await docSnap.ref.update({ status: 'expired', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        await writePlatformAudit('system', 'system@vakya', 'plan.auto_expired', `Plan expired for ${company.name}; workspace moved to read-only`, companyId);
      } else if ([7, 3, 1].includes(diffDays)) {
        await writePlatformAudit('system', 'system@vakya', 'plan.expiry_reminder', `Plan expires in ${diffDays} day(s) for ${company.name}`, companyId);
      }
    }
  }
});

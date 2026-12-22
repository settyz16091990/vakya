import * as admin from 'firebase-admin';
import * as crypto from 'crypto';
import { onCall, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const REGION = 'asia-south1';

function getDb() {
  return admin.firestore();
}

function requireCompanyAdmin(req: CallableRequest): { uid: string; email: string; companyId: string } {
  if (!req.auth || !req.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'Please sign in with a verified email address.');
  }
  const companyId = String(req.auth.token.companyId || '');
  if (req.auth.token.role !== 'company_admin' || req.auth.token.status !== 'active' || !companyId) {
    throw new HttpsError('permission-denied', 'Only an active Company Admin can perform this action.');
  }
  return {
    uid: req.auth.uid,
    email: String(req.auth.token.email || '').trim().toLowerCase(),
    companyId,
  };
}

/**
 * 1. DAILY AUTOMATED FIRESTORE BACKUP EXPORT (Requires BACKUP_BUCKET_URI secret/env & IAM export role)
 */
export const scheduledDailyFirestoreBackup = onSchedule(
  { schedule: 'every day 02:30', timeZone: 'Asia/Kolkata', region: REGION },
  async () => {
    const db = getDb();
    const bucketUri = String(process.env.BACKUP_BUCKET_URI || '').trim();
    const backupId = `bkp_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
    if (!bucketUri || !bucketUri.startsWith('gs://')) {
      await db.collection('platform').doc('ops').collection('backups').doc(backupId).set({
        id: backupId,
        status: 'skipped_unconfigured',
        note: 'Configure BACKUP_BUCKET_URI (gs://...) in production project to enable automated exports.',
        createdAt: new Date().toISOString(),
      });
      return;
    }

    try {
      const client = new admin.firestore.v1.FirestoreAdminClient();
      const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || '';
      const databaseName = client.databasePath(projectId, '(default)');
      const [operation] = await client.exportDocuments({
        name: databaseName,
        outputUriPrefix: `${bucketUri.replace(/\/+$/, '')}/firestore/${backupId}`,
        collectionIds: [],
      });
      await db.collection('platform').doc('ops').collection('backups').doc(backupId).set({
        id: backupId,
        status: 'started',
        operationName: operation.name || null,
        outputUriPrefix: `${bucketUri.replace(/\/+$/, '')}/firestore/${backupId}`,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      await db.collection('platform').doc('ops').collection('backups').doc(backupId).set({
        id: backupId,
        status: 'failed',
        error: err instanceof Error ? err.message.slice(0, 400) : 'Backup failed',
        createdAt: new Date().toISOString(),
      });
    }
  }
);

/**
 * 2. RECORD A COMPANY DATA SUBJECT REQUEST (India DPDP: access, correction, deletion, export)
 */
export const submitDataSubjectRequest = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const requestType = String(req.data?.requestType || '').trim();
  const dataPrincipalName = String(req.data?.dataPrincipalName || '').trim().slice(0, 120);
  const dataPrincipalEmail = String(req.data?.dataPrincipalEmail || '').trim().toLowerCase().slice(0, 160);
  const roleType = String(req.data?.roleType || 'other').trim();
  const details = String(req.data?.details || '').trim().slice(0, 2000);

  if (!['access', 'correction', 'deletion', 'export'].includes(requestType)) {
    throw new HttpsError('invalid-argument', 'Invalid data subject request type.');
  }
  if (!dataPrincipalName || !dataPrincipalEmail.includes('@')) {
    throw new HttpsError('invalid-argument', 'Valid name and email are required.');
  }

  const now = new Date();
  const dueDateIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const id = `dsr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const record = {
    id,
    companyId: caller.companyId,
    requestType,
    dataPrincipalName,
    dataPrincipalEmail,
    roleType: ['candidate', 'employee', 'lead', 'contact', 'vendor', 'other'].includes(roleType) ? roleType : 'other',
    details,
    status: 'open',
    dueDateIso,
    createdByUid: caller.uid,
    createdByEmail: caller.email,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  await getDb()
    .collection('companies')
    .doc(caller.companyId)
    .collection('compliance')
    .doc('config')
    .collection('dsrRequests')
    .doc(id)
    .set(record);

  return { ok: true, id, dueDateIso };
});

/**
 * 3. EXPORT COMPANY AUDIT LOGS (Company Admin scoped strictly to own company)
 */
export const exportCompanyAuditLogs = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = requireCompanyAdmin(req);
  const maxRows = Math.min(2000, Math.max(10, Number(req.data?.limit || 500)));
  const snap = await getDb()
    .collection('companies')
    .doc(caller.companyId)
    .collection('auditLogs')
    .orderBy('createdAt', 'desc')
    .limit(maxRows)
    .get();

  const rows = snap.docs.map((d) => {
    const data = d.data() || {};
    const ts = data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : String(data.createdAt || '');
    return {
      id: d.id,
      companyId: caller.companyId,
      actorEmail: String(data.actorEmail || ''),
      action: String(data.action || ''),
      resourceType: String(data.resourceType || ''),
      resourceId: String(data.resourceId || ''),
      summary: String(data.summary || ''),
      createdAt: ts,
    };
  });

  const exportId = `aexp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await getDb()
    .collection('companies')
    .doc(caller.companyId)
    .collection('compliance')
    .doc('config')
    .collection('auditExports')
    .doc(exportId)
    .set({
      id: exportId,
      companyId: caller.companyId,
      exportedByUid: caller.uid,
      exportedByEmail: caller.email,
      rowCount: rows.length,
      createdAt: new Date().toISOString(),
    });

  return { ok: true, exportId, rows };
});

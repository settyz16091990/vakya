import { addDoc, collection } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Append an immutable audit log entry inside companies/{companyId}/auditLogs.
 * Used for every ATS create, edit, status change, deletion, export, and sensitive document view/download.
 */
export async function writeAtsAuditLog(params: {
  companyId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, `companies/${params.companyId}/auditLogs`), {
      companyId: params.companyId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      summary: params.summary.slice(0, 500),
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    // Log technical details strictly to console, never show database errors to end users
    console.error('[Vakya Audit]', err);
  }
}

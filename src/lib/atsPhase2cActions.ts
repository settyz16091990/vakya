import {
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { writeAtsAuditLog } from './atsAudit';
import {
  projectRequirementForVendor,
  projectVendorStageAndFeedback,
} from './atsVendorEngine';
import { db, functions } from './firebase';
import {
  atsPaths,
  type AtsAiRecruiterDecision,
  type AtsRequirementRecord,
  type AtsSettingsRecord,
  type AtsSubmissionRecord,
} from '../types/ats';
import type { CompanyUserRecord } from '../types/vakya';

/**
 * Keeps the vendor-safe requirement projection synchronized with the internal requirement.
 * When a requirement is Closed, On Hold, or Not shared, deletes its projection so it
 * disappears immediately from the Vendor Portal and blocks new vendor submissions.
 */
export async function syncVendorRequirementProjection(
  companyId: string,
  req: AtsRequirementRecord
): Promise<void> {
  const paths = atsPaths(companyId);
  const projRef = doc(db, paths.vendorRequirementDoc(req.id));
  const projection = projectRequirementForVendor(req);
  if (!projection) {
    await deleteDoc(projRef).catch(() => {});
    return;
  }
  await setDoc(projRef, projection);
}

/**
 * Updates shared feedback & projected vendor stage on a vendor submission.
 * Internal notes, AI screening results, and other recruiters remain strictly hidden.
 */
export async function updateVendorSharedFeedback(args: {
  companyId: string;
  submission: AtsSubmissionRecord;
  sharedFeedback: string;
  settings?: AtsSettingsRecord | null;
  currentUser: CompanyUserRecord;
}): Promise<void> {
  const { companyId, submission, sharedFeedback, settings, currentUser } = args;
  const paths = atsPaths(companyId);
  const now = new Date().toISOString();
  const trimmed = sharedFeedback.trim();

  await updateDoc(doc(db, paths.submissionDoc(submission.id)), {
    sharedFeedback: trimmed,
    updatedAt: now,
  });

  if (submission.sourceType === 'vendor' && submission.vendorId) {
    const projected = projectVendorStageAndFeedback(
      { stage: submission.stage, sharedFeedback: trimmed },
      settings?.vendorSharedStages
    );
    await updateDoc(doc(db, paths.vendorSubmissionDoc(submission.id)), {
      stageDisplay: projected.stageDisplay,
      sharedFeedback: projected.sharedFeedback,
      updatedAt: now,
    }).catch(() => {});

    // Notify the vendor submitter about stage/feedback update
    if (submission.vendorSubmittedByUid) {
      const notifRef = doc(db, `companies/${companyId}/notifications/vn_${Date.now()}`);
      await setDoc(notifRef, {
        companyId,
        recipientUid: submission.vendorSubmittedByUid,
        title: `Update on ${submission.candidateName}`,
        message: `Stage: ${projected.stageDisplay}${trimmed ? ` — ${trimmed.slice(0, 140)}` : ''}`,
        category: 'vendor_submission_update',
        isRead: false,
        createdAt: now,
      }).catch(() => {});
    }
  }

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: 'ats.vendor_submission.feedback_shared',
    resourceType: 'submission',
    resourceId: submission.id,
    summary: `Updated vendor-shared feedback for ${submission.candidateName}`,
  });
}

/**
 * Triggers server-side AI screening via Cloud Function using a secure server secret.
 * Returns a plain-language status if Cloud Functions are not yet deployed on this plan.
 */
export async function triggerManualAiScreening(args: {
  companyId: string;
  submissionId: string;
  forceRerun?: boolean;
}): Promise<{ ok: boolean; status?: string; message: string; score?: number | null }> {
  try {
    const fn = httpsCallable(functions, 'runAiScreening');
    const res = (await fn(args)) as {
      data?: { ok?: boolean; status?: string; message?: string; score?: number | null };
    };
    return {
      ok: Boolean(res.data?.ok),
      status: res.data?.status,
      score: res.data?.score ?? null,
      message: res.data?.message || 'AI screening completed.',
    };
  } catch (err: unknown) {
    const msg = (err as { message?: string })?.message || '';
    if (msg.toLowerCase().includes('quota')) {
      return {
        ok: false,
        status: 'quota_reached',
        message: 'Monthly AI screening quota reached for your company plan.',
      };
    }
    return {
      ok: false,
      status: 'unavailable',
      message:
        'AI screening runs securely on Vakya Cloud Functions using a server-side secret. Deploy Cloud Functions on your Firebase project to run live screening.',
    };
  }
}

/**
 * Triggers bulk AI screening of multiple candidates against one requirement (ranked results).
 */
export async function triggerBulkAiScreening(args: {
  companyId: string;
  requirementId: string;
  candidateIds: string[];
}): Promise<{
  ok: boolean;
  message: string;
  results: {
    candidateId: string;
    status: string;
    score: number | null;
    recommendation: string | null;
    summary: string;
  }[];
}> {
  try {
    const fn = httpsCallable(functions, 'bulkScreenCandidates');
    const res = (await fn(args)) as {
      data?: {
        ok?: boolean;
        message?: string;
        results?: {
          candidateId: string;
          status: string;
          score: number | null;
          recommendation: string | null;
          summary: string;
        }[];
      };
    };
    return {
      ok: Boolean(res.data?.ok),
      message: res.data?.message || 'Bulk screening complete.',
      results: res.data?.results || [],
    };
  } catch {
    return {
      ok: false,
      message:
        'Bulk AI screening runs exclusively in Vakya Cloud Functions using a server-side secret. Deploy Cloud Functions to execute live screening.',
      results: [],
    };
  }
}

/**
 * Records the human recruiter's decision (Agree or Override with note) on an AI screening report.
 * The AI result NEVER automatically changes stages, rejects, or submits candidates.
 */
export async function recordAiRecruiterDecision(args: {
  companyId: string;
  submissionId: string;
  reportId?: string | null;
  decision: AtsAiRecruiterDecision;
  note: string;
  currentUser: CompanyUserRecord;
}): Promise<void> {
  const { companyId, submissionId, reportId, decision, note, currentUser } = args;
  const paths = atsPaths(companyId);
  const now = new Date().toISOString();
  const trimmedNote = note.trim();

  await updateDoc(doc(db, paths.submissionDoc(submissionId)), {
    aiRecruiterDecision: decision,
    aiRecruiterDecisionNote: trimmedNote,
    aiRecruiterDecidedBy: currentUser.uid,
    aiRecruiterDecidedAt: now,
    updatedAt: now,
  });

  if (reportId) {
    await updateDoc(doc(db, paths.screeningReportDoc(submissionId, reportId)), {
      recruiterDecision: decision,
      recruiterDecisionNote: trimmedNote,
      recruiterDecidedBy: currentUser.uid,
      recruiterDecidedAt: now,
    }).catch(() => {});
  }

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: `ats.ai_screening.decision_${decision}`,
    resourceType: 'submission',
    resourceId: submissionId,
    summary: `Recruiter recorded "${decision}" decision on AI screening${trimmedNote ? `: ${trimmedNote.slice(0, 120)}` : ''}`,
  });
}

/**
 * Submits a vendor candidate securely through the `submitVendorCandidate` Cloud Function.
 * Enforces Open requirement, vendor share visibility, max submissions per vendor,
 * and blind cross-company/cross-vendor duplicate protection.
 */
export async function callSubmitVendorCandidate(payload: {
  companyId: string;
  requirementId: string;
  candidateName: string;
  candidateEmail?: string;
  candidatePhone?: string;
  currentCtcText?: string;
  expectedCtcText?: string;
  noticePeriodText?: string;
  currentLocation?: string;
  totalExperienceText?: string;
  relevantExperienceText?: string;
  skills: string[];
  vendorNotes?: string;
  resumeFileName: string;
  resumeMimeType: string;
  resumeSizeBytes: number;
  resumeStoragePath: string;
  fileSha256: string;
  resumeText?: string;
  resumeStatus: 'indexed' | 'scanned_no_text' | 'unreadable_doc';
}): Promise<{ ok: boolean; submissionId?: string; message: string }> {
  try {
    const fn = httpsCallable(functions, 'submitVendorCandidate');
    const res = (await fn(payload)) as {
      data?: { ok?: boolean; submissionId?: string; message?: string };
    };
    return {
      ok: Boolean(res.data?.ok),
      submissionId: res.data?.submissionId,
      message: res.data?.message || 'Candidate submitted successfully.',
    };
  } catch (err: unknown) {
    const msg = (err as { message?: string })?.message || '';
    if (msg.includes('already been submitted')) {
      return { ok: false, message: 'This candidate has already been submitted for this requirement.' };
    }
    if (msg.includes('limit')) {
      return { ok: false, message: msg };
    }
    return {
      ok: false,
      message:
        'Vendor submissions are validated securely via Vakya Cloud Functions. Please ensure Cloud Functions are deployed for live submission.',
    };
  }
}

/**
 * Manages Vendor Admin inviting their own vendor recruiters (respecting Admin-set seat limit).
 */
export async function callInviteVendorRecruiter(payload: {
  name: string;
  email: string;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const fn = httpsCallable(functions, 'inviteVendorRecruiter');
    const res = (await fn(payload)) as { data?: { ok?: boolean; message?: string } };
    return { ok: Boolean(res.data?.ok), message: res.data?.message || 'Vendor recruiter invited.' };
  } catch (err: unknown) {
    const msg = (err as { message?: string })?.message || '';
    return {
      ok: false,
      message: msg || 'Vendor team invitations run securely via Vakya Cloud Functions.',
    };
  }
}

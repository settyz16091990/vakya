import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  atsPaths,
  type AtsCandidateDocType,
  type AtsCandidateRecord,
  type AtsInterviewMode,
  type AtsInterviewRecord,
  type AtsInterviewReminderRecord,
  type AtsRequirementRecord,
  type AtsSettingsRecord,
  type AtsSubmissionRecord,
} from '../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../types/vakya';
import { writeAtsAuditLog } from './atsAudit';
import {
  buildSubmissionDedupeId,
  computeInterviewReminders,
  istDateTimeToUtcIso,
  isSubmissionLocked,
} from './atsPhase2bEngine';
import { MAX_ATS_FILE_BYTES, parseIndianSalaryToAnnualInr } from './atsParser';
import { db, storage } from './firebase';

export const DUPLICATE_SUBMISSION_MSG =
  'This candidate has already been submitted for this requirement';

export interface SubmitCandidateInput {
  companyId: string;
  currentUser: CompanyUserRecord;
  claims: AuthClaims;
  requirement: AtsRequirementRecord;
  candidate: AtsCandidateRecord;
  settings?: AtsSettingsRecord | null;
  currentCtcText?: string;
  expectedCtcText?: string;
  noticePeriodText?: string;
  currentLocation?: string;
  totalExperienceText?: string;
  relevantExperienceText?: string;
  skills?: string[];
  recruiterNotes?: string;
  attachedFiles?: { docType: AtsCandidateDocType; customTypeName?: string; file: File }[];
}

export interface SubmitCandidateResult {
  ok: boolean;
  submissionId?: string;
  error?: string;
  isDuplicate?: boolean;
}

export async function createInAppNotification(params: {
  companyId: string;
  recipientUid: string;
  title: string;
  message: string;
  category?: string;
}): Promise<void> {
  try {
    const notifRef = doc(collection(db, `companies/${params.companyId}/notifications`));
    await setDoc(notifRef, {
      companyId: params.companyId,
      recipientUid: params.recipientUid,
      title: params.title.slice(0, 155),
      message: params.message.slice(0, 590),
      category: params.category || 'ats',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking: notification failure must never abort core workflow
  }
}

export async function submitCandidateToRequirement(
  input: SubmitCandidateInput
): Promise<SubmitCandidateResult> {
  const { companyId, currentUser, claims, requirement, candidate, settings } = input;
  const paths = atsPaths(companyId);

  if (requirement.status !== 'Open') {
    return {
      ok: false,
      error: `Cannot submit candidates because ${requirement.jobId} is currently ${requirement.status}. Only Open requirements accept submissions.`,
    };
  }

  // 1. Blind company-wide duplicate check (NEVER exposes another recruiter's name or record)
  const dedupeKey = buildSubmissionDedupeId(requirement.id, candidate.id);
  const dedupeRef = doc(db, paths.submissionDedupeDoc(requirement.id, candidate.id));
  const existingDedupe = await getDoc(dedupeRef).catch(() => null);
  const lockDays = settings?.duplicateLockPeriodDays ?? 0;

  if (existingDedupe?.exists()) {
    const submittedAt = String(existingDedupe.data()?.submittedAt || '');
    if (isSubmissionLocked(submittedAt, lockDays)) {
      return {
        ok: false,
        isDuplicate: true,
        error: DUPLICATE_SUBMISSION_MSG,
      };
    }
  }

  const now = new Date().toISOString();
  const initialStage = settings?.pipelineStages?.[0] || 'Submitted';

  // 2. Upload any newly attached documents to candidate's documents subcollection (original untouched)
  const docTypesSet = new Set<AtsCandidateDocType>();
  if (candidate.currentResume) docTypesSet.add('Resume');
  (candidate.restrictedDocTypes || []).forEach((dt) => {
    if (dt === 'PAN Card' || dt === 'Aadhaar Card') docTypesSet.add(dt);
  });

  // Also check existing visible docs for badge accuracy
  try {
    const existingDocsSnap = await getDocs(collection(db, paths.candidateDocuments(candidate.id)));
    existingDocsSnap.docs.forEach((d) => {
      const dt = d.data()?.documentType as AtsCandidateDocType | undefined;
      if (dt) docTypesSet.add(dt);
    });
  } catch {
    // Ignore if restricted docs cannot be listed by this user
  }

  if (input.attachedFiles && input.attachedFiles.length > 0) {
    for (const item of input.attachedFiles) {
      if (item.file.size > MAX_ATS_FILE_BYTES) {
        return {
          ok: false,
          error: `File "${item.file.name}" exceeds the 2 MB upload limit.`,
        };
      }
      const docRef = doc(collection(db, paths.candidateDocuments(candidate.id)));
      const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const sPath = paths.storageCandidateDoc(candidate.id, docRef.id, 1, safeName);
      const isSensitive = item.docType === 'PAN Card' || item.docType === 'Aadhaar Card';
      await uploadBytes(storageRef(storage, sPath), item.file, {
        contentType: item.file.type || 'application/octet-stream',
        customMetadata: {
          companyId,
          ownerId: candidate.ownerId,
          teamId: candidate.teamId || '',
          departmentId: candidate.departmentId || '',
          isSensitive: isSensitive ? 'true' : 'false',
        },
      });
      await setDoc(docRef, {
        companyId,
        candidateId: candidate.id,
        ownerId: candidate.ownerId,
        teamId: candidate.teamId || '',
        departmentId: candidate.departmentId || '',
        documentType: item.docType,
        customTypeName: item.docType === 'Other' ? (item.customTypeName || 'Other').trim() : '',
        isSensitive,
        fileName: item.file.name,
        mimeType: item.file.type || 'application/octet-stream',
        sizeBytes: item.file.size,
        version: 1,
        storagePath: sPath,
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        createdAt: now,
      });
      docTypesSet.add(item.docType);
    }
  }

  const hasCtc = Boolean(input.currentCtcText?.trim() || input.expectedCtcText?.trim());
  const subRef = doc(collection(db, paths.submissions));

  const submissionPayload: Omit<AtsSubmissionRecord, 'id'> = {
    companyId,
    requirementId: requirement.id,
    requirementJobId: requirement.jobId,
    requirementTitle: requirement.title,
    clientId: requirement.clientId,
    clientCode: requirement.clientCode,
    clientName: requirement.clientName,
    endClientId: requirement.endClientId || null,
    endClientCode: requirement.endClientCode || '',
    endClientName: requirement.endClientName || '',
    candidateId: candidate.id,
    candidateName: candidate.name,
    candidateEmail: candidate.primaryEmail || '',
    candidatePhone: candidate.primaryPhone || '',
    hasSalaryOnFile: hasCtc || Boolean(candidate.hasSalaryOnFile),
    noticePeriodText: (input.noticePeriodText ?? candidate.noticePeriodText ?? '').trim(),
    currentLocation: (input.currentLocation ?? candidate.currentLocation ?? '').trim(),
    totalExperienceText: (
      input.totalExperienceText ??
      candidate.totalExperienceText ??
      (candidate.totalExperienceYears != null ? `${candidate.totalExperienceYears} yrs` : '')
    ).trim(),
    relevantExperienceText: (input.relevantExperienceText || '').trim(),
    skills: (input.skills && input.skills.length > 0 ? input.skills : candidate.keySkills || []).slice(0, 50),
    recruiterNotes: (input.recruiterNotes ?? candidate.notes ?? '').trim(),
    documentTypesPresent: Array.from(docTypesSet),
    stage: initialStage,
    stageReason: '',
    lastStageUpdatedAt: now,
    submittedAt: now,
    createdBy: currentUser.uid,
    createdByName: currentUser.name,
    ownerId: currentUser.uid,
    teamId: claims.teamId || currentUser.teamId || '',
    departmentId: claims.departmentId || currentUser.departmentId || '',
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(subRef, submissionPayload);

  // 3. Blind dedupe index entry (contains zero recruiter info!)
  await setDoc(dedupeRef, {
    companyId,
    requirementId: requirement.id,
    candidateId: candidate.id,
    submittedAt: now,
  });

  // 4. Split CTC subcollection if entered
  if (hasCtc) {
    await setDoc(doc(db, paths.submissionSalaryDoc(subRef.id)), {
      companyId,
      submissionId: subRef.id,
      ownerId: currentUser.uid,
      teamId: claims.teamId || currentUser.teamId || '',
      departmentId: claims.departmentId || currentUser.departmentId || '',
      currentCtcText: (input.currentCtcText || '').trim(),
      currentCtcAnnualInr: parseIndianSalaryToAnnualInr(input.currentCtcText || ''),
      expectedCtcText: (input.expectedCtcText || '').trim(),
      expectedCtcAnnualInr: parseIndianSalaryToAnnualInr(input.expectedCtcText || ''),
      updatedAt: now,
    });
  }

  // 5. Initial stage history entry
  const histRef = doc(collection(db, paths.submissionStageHistory(subRef.id)));
  await setDoc(histRef, {
    companyId,
    submissionId: subRef.id,
    requirementId: requirement.id,
    candidateId: candidate.id,
    ownerId: currentUser.uid,
    teamId: claims.teamId || currentUser.teamId || '',
    departmentId: claims.departmentId || currentUser.departmentId || '',
    fromStage: null,
    toStage: initialStage,
    comment: 'Candidate submitted',
    reason: '',
    changedBy: currentUser.uid,
    changedByName: currentUser.name,
    changedAt: now,
  });

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: 'ats.submission.created',
    resourceType: 'ats_submission',
    resourceId: subRef.id,
    summary: `Submitted ${candidate.name} to ${requirement.jobId} (${requirement.title})`,
  });

  // Keep reference to dedupeKey clean for callers
  void dedupeKey;
  return { ok: true, submissionId: subRef.id };
}

export async function moveSubmissionStage(params: {
  companyId: string;
  submission: AtsSubmissionRecord;
  toStage: string;
  comment?: string;
  reason?: string;
  currentUser: CompanyUserRecord;
  users: CompanyUserRecord[];
}): Promise<void> {
  const { companyId, submission, toStage, comment, reason, currentUser, users } = params;
  if (!toStage || submission.stage === toStage) return;

  const paths = atsPaths(companyId);
  const now = new Date().toISOString();

  await updateDoc(doc(db, paths.submissionDoc(submission.id)), {
    stage: toStage,
    stageReason: (reason || '').trim(),
    lastStageUpdatedAt: now,
    updatedAt: now,
  });

  const histRef = doc(collection(db, paths.submissionStageHistory(submission.id)));
  await setDoc(histRef, {
    companyId,
    submissionId: submission.id,
    requirementId: submission.requirementId,
    candidateId: submission.candidateId,
    ownerId: submission.ownerId,
    teamId: submission.teamId || '',
    departmentId: submission.departmentId || '',
    fromStage: submission.stage,
    toStage,
    comment: (comment || '').trim(),
    reason: (reason || '').trim(),
    changedBy: currentUser.uid,
    changedByName: currentUser.name,
    changedAt: now,
  });

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: 'ats.pipeline.stage_changed',
    resourceType: 'ats_submission',
    resourceId: submission.id,
    summary: `Moved ${submission.candidateName} (${submission.requirementJobId}) from ${submission.stage} to ${toStage}${reason ? ` · Reason: ${reason}` : ''}`,
  });

  // Notify submission owner and their reporting manager
  const notifyUids = new Set<string>();
  if (submission.ownerId) notifyUids.add(submission.ownerId);
  const ownerUser = users.find((u) => u.uid === submission.ownerId);
  if (ownerUser?.reportingManagerUid) notifyUids.add(ownerUser.reportingManagerUid);

  await Promise.all(
    Array.from(notifyUids).map((uid) =>
      createInAppNotification({
        companyId,
        recipientUid: uid,
        title: `Pipeline update: ${submission.candidateName}`,
        message: `${currentUser.name} moved ${submission.candidateName} for ${submission.requirementJobId} (${submission.requirementTitle}) from ${submission.stage} to ${toStage}.${comment ? ` Note: ${comment}` : ''}`,
        category: 'ats_pipeline',
      })
    )
  );
}

/**
 * Deletes ONLY the submission, its split salary, pipeline stage history, comments,
 * submission dedupe key, and linked interviews/reminders.
 * NEVER touches the candidate, resumes, or candidate documents!
 */
export async function deleteSubmissionCleanly(params: {
  companyId: string;
  submission: AtsSubmissionRecord;
  currentUser: CompanyUserRecord;
}): Promise<void> {
  const { companyId, submission, currentUser } = params;
  const paths = atsPaths(companyId);

  // 1. Delete stageHistory & comments subcollections
  const [histSnap, commSnap] = await Promise.all([
    getDocs(collection(db, paths.submissionStageHistory(submission.id))).catch(() => null),
    getDocs(collection(db, paths.submissionComments(submission.id))).catch(() => null),
  ]);

  const batch = writeBatch(db);
  histSnap?.docs.forEach((d) => batch.delete(d.ref));
  commSnap?.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(doc(db, paths.submissionSalaryDoc(submission.id)));
  batch.delete(doc(db, paths.submissionDedupeDoc(submission.requirementId, submission.candidateId)));
  batch.delete(doc(db, paths.submissionDoc(submission.id)));
  await batch.commit();

  // 2. Delete linked interviews & reminders (scoped to this submission)
  try {
    const intSnap = await getDocs(
      query(collection(db, paths.interviews), where('submissionId', '==', submission.id))
    );
    for (const intDoc of intSnap.docs) {
      await deleteDoc(intDoc.ref).catch(() => {});
    }
    const remSnap = await getDocs(
      query(collection(db, paths.interviewReminders), where('submissionId', '==', submission.id))
    );
    for (const remDoc of remSnap.docs) {
      await deleteDoc(remDoc.ref).catch(() => {});
    }
  } catch {
    // Non-blocking cleanup
  }

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: 'ats.submission.deleted',
    resourceType: 'ats_submission',
    resourceId: submission.id,
    summary: `Deleted submission for ${submission.candidateName} on ${submission.requirementJobId} (candidate profile and documents retained)`,
  });
}

export async function scheduleOrUpdateInterview(params: {
  companyId: string;
  submission: AtsSubmissionRecord;
  existingInterview?: AtsInterviewRecord | null;
  scheduledDateYmd: string;
  scheduledTimeHm: string;
  round: string;
  mode: AtsInterviewMode;
  meetingLinkOrLocation?: string;
  interviewerName?: string;
  interviewerContact?: string;
  instructions?: string;
  currentUser: CompanyUserRecord;
}): Promise<string> {
  const {
    companyId,
    submission,
    existingInterview,
    scheduledDateYmd,
    scheduledTimeHm,
    round,
    mode,
    meetingLinkOrLocation,
    interviewerName,
    interviewerContact,
    instructions,
    currentUser,
  } = params;

  const paths = atsPaths(companyId);
  const now = new Date().toISOString();
  const scheduledAtIso = istDateTimeToUtcIso(scheduledDateYmd, scheduledTimeHm);
  const targetRef = existingInterview
    ? doc(db, paths.interviewDoc(existingInterview.id))
    : doc(collection(db, paths.interviews));

  const payload: Omit<AtsInterviewRecord, 'id'> = {
    companyId,
    submissionId: submission.id,
    requirementId: submission.requirementId,
    requirementJobId: submission.requirementJobId,
    requirementTitle: submission.requirementTitle,
    clientId: submission.clientId,
    clientCode: submission.clientCode,
    clientName: submission.clientName,
    candidateId: submission.candidateId,
    candidateName: submission.candidateName,
    candidatePhone: submission.candidatePhone || '',
    candidateEmail: submission.candidateEmail || '',
    scheduledDateYmd,
    scheduledTimeHm,
    scheduledAtIso,
    round: round.trim() || 'Round 1',
    mode,
    meetingLinkOrLocation: (meetingLinkOrLocation || '').trim(),
    interviewerName: (interviewerName || '').trim(),
    interviewerContact: (interviewerContact || '').trim(),
    instructions: (instructions || '').trim(),
    status: existingInterview ? 'Rescheduled' : 'Scheduled',
    cancelReason: '',
    outcome: existingInterview?.outcome || null,
    rating: existingInterview?.rating || null,
    feedback: existingInterview?.feedback || '',
    ownerId: submission.ownerId,
    createdBy: existingInterview?.createdBy || currentUser.uid,
    createdByName: existingInterview?.createdByName || currentUser.name,
    teamId: submission.teamId || '',
    departmentId: submission.departmentId || '',
    createdAt: existingInterview?.createdAt || now,
    updatedAt: now,
  };

  if (existingInterview) {
    await updateDoc(targetRef, payload);
  } else {
    await setDoc(targetRef, payload);
  }

  // Create/refresh automatic 24-hour and 1-hour reminders (email reminder records + in-app notifications)
  const reminderSlots = computeInterviewReminders(scheduledAtIso);
  for (const slot of reminderSlots) {
    const remId = `${targetRef.id}_${slot.offsetHours}h`;
    const remPayload: Omit<AtsInterviewReminderRecord, 'id'> = {
      companyId,
      interviewId: targetRef.id,
      submissionId: submission.id,
      candidateName: submission.candidateName,
      requirementTitle: submission.requirementTitle,
      recipientUid: submission.ownerId,
      ownerId: submission.ownerId,
      teamId: submission.teamId || '',
      departmentId: submission.departmentId || '',
      offsetHours: slot.offsetHours,
      remindAtIso: slot.remindAtIso,
      channel: 'in_app_and_email',
      status: 'scheduled',
      createdAt: now,
    };
    await setDoc(doc(db, paths.interviewReminderDoc(remId)), remPayload);
  }

  await createInAppNotification({
    companyId,
    recipientUid: submission.ownerId,
    title: `${existingInterview ? 'Interview rescheduled' : 'Interview scheduled'}: ${submission.candidateName}`,
    message: `${round} (${mode}) on ${scheduledDateYmd} at ${scheduledTimeHm} IST for ${submission.requirementJobId}. 24-hour and 1-hour reminders are active.`,
    category: 'ats_interview',
  });

  await writeAtsAuditLog({
    companyId,
    actorUid: currentUser.uid,
    actorEmail: currentUser.email,
    action: existingInterview ? 'ats.interview.rescheduled' : 'ats.interview.scheduled',
    resourceType: 'ats_interview',
    resourceId: targetRef.id,
    summary: `${existingInterview ? 'Rescheduled' : 'Scheduled'} ${round} (${mode}) for ${submission.candidateName} on ${scheduledDateYmd} ${scheduledTimeHm} IST`,
  });

  return targetRef.id;
}

import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import {
  AlertTriangle,
  Award,
  Calendar,
  Clock,
  Download,
  FileText,
  Lock,
  MessageSquare,
  Send,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { moveSubmissionStage } from '../../lib/atsPhase2bActions';
import { updateVendorSharedFeedback } from '../../lib/atsPhase2cActions';
import {
  daysSinceStageUpdate,
  formatDateTimeIst,
  isSubmissionStale,
} from '../../lib/atsPhase2bEngine';
import { db, storage } from '../../lib/firebase';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateDocumentRecord,
  type AtsCandidateRecord,
  type AtsSettingsRecord,
  type AtsStageHistoryRecord,
  type AtsSubmissionCommentRecord,
  type AtsSubmissionRecord,
  type AtsSubmissionSalaryRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { AtsAiScoreBadge } from './AtsAiScoreBadge';
import { AtsScreeningReportPanel } from './AtsScreeningReportPanel';

interface AtsSubmissionSidebarProps {
  submission: AtsSubmissionRecord | null;
  candidate?: AtsCandidateRecord | null;
  onClose: () => void;
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  users: CompanyUserRecord[];
  readOnly: boolean;
  settings?: AtsSettingsRecord | null;
  onScheduleInterview?: (sub: AtsSubmissionRecord) => void;
  onManagePlacement?: (sub: AtsSubmissionRecord) => void;
}

const OFFER_TRIGGER_STAGES = new Set(['Offer Released', 'Offer Accepted', 'Joined']);

export const AtsSubmissionSidebar: React.FC<AtsSubmissionSidebarProps> = ({
  submission,
  candidate,
  onClose,
  companyId,
  claims,
  currentUser,
  users,
  readOnly,
  settings,
  onScheduleInterview,
  onManagePlacement,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canMove = !readOnly && hasPermission(claims, 'ats.pipeline.move');
  const canEdit = !readOnly && hasPermission(claims, 'ats.submissions.edit');
  const canSchedule = !readOnly && hasPermission(claims, 'ats.interviews.manage');
  const canPlacement = !readOnly && hasPermission(claims, 'ats.placements.manage');
  const canViewSalary = hasPermission(claims, 'ats.salary.view');
  const canViewSensitiveDocs = hasPermission(claims, 'ats.documents.view_sensitive');
  const canViewScreening = hasPermission(claims, 'ats.screening.view');
  const canRunScreening = !readOnly && hasPermission(claims, 'ats.screening.run');

  const allStages = useMemo(() => {
    const main = settings?.pipelineStages?.length
      ? settings.pipelineStages
      : [...DEFAULT_ATS_PIPELINE_STAGES];
    const outcome = settings?.outcomeStages?.length
      ? settings.outcomeStages
      : [...ATS_OUTCOME_STAGES];
    return [...main, ...outcome.filter((s) => !main.includes(s))];
  }, [settings]);

  const outcomeSet = useMemo(
    () => new Set(settings?.outcomeStages?.length ? settings.outcomeStages : ATS_OUTCOME_STAGES),
    [settings]
  );

  const [tab, setTab] = useState<'timeline' | 'screening' | 'resume' | 'details'>('timeline');
  const [sharedFeedbackDraft, setSharedFeedbackDraft] = useState('');
  const [savingSharedFeedback, setSavingSharedFeedback] = useState(false);
  const [history, setHistory] = useState<AtsStageHistoryRecord[]>([]);
  const [comments, setComments] = useState<AtsSubmissionCommentRecord[]>([]);
  const [salary, setSalary] = useState<AtsSubmissionSalaryRecord | null>(null);
  const [candDocs, setCandDocs] = useState<AtsCandidateDocumentRecord[]>([]);
  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [docDownloadBusy, setDocDownloadBusy] = useState<string | null>(null);

  const [pendingStage, setPendingStage] = useState('');
  const [stageReason, setStageReason] = useState('');
  const [stageComment, setStageComment] = useState('');
  const [movingStage, setMovingStage] = useState(false);

  const [newComment, setNewComment] = useState('');
  const [savingComment, setSavingComment] = useState(false);

  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!submission) return;
    setTab('timeline');
    setPendingStage('');
    setStageReason('');
    setStageComment('');
    setStatusMsg(null);
    setNotesDraft(submission.recruiterNotes || '');
    setSharedFeedbackDraft(submission.sharedFeedback || '');
    setSalary(null);
    setResumeUrl(null);
    setCandDocs([]);

    const unsubHist = onSnapshot(
      query(collection(db, paths.submissionStageHistory(submission.id)), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as AtsStageHistoryRecord), id: d.id }))
          .sort((a, b) => (b.changedAt || '').localeCompare(a.changedAt || ''));
        setHistory(list);
      },
      () => {}
    );

    const unsubComm = onSnapshot(
      query(collection(db, paths.submissionComments(submission.id)), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as AtsSubmissionCommentRecord), id: d.id }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setComments(list);
      },
      () => {}
    );

    if (canViewSalary && submission.hasSalaryOnFile) {
      void getDoc(doc(db, paths.submissionSalaryDoc(submission.id)))
        .then((snap) => {
          if (snap.exists()) setSalary(snap.data() as AtsSubmissionSalaryRecord);
        })
        .catch(() => {});
    }

    const unsubDocs = onSnapshot(
      query(collection(db, paths.candidateDocuments(submission.candidateId)), limit(100)),
      (snap) => {
        setCandDocs(
          snap.docs
            .map((d) => ({ ...(d.data() as AtsCandidateDocumentRecord), id: d.id }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        );
      },
      () => {}
    );

    if (candidate?.currentResume?.storagePath) {
      void getDownloadURL(storageRef(storage, candidate.currentResume.storagePath))
        .then((url) => setResumeUrl(url))
        .catch(() => setResumeUrl(null));
    }

    return () => {
      unsubHist();
      unsubComm();
      unsubDocs();
    };
  }, [submission, candidate, paths, canViewSalary]);

  if (!submission) return null;

  const staleDays = settings?.staleSubmissionDays ?? 7;
  const stale = isSubmissionStale(submission.lastStageUpdatedAt, submission.stage, staleDays);
  const daysInStage = daysSinceStageUpdate(submission.lastStageUpdatedAt);

  const handleStageApply = async (targetStage: string, reason?: string, comment?: string) => {
    if (!canMove || !targetStage || targetStage === submission.stage) return;
    setMovingStage(true);
    setStatusMsg(null);
    try {
      await moveSubmissionStage({
        companyId,
        submission,
        toStage: targetStage,
        reason,
        comment,
        currentUser,
        users,
      });
      setPendingStage('');
      setStageReason('');
      setStageComment('');
      setStatusMsg(`Moved to ${targetStage}.`);
      if (OFFER_TRIGGER_STAGES.has(targetStage) && canPlacement && onManagePlacement) {
        onManagePlacement({ ...submission, stage: targetStage });
      }
    } catch {
      setStatusMsg('Could not update stage right now.');
    } finally {
      setMovingStage(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || readOnly) return;
    setSavingComment(true);
    try {
      const cRef = doc(collection(db, paths.submissionComments(submission.id)));
      await setDoc(cRef, {
        companyId,
        submissionId: submission.id,
        ownerId: submission.ownerId,
        teamId: submission.teamId || '',
        departmentId: submission.departmentId || '',
        authorUid: currentUser.uid,
        authorName: currentUser.name,
        body: newComment.trim(),
        createdAt: new Date().toISOString(),
      });
      setNewComment('');
    } finally {
      setSavingComment(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!canEdit) return;
    setSavingNotes(true);
    try {
      await updateDoc(doc(db, paths.submissionDoc(submission.id)), {
        recruiterNotes: notesDraft.trim(),
        updatedAt: new Date().toISOString(),
      });
      setStatusMsg('Recruiter notes updated.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDownloadCandidateDoc = async (docRec: AtsCandidateDocumentRecord) => {
    if (docRec.isSensitive && !canViewSensitiveDocs) return;
    setDocDownloadBusy(docRec.id);
    try {
      const url = await getDownloadURL(storageRef(storage, docRec.storagePath));
      const a = document.createElement('a');
      a.href = url;
      a.download = docRec.fileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDocDownloadBusy(null);
    }
  };

  const isPdfResume = candidate?.currentResume?.mimeType?.includes('pdf') ||
    candidate?.currentResume?.fileName?.toLowerCase().endsWith('.pdf');

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/40"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[11px] text-slate-500">
                {submission.requirementJobId} · {submission.clientCode} - {submission.clientName}
                {submission.endClientName ? ` → ${submission.endClientName}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-slate-100 truncate">
                  {submission.candidateName}
                </h3>
                {submission.sourceType === 'vendor' && submission.vendorName && (
                  <span className="inline-flex items-center gap-1 rounded bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 text-[10px] font-semibold text-[#0F294A] dark:text-sky-300">
                    <Store className="h-3 w-3" />
                    Vendor: {submission.vendorName}
                  </span>
                )}
                {canViewScreening && (
                  <AtsAiScoreBadge
                    score={submission.aiScore}
                    recommendation={submission.aiRecommendation}
                    status={submission.aiScreeningStatus}
                    compact
                  />
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                {submission.requirementTitle} · Submitted by {submission.createdByName} on {formatDateTimeIst(submission.submittedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close submission drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Stage Bar + Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {canMove ? (
                <select
                  value={pendingStage || submission.stage}
                  disabled={movingStage}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next === submission.stage) {
                      setPendingStage('');
                      return;
                    }
                    if (outcomeSet.has(next)) {
                      setPendingStage(next);
                    } else {
                      void handleStageApply(next);
                    }
                  }}
                  aria-label="Move submission stage"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold"
                >
                  {allStages.map((st) => (
                    <option key={st} value={st}>
                      Stage: {st}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-semibold text-[#0F294A] dark:text-sky-300">
                  Stage: {submission.stage}
                </span>
              )}

              {stale && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Stale · {daysInStage}d without update
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {canSchedule && onScheduleInterview && (
                <button
                  type="button"
                  onClick={() => onScheduleInterview(submission)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Schedule Interview
                </button>
              )}
              {canPlacement && onManagePlacement && (
                <button
                  type="button"
                  onClick={() => onManagePlacement(submission)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Award className="h-3.5 w-3.5" />
                  Placement
                </button>
              )}
            </div>
          </div>

          {/* Reason prompt when moving to Rejected / On Hold / Dropped Out */}
          {pendingStage && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Moving to &ldquo;{pendingStage}&rdquo; — Reason required
              </p>
              <input
                type="text"
                value={stageReason}
                onChange={(e) => setStageReason(e.target.value)}
                placeholder="Reason (e.g., Candidate declined, Budget mismatch, Client paused)"
                className="w-full rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
              <input
                type="text"
                value={stageComment}
                onChange={(e) => setStageComment(e.target.value)}
                placeholder="Optional comment..."
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingStage('');
                    setStageReason('');
                    setStageComment('');
                  }}
                  className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!stageReason.trim() || movingStage}
                  onClick={() => void handleStageApply(pendingStage, stageReason, stageComment)}
                  className="rounded bg-[#0F294A] dark:bg-sky-600 px-3 py-1 font-semibold text-white disabled:opacity-40"
                >
                  Confirm Move
                </button>
              </div>
            </div>
          )}

          {statusMsg && (
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              {statusMsg}
            </p>
          )}
        </div>

        {/* Drawer Sub-tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-5 text-xs overflow-x-auto">
          {[
            { id: 'timeline' as const, label: `Timeline (${history.length})` },
            ...(canViewScreening
              ? [{ id: 'screening' as const, label: 'AI Screening' }]
              : []),
            { id: 'resume' as const, label: 'Resume & Docs' },
            { id: 'details' as const, label: 'Details' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1 px-3 py-2.5 font-medium border-b-2 transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.id === 'screening' && <Sparkles className="h-3 w-3" />}
              {t.label}
            </button>
          ))}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {tab === 'timeline' && (
            <>
              {/* Stage History Timeline */}
              <section className="space-y-2.5">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  Stage History
                </h4>
                {history.length === 0 ? (
                  <p className="text-slate-500">No stage transitions logged yet.</p>
                ) : (
                  <ol className="space-y-2.5 border-l border-slate-200 dark:border-slate-800 ml-2 pl-4">
                    {history.map((h) => (
                      <li key={h.id} className="relative">
                        <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#0F294A] dark:bg-sky-500" />
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {h.fromStage ? `${h.fromStage} → ${h.toStage}` : `Submitted (${h.toStage})`}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatDateTimeIst(h.changedAt)} · by {h.changedByName}
                        </p>
                        {h.reason && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                            Reason: {h.reason}
                          </p>
                        )}
                        {h.comment && (
                          <p className="text-slate-700 dark:text-slate-300 mt-0.5">{h.comment}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {/* Comments Feed */}
              <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Comments ({comments.length})
                </h4>
                {!readOnly && (
                  <form onSubmit={handleAddComment} className="flex gap-2">
                    <input
                      type="text"
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      placeholder="Add a comment or client feedback note..."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                    />
                    <button
                      type="submit"
                      disabled={savingComment || !newComment.trim()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Post
                    </button>
                  </form>
                )}
                {comments.length === 0 ? (
                  <p className="text-slate-500">No comments yet.</p>
                ) : (
                  <div className="space-y-2">
                    {comments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {c.authorName}
                          </span>
                          <span className="tabular-nums">{formatDateTimeIst(c.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                          {c.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'screening' && canViewScreening && (
            <AtsScreeningReportPanel
              companyId={companyId}
              submission={submission}
              claims={claims}
              currentUser={currentUser}
              readOnly={readOnly}
            />
          )}

          {tab === 'resume' && (
            <div className="space-y-4">
              {/* Original Resume Viewer */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    Original Resume
                  </h4>
                  {resumeUrl && candidate?.currentResume && (
                    <a
                      href={resumeUrl}
                      download={candidate.currentResume.fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3 w-3" />
                      Download Original
                    </a>
                  )}
                </div>

                {!candidate?.currentResume ? (
                  <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-slate-500">
                    No resume uploaded on this candidate profile yet.
                  </p>
                ) : isPdfResume && resumeUrl ? (
                  <iframe
                    src={resumeUrl}
                    title={`Resume for ${submission.candidateName}`}
                    className="w-full h-[360px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50"
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {candidate.currentResume.fileName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Stored untouched (v{candidate.currentResume.version}) · Click &ldquo;Download Original&rdquo; above to view.
                    </p>
                  </div>
                )}
              </section>

              {/* Candidate Documents */}
              <section className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">
                  Documents ({candDocs.length})
                </h4>
                {candDocs.length === 0 ? (
                  <p className="text-slate-500">No additional documents uploaded.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                    {candDocs.map((d) => {
                      const blocked = d.isSensitive && !canViewSensitiveDocs;
                      return (
                        <div key={d.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {d.documentType === 'Other' && d.customTypeName
                                ? d.customTypeName
                                : d.documentType}
                              {!blocked && (
                                <span className="font-normal text-slate-500"> · {d.fileName}</span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Uploaded {formatDateIndia(d.createdAt)}
                              {d.uploadedByName ? ` by ${d.uploadedByName}` : ''}
                            </p>
                          </div>
                          {blocked ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <Lock className="h-3 w-3" />
                              Restricted
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={docDownloadBusy === d.id}
                              onClick={() => void handleDownloadCandidateDoc(d)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Download className="h-3 w-3" />
                              Download
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'details' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <div>
                  <p className="text-[11px] text-slate-500">Current CTC</p>
                  <p className="font-semibold tabular-nums mt-0.5">
                    {canViewSalary
                      ? salary?.currentCtcText ||
                        (salary?.currentCtcAnnualInr ? formatINR(salary.currentCtcAnnualInr) : '—')
                      : 'Restricted'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Expected CTC</p>
                  <p className="font-semibold tabular-nums mt-0.5">
                    {canViewSalary
                      ? salary?.expectedCtcText ||
                        (salary?.expectedCtcAnnualInr ? formatINR(salary.expectedCtcAnnualInr) : '—')
                      : 'Restricted'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Notice Period</p>
                  <p className="font-medium mt-0.5">{submission.noticePeriodText || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Current Location</p>
                  <p className="font-medium mt-0.5">{submission.currentLocation || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Total Experience</p>
                  <p className="font-medium mt-0.5">{submission.totalExperienceText || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Relevant Experience</p>
                  <p className="font-medium mt-0.5">{submission.relevantExperienceText || '—'}</p>
                </div>
              </div>

              <div>
                <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">Skills</p>
                <p className="text-slate-600 dark:text-slate-300">
                  {submission.skills?.length ? submission.skills.join(' · ') : '—'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Recruiter Notes
                </label>
                <textarea
                  rows={4}
                  disabled={!canEdit}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-60"
                />
                {canEdit && (
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => void handleSaveNotes()}
                    className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 font-semibold text-white"
                  >
                    {savingNotes ? 'Saving...' : 'Save Notes'}
                  </button>
                )}
              </div>
              {submission.sourceType === 'vendor' && (
                <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    Feedback Shared with Vendor ({submission.vendorName || 'Vendor'})
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Only this note and allowed pipeline stage are visible in the vendor portal. Internal notes and AI screening results are never shared.
                  </p>
                  <textarea
                    rows={3}
                    disabled={readOnly}
                    value={sharedFeedbackDraft}
                    onChange={(e) => setSharedFeedbackDraft(e.target.value)}
                    placeholder="Optional feedback note to share back with the vendor..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-60"
                  />
                  {!readOnly && (
                    <button
                      type="button"
                      disabled={savingSharedFeedback}
                      onClick={async () => {
                        setSavingSharedFeedback(true);
                        try {
                          await updateVendorSharedFeedback({
                            companyId,
                            submission,
                            sharedFeedback: sharedFeedbackDraft.trim(),
                            settings,
                            currentUser,
                          });
                          setStatusMsg('Vendor-shared feedback updated.');
                        } finally {
                          setSavingSharedFeedback(false);
                        }
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {savingSharedFeedback ? 'Saving...' : 'Share Feedback with Vendor'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};

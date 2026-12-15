import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  List,
  Plus,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { moveSubmissionStage, scheduleOrUpdateInterview } from '../../lib/atsPhase2bActions';
import {
  addDaysToYmd,
  buildCandidateInterviewMessage,
  toIstYmd,
} from '../../lib/atsPhase2bEngine';
import { db } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsInterviewMode,
  type AtsInterviewOutcome,
  type AtsInterviewRecord,
  type AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsInterviewsViewProps {
  companyId: string;
  companyName: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  users: CompanyUserRecord[];
  readOnly: boolean;
  interviews: AtsInterviewRecord[];
  submissions: AtsSubmissionRecord[];
  initialScheduleSubmission?: AtsSubmissionRecord | null;
  onClearInitialSchedule?: () => void;
  onSelectSubmission?: (sub: AtsSubmissionRecord) => void;
}

const DEFAULT_OUTCOME_STAGE_MAP: Record<AtsInterviewOutcome, string> = {
  Selected: 'Selected',
  Rejected: 'Rejected',
  'Next round': 'Interview Round 2',
  'On hold': 'On Hold',
};

function formatTime12h(hm: string): string {
  const [hStr, mStr] = (hm || '10:00').split(':');
  const h24 = parseInt(hStr || '10', 10);
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${mStr || '00'} ${ampm} IST`;
}

export const AtsInterviewsView: React.FC<AtsInterviewsViewProps> = ({
  companyId,
  companyName,
  claims,
  currentUser,
  users,
  readOnly,
  interviews,
  submissions,
  initialScheduleSubmission,
  onClearInitialSchedule,
  onSelectSubmission,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canManage = !readOnly && hasPermission(claims, 'ats.interviews.manage');
  const canMovePipeline = !readOnly && hasPermission(claims, 'ats.pipeline.move');

  const todayIst = useMemo(() => toIstYmd(new Date()), []);
  const [viewMode, setViewMode] = useState<'list' | 'day' | 'week'>('list');
  const [anchorYmd, setAnchorYmd] = useState(todayIst);
  const [statusFilter, setStatusFilter] = useState<'All' | 'Scheduled' | 'Rescheduled' | 'Completed' | 'Cancelled'>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Schedule / Reschedule Modal state
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editingInterview, setEditingInterview] = useState<AtsInterviewRecord | null>(null);
  const [selSubId, setSelSubId] = useState('');
  const [intDate, setIntDate] = useState(todayIst);
  const [intTime, setIntTime] = useState('11:00');
  const [intRound, setIntRound] = useState('Round 1');
  const [intMode, setIntMode] = useState<AtsInterviewMode>('Video');
  const [intLinkLoc, setIntLinkLoc] = useState('');
  const [intInterviewerName, setIntInterviewerName] = useState('');
  const [intInterviewerContact, setIntInterviewerContact] = useState('');
  const [intInstructions, setIntInstructions] = useState('');
  const [savingInt, setSavingInt] = useState(false);

  // Cancel Modal
  const [cancelTarget, setCancelTarget] = useState<AtsInterviewRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Record Outcome Modal
  const [outcomeTarget, setOutcomeTarget] = useState<AtsInterviewRecord | null>(null);
  const [outcomeVal, setOutcomeVal] = useState<AtsInterviewOutcome>('Selected');
  const [outcomeRating, setOutcomeRating] = useState<number>(4);
  const [outcomeFeedback, setOutcomeFeedback] = useState('');
  const [autoUpdateStage, setAutoUpdateStage] = useState(true);
  const [targetStage, setTargetStage] = useState('Selected');
  const [savingOutcome, setSavingOutcome] = useState(false);

  useEffect(() => {
    if (!initialScheduleSubmission) return;
    openScheduleModal(initialScheduleSubmission, null);
    onClearInitialSchedule?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialScheduleSubmission]);

  const openScheduleModal = (
    sub?: AtsSubmissionRecord | null,
    existing?: AtsInterviewRecord | null
  ) => {
    setEditingInterview(existing || null);
    setSelSubId(existing?.submissionId || sub?.id || submissions[0]?.id || '');
    setIntDate(existing?.scheduledDateYmd || todayIst);
    setIntTime(existing?.scheduledTimeHm || '11:00');
    setIntRound(existing?.round || 'Round 1');
    setIntMode(existing?.mode || 'Video');
    setIntLinkLoc(existing?.meetingLinkOrLocation || '');
    setIntInterviewerName(existing?.interviewerName || '');
    setIntInterviewerContact(existing?.interviewerContact || '');
    setIntInstructions(existing?.instructions || '');
    setScheduleOpen(true);
  };

  const handleSaveInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const sub = submissions.find((s) => s.id === selSubId);
    if (!sub) return;
    setSavingInt(true);
    try {
      await scheduleOrUpdateInterview({
        companyId,
        submission: sub,
        existingInterview: editingInterview,
        scheduledDateYmd: intDate,
        scheduledTimeHm: intTime,
        round: intRound,
        mode: intMode,
        meetingLinkOrLocation: intLinkLoc,
        interviewerName: intInterviewerName,
        interviewerContact: intInterviewerContact,
        instructions: intInstructions,
        currentUser,
      });
      setFeedback(
        `${editingInterview ? 'Rescheduled' : 'Scheduled'} ${intRound} for ${sub.candidateName}. Automatic 24-hour and 1-hour reminders created.`
      );
      setScheduleOpen(false);
    } catch {
      setFeedback('Could not save interview right now.');
    } finally {
      setSavingInt(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!canManage || !cancelTarget) return;
    setCancelling(true);
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.interviewDoc(cancelTarget.id)), {
        status: 'Cancelled',
        cancelReason: cancelReason.trim() || 'Cancelled by recruiter',
        updatedAt: now,
      });
      // Cancel scheduled reminders
      const remSnap = await getDocs(
        query(collection(db, paths.interviewReminders), where('interviewId', '==', cancelTarget.id))
      ).catch(() => null);
      if (remSnap) {
        await Promise.all(
          remSnap.docs.map((d) => updateDoc(d.ref, { status: 'cancelled' }).catch(() => {}))
        );
      }
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.interview.cancelled',
        resourceType: 'ats_interview',
        resourceId: cancelTarget.id,
        summary: `Cancelled ${cancelTarget.round} for ${cancelTarget.candidateName} (${cancelReason.trim() || 'No reason'})`,
      });
      setFeedback(`Cancelled interview for ${cancelTarget.candidateName}.`);
      setCancelTarget(null);
      setCancelReason('');
    } finally {
      setCancelling(false);
    }
  };

  const openOutcomeModal = (iv: AtsInterviewRecord) => {
    setOutcomeTarget(iv);
    const defaultOutcome: AtsInterviewOutcome = iv.outcome || 'Selected';
    setOutcomeVal(defaultOutcome);
    setOutcomeRating(iv.rating || 4);
    setOutcomeFeedback(iv.feedback || '');
    setAutoUpdateStage(canMovePipeline);
    setTargetStage(DEFAULT_OUTCOME_STAGE_MAP[defaultOutcome]);
  };

  const handleSaveOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !outcomeTarget) return;
    setSavingOutcome(true);
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.interviewDoc(outcomeTarget.id)), {
        status: 'Completed',
        outcome: outcomeVal,
        rating: outcomeRating,
        feedback: outcomeFeedback.trim(),
        updatedAt: now,
      });

      let stageNotice = '';
      if (autoUpdateStage && canMovePipeline && targetStage) {
        const sub = submissions.find((s) => s.id === outcomeTarget.submissionId);
        if (sub && sub.stage !== targetStage) {
          await moveSubmissionStage({
            companyId,
            submission: sub,
            toStage: targetStage,
            comment: `Interview (${outcomeTarget.round}) outcome: ${outcomeVal}${outcomeFeedback.trim() ? ` — ${outcomeFeedback.trim()}` : ''}`,
            reason: outcomeVal === 'Rejected' || outcomeVal === 'On hold' ? outcomeFeedback.trim() || outcomeVal : '',
            currentUser,
            users,
          });
          stageNotice = ` Pipeline updated to "${targetStage}".`;
        }
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.interview.outcome_recorded',
        resourceType: 'ats_interview',
        resourceId: outcomeTarget.id,
        summary: `Recorded ${outcomeTarget.round} outcome (${outcomeVal}, ${outcomeRating}/5) for ${outcomeTarget.candidateName}`,
      });
      setFeedback(`Outcome saved for ${outcomeTarget.candidateName}.${stageNotice}`);
      setOutcomeTarget(null);
    } finally {
      setSavingOutcome(false);
    }
  };

  const handleCopyMessage = async (iv: AtsInterviewRecord) => {
    const msg = buildCandidateInterviewMessage(iv, companyName);
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(iv.id);
      setTimeout(() => setCopiedId((prev) => (prev === iv.id ? null : prev)), 2500);
    } catch {
      setFeedback('Could not copy to clipboard automatically.');
    }
  };

  const interviewsToday = useMemo(
    () =>
      interviews
        .filter((i) => i.scheduledDateYmd === todayIst && i.status !== 'Cancelled')
        .sort((a, b) => a.scheduledTimeHm.localeCompare(b.scheduledTimeHm)),
    [interviews, todayIst]
  );

  const filteredInterviews = useMemo(() => {
    return interviews
      .filter((i) => (statusFilter === 'All' ? true : i.status === statusFilter))
      .sort((a, b) => (a.scheduledAtIso || '').localeCompare(b.scheduledAtIso || ''));
  }, [interviews, statusFilter]);

  const weekDays = useMemo(() => {
    const [y, m, d] = anchorYmd.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const monday = addDaysToYmd(anchorYmd, mondayOffset);
    return Array.from({ length: 7 }, (_, i) => addDaysToYmd(monday, i));
  }, [anchorYmd]);

  return (
    <div className="space-y-4">
      {/* Interviews Today Widget */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              Interviews Today ({formatDateIndia(todayIst)} · IST)
            </h3>
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-mono tabular-nums font-semibold">
              {interviewsToday.length}
            </span>
          </div>
          {canManage && (
            <button
              type="button"
              disabled={submissions.length === 0}
              onClick={() => openScheduleModal(null, null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule Interview
            </button>
          )}
        </div>

        {interviewsToday.length === 0 ? (
          <p className="text-xs text-slate-500">
            No interviews scheduled for today within your visibility scope.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {interviewsToday.map((iv) => (
              <div
                key={iv.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#0F294A] dark:text-sky-300 tabular-nums">
                    {formatTime12h(iv.scheduledTimeHm)}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {iv.round} · {iv.mode}
                  </span>
                </div>
                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {iv.candidateName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {iv.requirementJobId} · {iv.requirementTitle} ({iv.clientCode})
                </p>
                <div className="flex items-center gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage(iv)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedId === iv.id ? 'Copied!' : 'Copy Candidate Msg'}
                  </button>
                  {canManage && iv.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => openOutcomeModal(iv)}
                      className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline ml-auto"
                    >
                      Record Outcome
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* View Switcher (List / Day Calendar / Week Calendar) + Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium ${
                viewMode === 'list' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium ${
                viewMode === 'day' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              Day
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium ${
                viewMode === 'week' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              Week
            </button>
          </div>

          {viewMode !== 'list' && (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAnchorYmd(addDaysToYmd(anchorYmd, viewMode === 'day' ? -1 : -7))}
                className="rounded border border-slate-300 dark:border-slate-700 p-1.5 bg-white dark:bg-slate-900"
                aria-label="Previous period"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorYmd(todayIst)}
                className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 bg-white dark:bg-slate-900 font-medium"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setAnchorYmd(addDaysToYmd(anchorYmd, viewMode === 'day' ? 1 : 7))}
                className="rounded border border-slate-300 dark:border-slate-700 p-1.5 bg-white dark:bg-slate-900"
                aria-label="Next period"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums ml-1">
                {viewMode === 'day'
                  ? formatDateIndia(anchorYmd)
                  : `${formatDateIndia(weekDays[0])} – ${formatDateIndia(weekDays[6])}`}
              </span>
            </div>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
        >
          <option value="All">Status: All</option>
          <option value="Scheduled">Scheduled</option>
          <option value="Rescheduled">Rescheduled</option>
          <option value="Completed">Completed</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* List View */}
      {viewMode === 'list' && (
        filteredInterviews.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
            <CalendarIcon className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No interviews scheduled yet</p>
            <p className="text-xs text-slate-500">
              Schedule an interview from any submission or click &ldquo;Schedule Interview&rdquo; above. 24-hour and 1-hour reminders are created automatically.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <th className="px-3 py-2.5 font-semibold">Date &amp; Time (IST)</th>
                    <th className="px-3 py-2.5 font-semibold">Candidate &amp; Requirement</th>
                    <th className="px-3 py-2.5 font-semibold">Round &amp; Mode</th>
                    <th className="px-3 py-2.5 font-semibold">Interviewer / Link</th>
                    <th className="px-3 py-2.5 font-semibold">Status &amp; Outcome</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredInterviews.map((iv) => (
                    <tr key={iv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatDateIndia(iv.scheduledDateYmd)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatTime12h(iv.scheduledTimeHm)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            const sub = submissions.find((s) => s.id === iv.submissionId);
                            if (sub) onSelectSubmission?.(sub);
                          }}
                          className="font-semibold text-[#0F294A] dark:text-sky-300 hover:underline text-left"
                        >
                          {iv.candidateName}
                        </button>
                        <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                          {iv.requirementJobId} · {iv.requirementTitle} · {iv.clientCode}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{iv.round}</div>
                        <div className="text-[11px] text-slate-500">{iv.mode} · 24h &amp; 1h reminders</div>
                      </td>
                      <td className="px-3 py-2.5 max-w-[200px]">
                        <div className="truncate">{iv.interviewerName || '—'}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {iv.meetingLinkOrLocation || iv.interviewerContact || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{iv.status}</div>
                        {iv.outcome && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            {iv.outcome} {iv.rating ? `· ${iv.rating}/5` : ''}
                          </div>
                        )}
                        {iv.cancelReason && (
                          <div className="text-[11px] text-red-600 dark:text-red-400 truncate max-w-[160px]">
                            {iv.cancelReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(iv)}
                            className="text-[#1D4ED8] dark:text-sky-400 hover:underline"
                          >
                            {copiedId === iv.id ? 'Copied' : 'Copy Msg'}
                          </button>
                          {canManage && iv.status !== 'Cancelled' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openOutcomeModal(iv)}
                                className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
                              >
                                Outcome
                              </button>
                              <button
                                type="button"
                                onClick={() => openScheduleModal(null, iv)}
                                className="text-slate-600 dark:text-slate-300 hover:underline"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget(iv);
                                  setCancelReason('');
                                }}
                                className="text-red-600 dark:text-red-400 hover:underline"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Calendar Day View */}
      {viewMode === 'day' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
          {filteredInterviews.filter((i) => i.scheduledDateYmd === anchorYmd).length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No interviews scheduled on {formatDateIndia(anchorYmd)}.
            </p>
          ) : (
            filteredInterviews
              .filter((i) => i.scheduledDateYmd === anchorYmd)
              .map((iv) => (
                <div
                  key={iv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs"
                >
                  <div className="flex items-center gap-4">
                    <span className="font-mono font-bold text-[#0F294A] dark:text-sky-300 tabular-nums w-24">
                      {formatTime12h(iv.scheduledTimeHm)}
                    </span>
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {iv.candidateName} — {iv.round} ({iv.mode})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {iv.requirementJobId} · {iv.requirementTitle} · {iv.clientName}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyMessage(iv)}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium"
                    >
                      {copiedId === iv.id ? 'Copied!' : 'Copy Msg'}
                    </button>
                    {canManage && iv.status !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => openOutcomeModal(iv)}
                        className="rounded bg-[#0F294A] dark:bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        Outcome
                      </button>
                    )}
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {/* Calendar Week View */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
          {weekDays.map((ymd) => {
            const dayItems = filteredInterviews.filter((i) => i.scheduledDateYmd === ymd);
            const isToday = ymd === todayIst;
            return (
              <div
                key={ymd}
                className={`rounded-xl border p-2.5 min-h-[190px] space-y-2 ${
                  isToday
                    ? 'border-[#0F294A] dark:border-sky-500 bg-blue-50/30 dark:bg-sky-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5 text-[11px]">
                  <span className="font-semibold tabular-nums">{formatDateIndia(ymd)}</span>
                  <span className="font-mono text-slate-400 tabular-nums">{dayItems.length}</span>
                </div>
                {dayItems.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-4 text-center">—</p>
                ) : (
                  dayItems.map((iv) => (
                    <button
                      key={iv.id}
                      type="button"
                      onClick={() => openOutcomeModal(iv)}
                      className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2 text-[11px] hover:border-[#0F294A]/50"
                    >
                      <p className="font-mono font-semibold text-[#0F294A] dark:text-sky-300 tabular-nums">
                        {formatTime12h(iv.scheduledTimeHm)}
                      </p>
                      <p className="font-semibold truncate">{iv.candidateName}</p>
                      <p className="text-[10px] text-slate-500 truncate">{iv.round} · {iv.mode}</p>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Schedule / Reschedule Interview Modal */}
      <Modal
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title={editingInterview ? 'Reschedule Interview' : 'Schedule Interview'}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveInterview} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold mb-1">Submission *</label>
            <select
              required
              disabled={Boolean(editingInterview)}
              value={selSubId}
              onChange={(e) => setSelSubId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-60"
            >
              <option value="">Select submission...</option>
              {submissions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.candidateName} — {s.requirementJobId} ({s.requirementTitle} · {s.clientCode})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Date (IST) *</label>
              <input
                type="date"
                required
                value={intDate}
                onChange={(e) => setIntDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Time (IST, 24h) *</label>
              <input
                type="time"
                required
                value={intTime}
                onChange={(e) => setIntTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Round *</label>
              <input
                type="text"
                required
                value={intRound}
                onChange={(e) => setIntRound(e.target.value)}
                placeholder="e.g., Round 1, Technical, Managerial, HR, Final"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Mode *</label>
              <select
                value={intMode}
                onChange={(e) => setIntMode(e.target.value as AtsInterviewMode)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="Video">Video</option>
                <option value="Phone">Phone</option>
                <option value="In-person">In-person</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">
              {intMode === 'In-person' ? 'Office Location / Address' : 'Meeting Link / Dial-in Details'}
            </label>
            <input
              type="text"
              value={intLinkLoc}
              onChange={(e) => setIntLinkLoc(e.target.value)}
              placeholder={intMode === 'In-person' ? 'Client office address' : 'https://meet... or phone bridge'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Interviewer Name</label>
              <input
                type="text"
                value={intInterviewerName}
                onChange={(e) => setIntInterviewerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Interviewer Contact</label>
              <input
                type="text"
                value={intInterviewerContact}
                onChange={(e) => setIntInterviewerContact(e.target.value)}
                placeholder="Email or phone"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Instructions for Candidate</label>
            <textarea
              rows={2}
              value={intInstructions}
              onChange={(e) => setIntInstructions(e.target.value)}
              placeholder="Documents to carry, coding test prep, joining 10 minutes early..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <p className="text-[11px] text-slate-500">
            Automatic 24-hour and 1-hour reminders (in-app &amp; scheduled email records) will be created when saved.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setScheduleOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingInt}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {savingInt ? 'Saving...' : editingInterview ? 'Save Reschedule' : 'Schedule Interview'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Cancel Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel Interview"
      >
        <div className="space-y-3.5 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            Cancel <strong>{cancelTarget?.round}</strong> for <strong>{cancelTarget?.candidateName}</strong>? Scheduled reminders will also be cancelled.
          </p>
          <div>
            <label className="block font-medium mb-1">Reason</label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g., Panel unavailable, Candidate withdrew"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Keep
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleConfirmCancel()}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700"
            >
              <XCircle className="h-3.5 w-3.5" />
              {cancelling ? 'Cancelling...' : 'Cancel Interview'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Record Interview Outcome Modal */}
      <Modal
        open={Boolean(outcomeTarget)}
        onClose={() => setOutcomeTarget(null)}
        title={`Record Outcome — ${outcomeTarget?.candidateName || ''}`}
      >
        <form onSubmit={handleSaveOutcome} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Outcome *</label>
              <select
                value={outcomeVal}
                onChange={(e) => {
                  const v = e.target.value as AtsInterviewOutcome;
                  setOutcomeVal(v);
                  setTargetStage(DEFAULT_OUTCOME_STAGE_MAP[v]);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="Selected">Selected</option>
                <option value="Next round">Next round</option>
                <option value="On hold">On hold</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Rating (1–5)</label>
              <div className="flex items-center gap-1 pt-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setOutcomeRating(n)}
                    className={`p-1 ${n <= outcomeRating ? 'text-amber-500' : 'text-slate-300 dark:text-slate-700'}`}
                    aria-label={`Rate ${n} out of 5`}
                  >
                    <Star className="h-4 w-4 fill-current" />
                  </button>
                ))}
                <span className="ml-1 font-mono tabular-nums text-slate-500">{outcomeRating}/5</span>
              </div>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Interviewer Feedback</label>
            <textarea
              rows={3}
              value={outcomeFeedback}
              onChange={(e) => setOutcomeFeedback(e.target.value)}
              placeholder="Technical strengths, communication, gaps, next steps..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          {canMovePipeline && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoUpdateStage}
                  onChange={(e) => setAutoUpdateStage(e.target.checked)}
                />
                Automatically update submission pipeline stage
              </label>
              {autoUpdateStage && (
                <select
                  value={targetStage}
                  onChange={(e) => setTargetStage(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                >
                  <option value="Interview Round 2">Interview Round 2</option>
                  <option value="Final Round">Final Round</option>
                  <option value="Selected">Selected</option>
                  <option value="Offer Released">Offer Released</option>
                  <option value="On Hold">On Hold</option>
                  <option value="Rejected">Rejected</option>
                </select>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOutcomeTarget(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingOutcome}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingOutcome ? 'Saving...' : 'Save Outcome'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

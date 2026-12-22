import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  History,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  getAiScoreBand,
  getAiStatusDisplayLabel,
} from '../../lib/aiScreeningEngine';
import {
  recordAiRecruiterDecision,
  triggerManualAiScreening,
} from '../../lib/atsPhase2cActions';
import { formatDateTimeIst } from '../../lib/atsPhase2bEngine';
import { db } from '../../lib/firebase';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsAiRecruiterDecision,
  type AtsAiScreeningReportRecord,
  type AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';

interface AtsScreeningReportPanelProps {
  companyId: string;
  submission: AtsSubmissionRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
}

export const AtsScreeningReportPanel: React.FC<AtsScreeningReportPanelProps> = ({
  companyId,
  submission,
  claims,
  currentUser,
  readOnly,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canRun = !readOnly && (hasPermission(claims, 'ats.screening.run') || hasPermission(claims, 'ats.submissions.view'));
  const canView = hasPermission(claims, 'ats.screening.view') || hasPermission(claims, 'ats.submissions.view');

  const [reports, setReports] = useState<AtsAiScreeningReportRecord[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [busyRun, setBusyRun] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [decision, setDecision] = useState<AtsAiRecruiterDecision>(
    submission.aiRecruiterDecision || 'agree'
  );
  const [decisionNote, setDecisionNote] = useState(submission.aiRecruiterDecisionNote || '');
  const [savingDecision, setSavingDecision] = useState(false);

  useEffect(() => {
    setDecision(submission.aiRecruiterDecision || 'agree');
    setDecisionNote(submission.aiRecruiterDecisionNote || '');
  }, [submission.id, submission.aiRecruiterDecision, submission.aiRecruiterDecisionNote]);

  useEffect(() => {
    if (!canView) return;
    const unsub = onSnapshot(
      query(collection(db, paths.screeningReports(submission.id)), limit(25)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as AtsAiScreeningReportRecord), id: d.id }))
          .sort((a, b) => (b.screenedAt || '').localeCompare(a.screenedAt || ''));
        setReports(list);
        setSelectedReportId((prev) => (prev && list.some((r) => r.id === prev) ? prev : list[0]?.id || null));
      },
      () => {}
    );
    return () => unsub();
  }, [canView, paths, submission.id]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
        Your designation does not have permission to view AI screening reports.
      </div>
    );
  }

  const activeReport = reports.find((r) => r.id === selectedReportId) || reports[0] || null;
  const result = activeReport?.result || null;
  const scoreBand = getAiScoreBand(result?.score ?? submission.aiScore);

  const handleRunScreening = async (forceRerun: boolean) => {
    setBusyRun(true);
    setStatusMsg(null);
    const res = await triggerManualAiScreening({
      companyId,
      submissionId: submission.id,
      forceRerun,
    });
    setStatusMsg(res.message);
    setBusyRun(false);
  };

  const handleCopyQuestions = async () => {
    if (!result?.interviewQuestions?.length) return;
    const text = result.interviewQuestions
      .map((q, idx) => `${idx + 1}. ${q.question}\n   Purpose: ${q.purpose}`)
      .join('\n\n');
    await navigator.clipboard?.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleSaveDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (decision === 'override' && !decisionNote.trim()) {
      setStatusMsg('Please add a brief note when overriding the AI recommendation.');
      return;
    }
    setSavingDecision(true);
    setStatusMsg(null);
    try {
      await recordAiRecruiterDecision({
        companyId,
        submissionId: submission.id,
        reportId: activeReport?.id || null,
        decision,
        note: decisionNote,
        currentUser,
      });
      setStatusMsg('Human recruiter decision saved.');
    } catch {
      setStatusMsg('Could not save your decision right now.');
    } finally {
      setSavingDecision(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              AI Screening Report
            </p>
            <p className="text-[11px] text-slate-500">
              Status: {getAiStatusDisplayLabel(submission.aiScreeningStatus)} · PII redacted before processing · Human decides
            </p>
          </div>
        </div>
        {canRun && (
          <button
            type="button"
            disabled={busyRun}
            onClick={() => void handleRunScreening(Boolean(activeReport))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyRun ? 'animate-spin' : ''}`} />
            {activeReport ? 'Re-run Screening' : 'Screen Now'}
          </button>
        )}
      </div>

      {statusMsg && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300">
          {statusMsg}
        </div>
      )}

      {/* History Switcher */}
      {reports.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <History className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          {reports.map((rep, idx) => (
            <button
              key={rep.id}
              type="button"
              onClick={() => setSelectedReportId(rep.id)}
              className={`rounded-md border px-2.5 py-1 text-[11px] whitespace-nowrap ${
                (activeReport?.id === rep.id)
                  ? 'border-[#0F294A] dark:border-sky-400 bg-[#0F294A]/5 text-[#0F294A] dark:text-sky-300 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              Run #{reports.length - idx} · {rep.result?.score ? `${rep.result.score}/10` : rep.status} · {rep.model}
            </button>
          ))}
        </div>
      )}

      {!result ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
          <p className="font-semibold text-slate-800 dark:text-slate-200">
            {getAiStatusDisplayLabel(submission.aiScreeningStatus)}
          </p>
          <p className="text-[11px] text-slate-500 max-w-sm mx-auto leading-relaxed">
            {submission.aiScreeningStatus === 'no_readable_text'
              ? 'This resume appears to be scanned or has no readable text layer. AI screening is skipped cleanly without blocking the pipeline.'
              : submission.aiScreeningStatus === 'waiting_for_resume_text'
                ? 'Resume text is still being indexed. Screening will start automatically once text is ready.'
                : 'No completed AI screening report yet for this submission. Click Screen Now once Cloud Functions are deployed.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Score & Recommendation Summary */}
          <div className={`rounded-lg border p-4 space-y-2 ${scoreBand.bgClass} ${scoreBand.borderClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className={`text-2xl font-bold tabular-nums ${scoreBand.colorClass}`}>
                  {result.score}/10
                </span>
                <div>
                  <p className={`text-sm font-bold ${scoreBand.colorClass}`}>
                    Recommendation: {result.recommendation}
                  </p>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300">
                    {result.recommendationReason}
                  </p>
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-600 dark:text-slate-400">
                <p>{activeReport?.model} · {activeReport?.promptVersion}</p>
                <p>{formatDateTimeIst(activeReport?.screenedAt)}</p>
                {activeReport?.totalTokens ? <p>{activeReport.totalTokens.toLocaleString('en-IN')} tokens</p> : null}
              </div>
            </div>
            <p className="text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed pt-1 border-t border-current/15">
              <strong>Justification:</strong> {result.scoreJustification}
            </p>
          </div>

          {/* Executive Summary */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">Summary</h4>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{result.summary}</p>
          </section>

          {/* Must-Have Matches */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <h4 className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" /> Must-Have Matches ({result.mustHaveMatches.length})
            </h4>
            {result.mustHaveMatches.length === 0 ? (
              <p className="text-slate-500">No explicit must-have matches cited in resume text.</p>
            ) : (
              <ul className="space-y-1.5">
                {result.mustHaveMatches.map((m, i) => (
                  <li key={i} className="rounded bg-emerald-50/60 dark:bg-emerald-950/30 p-2">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{m.requirement}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">Evidence: {m.evidence}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Gaps & Red Flags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <h4 className="font-semibold text-amber-700 dark:text-amber-400">Gaps ({result.gaps.length})</h4>
              {result.gaps.length === 0 ? (
                <p className="text-slate-500">None flagged.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                  {result.gaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              )}
            </section>
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <h4 className="font-semibold text-red-700 dark:text-red-400 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> Red Flags ({result.redFlags.length})
              </h4>
              {result.redFlags.length === 0 ? (
                <p className="text-slate-500">No red flags detected.</p>
              ) : (
                <ul className="space-y-1.5">
                  {result.redFlags.map((rf, i) => (
                    <li key={i} className="rounded bg-red-50/60 dark:bg-red-950/30 p-2">
                      <span className="font-semibold">{rf.type}:</span> {rf.detail}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* To Verify & Missing Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                To Verify (Not Stated in Resume)
              </h4>
              {result.toVerify.length === 0 ? (
                <p className="text-slate-500">Nothing unstated.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                  {result.toVerify.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              )}
            </section>
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <h4 className="font-semibold text-slate-900 dark:text-slate-100">Missing Information</h4>
              {result.missingInformation.length === 0 ? (
                <p className="text-slate-500">No key gaps noted.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                  {result.missingInformation.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Skill Table */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="bg-slate-50 dark:bg-slate-900 px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 font-semibold">
              Skill Matrix ({result.skillTable.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Skill</th>
                    <th className="px-2 py-2">Importance</th>
                    <th className="px-2 py-2">Found</th>
                    <th className="px-2 py-2">Years</th>
                    <th className="px-2 py-2">Last Used</th>
                    <th className="px-3 py-2">Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {result.skillTable.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium">{row.skill}</td>
                      <td className="px-2 py-2 capitalize">{row.importance.replace('_', ' ')}</td>
                      <td className="px-2 py-2 capitalize font-semibold">{row.found}</td>
                      <td className="px-2 py-2 tabular-nums">{row.yearsStated}</td>
                      <td className="px-2 py-2">{row.lastUsedStated}</td>
                      <td className="px-3 py-2 text-slate-500">{row.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Interview Questions with Copy All */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                Suggested Interview Questions ({result.interviewQuestions.length})
              </h4>
              <button
                type="button"
                onClick={() => void handleCopyQuestions()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {copiedAll ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copiedAll ? 'Copied all' : 'Copy all'}
              </button>
            </div>
            <ol className="space-y-2 list-decimal pl-4">
              {result.interviewQuestions.map((q, i) => (
                <li key={i} className="space-y-0.5">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{q.question}</p>
                  <p className="text-[11px] text-slate-500">Purpose: {q.purpose}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}

      {/* Human Recruiter Decision (Agree / Override + Note) */}
      <form
        onSubmit={handleSaveDecision}
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5 space-y-2.5"
      >
        <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
          <ShieldCheck className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
          Recruiter Decision (AI never moves stages automatically)
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name={`decision-${submission.id}`}
              checked={decision === 'agree'}
              onChange={() => setDecision('agree')}
            />
            Agree with recommendation
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name={`decision-${submission.id}`}
              checked={decision === 'override'}
              onChange={() => setDecision('override')}
            />
            Override
          </label>
        </div>
        <textarea
          rows={2}
          value={decisionNote}
          onChange={(e) => setDecisionNote(e.target.value)}
          placeholder="Optional note (required when overriding)..."
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 text-xs"
        />
        <button
          type="submit"
          disabled={readOnly || savingDecision}
          className="rounded-lg bg-[#0F294A] px-3.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
        >
          {savingDecision ? 'Saving...' : 'Save Recruiter Decision'}
        </button>
      </form>
    </div>
  );
};

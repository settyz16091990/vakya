import React, { useMemo, useState } from 'react';
import { Store, Search } from 'lucide-react';
import { moveSubmissionStage } from '../../lib/atsPhase2bActions';
import { formatDateTimeIst } from '../../lib/atsPhase2bEngine';
import { computeVendorPerformance } from '../../lib/atsVendorEngine';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import type {
  AtsSettingsRecord,
  AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { AtsAiScoreBadge } from './AtsAiScoreBadge';

interface AtsVendorSubmissionsViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  users: CompanyUserRecord[];
  readOnly: boolean;
  submissions: AtsSubmissionRecord[];
  settings?: AtsSettingsRecord | null;
  onSelectSubmission: (sub: AtsSubmissionRecord) => void;
}

export const AtsVendorSubmissionsView: React.FC<AtsVendorSubmissionsViewProps> = ({
  companyId,
  claims,
  currentUser,
  users,
  readOnly,
  submissions,
  settings,
  onSelectSubmission,
}) => {
  const canReviewAll = hasPermission(claims, 'ats.vendorsubmissions.review');
  const canMove = !readOnly && hasPermission(claims, 'ats.pipeline.move');
  const allStages = useMemo(() => {
    const main = settings?.pipelineStages?.length
      ? settings.pipelineStages
      : [...DEFAULT_ATS_PIPELINE_STAGES];
    const outcome = settings?.outcomeStages?.length
      ? settings.outcomeStages
      : [...ATS_OUTCOME_STAGES];
    return [...main, ...outcome.filter((s) => !main.includes(s))];
  }, [settings]);

  const [vendorFilter, setVendorFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const vendorSubs = useMemo(() => {
    return submissions.filter((s) => {
      if (s.sourceType !== 'vendor') return false;
      if (!canReviewAll && s.ownerId !== currentUser.uid) return false;
      return true;
    });
  }, [submissions, canReviewAll, currentUser.uid]);

  const performance = useMemo(() => computeVendorPerformance(vendorSubs), [vendorSubs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendorSubs.filter((s) => {
      if (vendorFilter && s.vendorId !== vendorFilter) return false;
      if (stageFilter && s.stage !== stageFilter) return false;
      if (q) {
        const hay = `${s.candidateName} ${s.vendorName || ''} ${s.requirementJobId} ${s.requirementTitle} ${s.stage}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [vendorSubs, vendorFilter, stageFilter, search]);

  const handleStageChange = async (sub: AtsSubmissionRecord, toStage: string) => {
    if (!canMove || toStage === sub.stage) return;
    try {
      await moveSubmissionStage({
        companyId,
        submission: sub,
        toStage,
        currentUser,
        users,
      });
      setFeedback(`Moved ${sub.candidateName} (${sub.vendorName}) to ${toStage}.`);
    } catch {
      setFeedback('Could not update stage right now.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-display font-bold flex items-center gap-2">
          <Store className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
          Vendor Submissions &amp; Performance
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Review submissions sent by approved vendors. AI screening reports and internal notes remain hidden from vendors.
        </p>
      </div>

      {feedback && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
          {feedback}
        </div>
      )}

      {/* Company-only Vendor Performance Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Vendor Performance (Internal Only)
          </h3>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {performance.length} active vendor(s)
          </span>
        </div>
        {performance.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">
            No vendor submissions received yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Vendor</th>
                  <th className="px-3 py-2.5 text-right">Submissions</th>
                  <th className="px-3 py-2.5 text-right">Shortlisted</th>
                  <th className="px-3 py-2.5 text-right">Selected</th>
                  <th className="px-3 py-2.5 text-right">Joined</th>
                  <th className="px-5 py-2.5 text-right">Shortlist Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {performance.map((row) => (
                  <tr key={row.vendorId}>
                    <td className="px-5 py-2.5 font-medium">{row.vendorName}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.submissions}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.shortlisted}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.selected}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {row.joined}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{row.shortlistRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search candidate, vendor, or requirement..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
          aria-label="Filter by vendor"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
        >
          <option value="">All vendors</option>
          {performance.map((v) => (
            <option key={v.vendorId} value={v.vendorId}>
              {v.vendorName}
            </option>
          ))}
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          aria-label="Filter by stage"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
        >
          <option value="">All stages</option>
          {allStages.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* Vendor Submissions List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-500">
            No matching vendor submissions in your scope.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-5 py-3">Candidate</th>
                  <th className="px-3 py-3">Vendor</th>
                  <th className="px-3 py-3">Requirement</th>
                  <th className="px-3 py-3">AI Score</th>
                  <th className="px-3 py-3">Stage</th>
                  <th className="px-5 py-3">Submitted (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    onClick={() => onSelectSubmission(s)}
                  >
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {s.candidateName}
                      </p>
                      <p className="text-[11px] text-slate-500">{s.candidateEmail || '—'}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:text-sky-300">
                        {s.vendorName || 'Vendor'}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium">{s.requirementTitle}</p>
                      <p className="text-[11px] text-slate-500">{s.requirementJobId}</p>
                    </td>
                    <td className="px-3 py-3">
                      <AtsAiScoreBadge
                        score={s.aiScore}
                        recommendation={s.aiRecommendation}
                        status={s.aiScreeningStatus}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSubmission(s);
                        }}
                      />
                    </td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      {canMove ? (
                        <select
                          value={s.stage}
                          onChange={(e) => void handleStageChange(s, e.target.value)}
                          aria-label={`Stage for ${s.candidateName}`}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                        >
                          {allStages.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>{s.stage}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTimeIst(s.submittedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

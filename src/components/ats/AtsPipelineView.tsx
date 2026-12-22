import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Kanban,
  List,
  Search,
  X,
} from 'lucide-react';
import { moveSubmissionStage } from '../../lib/atsPhase2bActions';
import {
  daysSinceStageUpdate,
  formatDateTimeIst,
  getIstDatePresetRange,
  isSubmissionStale,
  isTimestampInIstDateRange,
} from '../../lib/atsPhase2bEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import type {
  AtsCandidateDocType,
  AtsClientRecord,
  AtsDateRangePreset,
  AtsEndClientRecord,
  AtsRequirementRecord,
  AtsSettingsRecord,
  AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';
import { AtsAiScoreBadge } from './AtsAiScoreBadge';

interface AtsPipelineViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  users: CompanyUserRecord[];
  readOnly: boolean;
  submissions: AtsSubmissionRecord[];
  requirements: AtsRequirementRecord[];
  clients: AtsClientRecord[];
  endClientsByClient: Record<string, AtsEndClientRecord[]>;
  settings?: AtsSettingsRecord | null;
  onSelectSubmission: (sub: AtsSubmissionRecord) => void;
  onPromptPlacement?: (sub: AtsSubmissionRecord) => void;
}

const OFFER_TRIGGER_STAGES = new Set(['Offer Released', 'Offer Accepted', 'Joined']);

export const AtsPipelineView: React.FC<AtsPipelineViewProps> = ({
  companyId,
  claims,
  currentUser,
  users,
  readOnly,
  submissions,
  requirements,
  clients,
  endClientsByClient,
  settings,
  onSelectSubmission,
  onPromptPlacement,
}) => {
  const canMove = !readOnly && hasPermission(claims, 'ats.pipeline.move');
  const canManagePlacement = !readOnly && hasPermission(claims, 'ats.placements.manage');

  const mainStages = useMemo(
    () =>
      settings?.pipelineStages?.length
        ? settings.pipelineStages
        : [...DEFAULT_ATS_PIPELINE_STAGES],
    [settings]
  );
  const outcomeStages = useMemo(
    () =>
      settings?.outcomeStages?.length
        ? settings.outcomeStages
        : [...ATS_OUTCOME_STAGES],
    [settings]
  );
  const allStages = useMemo(
    () => [...mainStages, ...outcomeStages.filter((s) => !mainStages.includes(s))],
    [mainStages, outcomeStages]
  );
  const outcomeSet = useMemo(() => new Set(outcomeStages), [outcomeStages]);
  const staleDays = settings?.staleSubmissionDays ?? 7;

  // User preference: Table View (default) or Kanban View saved per user
  const prefKey = `vakya_ats_pipeline_view_${companyId}_${currentUser.uid}`;
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>(() => {
    try {
      const saved = window.localStorage.getItem(prefKey);
      return saved === 'kanban' ? 'kanban' : 'table';
    } catch {
      return 'table';
    }
  });

  const handleSetViewMode = (mode: 'table' | 'kanban') => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(prefKey, mode);
    } catch {
      // Ignore storage quota errors
    }
  };

  // Same filters as Submissions list + Stale filter
  const [search, setSearch] = useState('');
  const [reqFilter, setReqFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [endClientFilter, setEndClientFilter] = useState('');
  const [recruiterFilter, setRecruiterFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [missingDocFilter, setMissingDocFilter] = useState<'' | AtsCandidateDocType>('');
  const [staleOnly, setStaleOnly] = useState(false);
  const [datePreset, setDatePreset] = useState<AtsDateRangePreset>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Selection & Bulk Stage Move
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStage, setBulkStage] = useState('');
  const [dragSubId, setDragSubId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);

  // Reason Modal for Rejected / On Hold / Dropped Out (single or bulk)
  const [pendingMove, setPendingMove] = useState<{
    targets: AtsSubmissionRecord[];
    toStage: string;
  } | null>(null);
  const [moveReason, setMoveReason] = useState('');
  const [moveComment, setMoveComment] = useState('');
  const [movingBusy, setMovingBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const recruitersInScope = useMemo(() => {
    const map = new Map<string, string>();
    submissions.forEach((s) => {
      if (s.createdBy) map.set(s.createdBy, s.createdByName || 'Recruiter');
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [submissions]);

  const availableEndClients = useMemo(() => {
    if (clientFilter && endClientsByClient[clientFilter]) return endClientsByClient[clientFilter];
    return Object.values(endClientsByClient).flat();
  }, [clientFilter, endClientsByClient]);

  const applyDatePreset = (preset: AtsDateRangePreset) => {
    setDatePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (preset === 'custom') return;
    const r = getIstDatePresetRange(preset);
    setDateFrom(r.from);
    setDateTo(r.to);
  };

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (reqFilter && s.requirementId !== reqFilter) return false;
      if (clientFilter && s.clientId !== clientFilter) return false;
      if (endClientFilter && (s.endClientId || '') !== endClientFilter) return false;
      if (recruiterFilter && s.createdBy !== recruiterFilter) return false;
      if (stageFilter && s.stage !== stageFilter) return false;
      if (missingDocFilter && (s.documentTypesPresent || []).includes(missingDocFilter)) {
        return false;
      }
      if (staleOnly && !isSubmissionStale(s.lastStageUpdatedAt, s.stage, staleDays)) {
        return false;
      }
      if ((dateFrom || dateTo) && !isTimestampInIstDateRange(s.submittedAt, dateFrom, dateTo)) {
        return false;
      }
      if (q) {
        const hay = `${s.candidateName} ${s.requirementJobId} ${s.requirementTitle} ${s.clientCode} ${s.clientName} ${s.createdByName} ${s.stage}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    submissions,
    reqFilter,
    clientFilter,
    endClientFilter,
    recruiterFilter,
    stageFilter,
    missingDocFilter,
    staleOnly,
    staleDays,
    dateFrom,
    dateTo,
    search,
  ]);

  const staleCount = useMemo(
    () => submissions.filter((s) => isSubmissionStale(s.lastStageUpdatedAt, s.stage, staleDays)).length,
    [submissions, staleDays]
  );

  const groupedByStage = useMemo(() => {
    const map = new Map<string, AtsSubmissionRecord[]>();
    allStages.forEach((st) => map.set(st, []));
    filteredSubmissions.forEach((s) => {
      const bucket = map.get(s.stage);
      if (bucket) bucket.push(s);
      else map.set(s.stage, [s]);
    });
    return map;
  }, [allStages, filteredSubmissions]);

  const executeStageMoves = async (
    targets: AtsSubmissionRecord[],
    toStage: string,
    reason?: string,
    comment?: string
  ) => {
    if (!canMove || targets.length === 0) return;
    setMovingBusy(true);
    try {
      for (const sub of targets) {
        if (sub.stage === toStage) continue;
        await moveSubmissionStage({
          companyId,
          submission: sub,
          toStage,
          reason,
          comment,
          currentUser,
          users,
        });
      }
      setFeedback(`Moved ${targets.length} submission(s) to ${toStage}.`);
      setSelectedIds(new Set());
      setBulkStage('');
      if (
        targets.length === 1 &&
        OFFER_TRIGGER_STAGES.has(toStage) &&
        canManagePlacement &&
        onPromptPlacement
      ) {
        onPromptPlacement({ ...targets[0], stage: toStage });
      }
    } catch {
      setFeedback('Could not update pipeline stage right now.');
    } finally {
      setMovingBusy(false);
      setPendingMove(null);
      setMoveReason('');
      setMoveComment('');
    }
  };

  const requestStageMove = (targets: AtsSubmissionRecord[], toStage: string) => {
    if (!canMove || !toStage || targets.length === 0) return;
    const changed = targets.filter((t) => t.stage !== toStage);
    if (changed.length === 0) return;
    if (outcomeSet.has(toStage)) {
      setPendingMove({ targets: changed, toStage });
      setMoveReason('');
      setMoveComment('');
    } else {
      void executeStageMoves(changed, toStage);
    }
  };

  const activeDateRangeLabel = useMemo(() => {
    if (!dateFrom && !dateTo) return null;
    return `${dateFrom ? formatDateIndia(dateFrom) : 'Start'} to ${dateTo ? formatDateIndia(dateTo) : 'Today'} (IST)`;
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Search + Table/Kanban Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search pipeline by candidate, Job ID, client, recruiter..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {staleCount > 0 && (
            <button
              type="button"
              onClick={() => setStaleOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-medium tabular-nums ${
                staleOnly
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Stale ({staleCount})
            </button>
          )}

          {/* Table (default) vs Kanban Toggle (Saved Per User) */}
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
            <button
              type="button"
              onClick={() => handleSetViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 font-medium ${
                viewMode === 'table'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('kanban')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 font-medium ${
                viewMode === 'kanban'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
          </div>
        </div>
      </div>

      {/* Filters (Matching Submissions List) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={reqFilter}
            onChange={(e) => setReqFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[200px]"
          >
            <option value="">All Requirements</option>
            {requirements.map((r) => (
              <option key={r.id} value={r.id}>
                {r.jobId} — {r.title}
              </option>
            ))}
          </select>

          <select
            value={clientFilter}
            onChange={(e) => {
              setClientFilter(e.target.value);
              setEndClientFilter('');
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[170px]"
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.clientCode} - {c.name}
              </option>
            ))}
          </select>

          {availableEndClients.length > 0 && (
            <select
              value={endClientFilter}
              onChange={(e) => setEndClientFilter(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[160px]"
            >
              <option value="">All End Clients</option>
              {availableEndClients.map((ec) => (
                <option key={ec.id} value={ec.id}>
                  {ec.endClientCode} - {ec.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={recruiterFilter}
            onChange={(e) => setRecruiterFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">All Recruiters (Scope)</option>
            {recruitersInScope.map(([uid, name]) => (
              <option key={uid} value={uid}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">All Stages</option>
            {allStages.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={missingDocFilter}
            onChange={(e) => setMissingDocFilter(e.target.value as '' | AtsCandidateDocType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">Documents Missing: Any</option>
            <option value="Resume">Missing: Resume</option>
            <option value="PAN Card">Missing: PAN Card</option>
            <option value="Aadhaar Card">Missing: Aadhaar Card</option>
            <option value="RTR">Missing: RTR</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
            <Calendar className="h-3.5 w-3.5" />
            Date (IST):
          </span>
          <select
            value={datePreset}
            onChange={(e) => applyDatePreset(e.target.value as AtsDateRangePreset)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="last_7_days">Last 7 days</option>
            <option value="last_30_days">Last 30 days</option>
            <option value="this_month">This month</option>
            <option value="last_month">Last month</option>
            <option value="custom">Custom</option>
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setDatePreset('custom');
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setDatePreset('custom');
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />
          {activeDateRangeLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#0F294A]/25 dark:border-sky-700 bg-blue-50/70 dark:bg-sky-950/40 px-2.5 py-1 text-[11px] font-medium text-[#0F294A] dark:text-sky-300 tabular-nums">
              {activeDateRangeLabel} · {filteredSubmissions.length} result(s)
              <button type="button" onClick={() => applyDatePreset('all')} className="hover:text-red-600">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Stage Change Bar */}
      {canMove && selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F294A]/20 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/40 px-4 py-2 text-xs">
          <span className="font-semibold text-[#0F294A] dark:text-sky-300 tabular-nums">
            {selectedIds.size} selected for bulk stage update
          </span>
          <div className="flex items-center gap-2">
            <select
              value={bulkStage}
              onChange={(e) => setBulkStage(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            >
              <option value="">Choose target stage...</option>
              {allStages.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!bulkStage || movingBusy}
              onClick={() => {
                const chosen = filteredSubmissions.filter((s) => selectedIds.has(s.id));
                requestStageMove(chosen, bulkStage);
              }}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
            >
              Apply Stage
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Pipeline Table View (Default) OR Drag-and-Drop Kanban Board */}
      {filteredSubmissions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No submissions in the pipeline
          </p>
          <p className="text-xs text-slate-500">
            Submit candidates to Open requirements to track them across pipeline stages.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  {canMove && (
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Select all pipeline rows"
                        checked={
                          filteredSubmissions.length > 0 &&
                          filteredSubmissions.every((s) => selectedIds.has(s.id))
                        }
                        onChange={() => {
                          const allChecked = filteredSubmissions.every((s) => selectedIds.has(s.id));
                          setSelectedIds(
                            allChecked ? new Set() : new Set(filteredSubmissions.map((s) => s.id))
                          );
                        }}
                      />
                    </th>
                  )}
                  <th className="px-3 py-2.5 font-semibold">Candidate</th>
                  <th className="px-3 py-2.5 font-semibold">Requirement</th>
                  <th className="px-3 py-2.5 font-semibold">Client</th>
                  <th className="px-3 py-2.5 font-semibold w-[200px]">Stage</th>
                  <th className="px-3 py-2.5 font-semibold">Last Update</th>
                  <th className="px-3 py-2.5 font-semibold">Recruiter</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredSubmissions.map((sub) => {
                  const stale = isSubmissionStale(sub.lastStageUpdatedAt, sub.stage, staleDays);
                  const days = daysSinceStageUpdate(sub.lastStageUpdatedAt);
                  return (
                    <tr
                      key={sub.id}
                      onClick={() => onSelectSubmission(sub)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      {canMove && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(sub.id)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(sub.id);
                                else next.delete(sub.id);
                                return next;
                              });
                            }}
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                          <span>{sub.candidateName}</span>
                          {sub.sourceType === 'vendor' && sub.vendorName && (
                            <span className="rounded bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[10px] font-medium text-[#0F294A] dark:text-sky-300">
                              {sub.vendorName}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5">
                          <AtsAiScoreBadge
                            score={sub.aiScore}
                            recommendation={sub.aiRecommendation}
                            status={sub.aiScreeningStatus}
                            compact
                          />
                        </div>
                        {sub.stageReason && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-400 truncate max-w-[220px]">
                            Reason: {sub.stageReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-[11px] text-slate-500">{sub.requirementJobId}</div>
                        <div className="truncate max-w-[190px]">{sub.requirementTitle}</div>
                      </td>
                      <td className="px-3 py-2.5 truncate max-w-[160px]">
                        {sub.clientCode} - {sub.clientName}
                      </td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        {canMove ? (
                          <select
                            value={sub.stage}
                            disabled={movingBusy}
                            aria-label={`Change stage for ${sub.candidateName}`}
                            onChange={(e) => requestStageMove([sub], e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-medium"
                          >
                            {allStages.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-semibold">{sub.stage}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                        <div className="text-slate-600 dark:text-slate-400">
                          {formatDateTimeIst(sub.lastStageUpdatedAt)}
                        </div>
                        {stale && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="h-3 w-3" />
                            No update for {days}d
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                        {sub.createdByName}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Horizontal Drag-and-Drop Kanban Board */
        <div className="overflow-x-auto pb-3">
          <div className="flex gap-3 min-w-max">
            {allStages.map((stageName) => {
              const items = groupedByStage.get(stageName) || [];
              const isDropTarget = dragOverStage === stageName;
              const isOutcome = outcomeSet.has(stageName);
              return (
                <div
                  key={stageName}
                  onDragOver={(e) => {
                    if (!canMove) return;
                    e.preventDefault();
                    setDragOverStage(stageName);
                  }}
                  onDragLeave={() => {
                    if (dragOverStage === stageName) setDragOverStage(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverStage(null);
                    const subId = e.dataTransfer.getData('text/plain') || dragSubId;
                    setDragSubId(null);
                    if (!canMove || !subId) return;
                    const found = submissions.find((s) => s.id === subId);
                    if (found && found.stage !== stageName) {
                      requestStageMove([found], stageName);
                    }
                  }}
                  className={`w-[260px] shrink-0 rounded-xl border p-2.5 flex flex-col max-h-[680px] transition-colors ${
                    isDropTarget
                      ? 'border-[#0F294A] dark:border-sky-400 bg-blue-50/50 dark:bg-sky-950/30'
                      : isOutcome
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/70'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between px-1 pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="text-xs font-display font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {stageName}
                    </h4>
                    <span className="rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {items.length}
                    </span>
                  </div>

                  <div className="space-y-2 overflow-y-auto flex-1 pr-0.5">
                    {items.length === 0 ? (
                      <p className="py-6 text-center text-[11px] text-slate-400">
                        {canMove ? 'Drop here' : 'Empty'}
                      </p>
                    ) : (
                      items.map((sub) => {
                        const stale = isSubmissionStale(sub.lastStageUpdatedAt, sub.stage, staleDays);
                        return (
                          <div
                            key={sub.id}
                            draggable={canMove}
                            onDragStart={(e) => {
                              setDragSubId(sub.id);
                              e.dataTransfer.setData('text/plain', sub.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDragSubId(null);
                              setDragOverStage(null);
                            }}
                            onClick={() => onSelectSubmission(sub)}
                            className="cursor-pointer rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5 hover:border-[#0F294A]/50 dark:hover:border-sky-500"
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {sub.candidateName}
                              </p>
                              {stale && (
                                <span
                                  title={`No update for ${daysSinceStageUpdate(sub.lastStageUpdatedAt)} days`}
                                  className="text-amber-600 dark:text-amber-400 shrink-0"
                                >
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {sub.requirementJobId} · {sub.requirementTitle}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {sub.clientCode} - {sub.clientName}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <AtsAiScoreBadge
                                score={sub.aiScore}
                                recommendation={sub.aiRecommendation}
                                status={sub.aiScreeningStatus}
                                compact
                              />
                              {sub.sourceType === 'vendor' && sub.vendorName && (
                                <span className="rounded bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[10px] font-medium text-[#0F294A] dark:text-sky-300 truncate">
                                  {sub.vendorName}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400">
                              <span className="truncate">{sub.createdByName}</span>
                              <span className="tabular-nums shrink-0">
                                {formatDateIndia(sub.lastStageUpdatedAt)}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Reason Modal for Rejected / On Hold / Dropped Out */}
      <Modal
        open={Boolean(pendingMove)}
        onClose={() => setPendingMove(null)}
        title={`Move to ${pendingMove?.toStage || ''}`}
      >
        <div className="space-y-3.5 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            Moving <strong>{pendingMove?.targets.length || 0} submission(s)</strong> to{' '}
            <strong>{pendingMove?.toStage}</strong>. Please enter a reason.
          </p>
          <div>
            <label className="block font-medium mb-1">Reason *</label>
            <input
              type="text"
              required
              value={moveReason}
              onChange={(e) => setMoveReason(e.target.value)}
              placeholder="e.g., Technical round feedback, Notice period mismatch, Candidate declined"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Comment (Optional)</label>
            <textarea
              rows={2}
              value={moveComment}
              onChange={(e) => setMoveComment(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingMove(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!moveReason.trim() || movingBusy}
              onClick={() =>
                pendingMove &&
                void executeStageMoves(pendingMove.targets, pendingMove.toStage, moveReason, moveComment)
              }
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
            >
              {movingBusy ? 'Updating...' : 'Confirm Move'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Calendar,
  Columns3,
  Download,
  FileText,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { deleteSubmissionCleanly } from '../../lib/atsPhase2bActions';
import {
  daysSinceStageUpdate,
  formatDateTimeIst,
  getIstDatePresetRange,
  isSubmissionStale,
  isTimestampInIstDateRange,
} from '../../lib/atsPhase2bEngine';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { db } from '../../lib/firebase';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateDocType,
  type AtsClientRecord,
  type AtsDateRangePreset,
  type AtsEndClientRecord,
  type AtsRequirementRecord,
  type AtsSettingsRecord,
  type AtsSubmissionRecord,
  type AtsSubmissionSalaryRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';
import { AtsAiScoreBadge } from './AtsAiScoreBadge';

interface AtsSubmissionsViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  submissions: AtsSubmissionRecord[];
  requirements: AtsRequirementRecord[];
  clients: AtsClientRecord[];
  endClientsByClient: Record<string, AtsEndClientRecord[]>;
  settings?: AtsSettingsRecord | null;
  onOpenSubmitModal: () => void;
  onSelectSubmission: (sub: AtsSubmissionRecord) => void;
}

type SubSortKey =
  | 'newest'
  | 'oldest'
  | 'candidate_az'
  | 'stage'
  | 'client_az'
  | 'ai_score_desc'
  | 'ai_score_asc';

interface SubColumn {
  key: string;
  label: string;
  visible: boolean;
}

const DEFAULT_SUB_COLUMNS: SubColumn[] = [
  { key: 'candidate', label: 'Candidate', visible: true },
  { key: 'requirement', label: 'Requirement', visible: true },
  { key: 'client', label: 'Client & End Client', visible: true },
  { key: 'stage', label: 'Stage', visible: true },
  { key: 'docs', label: 'Documents', visible: true },
  { key: 'recruiter', label: 'Recruiter', visible: true },
  { key: 'submitted', label: 'Submitted (IST)', visible: true },
];

const BADGE_DOC_TYPES: { key: AtsCandidateDocType; short: string }[] = [
  { key: 'Resume', short: 'Resume' },
  { key: 'PAN Card', short: 'PAN' },
  { key: 'Aadhaar Card', short: 'Aadhaar' },
  { key: 'RTR', short: 'RTR' },
];

export const AtsSubmissionsView: React.FC<AtsSubmissionsViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  submissions,
  requirements,
  clients,
  endClientsByClient,
  settings,
  onOpenSubmitModal,
  onSelectSubmission,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canCreate = !readOnly && hasPermission(claims, 'ats.submissions.create');
  const canDelete = !readOnly && hasPermission(claims, 'ats.submissions.delete');
  const canExport =
    hasPermission(claims, 'ats.candidates.export') ||
    hasPermission(claims, 'sensitive.export_data');
  const canViewSalary = hasPermission(claims, 'ats.salary.view');

  const allStages = useMemo(() => {
    const main = settings?.pipelineStages?.length
      ? settings.pipelineStages
      : [...DEFAULT_ATS_PIPELINE_STAGES];
    const outcome = settings?.outcomeStages?.length
      ? settings.outcomeStages
      : [...ATS_OUTCOME_STAGES];
    return [...main, ...outcome.filter((s) => !main.includes(s))];
  }, [settings]);

  const staleDays = settings?.staleSubmissionDays ?? 7;

  // View controls
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [columns, setColumns] = useState<SubColumn[]>(DEFAULT_SUB_COLUMNS);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [sortBy, setSortBy] = useState<SubSortKey>('newest');
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [page, setPage] = useState(1);

  // Filters
  const [search, setSearch] = useState('');
  const [reqFilter, setReqFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [endClientFilter, setEndClientFilter] = useState('');
  const [recruiterFilter, setRecruiterFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [missingDocFilter, setMissingDocFilter] = useState<'' | AtsCandidateDocType>('');
  const [datePreset, setDatePreset] = useState<AtsDateRangePreset>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [aiFilter, setAiFilter] = useState('');

  // Selection & Delete
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteTargets, setDeleteTargets] = useState<AtsSubmissionRecord[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const recruitersInScope = useMemo(() => {
    const map = new Map<string, string>();
    submissions.forEach((s) => {
      if (s.createdBy) map.set(s.createdBy, s.createdByName || 'Recruiter');
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [submissions]);

  const availableEndClients = useMemo(() => {
    if (clientFilter && endClientsByClient[clientFilter]) {
      return endClientsByClient[clientFilter];
    }
    return Object.values(endClientsByClient).flat();
  }, [clientFilter, endClientsByClient]);

  const applyDatePreset = (preset: AtsDateRangePreset) => {
    setDatePreset(preset);
    setPage(1);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (preset === 'custom') return;
    const range = getIstDatePresetRange(preset);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = submissions.filter((s) => {
      if (reqFilter && s.requirementId !== reqFilter) return false;
      if (clientFilter && s.clientId !== clientFilter) return false;
      if (endClientFilter && (s.endClientId || '') !== endClientFilter) return false;
      if (recruiterFilter && s.createdBy !== recruiterFilter) return false;
      if (stageFilter && s.stage !== stageFilter) return false;
      if (missingDocFilter) {
        const docs = s.documentTypesPresent || [];
        if (docs.includes(missingDocFilter)) return false;
      }
      if ((dateFrom || dateTo) && !isTimestampInIstDateRange(s.submittedAt, dateFrom, dateTo)) {
        return false;
      }
      if (aiFilter) {
        if (aiFilter === 'score_high' && !(s.aiScore != null && s.aiScore >= 7)) return false;
        if (aiFilter === 'score_mid' && !(s.aiScore != null && s.aiScore >= 5 && s.aiScore <= 6)) return false;
        if (aiFilter === 'score_low' && !(s.aiScore != null && s.aiScore <= 4)) return false;
        if (['Submit', 'Hold', 'Reject'].includes(aiFilter) && s.aiRecommendation !== aiFilter) return false;
        if (aiFilter === 'not_screened' && s.aiScreeningStatus === 'completed') return false;
      }
      if (q) {
        const hay = `${s.candidateName} ${s.candidateEmail || ''} ${s.requirementJobId} ${s.requirementTitle} ${s.clientCode} ${s.clientName} ${s.endClientName || ''} ${s.createdByName} ${s.vendorName || ''} ${s.stage} ${(s.skills || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return (a.submittedAt || '').localeCompare(b.submittedAt || '');
      if (sortBy === 'candidate_az') return a.candidateName.localeCompare(b.candidateName);
      if (sortBy === 'stage') return a.stage.localeCompare(b.stage);
      if (sortBy === 'client_az') return a.clientName.localeCompare(b.clientName);
      if (sortBy === 'ai_score_desc') return (b.aiScore ?? -1) - (a.aiScore ?? -1);
      if (sortBy === 'ai_score_asc') return (a.aiScore ?? 99) - (b.aiScore ?? 99);
      return (b.submittedAt || '').localeCompare(a.submittedAt || '');
    });
  }, [
    submissions,
    reqFilter,
    clientFilter,
    endClientFilter,
    recruiterFilter,
    stageFilter,
    missingDocFilter,
    dateFrom,
    dateTo,
    aiFilter,
    search,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredSubmissions.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSubmissions.slice(start, start + pageSize);
  }, [filteredSubmissions, safePage, pageSize]);

  const visibleColSet = useMemo(
    () => new Set(columns.filter((c) => c.visible).map((c) => c.key)),
    [columns]
  );

  const toggleAllOnPage = () => {
    const allChecked = paged.length > 0 && paged.every((s) => selectedIds.has(s.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      paged.forEach((s) => (allChecked ? next.delete(s.id) : next.add(s.id)));
      return next;
    });
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    if (!canExport) return;
    const rowsSource =
      selectedIds.size > 0
        ? filteredSubmissions.filter((s) => selectedIds.has(s.id))
        : filteredSubmissions;
    if (rowsSource.length === 0) return;

    const salMap: Record<string, AtsSubmissionSalaryRecord> = {};
    if (canViewSalary) {
      await Promise.all(
        rowsSource.map(async (s) => {
          if (s.hasSalaryOnFile) {
            const snap = await getDoc(doc(db, paths.submissionSalaryDoc(s.id))).catch(() => null);
            if (snap?.exists()) salMap[s.id] = snap.data() as AtsSubmissionSalaryRecord;
          }
        })
      );
    }

    const headers = [
      'Candidate Name',
      'Email',
      'Phone',
      'Job ID',
      'Requirement Title',
      'Client Code',
      'Client Name',
      'End Client',
      'Stage',
      'Notice Period',
      'Location',
      'Total Exp',
      'Relevant Exp',
      ...(canViewSalary ? ['Current CTC', 'Expected CTC'] : []),
      'Documents',
      'Recruiter',
      'Submitted (IST)',
    ];

    const rows = rowsSource.map((s) => [
      s.candidateName,
      s.candidateEmail || '',
      s.candidatePhone || '',
      s.requirementJobId,
      s.requirementTitle,
      s.clientCode,
      s.clientName,
      s.endClientName || 'Direct',
      s.stage,
      s.noticePeriodText || '',
      s.currentLocation || '',
      s.totalExperienceText || '',
      s.relevantExperienceText || '',
      ...(canViewSalary
        ? [
            salMap[s.id]?.currentCtcText ||
              (salMap[s.id]?.currentCtcAnnualInr ? formatINR(salMap[s.id].currentCtcAnnualInr!) : ''),
            salMap[s.id]?.expectedCtcText ||
              (salMap[s.id]?.expectedCtcAnnualInr ? formatINR(salMap[s.id].expectedCtcAnnualInr!) : ''),
          ]
        : []),
      (s.documentTypesPresent || []).join(', '),
      s.createdByName,
      formatDateTimeIst(s.submittedAt),
    ]);

    if (format === 'xlsx') {
      downloadExcelWorkbook('Vakya_Submissions_Export.xlsx', 'Submissions', headers, rows);
    } else {
      const csvLines = [headers, ...rows].map((row) =>
        row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
      );
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Vakya_Submissions_Export.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'ats.submissions.exported',
      resourceType: 'ats_submission',
      resourceId: `export_${format}_${Date.now()}`,
      summary: `Exported ${rowsSource.length} submission(s) as ${format.toUpperCase()}`,
    });
    setFeedback(`Exported ${rowsSource.length} submission(s) as ${format.toUpperCase()}.`);
  };

  const handleConfirmDelete = async () => {
    if (!canDelete || deleteTargets.length === 0) return;
    setDeleting(true);
    try {
      for (const sub of deleteTargets) {
        await deleteSubmissionCleanly({
          companyId,
          submission: sub,
          currentUser,
        });
      }
      setFeedback(
        `Deleted ${deleteTargets.length} submission(s). Candidate profiles, resumes, and documents remain untouched.`
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        deleteTargets.forEach((s) => next.delete(s.id));
        return next;
      });
    } catch {
      setFeedback('Could not delete submission(s) right now.');
    } finally {
      setDeleting(false);
      setDeleteTargets([]);
    }
  };

  const activeDateRangeLabel = useMemo(() => {
    if (!dateFrom && !dateTo) return null;
    const fromText = dateFrom ? formatDateIndia(dateFrom) : 'Start';
    const toText = dateTo ? formatDateIndia(dateTo) : 'Today';
    return `${fromText} to ${toText} (IST)`;
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      {/* Top Action & Search Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search candidate, Job ID, client, recruiter, stage, skills..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SubSortKey)}
            aria-label="Sort submissions"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
          >
            <option value="newest">Sort: Newest first</option>
            <option value="oldest">Sort: Oldest first</option>
            <option value="candidate_az">Sort: Candidate A–Z</option>
            <option value="stage">Sort: Stage</option>
            <option value="client_az">Sort: Client A–Z</option>
            <option value="ai_score_desc">Sort: AI Score High → Low</option>
            <option value="ai_score_asc">Sort: AI Score Low → High</option>
          </select>

          <select
            value={aiFilter}
            onChange={(e) => {
              setAiFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by AI screening"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
          >
            <option value="">AI: All</option>
            <option value="score_high">AI Score 7–10</option>
            <option value="score_mid">AI Score 5–6</option>
            <option value="score_low">AI Score 1–4</option>
            <option value="Submit">Rec: Submit</option>
            <option value="Hold">Rec: Hold</option>
            <option value="Reject">Rec: Reject</option>
            <option value="not_screened">Not yet screened</option>
          </select>

          {viewMode === 'table' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-medium"
              >
                <Columns3 className="h-3.5 w-3.5" />
                Columns
              </button>
              {colMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 z-30 space-y-1">
                  {columns.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={col.visible}
                        disabled={col.key === 'candidate'}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setColumns((prev) =>
                            prev.map((c) => (c.key === col.key ? { ...c, visible: checked } : c))
                          );
                        }}
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`px-2.5 py-2 ${
                viewMode === 'table'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              aria-label="Card view"
              className={`px-2.5 py-2 ${
                viewMode === 'card'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>

          {canExport && filteredSubmissions.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={onOpenSubmitModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 font-semibold text-white hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Submit Candidate
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar + IST Calendar Date Range & Presets */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={reqFilter}
            onChange={(e) => {
              setReqFilter(e.target.value);
              setPage(1);
            }}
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
              setPage(1);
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
              onChange={(e) => {
                setEndClientFilter(e.target.value);
                setPage(1);
              }}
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
            onChange={(e) => {
              setRecruiterFilter(e.target.value);
              setPage(1);
            }}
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
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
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
            onChange={(e) => {
              setMissingDocFilter(e.target.value as '' | AtsCandidateDocType);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">Documents Missing: Any</option>
            <option value="Resume">Missing: Resume</option>
            <option value="PAN Card">Missing: PAN Card</option>
            <option value="Aadhaar Card">Missing: Aadhaar Card</option>
            <option value="RTR">Missing: RTR</option>
          </select>
        </div>

        {/* IST Calendar Date Range Row */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
            <Calendar className="h-3.5 w-3.5" />
            Date (IST):
          </span>
          <select
            value={datePreset}
            onChange={(e) => applyDatePreset(e.target.value as AtsDateRangePreset)}
            aria-label="Date range preset"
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
              setPage(1);
            }}
            aria-label="From date (IST)"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setDatePreset('custom');
              setPage(1);
            }}
            aria-label="To date inclusive (IST)"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />

          {/* Removable Active Date Range Tag with Result Count */}
          {activeDateRangeLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#0F294A]/25 dark:border-sky-700 bg-blue-50/70 dark:bg-sky-950/40 px-2.5 py-1 text-[11px] font-medium text-[#0F294A] dark:text-sky-300 tabular-nums">
              {activeDateRangeLabel} · {filteredSubmissions.length} result(s)
              <button
                type="button"
                onClick={() => applyDatePreset('all')}
                aria-label="Remove date range filter"
                className="hover:text-red-600"
              >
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

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F294A]/20 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/40 px-4 py-2 text-xs">
          <span className="font-semibold text-[#0F294A] dark:text-sky-300 tabular-nums">
            {selectedIds.size} submission(s) selected
          </span>
          <div className="flex items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport('xlsx')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-medium"
                >
                  Export Excel
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('csv')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-medium"
                >
                  Export CSV
                </button>
              </>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() =>
                  setDeleteTargets(filteredSubmissions.filter((s) => selectedIds.has(s.id)))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2.5 py-1 font-medium text-red-700 dark:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-1"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Empty State / Table / Card View */}
      {paged.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2.5">
          <FileText className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {submissions.length === 0
              ? 'No submissions yet'
              : 'No submissions match your current filters'}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {submissions.length === 0
              ? 'Submit a candidate to an Open requirement to begin tracking their hiring pipeline, interviews, and placement.'
              : 'Adjust or clear your filters to view other submissions within your visibility scope.'}
          </p>
          {canCreate && submissions.length === 0 && (
            <button
              type="button"
              onClick={onOpenSubmitModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Submit First Candidate
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="w-9 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all submissions on page"
                      checked={paged.length > 0 && paged.every((s) => selectedIds.has(s.id))}
                      onChange={toggleAllOnPage}
                    />
                  </th>
                  {visibleColSet.has('candidate') && <th className="px-3 py-2.5 font-semibold">Candidate</th>}
                  {visibleColSet.has('requirement') && <th className="px-3 py-2.5 font-semibold">Requirement</th>}
                  {visibleColSet.has('client') && <th className="px-3 py-2.5 font-semibold">Client</th>}
                  {visibleColSet.has('stage') && <th className="px-3 py-2.5 font-semibold">Stage</th>}
                  <th className="px-3 py-2.5 font-semibold">AI Match</th>
                  {visibleColSet.has('docs') && <th className="px-3 py-2.5 font-semibold">Documents</th>}
                  {visibleColSet.has('recruiter') && <th className="px-3 py-2.5 font-semibold">Recruiter</th>}
                  {visibleColSet.has('submitted') && <th className="px-3 py-2.5 font-semibold">Submitted (IST)</th>}
                  {canDelete && <th className="px-3 py-2.5 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {paged.map((sub) => {
                  const stale = isSubmissionStale(sub.lastStageUpdatedAt, sub.stage, staleDays);
                  const present = new Set(sub.documentTypesPresent || []);
                  return (
                    <tr
                      key={sub.id}
                      onClick={() => onSelectSubmission(sub)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select submission ${sub.candidateName}`}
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
                      {visibleColSet.has('candidate') && (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <span>{sub.candidateName}</span>
                            {sub.sourceType === 'vendor' && sub.vendorName && (
                              <span className="rounded bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[10px] font-medium text-[#0F294A] dark:text-sky-300">
                                Vendor: {sub.vendorName}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {[sub.totalExperienceText, sub.currentLocation, sub.noticePeriodText]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </td>
                      )}
                      {visibleColSet.has('requirement') && (
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-[11px] text-slate-500">{sub.requirementJobId}</div>
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                            {sub.requirementTitle}
                          </div>
                        </td>
                      )}
                      {visibleColSet.has('client') && (
                        <td className="px-3 py-2.5">
                          <div className="truncate max-w-[170px]">
                            <span className="font-mono text-[10px] text-slate-500">{sub.clientCode}</span>{' '}
                            {sub.clientName}
                          </div>
                          {sub.endClientName && (
                            <div className="text-[11px] text-slate-500 truncate max-w-[170px]">
                              → {sub.endClientName}
                            </div>
                          )}
                        </td>
                      )}
                      {visibleColSet.has('stage') && (
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#0F294A] dark:text-sky-300">
                            {sub.stage}
                          </div>
                          {stale && (
                            <div className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400 tabular-nums">
                              <AlertTriangle className="h-3 w-3" />
                              Stale ({daysSinceStageUpdate(sub.lastStageUpdatedAt)}d)
                            </div>
                          )}
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <AtsAiScoreBadge
                          score={sub.aiScore}
                          recommendation={sub.aiRecommendation}
                          status={sub.aiScreeningStatus}
                          compact
                        />
                      </td>
                      {visibleColSet.has('docs') && (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {BADGE_DOC_TYPES.map((b) => {
                              const has = present.has(b.key);
                              return (
                                <span
                                  key={b.key}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                    has
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 line-through'
                                  }`}
                                >
                                  {b.short}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                      )}
                      {visibleColSet.has('recruiter') && (
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                          {sub.createdByName}
                        </td>
                      )}
                      {visibleColSet.has('submitted') && (
                        <td className="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTimeIst(sub.submittedAt)}
                        </td>
                      )}
                      {canDelete && (
                        <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setDeleteTargets([sub])}
                            title="Delete submission (keeps candidate and documents)"
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paged.map((sub) => {
            const stale = isSubmissionStale(sub.lastStageUpdatedAt, sub.stage, staleDays);
            const present = new Set(sub.documentTypesPresent || []);
            return (
              <div
                key={sub.id}
                onClick={() => onSelectSubmission(sub)}
                className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 hover:border-[#0F294A]/40 dark:hover:border-sky-600"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-display font-bold truncate">{sub.candidateName}</h4>
                    <p className="text-xs text-slate-500 truncate">
                      {sub.requirementJobId} · {sub.requirementTitle}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#0F294A] dark:text-sky-300 shrink-0">
                    {sub.stage}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {sub.clientCode} - {sub.clientName}
                  {sub.endClientName ? ` → ${sub.endClientName}` : ''}
                </p>

                <div className="flex flex-wrap gap-1">
                  {BADGE_DOC_TYPES.map((b) => (
                    <span
                      key={b.key}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        present.has(b.key)
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 line-through'
                      }`}
                    >
                      {b.short}
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                  <span>{sub.createdByName}</span>
                  <span className="tabular-nums">
                    {stale ? `Stale (${daysSinceStageUpdate(sub.lastStageUpdatedAt)}d) · ` : ''}
                    {formatDateTimeIst(sub.submittedAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span className="tabular-nums">
          Showing {paged.length} of <strong>{filteredSubmissions.length}</strong> submission(s)
        </span>
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5">
            Rows:
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as 25 | 50 | 100);
                setPage(1);
              }}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal (Guarantees Candidate & Documents Stay Intact) */}
      <Modal
        open={deleteTargets.length > 0}
        onClose={() => setDeleteTargets([])}
        title={`Confirm Submission Deletion (${deleteTargets.length})`}
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            This will permanently delete <strong>{deleteTargets.length} submission(s)</strong>, their pipeline history, and linked interviews.
            <br />
            <strong>The candidate profile, original resume, and uploaded documents will NOT be deleted.</strong> This action is logged in the Audit Log.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTargets([])}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete Submission(s)'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

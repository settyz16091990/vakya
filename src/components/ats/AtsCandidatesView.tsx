import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  Columns3,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useAtsUpload } from '../../context/AtsUploadContext';
import { db } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  computeCandidateIncomplete,
  computeDedupeKeyHash,
  normalizeIndianPhoneDigits,
  parseExperienceYears,
  parseNoticePeriod,
  splitMultiValueList,
} from '../../lib/atsParser';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import {
  buildResumeSearchIndex,
  findSimilarResumes,
  parseSearchQuery,
  rankByJobDescription,
  searchIndexedResumes,
  type SearchHitResult,
} from '../../lib/atsSearchEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateRecord,
  type AtsCandidateSalaryRecord,
  type AtsRequirementRecord,
  type AtsSearchIndexRecord,
  type AtsUploadBatchRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';
import { AtsBulkScreenModal } from './AtsBulkScreenModal';
import { AtsCandidateExcelImportModal } from './AtsCandidateExcelImportModal';
import { AtsCandidateSidebar } from './AtsCandidateSidebar';

interface AtsCandidatesViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  candidates: AtsCandidateRecord[];
  requirements: AtsRequirementRecord[];
  uploadBatches: AtsUploadBatchRecord[];
  loading: boolean;
  initialRankRequirement?: AtsRequirementRecord | null;
  initialBatchFilter?: string;
  onClearInitialTriggers?: () => void;
  onSubmitCandidates?: (candidates: AtsCandidateRecord[], suggestedReq?: AtsRequirementRecord | null) => void;
  onQuickSubmitSuggested?: (candidate: AtsCandidateRecord, req: AtsRequirementRecord) => Promise<void>;
  onHireAsEmployee?: (candidate: AtsCandidateRecord) => void;
}

type CandSortKey = 'newest' | 'name_az' | 'experience_desc' | 'location_az' | 'relevance';

interface ColumnConfig {
  key: string;
  label: string;
  visible: boolean;
}

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { key: 'name', label: 'Candidate', visible: true },
  { key: 'contact', label: 'Contact', visible: true },
  { key: 'location', label: 'Location', visible: true },
  { key: 'experience', label: 'Experience', visible: true },
  { key: 'company', label: 'Company & Role', visible: true },
  { key: 'skills', label: 'Key Skills', visible: true },
  { key: 'notice', label: 'Notice Period', visible: true },
  { key: 'uploaded', label: 'Uploaded', visible: true },
];

function renderHighlightedSnippet(snippet: string, terms: string[]): React.ReactNode {
  if (!snippet) return null;
  const cleanTerms = Array.from(new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2)));
  if (cleanTerms.length === 0) return snippet;
  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = snippet.split(re);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rounded bg-amber-200/90 dark:bg-amber-500/40 px-0.5 text-slate-900 dark:text-amber-100 font-medium">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const AtsCandidatesView: React.FC<AtsCandidatesViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  candidates,
  requirements,
  uploadBatches,
  loading,
  initialRankRequirement,
  initialBatchFilter,
  onClearInitialTriggers,
  onSubmitCandidates,
  onQuickSubmitSuggested,
  onHireAsEmployee,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const { openUploadModal } = useAtsUpload();

  const canCreate = !readOnly && hasPermission(claims, 'ats.candidates.create');
  const canUpload = !readOnly && hasPermission(claims, 'ats.candidates.upload');
  const canImport = !readOnly && hasPermission(claims, 'ats.candidates.import');
  const canSearch = hasPermission(claims, 'ats.candidates.search') || hasPermission(claims, 'ats.candidates.view');
  const canExport = hasPermission(claims, 'ats.candidates.export');
  const canDelete = !readOnly && hasPermission(claims, 'ats.candidates.delete');
  const canViewSalary = hasPermission(claims, 'ats.salary.view');
  const canSubmit = !readOnly && hasPermission(claims, 'ats.submissions.create');
  const canRunScreening = !readOnly && hasPermission(claims, 'ats.screening.run');
  const [quickSubmittingId, setQuickSubmittingId] = useState<string | null>(null);
  const [bulkScreenOpen, setBulkScreenOpen] = useState(false);

  const openRequirements = useMemo(
    () => requirements.filter((r) => r.status === 'Open'),
    [requirements]
  );

  const findSuggestedOpenReq = (cand: AtsCandidateRecord): AtsRequirementRecord | null => {
    if (cand.suggestedRequirementId) {
      const exact = openRequirements.find((r) => r.id === cand.suggestedRequirementId);
      if (exact) return exact;
    }
    if (cand.appliedJobTitle) {
      const norm = cand.appliedJobTitle.trim().toLowerCase();
      if (norm) {
        const match = openRequirements.find(
          (r) =>
            r.title.toLowerCase().includes(norm) || norm.includes(r.title.toLowerCase())
        );
        if (match) return match;
      }
    }
    return null;
  };

  // Search & Ranking state
  const [searchInput, setSearchInput] = useState('');
  const [matchMode, setMatchMode] = useState<'ALL' | 'ANY'>('ALL');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<Map<string, SearchHitResult> | null>(null);
  const [activeSpecialMode, setActiveSpecialMode] = useState<{
    type: 'similar' | 'jd';
    label: string;
  } | null>(null);

  // Rank by JD modal
  const [jdModalOpen, setJdModalOpen] = useState(false);
  const [jdSelectedReqId, setJdSelectedReqId] = useState('');
  const [jdPastedText, setJdPastedText] = useState('');
  const [jdRankingBusy, setJdRankingBusy] = useState(false);

  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [filterLocation, setFilterLocation] = useState('');
  const [filterExpMin, setFilterExpMin] = useState('');
  const [filterExpMax, setFilterExpMax] = useState('');
  const [filterNotice, setFilterNotice] = useState('');
  const [filterSalaryMinLpa, setFilterSalaryMinLpa] = useState('');
  const [filterSalaryMaxLpa, setFilterSalaryMaxLpa] = useState('');
  const [filterUploadedBy, setFilterUploadedBy] = useState('');
  const [filterBatchId, setFilterBatchId] = useState(initialBatchFilter || '');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterIncompleteOnly, setFilterIncompleteOnly] = useState(false);
  const [filterSkill, setFilterSkill] = useState('');

  // Salary lookup cache (only populated when canViewSalary && salary filter or export is used)
  const [salaryByCandId, setSalaryByCandId] = useState<Record<string, AtsCandidateSalaryRecord>>({});

  // View controls (Table default + Card view)
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [columns, setColumns] = useState<ColumnConfig[]>(DEFAULT_COLUMNS);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [sortBy, setSortBy] = useState<CandSortKey>('newest');
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [page, setPage] = useState(1);

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [actionFeedback, setActionFeedback] = useState('');

  // Manual Quick-Add state (only Name required)
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mLocation, setMLocation] = useState('');
  const [mExp, setMExp] = useState('');
  const [mCompany, setMCompany] = useState('');
  const [mRole, setMRole] = useState('');
  const [mSkills, setMSkills] = useState('');
  const [mNotice, setMNotice] = useState('');
  const [mSaving, setMSaving] = useState(false);

  // Active non-soft-deleted candidates
  const activeCandidates = useMemo(
    () => candidates.filter((c) => !c.isSoftDeleted),
    [candidates]
  );

  // Helper: build visibility-scoped query constraints matching firestore.rules
  const scopeWhereClauses = useMemo(() => {
    if (claims.role === 'company_admin' || claims.visibilityScope === 'all_company') {
      return [];
    }
    if (claims.visibilityScope === 'department' && claims.departmentId) {
      return [where('departmentId', '==', claims.departmentId)];
    }
    if (claims.visibilityScope === 'team' && claims.teamId) {
      return [where('teamId', '==', claims.teamId)];
    }
    return [where('ownerId', '==', currentUser.uid)];
  }, [claims, currentUser.uid]);

  // Apply external batch filter if clicked from upload summary
  useEffect(() => {
    if (initialBatchFilter) {
      setFilterBatchId(initialBatchFilter);
      setShowFilters(true);
      onClearInitialTriggers?.();
    }
  }, [initialBatchFilter, onClearInitialTriggers]);

  // Execute JD ranking automatically if triggered from Requirements tab
  useEffect(() => {
    if (!initialRankRequirement) return;
    void (async () => {
      await executeRankByJd(
        `${initialRankRequirement.title}\n${initialRankRequirement.jobDescriptionText || ''}`,
        initialRankRequirement.mustHaveSkills || [],
        `${initialRankRequirement.jobId} — ${initialRankRequirement.title}`
      );
      onClearInitialTriggers?.();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRankRequirement]);

  // Debounced inverted-index search across 5,000+ resumes in <2 seconds
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      if (!activeSpecialMode) {
        setSearchHits(null);
      }
      return;
    }
    if (!canSearch) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        setSearching(true);
        setActiveSpecialMode(null);
        try {
          const parsedTerms = parseSearchQuery(trimmed);
          const queryTokens = Array.from(
            new Set(
              parsedTerms.flatMap((t) =>
                t.canonical.includes('_') ? [t.canonical, ...t.canonical.split('_')] : [t.canonical]
              )
            )
          ).slice(0, 30);

          if (queryTokens.length === 0) {
            setSearchHits(null);
            return;
          }

          const q = query(
            collection(db, paths.searchIndex),
            ...scopeWhereClauses,
            where('tokens', 'array-contains-any', queryTokens),
            limit(500)
          );
          const snap = await getDocs(q);
          const indexDocs = snap.docs.map((d) => ({
            ...(d.data() as AtsSearchIndexRecord),
            candidateId: d.id,
          }));

          const ranked = searchIndexedResumes(indexDocs, trimmed, matchMode);
          const map = new Map<string, SearchHitResult>();
          for (const hit of ranked) map.set(hit.candidateId, hit);
          setSearchHits(map);
          setSortBy('relevance');
          setPage(1);
        } catch (err) {
          console.error('[Vakya ATS Search]', err);
          // Graceful client-side fallback over loaded candidates if index is still building
          const fallbackIndexes = activeCandidates.map((c) => ({
            candidateId: c.id,
            ...buildResumeSearchIndex('', {
              name: c.name,
              skills: c.keySkills,
              currentCompany: c.currentCompany,
              currentDesignation: c.currentDesignation,
              currentLocation: c.currentLocation,
              industry: c.industry,
            }),
          }));
          const ranked = searchIndexedResumes(fallbackIndexes, trimmed, matchMode);
          const map = new Map<string, SearchHitResult>();
          for (const hit of ranked) map.set(hit.candidateId, hit);
          setSearchHits(map);
        } finally {
          setSearching(false);
        }
      })();
    }, 260);

    return () => window.clearTimeout(timer);
  }, [searchInput, matchMode, canSearch, paths.searchIndex, scopeWhereClauses, activeCandidates, activeSpecialMode]);

  // Load salary map on demand when salary filter is entered and user has ats.salary.view
  useEffect(() => {
    if (!canViewSalary) return;
    if (!filterSalaryMinLpa && !filterSalaryMaxLpa) return;
    let cancelled = false;
    void (async () => {
      const updates: Record<string, AtsCandidateSalaryRecord> = { ...salaryByCandId };
      const missing = activeCandidates.filter((c) => c.hasSalaryOnFile && !updates[c.id]).slice(0, 150);
      await Promise.all(
        missing.map(async (c) => {
          try {
            const snap = await getDoc(doc(db, paths.candidateSalaryDoc(c.id)));
            if (snap.exists()) {
              updates[c.id] = snap.data() as AtsCandidateSalaryRecord;
            }
          } catch {
            // Ignore denied
          }
        })
      );
      if (!cancelled) setSalaryByCandId(updates);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewSalary, filterSalaryMinLpa, filterSalaryMaxLpa, activeCandidates.length]);

  const executeFindSimilar = async (sourceCand: AtsCandidateRecord) => {
    setSearching(true);
    setSearchInput('');
    try {
      const sourceSnap = await getDoc(doc(db, paths.searchIndexDoc(sourceCand.id)));
      const allSnap = await getDocs(
        query(collection(db, paths.searchIndex), ...scopeWhereClauses, limit(500))
      );
      const allIndexes = allSnap.docs.map((d) => ({
        ...(d.data() as AtsSearchIndexRecord),
        candidateId: d.id,
      }));
      const sourceIndex = sourceSnap.exists()
        ? { ...(sourceSnap.data() as AtsSearchIndexRecord), candidateId: sourceCand.id }
        : {
            candidateId: sourceCand.id,
            ...buildResumeSearchIndex('', {
              name: sourceCand.name,
              skills: sourceCand.keySkills,
              currentDesignation: sourceCand.currentDesignation,
            }),
          };

      const hits = findSimilarResumes(sourceIndex, allIndexes, 50);
      const map = new Map<string, SearchHitResult>();
      for (const h of hits) map.set(h.candidateId, h);
      setSearchHits(map);
      setActiveSpecialMode({ type: 'similar', label: `Similar to ${sourceCand.name}` });
      setSortBy('relevance');
      setActiveCandidateId(null);
      setPage(1);
    } catch (err) {
      console.error('[Vakya Find Similar]', err);
    } finally {
      setSearching(false);
    }
  };

  const executeRankByJd = async (jdText: string, mustHaveSkills: string[], label: string) => {
    if (!jdText.trim() && mustHaveSkills.length === 0) return;
    setJdRankingBusy(true);
    setSearching(true);
    setSearchInput('');
    try {
      const allSnap = await getDocs(
        query(collection(db, paths.searchIndex), ...scopeWhereClauses, limit(500))
      );
      const allIndexes = allSnap.docs.map((d) => ({
        ...(d.data() as AtsSearchIndexRecord),
        candidateId: d.id,
      }));
      const hits = rankByJobDescription(jdText, mustHaveSkills, allIndexes);
      const map = new Map<string, SearchHitResult>();
      for (const h of hits) map.set(h.candidateId, h);
      setSearchHits(map);
      setActiveSpecialMode({ type: 'jd', label: `Ranked by JD: ${label}` });
      setSortBy('relevance');
      setJdModalOpen(false);
      setPage(1);
    } catch (err) {
      console.error('[Vakya Rank by JD]', err);
    } finally {
      setJdRankingBusy(false);
      setSearching(false);
    }
  };

  const clearSearchAndSpecial = () => {
    setSearchInput('');
    setSearchHits(null);
    setActiveSpecialMode(null);
    setSortBy('newest');
  };

  // Distinct uploaders for filter dropdown
  const uploaders = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of activeCandidates) {
      if (c.uploadedBy) map.set(c.uploadedBy, c.uploadedByName || 'Team Member');
    }
    return Array.from(map.entries());
  }, [activeCandidates]);

  // Filter + Sort pipeline
  const filteredCandidates = useMemo(() => {
    const locQ = filterLocation.trim().toLowerCase();
    const skillQ = filterSkill.trim().toLowerCase();
    const noticeQ = filterNotice.trim().toLowerCase();
    const expMin = filterExpMin !== '' ? Number(filterExpMin) : null;
    const expMax = filterExpMax !== '' ? Number(filterExpMax) : null;
    const salMinInr = canViewSalary && filterSalaryMinLpa !== '' ? Number(filterSalaryMinLpa) * 100_000 : null;
    const salMaxInr = canViewSalary && filterSalaryMaxLpa !== '' ? Number(filterSalaryMaxLpa) * 100_000 : null;

    const list = activeCandidates.filter((c) => {
      if (searchHits && !searchHits.has(c.id)) return false;

      if (locQ) {
        const matchLoc =
          (c.currentLocation || '').toLowerCase().includes(locQ) ||
          (c.preferredLocations || []).some((l) => l.toLowerCase().includes(locQ));
        if (!matchLoc) return false;
      }

      if (expMin !== null && (c.totalExperienceYears == null || c.totalExperienceYears < expMin)) return false;
      if (expMax !== null && (c.totalExperienceYears == null || c.totalExperienceYears > expMax)) return false;

      if (noticeQ && !(c.noticePeriodText || '').toLowerCase().includes(noticeQ)) return false;

      if (canViewSalary && (salMinInr !== null || salMaxInr !== null)) {
        const sal = salaryByCandId[c.id]?.currentSalaryAnnualInr ?? null;
        if (sal === null) return false;
        if (salMinInr !== null && sal < salMinInr) return false;
        if (salMaxInr !== null && sal > salMaxInr) return false;
      }

      if (filterUploadedBy && c.uploadedBy !== filterUploadedBy) return false;
      if (filterBatchId && c.uploadBatchId !== filterBatchId) return false;
      if (filterDateFrom && (c.createdAt || '') < filterDateFrom) return false;
      if (filterDateTo && (c.createdAt || '').slice(0, 10) > filterDateTo) return false;
      if (filterIncompleteOnly && !c.isIncomplete) return false;

      if (skillQ) {
        const hasSkill = (c.keySkills || []).some((s) => s.toLowerCase().includes(skillQ));
        if (!hasSkill) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'relevance' && searchHits) {
        const sa = searchHits.get(a.id)?.score || 0;
        const sb = searchHits.get(b.id)?.score || 0;
        if (sb !== sa) return sb - sa;
      }
      if (sortBy === 'name_az') return a.name.localeCompare(b.name);
      if (sortBy === 'experience_desc') return (b.totalExperienceYears ?? -1) - (a.totalExperienceYears ?? -1);
      if (sortBy === 'location_az') return (a.currentLocation || '').localeCompare(b.currentLocation || '');
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [
    activeCandidates,
    searchHits,
    filterLocation,
    filterExpMin,
    filterExpMax,
    filterNotice,
    canViewSalary,
    filterSalaryMinLpa,
    filterSalaryMaxLpa,
    salaryByCandId,
    filterUploadedBy,
    filterBatchId,
    filterDateFrom,
    filterDateTo,
    filterIncompleteOnly,
    filterSkill,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredCandidates.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCandidates.slice(start, start + pageSize);
  }, [filteredCandidates, safePage, pageSize]);

  const activeCandidate = useMemo(
    () => activeCandidates.find((c) => c.id === activeCandidateId) || null,
    [activeCandidates, activeCandidateId]
  );

  const visibleColSet = useMemo(() => new Set(columns.filter((c) => c.visible).map((c) => c.key)), [columns]);

  const toggleSelectAllOnPage = () => {
    const allSelected = pageItems.length > 0 && pageItems.every((c) => selectedIds.has(c.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageItems.forEach((c) => next.delete(c.id));
      } else {
        pageItems.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  // Bulk Export (Excel or CSV) — logged to audit log & masks salary unless user has ats.salary.view
  const handleBulkExport = async (format: 'xlsx' | 'csv') => {
    if (!canExport || selectedIds.size === 0) return;
    const chosen = filteredCandidates.filter((c) => selectedIds.has(c.id));
    if (chosen.length === 0) return;

    const salMap: Record<string, AtsCandidateSalaryRecord> = { ...salaryByCandId };
    if (canViewSalary) {
      await Promise.all(
        chosen.map(async (c) => {
          if (c.hasSalaryOnFile && !salMap[c.id]) {
            const snap = await getDoc(doc(db, paths.candidateSalaryDoc(c.id))).catch(() => null);
            if (snap?.exists()) salMap[c.id] = snap.data() as AtsCandidateSalaryRecord;
          }
        })
      );
    }

    const headers = [
      'Name',
      'Primary Email',
      'Alternate Emails',
      'Primary Phone',
      'Alternate Phones',
      'Current Location',
      'Preferred Locations',
      'Total Experience',
      'Current Company',
      'Current Designation',
      'Industry',
      'Key Skills',
      'Notice Period',
      ...(canViewSalary ? ['Current Salary', 'Expected Salary'] : []),
      'Uploaded By',
      'Uploaded Date',
    ];

    const rows = chosen.map((c) => [
      c.name,
      c.primaryEmail || '',
      (c.alternateEmails || []).join('; '),
      c.primaryPhone || '',
      (c.alternatePhones || []).join('; '),
      c.currentLocation || '',
      (c.preferredLocations || []).join(', '),
      c.totalExperienceText || (c.totalExperienceYears != null ? `${c.totalExperienceYears} yrs` : ''),
      c.currentCompany || '',
      c.currentDesignation || '',
      c.industry || '',
      (c.keySkills || []).join(', '),
      c.noticePeriodText || '',
      ...(canViewSalary
        ? [
            salMap[c.id]?.currentSalaryText ||
              (salMap[c.id]?.currentSalaryAnnualInr ? formatINR(salMap[c.id].currentSalaryAnnualInr!) : ''),
            salMap[c.id]?.expectedSalaryText || '',
          ]
        : []),
      c.uploadedByName || '',
      formatDateIndia(c.createdAt),
    ]);

    if (format === 'xlsx') {
      downloadExcelWorkbook('Vakya_Candidates_Export.xlsx', 'Candidates', headers, rows);
    } else {
      const csvLines = [headers, ...rows].map((row) =>
        row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
      );
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Vakya_Candidates_Export.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'ats.candidates.exported',
      resourceType: 'ats_candidate',
      resourceId: `export_${chosen.length}`,
      summary: `Exported ${chosen.length} candidate(s) as ${format.toUpperCase()}${canViewSalary ? ' (with salary)' : ' (salary masked)'}.`,
    });
    setActionFeedback(`Exported ${chosen.length} candidate(s) to ${format.toUpperCase()}.`);
  };

  // Bulk Soft Delete (30-day retention)
  const handleBulkSoftDelete = async () => {
    if (!canDelete || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const nowIso = new Date().toISOString();
    const purgeDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    try {
      for (let i = 0; i < ids.length; i += 200) {
        const wb = writeBatch(db);
        ids.slice(i, i + 200).forEach((id) => {
          wb.set(
            doc(db, paths.candidateDoc(id)),
            {
              isSoftDeleted: true,
              softDeletedAt: nowIso,
              purgeScheduledAt: purgeDate,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        });
        await wb.commit();
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.candidates.soft_deleted',
        resourceType: 'ats_candidate',
        resourceId: `batch_${ids.length}`,
        summary: `Soft-deleted ${ids.length} candidate(s) (30-day recovery window).`,
      });
      setSelectedIds(new Set());
      setDeleteConfirmOpen(false);
      setActionFeedback(`Moved ${ids.length} candidate(s) to trash (30-day retention).`);
    } catch {
      setActionFeedback('Some candidates could not be deleted. Please check your permissions.');
    }
  };

  // Manual Candidate Creation (Only Name required)
  const handleCreateManualCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || !mName.trim()) return;
    setMSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const candRef = doc(collection(db, paths.candidates));
      const cleanEmail = mEmail.trim().toLowerCase();
      const cleanPhone = mPhone.trim();
      const exp = parseExperienceYears(mExp);
      const np = parseNoticePeriod(mNotice);
      const skills = splitMultiValueList(mSkills);

      const newCand: Omit<AtsCandidateRecord, 'id'> = {
        companyId,
        name: mName.trim(),
        ...(cleanEmail ? { primaryEmail: cleanEmail } : {}),
        alternateEmails: [],
        ...(cleanPhone ? { primaryPhone: cleanPhone } : {}),
        alternatePhones: [],
        ...(mLocation.trim() ? { currentLocation: mLocation.trim() } : {}),
        preferredLocations: [],
        ...(exp.years !== null ? { totalExperienceYears: exp.years, totalExperienceText: exp.originalText } : {}),
        ...(mCompany.trim() ? { currentCompany: mCompany.trim() } : {}),
        ...(mRole.trim() ? { currentDesignation: mRole.trim() } : {}),
        keySkills: skills,
        ...(np.originalText ? { noticePeriodText: np.originalText, noticePeriodDays: np.days } : {}),
        source: 'manual',
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        ownerId: currentUser.uid,
        ...(claims.teamId ? { teamId: claims.teamId } : {}),
        ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
        isIncomplete: computeCandidateIncomplete({
          name: mName.trim(),
          primaryEmail: cleanEmail || undefined,
          primaryPhone: cleanPhone || undefined,
        }),
        doNotContact: false,
        isSoftDeleted: false,
        resumeStatus: 'no_resume',
        previousResumes: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const wb = writeBatch(db);
      wb.set(candRef, newCand);
      const idxBuilt = buildResumeSearchIndex('', {
        name: newCand.name,
        skills,
        currentCompany: newCand.currentCompany,
        currentDesignation: newCand.currentDesignation,
        currentLocation: newCand.currentLocation,
      });
      wb.set(doc(db, paths.searchIndexDoc(candRef.id)), {
        companyId,
        candidateId: candRef.id,
        ownerId: currentUser.uid,
        ...(claims.teamId ? { teamId: claims.teamId } : {}),
        ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
        ...idxBuilt,
        updatedAt: nowIso,
      });
      if (cleanEmail) {
        const emKey = await computeDedupeKeyHash('email_hash', cleanEmail);
        wb.set(doc(db, paths.dedupeDoc(emKey)), { companyId, keyHash: emKey, kind: 'email_hash', createdAt: nowIso });
      }
      if (cleanPhone) {
        const phDigits = normalizeIndianPhoneDigits(cleanPhone);
        if (phDigits) {
          const phKey = await computeDedupeKeyHash('phone_hash', phDigits);
          wb.set(doc(db, paths.dedupeDoc(phKey)), { companyId, keyHash: phKey, kind: 'phone_hash', createdAt: nowIso });
        }
      }
      await wb.commit();

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.candidate.created',
        resourceType: 'ats_candidate',
        resourceId: candRef.id,
        summary: `Added candidate ${mName.trim()} manually.`,
      });

      setMName('');
      setMEmail('');
      setMPhone('');
      setMLocation('');
      setMExp('');
      setMCompany('');
      setMRole('');
      setMSkills('');
      setMNotice('');
      setManualModalOpen(false);
      setActiveCandidateId(candRef.id);
    } catch {
      setActionFeedback('Could not create candidate. Please try again.');
    } finally {
      setMSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prominent Search Bar + Match ALL/ANY + Rank by JD */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              disabled={!canSearch}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search resumes by skill, e.g. Java, React, SAP, Accounts Payable"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 pl-10 pr-10 py-2.5 text-sm focus:border-[#0F294A] dark:focus:border-sky-500 focus:outline-none"
            />
            {searching && (
              <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-[#0F294A] dark:text-sky-400" />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Match ALL (default) / Match ANY */}
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 text-xs bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setMatchMode('ALL')}
                className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                  matchMode === 'ALL'
                    ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Match ALL
              </button>
              <button
                type="button"
                onClick={() => setMatchMode('ANY')}
                className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                  matchMode === 'ANY'
                    ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Match ANY
              </button>
            </div>

            {canSearch && (
              <button
                type="button"
                onClick={() => setJdModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0F294A] dark:text-sky-400" />
                Rank by job description
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
                showFilters
                  ? 'border-[#0F294A] bg-blue-50/70 text-[#0F294A] dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              Filters
            </button>
          </div>
        </div>

        {/* Active Search / Similar / JD Banner */}
        {(activeSpecialMode || searchHits) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50/70 dark:bg-sky-950/40 border border-blue-200/70 dark:border-sky-900 px-3 py-2 text-xs">
            <span className="text-slate-700 dark:text-slate-200">
              {activeSpecialMode ? (
                <>
                  <strong>{activeSpecialMode.label}</strong> · {filteredCandidates.length} ranked match(es)
                </>
              ) : (
                <>
                  Search results for <strong>&ldquo;{searchInput}&rdquo;</strong> ({matchMode === 'ALL' ? 'Match ALL' : 'Match ANY'}) ·{' '}
                  <strong>{filteredCandidates.length}</strong> match(es)
                </>
              )}
            </span>
            <button
              type="button"
              onClick={clearSearchAndSpecial}
              className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              Clear search
            </button>
          </div>
        )}

        {/* Collapsible Filter Panel */}
        {showFilters && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Location</label>
              <input
                type="text"
                value={filterLocation}
                onChange={(e) => { setFilterLocation(e.target.value); setPage(1); }}
                placeholder="City or preferred location"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Min Exp (yrs)</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={filterExpMin}
                  onChange={(e) => { setFilterExpMin(e.target.value); setPage(1); }}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Max Exp (yrs)</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={filterExpMax}
                  onChange={(e) => { setFilterExpMax(e.target.value); setPage(1); }}
                  placeholder="25"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Notice Period</label>
              <input
                type="text"
                value={filterNotice}
                onChange={(e) => { setFilterNotice(e.target.value); setPage(1); }}
                placeholder="e.g. Immediate, 30"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Skill Filter</label>
              <input
                type="text"
                value={filterSkill}
                onChange={(e) => { setFilterSkill(e.target.value); setPage(1); }}
                placeholder="e.g. React, SAP"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>

            {canViewSalary && (
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Min Salary (LPA)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={filterSalaryMinLpa}
                    onChange={(e) => { setFilterSalaryMinLpa(e.target.value); setPage(1); }}
                    placeholder="e.g. 6"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Max Salary (LPA)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={filterSalaryMaxLpa}
                    onChange={(e) => { setFilterSalaryMaxLpa(e.target.value); setPage(1); }}
                    placeholder="e.g. 24"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Uploaded By</label>
              <select
                value={filterUploadedBy}
                onChange={(e) => { setFilterUploadedBy(e.target.value); setPage(1); }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="">All uploaders</option>
                {uploaders.map(([uid, uname]) => (
                  <option key={uid} value={uid}>
                    {uname}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Upload Batch</label>
              <select
                value={filterBatchId}
                onChange={(e) => { setFilterBatchId(e.target.value); setPage(1); }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="">All batches</option>
                {uploadBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.uploadedCount})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => { setFilterDateFrom(e.target.value); setPage(1); }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => { setFilterDateTo(e.target.value); setPage(1); }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filterIncompleteOnly}
                  onChange={(e) => { setFilterIncompleteOnly(e.target.checked); setPage(1); }}
                />
                Show incomplete profiles only
              </label>
              <button
                type="button"
                onClick={() => {
                  setFilterLocation('');
                  setFilterExpMin('');
                  setFilterExpMax('');
                  setFilterNotice('');
                  setFilterSalaryMinLpa('');
                  setFilterSalaryMaxLpa('');
                  setFilterUploadedBy('');
                  setFilterBatchId('');
                  setFilterDateFrom('');
                  setFilterDateTo('');
                  setFilterIncompleteOnly(false);
                  setFilterSkill('');
                  setPage(1);
                }}
                className="text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
              >
                Reset all filters
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Toolbar: Actions + Sort + Column Chooser + View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {canUpload && (
            <button
              type="button"
              onClick={openUploadModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
            >
              <Upload className="h-3.5 w-3.5" />
              + Upload Resumes
            </button>
          )}
          {canImport && (
            <button
              type="button"
              onClick={() => setExcelModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Import Excel
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Manually
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CandSortKey)}
            aria-label="Sort candidates"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            {searchHits && <option value="relevance">Sort: Best Match</option>}
            <option value="newest">Sort: Newest First</option>
            <option value="name_az">Sort: Name A–Z</option>
            <option value="experience_desc">Sort: Highest Experience</option>
            <option value="location_az">Sort: Location A–Z</option>
          </select>

          {/* Column Chooser */}
          {viewMode === 'table' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Columns3 className="h-3.5 w-3.5" />
                Columns
              </button>
              {colMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 z-30 space-y-1">
                  {columns.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={col.visible}
                        disabled={col.key === 'name'}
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

          {/* Table / Card toggle */}
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`rounded p-1.5 ${
                viewMode === 'table'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              aria-label="Card view"
              className={`rounded p-1.5 ${
                viewMode === 'card'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {actionFeedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200">
          <span>{actionFeedback}</span>
          <button type="button" onClick={() => setActionFeedback('')} className="text-slate-400 hover:text-slate-600">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F294A]/20 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/40 px-4 py-2.5 text-xs">
          <span className="font-semibold text-[#0F294A] dark:text-sky-300">
            {selectedIds.size} candidate(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => void handleBulkExport('xlsx')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Excel
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkExport('csv')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </>
            )}
            {canRunScreening && openRequirements.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkScreenOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Screen against requirement
              </button>
            )}
            {canSubmit && onSubmitCandidates && (
              <button
                type="button"
                onClick={() => {
                  const chosen = filteredCandidates.filter((c) => selectedIds.has(c.id));
                  if (chosen.length > 0) onSubmitCandidates(chosen, null);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 font-medium text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to requirement
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2.5 py-1.5 font-medium text-red-700 dark:text-red-300 hover:bg-red-100"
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

      {/* Loading Skeleton / Empty State / Table or Card Results */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : activeCandidates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <FileText className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No candidates yet. Upload resumes to get started
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Drag and drop PDF, DOC, or DOCX resumes (single files, folders, or ZIP archives) or import candidate spreadsheets using the Vakya Excel template.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {canUpload && (
              <button
                type="button"
                onClick={openUploadModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                + Upload Resumes
              </button>
            )}
            {canImport && (
              <button
                type="button"
                onClick={() => setExcelModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Import Excel
              </button>
            )}
          </div>
        </div>
      ) : filteredCandidates.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No matching candidates found
          </p>
          <p className="text-xs text-slate-500">
            Try switching to &ldquo;Match ANY&rdquo; or clearing one of your active filters.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-left text-xs border-collapse min-w-[820px]">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={pageItems.length > 0 && pageItems.every((c) => selectedIds.has(c.id))}
                      onChange={toggleSelectAllOnPage}
                    />
                  </th>
                  {visibleColSet.has('name') && <th className="px-3 py-3 font-semibold">Candidate</th>}
                  {visibleColSet.has('contact') && <th className="px-3 py-3 font-semibold">Contact</th>}
                  {visibleColSet.has('location') && <th className="px-3 py-3 font-semibold">Location</th>}
                  {visibleColSet.has('experience') && <th className="px-3 py-3 font-semibold">Experience</th>}
                  {visibleColSet.has('company') && <th className="px-3 py-3 font-semibold">Company & Role</th>}
                  {visibleColSet.has('skills') && <th className="px-3 py-3 font-semibold">Key Skills</th>}
                  {visibleColSet.has('notice') && <th className="px-3 py-3 font-semibold">Notice</th>}
                  {visibleColSet.has('uploaded') && <th className="px-3 py-3 font-semibold">Uploaded</th>}
                  {canSubmit && <th className="px-3 py-3 font-semibold text-right">Submit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {pageItems.map((cand) => {
                  const hit = searchHits?.get(cand.id);
                  const isSelected = selectedIds.has(cand.id);
                  return (
                    <tr
                      key={cand.id}
                      onClick={() => setActiveCandidateId(cand.id)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        activeCandidateId === cand.id ? 'bg-blue-50/50 dark:bg-sky-950/30' : ''
                      }`}
                    >
                      <td
                        className="px-3 py-3 align-top"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${cand.name}`}
                          checked={isSelected}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (checked) next.add(cand.id);
                              else next.delete(cand.id);
                              return next;
                            });
                          }}
                        />
                      </td>

                      {visibleColSet.has('name') && (
                        <td className="px-3 py-3 align-top max-w-[260px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {cand.name}
                            </span>
                            {cand.isIncomplete && (
                              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                Incomplete
                              </span>
                            )}
                            {cand.doNotContact && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-red-50 dark:bg-red-950/60 px-1.5 py-0.5 text-[10px] font-medium text-red-700 dark:text-red-300">
                                <Ban className="h-2.5 w-2.5" />
                                DNC
                              </span>
                            )}
                            {hit && (
                              <span className="rounded bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                {hit.score}% match
                              </span>
                            )}
                          </div>

                          {cand.resumeStatus === 'no_resume' && (
                            <span className="mt-0.5 inline-block text-[11px] text-amber-700 dark:text-amber-400">
                              No resume attached
                            </span>
                          )}
                          {cand.resumeStatus === 'scanned_no_text' && (
                            <span className="mt-0.5 inline-block text-[11px] text-slate-400">
                              Scanned PDF (image only)
                            </span>
                          )}
                          {cand.resumeStatus === 'reading' && (
                            <span className="mt-0.5 inline-block text-[11px] text-indigo-600 dark:text-indigo-400">
                              Reading resume...
                            </span>
                          )}

                          {hit && (
                            <div className="mt-1.5 space-y-1">
                              <p className="text-[11px] text-[#0F294A] dark:text-sky-400 font-medium">
                                Matched: {hit.matchedKeywords.join(', ')}
                              </p>
                              {hit.snippet && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                  {renderHighlightedSnippet(hit.snippet, hit.highlightTerms)}
                                </p>
                              )}
                            </div>
                          )}

                          {/* One-click Suggested Requirement chip for Excel-imported candidates */}
                          {(() => {
                            const suggestedReq = findSuggestedOpenReq(cand);
                            if (!suggestedReq || !canSubmit) return null;
                            const busy = quickSubmittingId === cand.id;
                            return (
                              <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (onQuickSubmitSuggested) {
                                      setQuickSubmittingId(cand.id);
                                      try {
                                        await onQuickSubmitSuggested(cand, suggestedReq);
                                      } finally {
                                        setQuickSubmittingId(null);
                                      }
                                    } else {
                                      onSubmitCandidates?.([cand], suggestedReq);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                                >
                                  <Sparkles className="h-2.5 w-2.5" />
                                  {busy
                                    ? 'Submitting...'
                                    : `Suggested requirement: ${suggestedReq.jobId} — ${suggestedReq.title}`}
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                      )}

                      {visibleColSet.has('contact') && (
                        <td className="px-3 py-3 align-top text-slate-600 dark:text-slate-300">
                          <div className="truncate max-w-[180px]">{cand.primaryEmail || '—'}</div>
                          <div className="text-[11px] text-slate-400">
                            {cand.primaryPhone || '—'}
                            {(cand.alternateEmails?.length || 0) + (cand.alternatePhones?.length || 0) > 0 && (
                              <span className="ml-1 text-[#1D4ED8] dark:text-sky-400">
                                +{(cand.alternateEmails?.length || 0) + (cand.alternatePhones?.length || 0)} alt
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {visibleColSet.has('location') && (
                        <td className="px-3 py-3 align-top text-slate-600 dark:text-slate-300 max-w-[140px]">
                          <div className="truncate" title={cand.currentLocation || ''}>
                            {cand.currentLocation || '—'}
                          </div>
                        </td>
                      )}

                      {visibleColSet.has('experience') && (
                        <td className="px-3 py-3 align-top text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {cand.totalExperienceText ||
                            (cand.totalExperienceYears != null ? `${cand.totalExperienceYears} yrs` : '—')}
                        </td>
                      )}

                      {visibleColSet.has('company') && (
                        <td className="px-3 py-3 align-top max-w-[180px]">
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {cand.currentDesignation || '—'}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {cand.currentCompany || ''}
                          </div>
                        </td>
                      )}

                      {visibleColSet.has('skills') && (
                        <td className="px-3 py-3 align-top max-w-[200px]">
                          {cand.keySkills?.length ? (
                            <div className="flex flex-wrap gap-1">
                              {cand.keySkills.slice(0, 3).map((sk) => (
                                <span
                                  key={sk}
                                  className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300"
                                >
                                  {sk}
                                </span>
                              ))}
                              {cand.keySkills.length > 3 && (
                                <span className="text-[11px] text-slate-400">
                                  +{cand.keySkills.length - 3} more
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}

                      {visibleColSet.has('notice') && (
                        <td className="px-3 py-3 align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {cand.noticePeriodText || '—'}
                        </td>
                      )}

                      {visibleColSet.has('uploaded') && (
                        <td className="px-3 py-3 align-top text-slate-500 whitespace-nowrap">
                          <div>{formatDateIndia(cand.createdAt)}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[110px]">
                            {cand.uploadedByName || ''}
                          </div>
                        </td>
                      )}
                      {canSubmit && (
                        <td
                          className="px-3 py-3 align-top text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onSubmitCandidates?.([cand], findSuggestedOpenReq(cand))}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium text-[#0F294A] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Plus className="h-3 w-3" />
                            Add to req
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
        /* Card View */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {pageItems.map((cand) => {
            const hit = searchHits?.get(cand.id);
            return (
              <div
                key={cand.id}
                onClick={() => setActiveCandidateId(cand.id)}
                className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-[#0F294A] dark:hover:border-sky-500 transition-colors space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {cand.name}
                    </h3>
                    <p className="text-xs text-slate-500 truncate">
                      {[cand.currentDesignation, cand.currentCompany].filter(Boolean).join(' · ') || 'No role recorded'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hit && (
                      <span className="rounded bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {hit.score}%
                      </span>
                    )}
                    {cand.isIncomplete && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-500">
                        Incomplete
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                  <p className="truncate">{cand.primaryEmail || 'No email'} · {cand.primaryPhone || 'No phone'}</p>
                  <p className="text-slate-500">
                    {cand.currentLocation || 'Location not set'} ·{' '}
                    {cand.totalExperienceText || (cand.totalExperienceYears != null ? `${cand.totalExperienceYears} yrs` : 'Exp N/A')} ·{' '}
                    {cand.noticePeriodText || 'Notice N/A'}
                  </p>
                </div>

                {hit && (
                  <div className="rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/60 p-2 text-[11px]">
                    <p className="font-medium text-[#0F294A] dark:text-sky-300">
                      Matched: {hit.matchedKeywords.join(', ')}
                    </p>
                    {hit.snippet && (
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400 line-clamp-2">
                        {renderHighlightedSnippet(hit.snippet, hit.highlightTerms)}
                      </p>
                    )}
                  </div>
                )}

                {cand.keySkills?.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {cand.keySkills.slice(0, 5).map((sk) => (
                      <span
                        key={sk}
                        className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                  <span>{cand.resumeStatus === 'no_resume' ? 'No resume attached' : cand.currentResume?.fileName || 'Resume on file'}</span>
                  <span>{formatDateIndia(cand.createdAt)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {filteredCandidates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400 pt-1">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredCandidates.length)} of{' '}
            <strong>{filteredCandidates.length}</strong> candidate(s)
          </span>
          <div className="flex items-center gap-3">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as 25 | 50 | 100);
                setPage(1);
              }}
              aria-label="Rows per page"
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-2 tabular-nums">
                Page {safePage} / {totalPages}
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
      )}

      {/* Right-Side Resume & Candidate Details Sidebar */}
      {activeCandidate && (
        <AtsCandidateSidebar
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          candidate={activeCandidate}
          requirements={requirements}
          highlightTerms={searchHits?.get(activeCandidate.id)?.highlightTerms || []}
          onClose={() => setActiveCandidateId(null)}
          onFindSimilar={(cand) => void executeFindSimilar(cand)}
          onHireAsEmployee={onHireAsEmployee}
        />
      )}

      {/* Excel Import Modal */}
      <AtsCandidateExcelImportModal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
        companyId={companyId}
        claims={claims}
        currentUser={currentUser}
        existingCandidates={activeCandidates}
        requirements={requirements}
        onImportComplete={(batchId) => {
          setFilterBatchId(batchId);
          setShowFilters(true);
        }}
      />

      {/* Rank by Job Description Modal */}
      <Modal open={jdModalOpen} onClose={() => setJdModalOpen(false)} title="Rank Resumes by Job Description" maxWidth="lg">
        <div className="space-y-4 text-xs">
          {requirements.length > 0 && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Pick an existing requirement
              </label>
              <select
                value={jdSelectedReqId}
                onChange={(e) => {
                  const id = e.target.value;
                  setJdSelectedReqId(id);
                  const req = requirements.find((r) => r.id === id);
                  if (req) {
                    setJdPastedText(
                      [req.title, ...(req.mustHaveSkills || []), req.jobDescriptionText || ''].filter(Boolean).join('\n')
                    );
                  }
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="">-- Select a requirement (optional) --</option>
                {requirements.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.jobId} — {r.title} ({r.clientName})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Or paste Job Description / required skills
            </label>
            <textarea
              rows={7}
              value={jdPastedText}
              onChange={(e) => setJdPastedText(e.target.value)}
              placeholder="Paste the job description or key required skills here..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setJdModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={jdRankingBusy || !jdPastedText.trim()}
              onClick={() => {
                const req = requirements.find((r) => r.id === jdSelectedReqId);
                void executeRankByJd(
                  jdPastedText,
                  req?.mustHaveSkills || [],
                  req ? `${req.jobId} — ${req.title}` : 'Pasted Job Description'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {jdRankingBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Rank Candidates
            </button>
          </div>
        </div>
      </Modal>

      {/* Manual Quick-Add Candidate Modal (Only Name Required) */}
      <Modal open={manualModalOpen} onClose={() => setManualModalOpen(false)} title="Add Candidate Manually" maxWidth="md">
        <form onSubmit={(e) => void handleCreateManualCandidate(e)} className="space-y-3 text-xs">
          <p className="text-slate-500">
            Only Name is required. Any missing details can be completed inline anytime.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="e.g. Priya Deshmukh"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Email ID</label>
              <input
                type="email"
                value={mEmail}
                onChange={(e) => setMEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone Number</label>
              <input
                type="text"
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Current Location</label>
              <input
                type="text"
                value={mLocation}
                onChange={(e) => setMLocation(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Total Experience</label>
              <input
                type="text"
                value={mExp}
                onChange={(e) => setMExp(e.target.value)}
                placeholder="4 years"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Current Company</label>
              <input
                type="text"
                value={mCompany}
                onChange={(e) => setMCompany(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Current Designation</label>
              <input
                type="text"
                value={mRole}
                onChange={(e) => setMRole(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Notice Period</label>
              <input
                type="text"
                value={mNotice}
                onChange={(e) => setMNotice(e.target.value)}
                placeholder="30 days"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Key Skills</label>
              <input
                type="text"
                value={mSkills}
                onChange={(e) => setMSkills(e.target.value)}
                placeholder="Java, SQL"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={mSaving || !mName.trim()}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {mSaving ? 'Saving...' : 'Save Candidate'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Soft Delete Confirmation Modal */}
      <Modal open={deleteConfirmOpen} onClose={() => setDeleteConfirmOpen(false)} title="Confirm Soft Delete">
        <div className="space-y-4 text-xs">
          <p className="text-slate-700 dark:text-slate-300">
            Are you sure you want to delete <strong>{selectedIds.size}</strong> selected candidate(s)? Deleted profiles are retained safely in soft-deleted state for 30 days before permanent removal.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleBulkSoftDelete()}
              className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
            >
              Move to Trash (30 days)
            </button>
          </div>
        </div>
      </Modal>
      <AtsBulkScreenModal
        open={bulkScreenOpen}
        onClose={() => setBulkScreenOpen(false)}
        companyId={companyId}
        selectedCandidates={filteredCandidates.filter((c) => selectedIds.has(c.id))}
        openRequirements={openRequirements}
        onQuickSubmitCandidate={async (cand, req) => {
          setBulkScreenOpen(false);
          if (canSubmit && onSubmitCandidates) {
            onSubmitCandidates([cand], req);
          }
        }}
      />
    </div>
  );
};

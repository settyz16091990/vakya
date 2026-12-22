import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Award,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  Kanban,
  Plus,
  Send,
  Store,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAtsUpload } from '../../context/AtsUploadContext';
import { submitCandidateToRequirement } from '../../lib/atsPhase2bActions';
import { db } from '../../lib/firebase';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsAiUsageRecord,
  type AtsCandidateRecord,
  type AtsClientRecord,
  type AtsEndClientRecord,
  type AtsInterviewRecord,
  type AtsPlacementRecord,
  type AtsRequirementRecord,
  type AtsSettingsRecord,
  type AtsSubmissionRecord,
  type AtsUploadBatchRecord,
} from '../../types/ats';
import { getCurrentMonthKey } from '../../lib/aiScreeningEngine';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  TeamRecord,
  VendorRecord,
} from '../../types/vakya';
import { AtsBulkUploadModal } from './AtsBulkUploadModal';
import { AtsCandidatesView } from './AtsCandidatesView';
import { AtsClientsView } from './AtsClientsView';
import { AtsInterviewsView } from './AtsInterviewsView';
import { AtsPipelineView } from './AtsPipelineView';
import { AtsPlacementsView } from './AtsPlacementsView';
import { AtsReportsView } from './AtsReportsView';
import { AtsRequirementsView } from './AtsRequirementsView';
import { AtsSubmissionSidebar } from './AtsSubmissionSidebar';
import { AtsSubmitCandidateModal } from './AtsSubmitCandidateModal';
import { AtsSubmissionsView } from './AtsSubmissionsView';
import { AtsVendorSubmissionsView } from './AtsVendorSubmissionsView';

export type AtsTabId =
  | 'requirements'
  | 'candidates'
  | 'submissions'
  | 'vendor_submissions'
  | 'pipeline'
  | 'interviews'
  | 'placements'
  | 'reports'
  | 'clients';

interface AtsModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
  teams: TeamRecord[];
  vendors?: VendorRecord[];
  initialTab?: AtsTabId;
  openSubmitOnMount?: boolean;
  onConsumeQuickSubmit?: () => void;
  onHireAsEmployee?: (candidate: AtsCandidateRecord) => void;
}

export const AtsModuleWorkspace: React.FC<AtsModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
  teams,
  vendors = [],
  initialTab,
  openSubmitOnMount,
  onConsumeQuickSubmit,
  onHireAsEmployee,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const { openUploadModal, registerCandidatesSnapshot, onViewUploadedCandidatesRef } = useAtsUpload();

  const canViewRequirements = hasPermission(claims, 'ats.requirements.view');
  const canViewCandidates =
    hasPermission(claims, 'ats.candidates.view') || hasPermission(claims, 'ats.candidates.search');
  const canViewSubmissions = hasPermission(claims, 'ats.submissions.view');
  const canCreateSubmissions = !readOnly && hasPermission(claims, 'ats.submissions.create');
  const canViewClients = hasPermission(claims, 'ats.clients.view');
  const canUploadResumes = !readOnly && hasPermission(claims, 'ats.candidates.upload');
  const canReviewVendorSubs =
    claims.role === 'company_admin' || hasPermission(claims, 'ats.vendorsubmissions.review');
  const canViewReports =
    claims.role === 'company_admin' || hasPermission(claims, 'ats.reports.view');

  const availableTabs = useMemo(() => {
    const list: {
      id: AtsTabId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    }[] = [];
    if (canViewRequirements) list.push({ id: 'requirements', label: 'Requirements', icon: Briefcase });
    if (canViewCandidates) list.push({ id: 'candidates', label: 'Candidates & Search', icon: Users });
    if (canViewSubmissions) {
      list.push({ id: 'submissions', label: 'Submissions', icon: Send });
      if (canReviewVendorSubs) {
        list.push({ id: 'vendor_submissions', label: 'Vendor Submissions', icon: Store });
      }
      list.push({ id: 'pipeline', label: 'Pipeline', icon: Kanban });
      list.push({ id: 'interviews', label: 'Interviews', icon: Calendar });
      list.push({ id: 'placements', label: 'Placements', icon: Award });
    }
    if (canViewReports) list.push({ id: 'reports', label: 'Reports', icon: BarChart3 });
    if (canViewClients) list.push({ id: 'clients', label: 'Clients', icon: Building2 });
    return list;
  }, [
    canViewRequirements,
    canViewCandidates,
    canViewSubmissions,
    canReviewVendorSubs,
    canViewReports,
    canViewClients,
  ]);

  const [activeTab, setActiveTab] = useState<AtsTabId>(() => {
    if (initialTab && availableTabs.some((t) => t.id === initialTab)) return initialTab;
    return availableTabs[0]?.id || 'requirements';
  });

  useEffect(() => {
    if (initialTab && availableTabs.some((t) => t.id === initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab, availableTabs]);

  // Live tenant-isolated ATS collections (ALL strictly under companies/{companyId}/ats/{companyId}_ats/...)
  const [clients, setClients] = useState<AtsClientRecord[]>([]);
  const [endClientsByClient, setEndClientsByClient] = useState<Record<string, AtsEndClientRecord[]>>({});
  const [requirements, setRequirements] = useState<AtsRequirementRecord[]>([]);
  const [candidates, setCandidates] = useState<AtsCandidateRecord[]>([]);
  const [uploadBatches, setUploadBatches] = useState<AtsUploadBatchRecord[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(true);

  // Phase 2B live collections
  const [atsSettings, setAtsSettings] = useState<AtsSettingsRecord | null>(null);
  const [submissions, setSubmissions] = useState<AtsSubmissionRecord[]>([]);
  const [interviews, setInterviews] = useState<AtsInterviewRecord[]>([]);
  const [placements, setPlacements] = useState<AtsPlacementRecord[]>([]);
  const [aiUsage, setAiUsage] = useState<AtsAiUsageRecord | null>(null);

  // Cross-tab triggers & drawers/modals
  const [rankRequirementTrigger, setRankRequirementTrigger] = useState<AtsRequirementRecord | null>(null);
  const [batchFilterTrigger, setBatchFilterTrigger] = useState<string>('');
  const [submitModalState, setSubmitModalState] = useState<{
    open: boolean;
    initialRequirement?: AtsRequirementRecord | null;
    initialCandidates?: AtsCandidateRecord[];
  }>({ open: false });
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(null);
  const [scheduleInterviewTrigger, setScheduleInterviewTrigger] = useState<AtsSubmissionRecord | null>(null);
  const [placementTrigger, setPlacementTrigger] = useState<AtsSubmissionRecord | null>(null);
  const [workspaceFeedback, setWorkspaceFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (openSubmitOnMount && canCreateSubmissions) {
      setSubmitModalState({ open: true });
      onConsumeQuickSubmit?.();
    }
  }, [openSubmitOnMount, canCreateSubmissions, onConsumeQuickSubmit]);

  // Keep global upload context aware of visible candidates and batch-view navigation
  useEffect(() => {
    registerCandidatesSnapshot(candidates);
  }, [candidates, registerCandidatesSnapshot]);

  useEffect(() => {
    onViewUploadedCandidatesRef.current = (batchId: string) => {
      setBatchFilterTrigger(batchId);
      setActiveTab('candidates');
    };
    return () => {
      onViewUploadedCandidatesRef.current = null;
    };
  }, [onViewUploadedCandidatesRef]);

  // Live listeners for Clients, Requirements, Candidates, Submissions, Interviews, Placements & Settings
  useEffect(() => {
    if (!companyId) return;
    const unsubs: (() => void)[] = [];

    const buildScopedQuery = (colPath: string, maxRows = 1000) => {
      const base = collection(db, colPath);
      if (claims.role === 'company_admin' || claims.visibilityScope === 'all_company') {
        return query(base, limit(maxRows));
      }
      if (claims.visibilityScope === 'department' && claims.departmentId) {
        return query(base, where('departmentId', '==', claims.departmentId), limit(maxRows));
      }
      if (claims.visibilityScope === 'team' && claims.teamId) {
        return query(base, where('teamId', '==', claims.teamId), limit(maxRows));
      }
      return query(base, where('ownerId', '==', currentUser.uid), limit(maxRows));
    };

    // 0. Per-company ATS Settings
    unsubs.push(
      onSnapshot(
        doc(db, paths.settingsDoc),
        (snap) => {
          if (snap.exists()) {
            setAtsSettings({ ...(snap.data() as AtsSettingsRecord), id: snap.id });
          } else {
            setAtsSettings({
              id: `${companyId}_ats_config`,
              companyId,
              pipelineStages: [...DEFAULT_ATS_PIPELINE_STAGES],
              outcomeStages: [...ATS_OUTCOME_STAGES],
              duplicateLockPeriodDays: 0,
              staleSubmissionDays: 7,
              guaranteeReminderDays: 14,
              updatedAt: '',
            });
          }
        },
        () => {}
      )
    );

    // 1. Clients
    if (canViewClients || canViewRequirements || canViewSubmissions) {
      unsubs.push(
        onSnapshot(
          query(collection(db, paths.clients), limit(500)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsClientRecord), id: d.id }))
              .sort((a, b) => a.clientCode.localeCompare(b.clientCode));
            setClients(list);
          },
          () => {}
        )
      );
    }

    // 2. Requirements (always sorted live NEWEST FIRST by postedAt)
    if (canViewRequirements || canViewSubmissions || canViewCandidates) {
      unsubs.push(
        onSnapshot(
          query(collection(db, paths.requirements), limit(500)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsRequirementRecord), id: d.id }))
              .sort((a, b) => (b.postedAt || b.createdAt || '').localeCompare(a.postedAt || a.createdAt || ''));
            setRequirements(list);
          },
          () => {}
        )
      );
    }

    // 3. Candidates (strictly visibility-scoped)
    if (canViewCandidates || canCreateSubmissions) {
      setCandidatesLoading(true);
      unsubs.push(
        onSnapshot(
          buildScopedQuery(paths.candidates, 1000),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsCandidateRecord), id: d.id }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setCandidates(list);
            setCandidatesLoading(false);
          },
          () => {
            setCandidatesLoading(false);
          }
        )
      );

      // Upload batches (Admin sees all; recruiter sees own)
      const batchBase = collection(db, paths.uploadBatches);
      const batchQuery =
        claims.role === 'company_admin'
          ? query(batchBase, limit(200))
          : query(batchBase, where('uploadedBy', '==', currentUser.uid), limit(200));
      unsubs.push(
        onSnapshot(
          batchQuery,
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsUploadBatchRecord), id: d.id }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setUploadBatches(list);
          },
          () => {}
        )
      );
    } else {
      setCandidatesLoading(false);
    }

    // 4. Phase 2B: Submissions, Interviews & Placements (all strictly visibility-scoped!)
    if (canViewSubmissions) {
      unsubs.push(
        onSnapshot(
          buildScopedQuery(paths.submissions, 1000),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsSubmissionRecord), id: d.id }))
              .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
            setSubmissions(list);
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          buildScopedQuery(paths.interviews, 500),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsInterviewRecord), id: d.id }))
              .sort((a, b) => (a.scheduledAtIso || '').localeCompare(b.scheduledAtIso || ''));
            setInterviews(list);
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          buildScopedQuery(paths.placements, 500),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ ...(d.data() as AtsPlacementRecord), id: d.id }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setPlacements(list);
          },
          () => {}
        )
      );
    }

    if (claims.role === 'company_admin') {
      const monthKey = getCurrentMonthKey();
      unsubs.push(
        onSnapshot(
          doc(db, paths.aiUsageDoc(monthKey)),
          (snap) => {
            if (snap.exists()) setAiUsage({ ...(snap.data() as AtsAiUsageRecord), id: snap.id });
          },
          () => {}
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    companyId,
    paths,
    claims,
    currentUser.uid,
    canViewClients,
    canViewRequirements,
    canViewCandidates,
    canViewSubmissions,
    canCreateSubmissions,
  ]);

  // Live subcollection listeners for End Clients under clients with clientType === 'has_end_clients'
  const clientsWithEndClientsIds = useMemo(
    () =>
      clients
        .filter((c) => c.clientType === 'has_end_clients')
        .map((c) => c.id)
        .sort()
        .join(','),
    [clients]
  );

  useEffect(() => {
    if (!clientsWithEndClientsIds) {
      setEndClientsByClient({});
      return;
    }
    const ids = clientsWithEndClientsIds.split(',').filter(Boolean);
    const unsubs = ids.map((clientId) =>
      onSnapshot(
        query(collection(db, paths.endClients(clientId)), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ ...(d.data() as AtsEndClientRecord), id: d.id }))
            .sort((a, b) => a.endClientCode.localeCompare(b.endClientCode));
          setEndClientsByClient((prev) => ({ ...prev, [clientId]: list }));
        },
        () => {}
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [clientsWithEndClientsIds, paths]);

  const activeSubmission = useMemo(
    () => submissions.find((s) => s.id === activeSubmissionId) || null,
    [submissions, activeSubmissionId]
  );

  const activeSubmissionCandidate = useMemo(
    () =>
      activeSubmission
        ? candidates.find((c) => c.id === activeSubmission.candidateId) || null
        : null,
    [activeSubmission, candidates]
  );

  const handleQuickSubmitSuggested = async (
    candidate: AtsCandidateRecord,
    req: AtsRequirementRecord
  ) => {
    const res = await submitCandidateToRequirement({
      companyId,
      currentUser,
      claims,
      requirement: req,
      candidate,
      settings: atsSettings,
    });
    if (res.ok) {
      setWorkspaceFeedback(`Submitted ${candidate.name} to ${req.jobId} (${req.title}).`);
    } else {
      setWorkspaceFeedback(res.error || 'Could not submit candidate.');
    }
  };

  if (availableTabs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          ATS Access Restricted
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Your designation does not currently include ATS permissions. Contact your Company Admin to enable access.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top ATS Header + Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Applicant Tracking System
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {company.name} · Requirements, Candidates, Submissions, Hiring Pipeline, Interviews &amp; Placements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateSubmissions && (
            <button
              type="button"
              onClick={() => setSubmitModalState({ open: true })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F294A] dark:border-sky-500 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-[#0F294A] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Submit Candidate
            </button>
          )}
          {canUploadResumes && (
            <button
              type="button"
              onClick={openUploadModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Resumes
            </button>
          )}
        </div>
      </div>

      {workspaceFeedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs"
        >
          <span>{workspaceFeedback}</span>
          <button
            type="button"
            onClick={() => setWorkspaceFeedback(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {availableTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === 'requirements'
              ? requirements.length
              : tab.id === 'candidates'
                ? candidates.filter((c) => !c.isSoftDeleted).length
                : tab.id === 'submissions' || tab.id === 'pipeline'
                  ? submissions.length
                  : tab.id === 'vendor_submissions'
                    ? submissions.filter((s) => s.sourceType === 'vendor').length
                    : tab.id === 'interviews'
                      ? interviews.filter((i) => i.status !== 'Cancelled').length
                      : tab.id === 'placements'
                        ? placements.length
                        : tab.id === 'reports'
                          ? submissions.length
                          : clients.length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                isActive
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-600 dark:text-slate-300">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      {activeTab === 'requirements' && canViewRequirements && (
        <AtsRequirementsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          clients={clients}
          endClientsByClient={endClientsByClient}
          requirements={requirements}
          submissions={submissions}
          pipelineStages={atsSettings?.pipelineStages}
          users={users}
          teams={teams}
          vendors={vendors}
          onRankCandidatesForRequirement={
            canViewCandidates
              ? (req) => {
                  setRankRequirementTrigger(req);
                  setActiveTab('candidates');
                }
              : undefined
          }
          onSubmitToRequirement={
            canCreateSubmissions
              ? (req) => setSubmitModalState({ open: true, initialRequirement: req })
              : undefined
          }
          onOpenSubmission={(sub) => setActiveSubmissionId(sub.id)}
        />
      )}

      {activeTab === 'candidates' && canViewCandidates && (
        <AtsCandidatesView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          candidates={candidates}
          requirements={requirements}
          uploadBatches={uploadBatches}
          loading={candidatesLoading}
          initialRankRequirement={rankRequirementTrigger}
          initialBatchFilter={batchFilterTrigger}
          onClearInitialTriggers={() => {
            setRankRequirementTrigger(null);
            setBatchFilterTrigger('');
          }}
          onSubmitCandidates={
            canCreateSubmissions
              ? (selectedCands, suggestedReq) =>
                  setSubmitModalState({
                    open: true,
                    initialCandidates: selectedCands,
                    initialRequirement: suggestedReq || null,
                  })
              : undefined
          }
          onQuickSubmitSuggested={
            canCreateSubmissions ? handleQuickSubmitSuggested : undefined
          }
          onHireAsEmployee={onHireAsEmployee}
        />
      )}

      {activeTab === 'submissions' && canViewSubmissions && (
        <AtsSubmissionsView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          submissions={submissions}
          requirements={requirements}
          clients={clients}
          endClientsByClient={endClientsByClient}
          settings={atsSettings}
          onOpenSubmitModal={() => setSubmitModalState({ open: true })}
          onSelectSubmission={(sub) => setActiveSubmissionId(sub.id)}
        />
      )}

      {activeTab === 'vendor_submissions' && canReviewVendorSubs && (
        <AtsVendorSubmissionsView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          users={users}
          readOnly={readOnly}
          submissions={submissions}
          settings={atsSettings}
          onSelectSubmission={(sub) => setActiveSubmissionId(sub.id)}
        />
      )}

      {activeTab === 'reports' && canViewReports && (
        <AtsReportsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          requirements={requirements}
          submissions={submissions}
          interviews={interviews}
          placements={placements}
          clients={clients}
          settings={atsSettings}
        />
      )}

      {activeTab === 'pipeline' && canViewSubmissions && (
        <AtsPipelineView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          users={users}
          readOnly={readOnly}
          submissions={submissions}
          requirements={requirements}
          clients={clients}
          endClientsByClient={endClientsByClient}
          settings={atsSettings}
          onSelectSubmission={(sub) => setActiveSubmissionId(sub.id)}
          onPromptPlacement={(sub) => {
            setPlacementTrigger(sub);
            setActiveTab('placements');
          }}
        />
      )}

      {activeTab === 'interviews' && canViewSubmissions && (
        <AtsInterviewsView
          companyId={companyId}
          companyName={company.name}
          claims={claims}
          currentUser={currentUser}
          users={users}
          readOnly={readOnly}
          interviews={interviews}
          submissions={submissions}
          initialScheduleSubmission={scheduleInterviewTrigger}
          onClearInitialSchedule={() => setScheduleInterviewTrigger(null)}
          onSelectSubmission={(sub) => setActiveSubmissionId(sub.id)}
        />
      )}

      {activeTab === 'placements' && canViewSubmissions && (
        <AtsPlacementsView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          placements={placements}
          submissions={submissions}
          clients={clients}
          settings={atsSettings}
          initialPlacementSubmission={placementTrigger}
          onClearInitialPlacement={() => setPlacementTrigger(null)}
        />
      )}

      {activeTab === 'clients' && canViewClients && (
        <AtsClientsView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          clients={clients}
          endClientsByClient={endClientsByClient}
          requirements={requirements}
        />
      )}

      {/* Submit Candidate Modal (single & bulk) */}
      <AtsSubmitCandidateModal
        open={submitModalState.open}
        onClose={() => setSubmitModalState({ open: false })}
        companyId={companyId}
        claims={claims}
        currentUser={currentUser}
        requirements={requirements}
        candidates={candidates}
        settings={atsSettings}
        initialRequirement={submitModalState.initialRequirement}
        initialCandidates={submitModalState.initialCandidates}
        onSubmitted={(msg) => setWorkspaceFeedback(msg)}
      />

      {/* Shared Right-Side Submission Sidebar (Timeline, Comments, Original Resume & Docs) */}
      <AtsSubmissionSidebar
        submission={activeSubmission}
        candidate={activeSubmissionCandidate}
        onClose={() => setActiveSubmissionId(null)}
        companyId={companyId}
        claims={claims}
        currentUser={currentUser}
        users={users}
        readOnly={readOnly}
        settings={atsSettings}
        onScheduleInterview={(sub) => {
          setActiveSubmissionId(null);
          setScheduleInterviewTrigger(sub);
          setActiveTab('interviews');
        }}
        onManagePlacement={(sub) => {
          setActiveSubmissionId(null);
          setPlacementTrigger(sub);
          setActiveTab('placements');
        }}
      />

      {/* Bulk Resume Upload Modal (accessible from every ATS tab) */}
      <AtsBulkUploadModal
        onViewUploadedCandidates={(batchId) => {
          setBatchFilterTrigger(batchId);
          setActiveTab('candidates');
        }}
      />
    </div>
  );
};

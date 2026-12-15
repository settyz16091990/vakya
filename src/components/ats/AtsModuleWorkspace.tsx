import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { Briefcase, Building2, Upload, Users } from 'lucide-react';
import { useAtsUpload } from '../../context/AtsUploadContext';
import { db } from '../../lib/firebase';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateRecord,
  type AtsClientRecord,
  type AtsEndClientRecord,
  type AtsRequirementRecord,
  type AtsUploadBatchRecord,
} from '../../types/ats';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  TeamRecord,
} from '../../types/vakya';
import { AtsBulkUploadModal } from './AtsBulkUploadModal';
import { AtsCandidatesView } from './AtsCandidatesView';
import { AtsClientsView } from './AtsClientsView';
import { AtsRequirementsView } from './AtsRequirementsView';

interface AtsModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
  teams: TeamRecord[];
  initialTab?: 'requirements' | 'candidates' | 'clients';
}

export const AtsModuleWorkspace: React.FC<AtsModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
  teams,
  initialTab,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const { openUploadModal, registerCandidatesSnapshot, onViewUploadedCandidatesRef } = useAtsUpload();

  const canViewRequirements = hasPermission(claims, 'ats.requirements.view');
  const canViewCandidates =
    hasPermission(claims, 'ats.candidates.view') || hasPermission(claims, 'ats.candidates.search');
  const canViewClients = hasPermission(claims, 'ats.clients.view');
  const canUploadResumes = !readOnly && hasPermission(claims, 'ats.candidates.upload');

  const availableTabs = useMemo(() => {
    const list: { id: 'requirements' | 'candidates' | 'clients'; label: string; icon: React.ComponentType<{ className?: string }> }[] = [];
    if (canViewRequirements) list.push({ id: 'requirements', label: 'Requirements', icon: Briefcase });
    if (canViewCandidates) list.push({ id: 'candidates', label: 'Candidates & Search', icon: Users });
    if (canViewClients) list.push({ id: 'clients', label: 'Clients', icon: Building2 });
    return list;
  }, [canViewRequirements, canViewCandidates, canViewClients]);

  const [activeTab, setActiveTab] = useState<'requirements' | 'candidates' | 'clients'>(() => {
    if (initialTab && availableTabs.some((t) => t.id === initialTab)) return initialTab;
    return availableTabs[0]?.id || 'requirements';
  });

  // Live tenant-isolated ATS collections (ALL strictly under companies/{companyId}/ats/{companyId}_ats/...)
  const [clients, setClients] = useState<AtsClientRecord[]>([]);
  const [endClientsByClient, setEndClientsByClient] = useState<Record<string, AtsEndClientRecord[]>>({});
  const [requirements, setRequirements] = useState<AtsRequirementRecord[]>([]);
  const [candidates, setCandidates] = useState<AtsCandidateRecord[]>([]);
  const [uploadBatches, setUploadBatches] = useState<AtsUploadBatchRecord[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(true);

  // Cross-tab triggers (Rank candidates by requirement, or View uploaded batch)
  const [rankRequirementTrigger, setRankRequirementTrigger] = useState<AtsRequirementRecord | null>(null);
  const [batchFilterTrigger, setBatchFilterTrigger] = useState<string>('');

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

  // Live listeners for Clients, Requirements, Candidates (visibility-scoped), and Upload Batches
  useEffect(() => {
    if (!companyId) return;
    const unsubs: (() => void)[] = [];

    // 1. Clients
    if (canViewClients || canViewRequirements) {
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
    if (canViewRequirements) {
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

    // 3. Candidates (strictly scoped by user's visibilityScope so Firestore rules allow list)
    if (canViewCandidates) {
      setCandidatesLoading(true);
      const base = collection(db, paths.candidates);
      let candQuery;
      if (claims.role === 'company_admin' || claims.visibilityScope === 'all_company') {
        candQuery = query(base, limit(1000));
      } else if (claims.visibilityScope === 'department' && claims.departmentId) {
        candQuery = query(base, where('departmentId', '==', claims.departmentId), limit(1000));
      } else if (claims.visibilityScope === 'team' && claims.teamId) {
        candQuery = query(base, where('teamId', '==', claims.teamId), limit(1000));
      } else {
        candQuery = query(base, where('ownerId', '==', currentUser.uid), limit(1000));
      }

      unsubs.push(
        onSnapshot(
          candQuery,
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

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [companyId, paths, claims, canViewClients, canViewRequirements, canViewCandidates]);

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
      {/* Top ATS Header + Navigation Tabs + Persistent "+ Upload Resumes" Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Applicant Tracking System
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {company.name} · Clients, Job Requirements, Candidate Database & Resume Search
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUploadResumes && (
            <button
              type="button"
              onClick={openUploadModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
            >
              <Upload className="h-3.5 w-3.5" />
              + Upload Resumes
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        {availableTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === 'requirements'
              ? requirements.length
              : tab.id === 'candidates'
                ? candidates.filter((c) => !c.isSoftDeleted).length
                : clients.length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors ${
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
          users={users}
          teams={teams}
          onRankCandidatesForRequirement={
            canViewCandidates
              ? (req) => {
                  setRankRequirementTrigger(req);
                  setActiveTab('candidates');
                }
              : undefined
          }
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

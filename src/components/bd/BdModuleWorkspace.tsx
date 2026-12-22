import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, query, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Columns3,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Phone,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import {
  buildDailyDigestText,
  countLeadsBySubTab,
  getStaleLeads,
  leadMatchesSubTab,
  maskMobileNumber,
} from '../../lib/bdEngine';
import { formatDateTimeIST } from '../../lib/indiaFormat';
import { getBdDefaultsForIndustryPack } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  BD_ANSWERED_OUTCOMES,
  BD_LEAD_STAGES,
  BD_NOT_ANSWERED_REASONS,
  bdPaths,
  type BdBatchRecord,
  type BdCallLogRecord,
  type BdLeadRecord,
  type BdSubTab,
  type BdTargetRecord,
} from '../../types/bd';
import type { AuthClaims, CompanyRecord, CompanyUserRecord, DesignationRecord } from '../../types/vakya';
import { BdCallDrawer } from './BdCallDrawer';
import { BdDashboardView } from './BdDashboardView';
import { BdUploadModal, downloadBdSampleTemplate } from './BdUploadModal';

interface BdModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
  designations: DesignationRecord[];
}

export const BdModuleWorkspace: React.FC<BdModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
  designations,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => bdPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canUpload = !readOnly && (isAdmin || hasPermission(claims, 'bd.leads.upload'));
  const canReassign = !readOnly && (isAdmin || hasPermission(claims, 'bd.leads.reassign'));
  const canExport = isAdmin || hasPermission(claims, 'bd.leads.export');
  const canDelete = !readOnly && (isAdmin || hasPermission(claims, 'bd.leads.delete'));
  const canViewTeam = isAdmin || hasPermission(claims, 'bd.team.view');
  const canSeeFullMobile = isAdmin || hasPermission(claims, 'bd.leads.work') || hasPermission(claims, 'bd.leads.export') || hasPermission(claims, 'bd.leads.manage');

  const [mainMode, setMainMode] = useState<'leads' | 'dashboard'>('leads');
  const [subTab, setSubTab] = useState<BdSubTab>('today');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [viewLayout, setViewLayout] = useState<'table' | 'cards'>('table');
  const [searchText, setSearchText] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [industryFilter, setIndustryFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [interestFilter, setInterestFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showColPicker, setShowColPicker] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>({
    contact: true,
    mobile: true,
    location: true,
    stage: true,
    outcome: true,
    followUp: true,
    attempts: true,
    assignee: true,
    batch: false,
    industry: false,
  });

  // Firestore live state
  const [leads, setLeads] = useState<BdLeadRecord[]>([]);
  const [batches, setBatches] = useState<BdBatchRecord[]>([]);
  const [targets, setTargets] = useState<BdTargetRecord[]>([]);
  const [allCalls, setAllCalls] = useState<BdCallLogRecord[]>([]);

  // Modals / Drawers
  const [showUpload, setShowUpload] = useState(false);
  const [showAddSingle, setShowAddSingle] = useState(false);
  const [activeLead, setActiveLead] = useState<BdLeadRecord | null>(null);
  const [startCallingMode, setStartCallingMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssigneeUid, setBulkAssigneeUid] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');
  const [pushEnabled, setPushEnabled] = useState(false);

  // Quick single-lead add state
  const [qCompany, setQCompany] = useState('');
  const [qContact, setQContact] = useState('');
  const [qMobile, setQMobile] = useState('');
  const [qEmail, setQEmail] = useState('');
  const [qCity, setQCity] = useState('');
  const [qState, setQState] = useState('');

  const seededRef = useRef(false);

  // Seed default BD designations (BD Executive, BD Team Lead, BD Manager) — zero demo leads
  useEffect(() => {
    if (seededRef.current || readOnly || !isAdmin) return;
    seededRef.current = true;
    const defs = getBdDefaultsForIndustryPack(company.industryPackId);
    const now = new Date().toISOString();
    defs.designations.forEach((d) => {
      if (!designations.some((ex) => ex.name.toLowerCase() === d.name.toLowerCase())) {
        const desigId = `desig_${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
        setDoc(
          doc(db, `companies/${companyId}/designations/${desigId}`),
          {
            id: desigId,
            companyId,
            name: d.name,
            departmentName: d.departmentName,
            templateType: d.templateType,
            visibilityScope: d.visibilityScope,
            permissions: d.permissions,
            sensitivePermissions: d.templateType === 'Manager' ? ['sensitive.export_data'] : [],
            createdAt: now,
            updatedAt: now,
          },
          { merge: true }
        ).catch(() => {});
      }
    });
  }, [companyId, company.industryPackId, designations, isAdmin, readOnly]);

  // Subscribe strictly under companies/{companyId}/bd/{companyId}_bd/...
  useEffect(() => {
    const u1 = onSnapshot(
      query(collection(db, paths.leads), limit(500)),
      (snap) => setLeads(snap.docs.map((d) => ({ ...(d.data() as BdLeadRecord), id: d.id }))),
      () => setLeads([])
    );
    const u2 = onSnapshot(
      query(collection(db, paths.batches), limit(100)),
      (snap) => setBatches(snap.docs.map((d) => ({ ...(d.data() as BdBatchRecord), id: d.id })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))),
      () => setBatches([])
    );
    const u3 = onSnapshot(
      query(collection(db, paths.targets), limit(100)),
      (snap) => setTargets(snap.docs.map((d) => ({ ...(d.data() as BdTargetRecord), id: d.id }))),
      () => setTargets([])
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [paths]);

  // Load recent calls for Manager Dashboard when opened
  useEffect(() => {
    if (mainMode !== 'dashboard' || leads.length === 0) return;
    let active = true;
    const unsubs: (() => void)[] = [];
    const callsByLead = new Map<string, BdCallLogRecord[]>();
    leads.slice(0, 60).forEach((l) => {
      unsubs.push(
        onSnapshot(
          query(collection(db, paths.leadCalls(l.id)), limit(30)),
          (snap) => {
            if (!active) return;
            callsByLead.set(l.id, snap.docs.map((d) => ({ ...(d.data() as BdCallLogRecord), id: d.id })));
            setAllCalls(Array.from(callsByLead.values()).flat());
          },
          () => {}
        )
      );
    });
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [mainMode, leads, paths]);

  // Scope-filtered leads (UI defence in depth on top of Firestore rules)
  const visibleLeads = useMemo(() => {
    if (isAdmin || claims.visibilityScope === 'all_company') return leads;
    if (claims.visibilityScope === 'department' && claims.departmentId) {
      return leads.filter((l) => l.departmentId === claims.departmentId || l.assigneeId === currentUser.uid || l.ownerId === currentUser.uid);
    }
    if (claims.visibilityScope === 'team' && claims.teamId) {
      return leads.filter((l) => l.teamId === claims.teamId || l.assigneeId === currentUser.uid || l.ownerId === currentUser.uid);
    }
    return leads.filter((l) => l.assigneeId === currentUser.uid || l.ownerId === currentUser.uid);
  }, [leads, isAdmin, claims, currentUser.uid]);

  const tabCounts = useMemo(() => countLeadsBySubTab(visibleLeads), [visibleLeads]);
  const digest = useMemo(() => buildDailyDigestText(visibleLeads), [visibleLeads]);
  const staleLeads = useMemo(() => getStaleLeads(visibleLeads, 7), [visibleLeads]);

  const filteredLeads = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return visibleLeads
      .filter((l) => leadMatchesSubTab(l, subTab))
      .filter((l) => {
        if (subTab === 'answered' && outcomeFilter && l.lastOutcome !== outcomeFilter) return false;
        if (subTab === 'not_answered' && reasonFilter && l.lastNotAnsweredReason !== reasonFilter) return false;
        if (assigneeFilter && l.assigneeId !== assigneeFilter && l.ownerId !== assigneeFilter) return false;
        if (batchFilter && l.batchId !== batchFilter) return false;
        if (stateFilter && (l.state || '').toLowerCase() !== stateFilter.toLowerCase()) return false;
        if (cityFilter && (l.city || '').toLowerCase() !== cityFilter.toLowerCase()) return false;
        if (industryFilter && (l.industry || '').toLowerCase() !== industryFilter.toLowerCase()) return false;
        if (sourceFilter && (l.leadSource || '').toLowerCase() !== sourceFilter.toLowerCase()) return false;
        if (stageFilter && l.stage !== stageFilter) return false;
        if (interestFilter && l.interestLevel !== interestFilter) return false;
        if (dateFrom && (l.createdAt || '').slice(0, 10) < dateFrom) return false;
        if (dateTo && (l.createdAt || '').slice(0, 10) > dateTo) return false;
        if (q) {
          const hay = `${l.companyName} ${l.contactName} ${l.mobileNumber} ${l.email || ''} ${l.city || ''} ${l.state || ''} ${l.industry || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Default sort: next follow-up date (earliest first; missing last)
        const da = a.nextFollowUpAt || '9999-12-31';
        const dbDate = b.nextFollowUpAt || '9999-12-31';
        if (da !== dbDate) return da.localeCompare(dbDate);
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [
    visibleLeads, subTab, outcomeFilter, reasonFilter, assigneeFilter, batchFilter,
    stateFilter, cityFilter, industryFilter, sourceFilter, stageFilter, interestFilter,
    dateFrom, dateTo, searchText,
  ]);

  const uniqueValues = useMemo(() => {
    const pick = (fn: (l: BdLeadRecord) => string | undefined) =>
      Array.from(new Set(visibleLeads.map(fn).filter(Boolean) as string[])).sort();
    return {
      states: pick((l) => l.state),
      cities: pick((l) => l.city),
      industries: pick((l) => l.industry),
      sources: pick((l) => l.leadSource),
    };
  }, [visibleLeads]);

  const internalTeam = useMemo(
    () => users.filter((u) => u.role === 'company_admin' || u.role === 'internal_user'),
    [users]
  );

  const handleEnableNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBannerMsg('Browser notifications are not supported on this device.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setPushEnabled(true);
      new Notification('Vakya BD Reminders', { body: digest.message });
      setBannerMsg('Follow-up notifications enabled.');
    } else {
      setBannerMsg('Notification permission was declined.');
    }
  };

  const handleStartCalling = () => {
    const queue = filteredLeads.filter((l) => !l.isDoNotCall && l.stage !== 'Converted' && l.stage !== 'Lost');
    if (queue.length === 0) {
      setBannerMsg('No callable leads in this tab.');
      return;
    }
    setStartCallingMode(true);
    setActiveLead(queue[0]);
  };

  const handleAdvanceNextLead = () => {
    if (!activeLead) return;
    const queue = filteredLeads.filter((l) => !l.isDoNotCall && l.stage !== 'Converted' && l.stage !== 'Lost');
    const idx = queue.findIndex((l) => l.id === activeLead.id);
    const next = queue[idx + 1] || queue[0];
    if (next && next.id !== activeLead.id) {
      setActiveLead(next);
    } else {
      setStartCallingMode(false);
      setActiveLead(null);
      setBannerMsg('Reached the end of the calling queue!');
    }
  };

  const handleBulkReassign = async () => {
    if (!canReassign || selectedIds.length === 0 || !bulkAssigneeUid) return;
    const target = internalTeam.find((m) => m.uid === bulkAssigneeUid);
    if (!target) return;
    const now = new Date().toISOString();
    for (const id of selectedIds) {
      const lead = leads.find((l) => l.id === id);
      if (!lead) continue;
      await updateDoc(doc(db, paths.leadDoc(id)), {
        assigneeId: target.uid,
        assigneeName: target.name,
        assigneeEmail: target.email,
        ownerId: target.uid,
        teamId: target.teamId || lead.teamId || null,
        departmentId: target.departmentId || lead.departmentId || null,
        updatedAt: now,
      }).catch(() => {});
      await addDoc(collection(db, paths.leadAssignments(id)), {
        companyId,
        leadId: id,
        fromAssigneeId: lead.assigneeId || null,
        fromAssigneeName: lead.assigneeName || 'Unassigned',
        toAssigneeId: target.uid,
        toAssigneeName: target.name,
        reassignedByUid: currentUser.uid,
        reassignedByName: currentUser.name,
        reason: 'Bulk reassignment',
        ownerId: target.uid,
        teamId: target.teamId || null,
        departmentId: target.departmentId || null,
        createdAt: now,
      }).catch(() => {});
    }
    setBannerMsg(`Reassigned ${selectedIds.length} lead(s) to ${target.name}.`);
    setSelectedIds([]);
  };

  const handleExport = async () => {
    downloadExcelWorkbook(
      `BD_Leads_${subTab}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Leads',
      ['Company', 'Contact', 'Mobile', 'Email', 'City', 'State', 'Industry', 'Source', 'Stage', 'Last Outcome/Reason', 'Next Follow-up', 'Attempts', 'Assignee'],
      filteredLeads.map((l) => [
        l.companyName,
        l.contactName,
        maskMobileNumber(l.mobileNumber, canExport),
        l.email || '',
        l.city || '',
        l.state || '',
        l.industry || '',
        l.leadSource || '',
        l.stage,
        l.lastOutcome || l.lastNotAnsweredReason || '',
        l.nextFollowUpAt ? formatDateTimeIST(l.nextFollowUpAt) : '',
        l.attemptCount,
        l.assigneeName || 'Unassigned',
      ])
    );
    await addDoc(collection(db, paths.auditLogs), {
      companyId,
      action: 'BD_LEADS_EXPORTED',
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      summary: `Exported ${filteredLeads.length} leads from "${subTab}" (${canExport ? 'unmasked' : 'masked'}).`,
      createdAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const handleAddSingleLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qCompany.trim() || !qContact.trim() || !qMobile.trim()) return;
    const now = new Date().toISOString();
    const id = `lead_${Date.now()}`;
    const digits = qMobile.replace(/\D/g, '').slice(-10);
    await setDoc(doc(db, paths.leadDoc(id)), {
      id,
      companyId,
      companyName: qCompany.trim(),
      contactName: qContact.trim(),
      mobileNumber: qMobile.trim(),
      normalizedMobile: digits,
      email: qEmail.trim() || undefined,
      normalizedEmail: qEmail.trim().toLowerCase() || undefined,
      city: qCity.trim() || undefined,
      state: qState.trim() || undefined,
      stage: 'New',
      isDoNotCall: false,
      numberMarkedBad: false,
      attemptCount: 0,
      assigneeId: currentUser.uid,
      assigneeName: currentUser.name,
      assigneeEmail: currentUser.email,
      ownerId: currentUser.uid,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: now,
      updatedAt: now,
    });
    setQCompany('');
    setQContact('');
    setQMobile('');
    setQEmail('');
    setQCity('');
    setQState('');
    setShowAddSingle(false);
    setBannerMsg('Lead added successfully.');
  };

  const subTabs: { id: BdSubTab; label: string }[] = [
    { id: 'today', label: "Today's Follow-ups" },
    { id: 'overdue', label: 'Overdue' },
    { id: 'new', label: 'New / Not Called' },
    { id: 'answered', label: 'Answered' },
    { id: 'not_answered', label: 'Not Answered' },
    { id: 'converted', label: 'Converted' },
    { id: 'lost_dnc', label: 'Lost / DNC' },
    { id: 'all', label: 'All Leads' },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Business Development</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Outbound lead calling, follow-up tracking, and conversion for {company.name}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStartCalling}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Play className="h-3.5 w-3.5" /> Start Calling
          </button>
          {canUpload && (
            <>
              <button
                type="button"
                onClick={downloadBdSampleTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" /> Template
              </button>
              <button
                type="button"
                onClick={() => setShowUpload(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] text-white px-3.5 py-2 text-xs font-semibold"
              >
                <Upload className="h-3.5 w-3.5" /> Upload Leads (Excel)
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAddSingle(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" /> Add Lead
          </button>
        </div>
      </div>

      {/* Daily Digest & Alerts Bar */}
      <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-800 dark:text-slate-200">
          <Bell className="h-4 w-4 text-sky-600 shrink-0" />
          <span className="font-medium">Daily Digest:</span>
          <span>{digest.message}</span>
          {staleLeads.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 px-2 py-0.5 text-[11px] font-medium">
              <AlertTriangle className="h-3 w-3" /> {staleLeads.length} inactive 7d+
            </span>
          )}
        </div>
        {!pushEnabled && (
          <button type="button" onClick={handleEnableNotifications} className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline">
            Enable follow-up alerts
          </button>
        )}
      </div>

      {bannerMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 text-xs flex justify-between items-center">
          <span>{bannerMsg}</span>
          <button type="button" onClick={() => setBannerMsg('')}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Main mode toggle */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setMainMode('leads')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${mainMode === 'leads' ? 'bg-[#0F294A] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
        >
          <Phone className="h-3.5 w-3.5" /> Lead Workspace ({visibleLeads.length})
        </button>
        {canViewTeam && (
          <button
            type="button"
            onClick={() => setMainMode('dashboard')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${mainMode === 'dashboard' ? 'bg-[#0F294A] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Manager Dashboard
          </button>
        )}
      </div>

      {mainMode === 'dashboard' ? (
        <BdDashboardView
          company={company}
          claims={claims}
          currentUser={currentUser}
          leads={visibleLeads}
          calls={allCalls}
          batches={batches}
          targets={targets}
          teamMembers={internalTeam}
          onDrillDownMember={(uid) => {
            setAssigneeFilter(uid);
            setSubTab('all');
            setMainMode('leads');
          }}
        />
      ) : (
        <div className="space-y-3">
          {/* Sub-tabs with live counts */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {subTabs.map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => { setSubTab(t.id); setOutcomeFilter(''); setReasonFilter(''); }}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-sky-600 dark:border-sky-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-white/20 text-white' : t.id === 'overdue' && tabCounts[t.id] > 0 ? 'bg-red-100 text-red-700' : 'bg-slate-100 dark:bg-slate-800'}`}>
                    {tabCounts[t.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Outcome / Reason sub-filters */}
          {subTab === 'answered' && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setOutcomeFilter('')} className={`px-2.5 py-1 rounded-full text-[11px] border ${!outcomeFilter ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}>All Outcomes</button>
              {BD_ANSWERED_OUTCOMES.map((o) => (
                <button key={o} type="button" onClick={() => setOutcomeFilter(o)} className={`px-2.5 py-1 rounded-full text-[11px] border ${outcomeFilter === o ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}>{o}</button>
              ))}
            </div>
          )}
          {subTab === 'not_answered' && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setReasonFilter('')} className={`px-2.5 py-1 rounded-full text-[11px] border ${!reasonFilter ? 'bg-amber-600 text-white border-amber-600' : 'border-slate-300 dark:border-slate-700'}`}>All Reasons</button>
              {BD_NOT_ANSWERED_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setReasonFilter(r)} className={`px-2.5 py-1 rounded-full text-[11px] border ${reasonFilter === r ? 'bg-amber-600 text-white border-amber-600' : 'border-slate-300 dark:border-slate-700'}`}>{r}</button>
              ))}
            </div>
          )}

          {/* Search & Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-52">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search company, contact, phone, email, city…"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent pl-8 pr-3 py-1.5"
                />
              </div>
              <button type="button" onClick={() => setViewLayout(viewLayout === 'table' ? 'cards' : 'table')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
                {viewLayout === 'table' ? <LayoutGrid className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}
                {viewLayout === 'table' ? 'Cards' : 'Table'}
              </button>
              <div className="relative">
                <button type="button" onClick={() => setShowColPicker(!showColPicker)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
                  <Columns3 className="h-3.5 w-3.5" /> Columns
                </button>
                {showColPicker && (
                  <div className="absolute right-0 mt-1 z-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-2.5 w-40 space-y-1">
                    {Object.keys(visibleCols).map((col) => (
                      <label key={col} className="flex items-center gap-2 capitalize">
                        <input type="checkbox" checked={visibleCols[col]} onChange={(e) => setVisibleCols({ ...visibleCols, [col]: e.target.checked })} />
                        {col}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" onClick={handleExport} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export {canExport ? '' : '(Masked)'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-1.5">
              <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Assignee</option>
                {internalTeam.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
              </select>
              <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Batch</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">State</option>
                {uniqueValues.states.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">City</option>
                {uniqueValues.cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={industryFilter} onChange={(e) => setIndustryFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Industry</option>
                {uniqueValues.industries.map((i) => <option key={i} value={i}>{i}</option>)}
              </select>
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Source</option>
                {uniqueValues.sources.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Stage</option>
                {BD_LEAD_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
              <select value={interestFilter} onChange={(e) => setInterestFilter(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]">
                <option value="">Interest</option>
                <option>Hot</option>
                <option>Warm</option>
                <option>Cold</option>
              </select>
              <div className="flex gap-1">
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-1/2 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1 py-1 text-[10px]" />
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-1/2 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1 py-1 text-[10px]" />
              </div>
            </div>
          </div>

          {/* Bulk reassign bar */}
          {canReassign && selectedIds.length > 0 && (
            <div className="rounded-xl bg-[#0F294A] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{selectedIds.length} lead(s) selected</span>
              <div className="flex items-center gap-2">
                <select value={bulkAssigneeUid} onChange={(e) => setBulkAssigneeUid(e.target.value)} className="rounded bg-white text-slate-900 px-2 py-1 text-xs">
                  <option value="">Assign to…</option>
                  {internalTeam.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
                </select>
                <button type="button" onClick={handleBulkReassign} className="inline-flex items-center gap-1 rounded bg-sky-500 px-3 py-1 font-semibold">
                  <UserCheck className="h-3.5 w-3.5" /> Reassign
                </button>
              </div>
            </div>
          )}

          {/* Table or Cards */}
          {filteredLeads.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
              No leads found in this view. {canUpload ? 'Upload an Excel batch or add a lead to get started.' : 'Adjust filters or check another tab.'}
            </div>
          ) : viewLayout === 'cards' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredLeads.map((l) => (
                <div key={l.id} onClick={() => { setStartCallingMode(false); setActiveLead(l); }} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 cursor-pointer hover:border-sky-400 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{l.companyName}</p>
                      <p className="text-xs text-slate-500">{l.contactName}{l.city ? ` · ${l.city}` : ''}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">{l.stage}</span>
                  </div>
                  <p className="font-mono text-xs text-slate-700 dark:text-slate-300">{maskMobileNumber(l.mobileNumber, canSeeFullMobile)}</p>
                  {l.nextFollowUpAt && <p className="text-[11px] text-sky-700 dark:text-sky-400">Next: {formatDateTimeIST(l.nextFollowUpAt)}</p>}
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <tr>
                      {canReassign && (
                        <th className="px-3 py-2 w-8">
                          <input
                            type="checkbox"
                            checked={selectedIds.length === filteredLeads.length && filteredLeads.length > 0}
                            onChange={(e) => setSelectedIds(e.target.checked ? filteredLeads.map((l) => l.id) : [])}
                          />
                        </th>
                      )}
                      <th className="text-left px-3 py-2 font-medium">Company</th>
                      {visibleCols.contact && <th className="text-left px-3 py-2 font-medium">Contact</th>}
                      {visibleCols.mobile && <th className="text-left px-3 py-2 font-medium">Mobile</th>}
                      {visibleCols.location && <th className="text-left px-3 py-2 font-medium">Location</th>}
                      {visibleCols.industry && <th className="text-left px-3 py-2 font-medium">Industry</th>}
                      {visibleCols.stage && <th className="text-left px-3 py-2 font-medium">Stage</th>}
                      {visibleCols.outcome && <th className="text-left px-3 py-2 font-medium">Last Result</th>}
                      {visibleCols.followUp && <th className="text-left px-3 py-2 font-medium">Next Follow-up</th>}
                      {visibleCols.attempts && <th className="text-right px-3 py-2 font-medium">Calls</th>}
                      {visibleCols.assignee && <th className="text-left px-3 py-2 font-medium">Assignee</th>}
                      {visibleCols.batch && <th className="text-left px-3 py-2 font-medium">Batch</th>}
                      <th className="text-right px-3 py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLeads.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        {canReassign && (
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(l.id)}
                              onChange={(e) => setSelectedIds((prev) => e.target.checked ? [...prev, l.id] : prev.filter((id) => id !== l.id))}
                            />
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          <button type="button" onClick={() => { setStartCallingMode(false); setActiveLead(l); }} className="font-semibold text-[#0F294A] dark:text-sky-400 hover:underline text-left">
                            {l.companyName}
                          </button>
                          {l.duplicateWarning && <div className="text-[10px] text-amber-600">{l.duplicateWarning}</div>}
                        </td>
                        {visibleCols.contact && <td className="px-3 py-2.5">{l.contactName}</td>}
                        {visibleCols.mobile && <td className="px-3 py-2.5 font-mono">{maskMobileNumber(l.mobileNumber, canSeeFullMobile)}{l.numberMarkedBad ? ' ⚠' : ''}</td>}
                        {visibleCols.location && <td className="px-3 py-2.5 text-slate-500">{[l.city, l.state].filter(Boolean).join(', ') || '—'}</td>}
                        {visibleCols.industry && <td className="px-3 py-2.5 text-slate-500">{l.industry || '—'}</td>}
                        {visibleCols.stage && <td className="px-3 py-2.5"><span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">{l.stage}</span></td>}
                        {visibleCols.outcome && <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{l.lastOutcome || l.lastNotAnsweredReason || '—'}</td>}
                        {visibleCols.followUp && <td className="px-3 py-2.5 text-[11px]">{l.nextFollowUpAt ? formatDateTimeIST(l.nextFollowUpAt) : '—'}</td>}
                        {visibleCols.attempts && <td className="px-3 py-2.5 text-right font-mono">{l.attemptCount}</td>}
                        {visibleCols.assignee && <td className="px-3 py-2.5 text-slate-500">{l.assigneeName || 'Unassigned'}</td>}
                        {visibleCols.batch && <td className="px-3 py-2.5 text-slate-500">{l.batchName || '—'}</td>}
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button type="button" onClick={() => { setStartCallingMode(false); setActiveLead(l); }} className="text-sky-700 dark:text-sky-400 font-semibold hover:underline mr-2">Open</button>
                          {canDelete && (
                            <button type="button" onClick={() => deleteDoc(doc(db, paths.leadDoc(l.id))).catch(() => {})} className="text-red-500 p-1" title="Delete lead">
                              <Trash2 className="h-3.5 w-3.5 inline" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload Modal */}
      {showUpload && (
        <BdUploadModal
          companyId={companyId}
          currentUser={currentUser}
          existingLeads={leads}
          teamMembers={internalTeam}
          onClose={() => setShowUpload(false)}
          onComplete={(batch) => {
            setShowUpload(false);
            setBannerMsg(`Uploaded ${batch.importedCount} leads into batch "${batch.name}" (${batch.skippedDuplicateCount} duplicates skipped).`);
            setSubTab('new');
          }}
        />
      )}

      {/* Call Drawer */}
      {activeLead && (
        <BdCallDrawer
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          lead={activeLead}
          teamMembers={internalTeam}
          startCallingMode={startCallingMode}
          onClose={() => { setActiveLead(null); setStartCallingMode(false); }}
          onSavedNext={handleAdvanceNextLead}
        />
      )}

      {/* Quick Add Single Lead Modal */}
      {showAddSingle && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleAddSingleLead} className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-md border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold">Add Single Lead</h3>
              <button type="button" onClick={() => setShowAddSingle(false)}><X className="h-4 w-4" /></button>
            </div>
            <input required value={qCompany} onChange={(e) => setQCompany(e.target.value)} placeholder="Company Name *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <input required value={qContact} onChange={(e) => setQContact(e.target.value)} placeholder="Contact Person Name *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <input required value={qMobile} onChange={(e) => setQMobile(e.target.value)} placeholder="Mobile Number * (10-digit Indian)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <input type="email" value={qEmail} onChange={(e) => setQEmail(e.target.value)} placeholder="Email ID" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <div className="grid grid-cols-2 gap-2">
              <input value={qCity} onChange={(e) => setQCity(e.target.value)} placeholder="City" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={qState} onChange={(e) => setQState(e.target.value)} placeholder="State" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddSingle(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-semibold">Save Lead</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

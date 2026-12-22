import React, { useMemo, useState } from 'react';
import { collection, deleteDoc, doc, increment, setDoc, updateDoc } from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  Briefcase,
  Edit3,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, storage } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  generateNextClientCode,
  generateNextEndClientCode,
  generateNextJobId,
  MAX_ATS_FILE_BYTES,
  normalizeClientName,
  splitMultiValueList,
} from '../../lib/atsParser';
import { computeRequirementFunnel, formatDateTimeIst } from '../../lib/atsPhase2bEngine';
import { syncVendorRequirementProjection } from '../../lib/atsPhase2cActions';
import { getAtsDefaultsForIndustryPack, DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsClientRecord,
  type AtsClientType,
  type AtsEndClientRecord,
  type AtsEngagementType,
  type AtsPriority,
  type AtsRequirementRecord,
  type AtsRequirementStatus,
  type AtsRequirementType,
  type AtsRequirementVisibility,
  type AtsSubmissionRecord,
  type AtsWorkMode,
} from '../../types/ats';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  TeamRecord,
  VendorRecord,
} from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsRequirementsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  clients: AtsClientRecord[];
  endClientsByClient: Record<string, AtsEndClientRecord[]>;
  requirements: AtsRequirementRecord[];
  submissions?: AtsSubmissionRecord[];
  pipelineStages?: string[];
  users: CompanyUserRecord[];
  teams: TeamRecord[];
  vendors?: VendorRecord[];
  onRankCandidatesForRequirement?: (req: AtsRequirementRecord) => void;
  onSubmitToRequirement?: (req: AtsRequirementRecord) => void;
  onOpenSubmission?: (sub: AtsSubmissionRecord) => void;
}

type ReqSortKey = 'newest' | 'oldest' | 'priority' | 'client_az' | 'title_az';

const PRIORITY_RANK: Record<AtsPriority, number> = { High: 1, Medium: 2, Low: 3 };

export const AtsRequirementsView: React.FC<AtsRequirementsViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  clients,
  endClientsByClient,
  requirements,
  submissions = [],
  pipelineStages,
  users,
  teams,
  vendors = [],
  onRankCandidatesForRequirement,
  onSubmitToRequirement,
  onOpenSubmission,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const industryDefaults = useMemo(
    () => getAtsDefaultsForIndustryPack(company.industryPackId),
    [company.industryPackId]
  );

  const canCreate = !readOnly && hasPermission(claims, 'ats.requirements.create');
  const canEdit = !readOnly && hasPermission(claims, 'ats.requirements.edit');
  const canClose = !readOnly && (canEdit || hasPermission(claims, 'ats.requirements.close'));
  const canDelete = !readOnly && hasPermission(claims, 'ats.requirements.delete');
  const canManageClients = !readOnly && hasPermission(claims, 'ats.clients.manage');
  const canSubmit = !readOnly && hasPermission(claims, 'ats.submissions.create');
  const activeStages = pipelineStages && pipelineStages.length > 0 ? pipelineStages : [...DEFAULT_ATS_PIPELINE_STAGES];
  const [inspectReqId, setInspectReqId] = useState<string | null>(null);

  const submissionsByReqId = useMemo(() => {
    const map = new Map<string, AtsSubmissionRecord[]>();
    for (const s of submissions) {
      const list = map.get(s.requirementId) || [];
      list.push(s);
      map.set(s.requirementId, list);
    }
    return map;
  }, [submissions]);

  const inspectedReq = useMemo(
    () => requirements.find((r) => r.id === inspectReqId) || null,
    [requirements, inspectReqId]
  );
  const inspectedReqSubs = useMemo(
    () => (inspectedReq ? submissionsByReqId.get(inspectedReq.id) || [] : []),
    [inspectedReq, submissionsByReqId]
  );
  const inspectedFunnel = useMemo(
    () => computeRequirementFunnel(inspectedReqSubs, activeStages),
    [inspectedReqSubs, activeStages]
  );

  // Persist user's view mode (Table vs Card) keyed per user
  const viewKey = `vakya_ats_req_view_${currentUser.uid}`;
  const [viewMode, setViewMode] = useState<'table' | 'card'>(() => {
    try {
      const saved = window.localStorage.getItem(viewKey);
      return saved === 'card' ? 'card' : 'table';
    } catch {
      return 'table';
    }
  });

  const handleSetViewMode = (mode: 'table' | 'card') => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(viewKey, mode);
    } catch {
      // Ignore
    }
  };

  // Search, sort, filters, pagination (defaults to Open so Closed/On Hold disappear immediately)
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<ReqSortKey>('newest');
  const [statusFilter, setStatusFilter] = useState<'All' | AtsRequirementStatus>('Open');
  const [typeFilter, setTypeFilter] = useState<'All' | AtsRequirementType>('All');
  const [clientFilter, setClientFilter] = useState<string>('All');
  const [endClientFilter, setEndClientFilter] = useState<string>('All');
  const [engagementFilter, setEngagementFilter] = useState<'All' | AtsEngagementType>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | AtsPriority>('All');
  const [recruiterFilter, setRecruiterFilter] = useState<string>('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create / Edit Requirement modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<AtsRequirementRecord | null>(null);
  const [title, setTitle] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [endClientId, setEndClientId] = useState('');
  const [reqType, setReqType] = useState<AtsRequirementType>(industryDefaults.defaultRequirementType);
  const [engagementType, setEngagementType] = useState<AtsEngagementType>('Full-Time');
  const [locationsText, setLocationsText] = useState('');
  const [workMode, setWorkMode] = useState<AtsWorkMode>('Hybrid');
  const [expRangeText, setExpRangeText] = useState('');
  const [mustSkillsText, setMustSkillsText] = useState('');
  const [niceSkillsText, setNiceSkillsText] = useState('');
  const [budgetOrSalary, setBudgetOrSalary] = useState('');
  const [openings, setOpenings] = useState(1);
  const [jdText, setJdText] = useState('');
  const [jdFile, setJdFile] = useState<File | null>(null);
  const [noticePref, setNoticePref] = useState('');
  const [priority, setPriority] = useState<AtsPriority>('Medium');
  const [status, setStatus] = useState<AtsRequirementStatus>('Open');
  const [visibility, setVisibility] = useState<AtsRequirementVisibility>('all_recruiters');
  const [assignedUids, setAssignedUids] = useState<string[]>([]);
  const [assignedTeams, setAssignedTeams] = useState<string[]>([]);
  const [vendorShareMode, setVendorShareMode] = useState<'none' | 'all_approved' | 'selected'>('none');
  const [sharedVendorIds, setSharedVendorIds] = useState<string[]>([]);
  const [maxSubmissionsPerVendor, setMaxSubmissionsPerVendor] = useState<string>('');
  const [showBudgetToVendors, setShowBudgetToVendors] = useState(false);
  const [revealClientToVendors, setRevealClientToVendors] = useState(false);
  const [saving, setSaving] = useState(false);

  // Quick-Add Client & End Client popups
  const [quickClientOpen, setQuickClientOpen] = useState(false);
  const [qcName, setQcName] = useState('');
  const [qcType, setQcType] = useState<AtsClientType>('direct');
  const [quickEndClientOpen, setQuickEndClientOpen] = useState(false);
  const [qecName, setQecName] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<AtsRequirementRecord | null>(null);

  const activeClients = useMemo(
    () => clients.filter((c) => c.status === 'active').sort((a, b) => a.clientCode.localeCompare(b.clientCode)),
    [clients]
  );

  const searchableClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    const list = editingReq
      ? clients.filter((c) => c.status === 'active' || c.id === editingReq.clientId)
      : activeClients;
    if (!q) return list;
    return list.filter(
      (c) => c.name.toLowerCase().includes(q) || c.clientCode.toLowerCase().includes(q)
    );
  }, [activeClients, clients, editingReq, clientQuery]);

  const selectedClientObj = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  const activeEndClientsForSelected = useMemo(() => {
    if (!selectedClientObj || selectedClientObj.clientType !== 'has_end_clients') return [];
    return (endClientsByClient[selectedClientObj.id] || []).filter(
      (e) => e.status === 'active' || e.id === editingReq?.endClientId
    );
  }, [selectedClientObj, endClientsByClient, editingReq]);

  const endClientsForFilter = useMemo(() => {
    if (clientFilter === 'All') return [];
    return endClientsByClient[clientFilter] || [];
  }, [clientFilter, endClientsByClient]);

  const filteredRequirements = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = requirements.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (typeFilter !== 'All' && r.requirementType !== typeFilter) return false;
      if (clientFilter !== 'All' && r.clientId !== clientFilter) return false;
      if (endClientFilter !== 'All') {
        if (endClientFilter === '__direct__') {
          if (r.endClientId) return false;
        } else if (r.endClientId !== endClientFilter) {
          return false;
        }
      }
      if (engagementFilter !== 'All' && r.engagementType !== engagementFilter) return false;
      if (priorityFilter !== 'All' && r.priority !== priorityFilter) return false;
      if (
        recruiterFilter !== 'All' &&
        r.ownerId !== recruiterFilter &&
        !(r.assignedRecruiterUids || []).includes(recruiterFilter)
      ) {
        return false;
      }
      if (dateFrom && r.postedAt < `${dateFrom}T00:00:00`) return false;
      if (dateTo && r.postedAt > `${dateTo}T23:59:59`) return false;
      if (!q) return true;
      const skillsJoined = [...(r.mustHaveSkills || []), ...(r.niceToHaveSkills || [])]
        .join(' ')
        .toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.jobId.toLowerCase().includes(q) ||
        r.clientCode.toLowerCase().includes(q) ||
        r.clientName.toLowerCase().includes(q) ||
        (r.endClientName || '').toLowerCase().includes(q) ||
        skillsJoined.includes(q)
      );
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'newest') return (b.postedAt || '').localeCompare(a.postedAt || '');
      if (sortBy === 'oldest') return (a.postedAt || '').localeCompare(b.postedAt || '');
      if (sortBy === 'priority') return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (sortBy === 'client_az') return a.clientName.localeCompare(b.clientName);
      return a.title.localeCompare(b.title);
    });
  }, [
    requirements,
    search,
    sortBy,
    statusFilter,
    typeFilter,
    clientFilter,
    endClientFilter,
    engagementFilter,
    priorityFilter,
    recruiterFilter,
    dateFrom,
    dateTo,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRequirements.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRequirements = filteredRequirements.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openCreateModal = () => {
    setEditingReq(null);
    setTitle('');
    setClientId(activeClients[0]?.id || '');
    setClientQuery('');
    setEndClientId('');
    setReqType(industryDefaults.defaultRequirementType);
    setEngagementType('Full-Time');
    setLocationsText('');
    setWorkMode('Hybrid');
    setExpRangeText('');
    setMustSkillsText('');
    setNiceSkillsText('');
    setBudgetOrSalary('');
    setOpenings(1);
    setJdText('');
    setJdFile(null);
    setNoticePref('');
    setPriority('Medium');
    setStatus('Open');
    setVisibility('all_recruiters');
    setAssignedUids([]);
    setAssignedTeams([]);
    setVendorShareMode('none');
    setSharedVendorIds([]);
    setMaxSubmissionsPerVendor('');
    setShowBudgetToVendors(false);
    setRevealClientToVendors(false);
    setModalOpen(true);
  };

  const openEditModal = (r: AtsRequirementRecord) => {
    setEditingReq(r);
    setTitle(r.title);
    setClientId(r.clientId);
    setClientQuery('');
    setEndClientId(r.endClientId || '');
    setReqType(r.requirementType);
    setEngagementType(r.engagementType || 'Full-Time');
    setLocationsText((r.locations || []).join(', '));
    setWorkMode(r.workMode);
    setExpRangeText(r.experienceRangeText || '');
    setMustSkillsText((r.mustHaveSkills || []).join(', '));
    setNiceSkillsText((r.niceToHaveSkills || []).join(', '));
    setBudgetOrSalary(r.budgetOrSalary || '');
    setOpenings(r.openings || 1);
    setJdText(r.jobDescriptionText || '');
    setJdFile(null);
    setNoticePref(r.noticePeriodPreference || '');
    setPriority(r.priority);
    setStatus(r.status);
    setVisibility(r.visibility || 'all_recruiters');
    setAssignedUids(r.assignedRecruiterUids || []);
    setAssignedTeams(r.assignedTeamIds || []);
    setVendorShareMode(r.vendorShareMode || 'none');
    setSharedVendorIds(r.sharedVendorIds || []);
    setMaxSubmissionsPerVendor(
      r.maxSubmissionsPerVendor ? String(r.maxSubmissionsPerVendor) : ''
    );
    setShowBudgetToVendors(Boolean(r.showBudgetToVendors));
    setRevealClientToVendors(Boolean(r.revealClientToVendors));
    setModalOpen(true);
  };

  const handleQuickAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageClients || !qcName.trim()) return;
    const now = new Date().toISOString();
    try {
      const code = generateNextClientCode(clients.map((c) => c.clientCode));
      const cRef = doc(collection(db, paths.clients));
      await setDoc(cRef, {
        companyId,
        clientCode: code,
        name: qcName.trim(),
        normalizedName: normalizeClientName(qcName),
        clientType: qcType,
        status: 'active',
        requirementsCount: 0,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      });
      setClientId(cRef.id);
      setEndClientId('');
      setQcName('');
      setQuickClientOpen(false);
    } catch (err) {
      console.error('[Vakya Quick Add Client]', err);
    }
  };

  const handleQuickAddEndClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageClients || !selectedClientObj || !qecName.trim()) return;
    const now = new Date().toISOString();
    try {
      const existingEcs = endClientsByClient[selectedClientObj.id] || [];
      const ecCode = generateNextEndClientCode(
        selectedClientObj.clientCode,
        existingEcs.map((ec) => ec.endClientCode)
      );
      const ecRef = doc(collection(db, paths.endClients(selectedClientObj.id)));
      await setDoc(ecRef, {
        companyId,
        clientId: selectedClientObj.id,
        clientCode: selectedClientObj.clientCode,
        endClientCode: ecCode,
        name: qecName.trim(),
        normalizedName: normalizeClientName(qecName),
        status: 'active',
        requirementsCount: 0,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      });
      setEndClientId(ecRef.id);
      setQecName('');
      setQuickEndClientOpen(false);
    } catch (err) {
      console.error('[Vakya Quick Add End Client]', err);
    }
  };

  const handleSaveRequirement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !clientId) {
      setFeedback('Please enter a job title and choose a client.');
      return;
    }
    const clientObj = clients.find((c) => c.id === clientId);
    if (!clientObj) return;
    const endClientObj =
      clientObj.clientType === 'has_end_clients' && endClientId
        ? (endClientsByClient[clientObj.id] || []).find((ec) => ec.id === endClientId) || null
        : null;

    setSaving(true);
    setFeedback(null);
    const now = new Date().toISOString();

    try {
      const targetRef = editingReq
        ? doc(db, paths.requirementDoc(editingReq.id))
        : doc(collection(db, paths.requirements));

      let jdFileName = editingReq?.jdFileName || '';
      let jdStoragePath = editingReq?.jdStoragePath || '';
      if (jdFile) {
        if (jdFile.size > MAX_ATS_FILE_BYTES) {
          setFeedback(`${jdFile.name} exceeds the 2 MB maximum file size.`);
          setSaving(false);
          return;
        }
        const safeName = jdFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        jdStoragePath = paths.storageJdFile(targetRef.id, safeName);
        await uploadBytes(storageRef(storage, jdStoragePath), jdFile, {
          contentType: jdFile.type || 'application/octet-stream',
        });
        jdFileName = jdFile.name;
      }

      const locs = splitMultiValueList(locationsText);
      const payload = {
        companyId,
        jobId: editingReq ? editingReq.jobId : generateNextJobId(requirements.map((r) => r.jobId)),
        title: title.trim(),
        clientId: clientObj.id,
        clientCode: clientObj.clientCode,
        clientName: clientObj.name,
        endClientId: endClientObj ? endClientObj.id : null,
        endClientCode: endClientObj ? endClientObj.endClientCode : '',
        endClientName: endClientObj ? endClientObj.name : '',
        requirementType: reqType,
        engagementType,
        locations: locs.length > 0 ? locs : ['India'],
        workMode,
        experienceRangeText: expRangeText.trim() || 'Any',
        mustHaveSkills: splitMultiValueList(mustSkillsText),
        niceToHaveSkills: splitMultiValueList(niceSkillsText),
        budgetOrSalary: budgetOrSalary.trim(),
        openings: Math.max(1, Math.round(Number(openings) || 1)),
        jobDescriptionText: jdText.trim(),
        jdFileName,
        jdStoragePath,
        noticePeriodPreference: noticePref.trim(),
        priority,
        status,
        statusUpdatedAt:
          editingReq && editingReq.status !== status ? now : editingReq?.statusUpdatedAt || now,
        statusUpdatedBy:
          editingReq && editingReq.status !== status
            ? currentUser.uid
            : editingReq?.statusUpdatedBy || currentUser.uid,
        statusUpdatedByName:
          editingReq && editingReq.status !== status
            ? currentUser.name
            : editingReq?.statusUpdatedByName || currentUser.name,
        assignedRecruiterUids: assignedUids,
        assignedTeamIds: assignedTeams,
        visibility,
        vendorShareMode,
        sharedVendorIds: vendorShareMode === 'selected' ? sharedVendorIds : [],
        maxSubmissionsPerVendor:
          maxSubmissionsPerVendor.trim() && Number(maxSubmissionsPerVendor) > 0
            ? Math.round(Number(maxSubmissionsPerVendor))
            : null,
        showBudgetToVendors,
        revealClientToVendors,
        ownerId: editingReq ? editingReq.ownerId : currentUser.uid,
        teamId: editingReq?.teamId || claims.teamId || '',
        departmentId: editingReq?.departmentId || claims.departmentId || '',
        postedAt: editingReq ? editingReq.postedAt : now,
        createdAt: editingReq ? editingReq.createdAt : now,
        updatedAt: now,
      };

      if (editingReq) {
        await updateDoc(targetRef, payload);
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.requirement.updated',
          resourceType: 'ats_requirement',
          resourceId: editingReq.id,
          summary: `Updated requirement ${payload.jobId} — ${payload.title}`,
        });
        setFeedback(`Updated requirement ${payload.jobId}.`);
      } else {
        await setDoc(targetRef, payload);
        // Increment requirement counter on client / end client for delete protection
        await updateDoc(doc(db, paths.clientDoc(clientObj.id)), {
          requirementsCount: increment(1),
          updatedAt: now,
        }).catch(() => {});
        if (endClientObj) {
          await updateDoc(doc(db, paths.endClientDoc(clientObj.id, endClientObj.id)), {
            requirementsCount: increment(1),
            updatedAt: now,
          }).catch(() => {});
        }
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.requirement.created',
          resourceType: 'ats_requirement',
          resourceId: targetRef.id,
          summary: `Posted requirement ${payload.jobId} (${payload.title}) for ${payload.clientCode}`,
        });
        setFeedback(`Posted requirement ${payload.jobId}.`);
      }

      await syncVendorRequirementProjection(companyId, {
        ...payload,
        id: targetRef.id,
      } as AtsRequirementRecord).catch(() => {});

      setModalOpen(false);
    } catch (err) {
      console.error('[Vakya ATS Requirement Save]', err);
      setFeedback('Could not save requirement right now. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (r: AtsRequirementRecord, nextStatus: AtsRequirementStatus) => {
    if (!canClose || r.status === nextStatus) return;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, paths.requirementDoc(r.id)), {
        status: nextStatus,
        statusUpdatedAt: now,
        statusUpdatedBy: currentUser.uid,
        statusUpdatedByName: currentUser.name,
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.requirement.status_changed',
        resourceType: 'ats_requirement',
        resourceId: r.id,
        summary: `Changed ${r.jobId} status from ${r.status} to ${nextStatus}`,
      });
      await syncVendorRequirementProjection(companyId, {
        ...r,
        status: nextStatus,
        updatedAt: now,
      }).catch(() => {});
      setFeedback(`${r.jobId} marked as ${nextStatus}.`);
    } catch (err) {
      console.error('[Vakya ATS Req Status]', err);
      setFeedback('Could not change requirement status right now.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!canDelete || !deleteTarget) return;
    try {
      await deleteDoc(doc(db, paths.requirementDoc(deleteTarget.id)));
      await deleteDoc(doc(db, paths.vendorRequirementDoc(deleteTarget.id))).catch(() => {});
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.requirement.deleted',
        resourceType: 'ats_requirement',
        resourceId: deleteTarget.id,
        summary: `Deleted requirement ${deleteTarget.jobId} (${deleteTarget.title})`,
      });
      setFeedback(`Deleted requirement ${deleteTarget.jobId}.`);
    } catch (err) {
      console.error('[Vakya ATS Req Delete]', err);
      setFeedback('Could not delete requirement right now.');
    } finally {
      setDeleteTarget(null);
    }
  };

  const renderLocationCell = (locs: string[]) => {
    const clean = locs && locs.length > 0 ? locs : ['India'];
    const first = clean[0];
    const extra = clean.length - 1;
    const fullTooltip = clean.join(', ');
    return (
      <div title={fullTooltip} className="flex items-center gap-1 min-w-0">
        <span className="truncate">{first}</span>
        {extra > 0 && (
          <span className="text-[10px] text-slate-500 shrink-0 font-medium">+{extra} more</span>
        )}
      </div>
    );
  };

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
            placeholder="Search by job title, Job ID, client code, or skills..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ReqSortKey)}
            aria-label="Sort requirements"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
          >
            <option value="newest">Sort: Newest first</option>
            <option value="oldest">Sort: Oldest first</option>
            <option value="priority">Sort: Priority</option>
            <option value="client_az">Sort: Client A–Z</option>
            <option value="title_az">Sort: Title A–Z</option>
          </select>

          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
            <button
              type="button"
              onClick={() => handleSetViewMode('table')}
              aria-label="Table view"
              className={`px-2.5 py-2 text-xs ${
                viewMode === 'table'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('card')}
              aria-label="Card view"
              className={`px-2.5 py-2 text-xs ${
                viewMode === 'card'
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Post Requirement
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'All' | AtsRequirementStatus);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
        >
          <option value="Open">Status: Open</option>
          <option value="On Hold">Status: On Hold</option>
          <option value="Closed">Status: Closed</option>
          <option value="All">Status: All</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as 'All' | AtsRequirementType);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
        >
          <option value="All">Type: All</option>
          {industryDefaults.requirementTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={clientFilter}
          onChange={(e) => {
            setClientFilter(e.target.value);
            setEndClientFilter('All');
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[180px]"
        >
          <option value="All">Client: All</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.clientCode} - {c.name}
            </option>
          ))}
        </select>

        {clientFilter !== 'All' && endClientsForFilter.length > 0 && (
          <select
            value={endClientFilter}
            onChange={(e) => {
              setEndClientFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[180px]"
          >
            <option value="All">End Client: All</option>
            <option value="__direct__">Direct (no end client)</option>
            {endClientsForFilter.map((ec) => (
              <option key={ec.id} value={ec.id}>
                {ec.endClientCode} - {ec.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={engagementFilter}
          onChange={(e) => {
            setEngagementFilter(e.target.value as 'All' | AtsEngagementType);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
        >
          <option value="All">Engagement: All</option>
          {industryDefaults.engagementTypes.map((et) => (
            <option key={et} value={et}>
              {et}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value as 'All' | AtsPriority);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
        >
          <option value="All">Priority: All</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>

        {users.length > 0 && (
          <select
            value={recruiterFilter}
            onChange={(e) => {
              setRecruiterFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 max-w-[160px]"
          >
            <option value="All">Recruiter: All</option>
            {users.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name}
              </option>
            ))}
          </select>
        )}

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          aria-label="Posted from date"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          aria-label="Posted to date"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
        />
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Results Area */}
      {pagedRequirements.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <Briefcase className="h-7 w-7 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-medium">No requirements matching your filters</p>
          <p className="text-xs text-slate-500">
            {statusFilter === 'Open'
              ? 'Post a new requirement or switch the Status filter to see On Hold or Closed openings.'
              : 'Adjust your filters or post a new job requirement.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] table-fixed text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="py-2.5 px-3 font-semibold w-[8%]">Job ID</th>
                  <th className="py-2.5 px-3 font-semibold w-[16%]">Title</th>
                  <th className="py-2.5 px-3 font-semibold w-[13%]">Client</th>
                  <th className="py-2.5 px-3 font-semibold w-[10%]">End Client</th>
                  <th className="py-2.5 px-3 font-semibold w-[6%]">Type</th>
                  <th className="py-2.5 px-3 font-semibold w-[12%]">Location</th>
                  <th className="py-2.5 px-3 font-semibold w-[8%]">Experience</th>
                  <th className="py-2.5 px-3 font-semibold w-[7%]">Mode</th>
                  <th className="py-2.5 px-3 font-semibold w-[6%]">Priority</th>
                  <th className="py-2.5 px-3 font-semibold w-[10%]">Status</th>
                  <th className="py-2.5 px-3 font-semibold w-[8%]">Posted</th>
                  <th className="py-2.5 px-3 font-semibold w-[10%] text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {pagedRequirements.map((r) => {
                  const reqSubCount = submissionsByReqId.get(r.id)?.length || 0;
                  return (
                  <tr
                    key={r.id}
                    onClick={() => setInspectReqId(r.id)}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 px-3 font-mono text-[11px] font-semibold truncate" title={r.jobId}>
                      {r.jobId}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate" title={r.title}>
                        {r.title}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate tabular-nums">
                        {r.openings} opening{r.openings === 1 ? '' : 's'} · {reqSubCount} submission{reqSubCount === 1 ? '' : 's'}
                        {r.mustHaveSkills?.length ? ` · ${r.mustHaveSkills.slice(0, 2).join(', ')}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 truncate" title={`${r.clientCode} - ${r.clientName}`}>
                      <span className="font-mono text-[10px] text-slate-500">{r.clientCode}</span>{' '}
                      <span>{r.clientName}</span>
                    </td>
                    <td className="py-2.5 px-3 truncate text-slate-600 dark:text-slate-400" title={r.endClientName || 'Direct'}>
                      {r.endClientName || 'Direct'}
                    </td>
                    <td className="py-2.5 px-3 truncate">{r.requirementType}</td>
                    <td className="py-2.5 px-3">{renderLocationCell(r.locations)}</td>
                    <td className="py-2.5 px-3 truncate" title={r.experienceRangeText}>
                      {r.experienceRangeText}
                    </td>
                    <td className="py-2.5 px-3 truncate">{r.workMode}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-[11px] font-semibold ${
                          r.priority === 'High'
                            ? 'text-red-700 dark:text-red-400'
                            : r.priority === 'Medium'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {r.priority}
                      </span>
                    </td>
                    <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                      {canClose ? (
                        <select
                          value={r.status}
                          onChange={(e) => void handleStatusChange(r, e.target.value as AtsRequirementStatus)}
                          aria-label={`Change status for ${r.jobId}`}
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-[11px]"
                        >
                          <option value="Open">Open</option>
                          <option value="On Hold">On Hold</option>
                          <option value="Closed">Closed</option>
                        </select>
                      ) : (
                        <span className="font-medium">{r.status}</span>
                      )}
                      {r.status !== 'Open' && r.statusUpdatedAt && (
                        <div className="text-[10px] text-slate-500 truncate mt-0.5" title={`${r.status} on ${formatDateIndia(r.statusUpdatedAt)} by ${r.statusUpdatedByName || 'Admin'}`}>
                          {r.status} on {formatDateIndia(r.statusUpdatedAt)} by {r.statusUpdatedByName || 'Admin'}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-400 truncate">
                      {formatDateIndia(r.postedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        {canSubmit && onSubmitToRequirement && (
                          <button
                            type="button"
                            disabled={r.status !== 'Open'}
                            onClick={() => onSubmitToRequirement(r)}
                            title={
                              r.status === 'Open'
                                ? 'Submit Candidate'
                                : `Cannot submit — requirement is ${r.status}`
                            }
                            className={`text-[11px] font-semibold whitespace-nowrap ${
                              r.status === 'Open'
                                ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                                : 'text-slate-400 cursor-not-allowed'
                            }`}
                          >
                            Submit
                          </button>
                        )}
                        {onRankCandidatesForRequirement && (
                          <button
                            type="button"
                            onClick={() => onRankCandidatesForRequirement(r)}
                            title="Rank candidates by this JD"
                            className="text-[11px] text-[#1D4ED8] dark:text-sky-400 hover:underline"
                          >
                            Match
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            title="Edit requirement"
                            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            title="Delete requirement"
                            className="p-1 text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {pagedRequirements.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-slate-500">
                    {r.jobId} · {r.requirementType} · {r.priority}
                  </p>
                  <h4 className="text-sm font-display font-bold truncate" title={r.title}>
                    {r.title}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                    {r.clientCode} - {r.clientName}
                    {r.endClientName ? ` → ${r.endClientName}` : ''}
                  </p>
                </div>
                <span className="text-[11px] font-semibold shrink-0">{r.status}</span>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                <span>{(r.locations || []).join(', ')}</span>
                <span>· {r.workMode}</span>
                <span>· {r.experienceRangeText}</span>
              </div>

              {r.status !== 'Open' && r.statusUpdatedAt && (
                <p className="text-[11px] text-slate-500">
                  {r.status} on {formatDateIndia(r.statusUpdatedAt)} by {r.statusUpdatedByName || 'Admin'}
                </p>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setInspectReqId(r.id)}
                  className="text-slate-600 dark:text-slate-300 hover:underline tabular-nums"
                >
                  {submissionsByReqId.get(r.id)?.length || 0} submission(s) · Funnel
                </button>
                <div className="flex items-center gap-2">
                  {canSubmit && onSubmitToRequirement && (
                    <button
                      type="button"
                      disabled={r.status !== 'Open'}
                      onClick={() => onSubmitToRequirement(r)}
                      title={r.status === 'Open' ? 'Submit Candidate' : `Blocked: requirement is ${r.status}`}
                      className={`font-semibold ${
                        r.status === 'Open'
                          ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                          : 'text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      Submit
                    </button>
                  )}
                  {onRankCandidatesForRequirement && (
                    <button
                      type="button"
                      onClick={() => onRankCandidatesForRequirement(r)}
                      className="text-[#1D4ED8] dark:text-sky-400 hover:underline"
                    >
                      Rank
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditModal(r)}
                      className="text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination Bar (25 / 50 / 100 + Total Count) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span>
          Showing {pagedRequirements.length} of <strong>{filteredRequirements.length}</strong> requirement(s)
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

      {/* Create / Edit Requirement Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingReq ? `Edit ${editingReq.jobId}` : 'Post Job Requirement'}
      >
        <form onSubmit={handleSaveRequirement} className="space-y-3.5 text-xs max-h-[72vh] overflow-y-auto pr-1">
          <div>
            <label className="block font-medium mb-1">Job Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Senior Java Spring Boot Developer"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          {/* Searchable Client dropdown + Quick Add */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-medium">Client *</label>
              {canManageClients && (
                <button
                  type="button"
                  onClick={() => setQuickClientOpen(true)}
                  className="text-[11px] font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                >
                  + Add New Client
                </button>
              )}
            </div>
            <input
              type="search"
              value={clientQuery}
              onChange={(e) => setClientQuery(e.target.value)}
              placeholder="Filter clients by code or name..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-[11px]"
            />
            <select
              required
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setEndClientId('');
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              <option value="">Select client...</option>
              {searchableClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clientCode} - {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Conditional End Client dropdown (hidden when client is Direct) */}
          {selectedClientObj?.clientType === 'has_end_clients' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-medium">End Client</label>
                {canManageClients && (
                  <button
                    type="button"
                    onClick={() => setQuickEndClientOpen(true)}
                    className="text-[11px] font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                  >
                    + Add New End Client
                  </button>
                )}
              </div>
              <select
                value={endClientId}
                onChange={(e) => setEndClientId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="">Direct (no end client)</option>
                {activeEndClientsForSelected.map((ec) => (
                  <option key={ec.id} value={ec.id}>
                    {ec.endClientCode} - {ec.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Type</label>
              <select
                value={reqType}
                onChange={(e) => setReqType(e.target.value as AtsRequirementType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="IT">IT</option>
                <option value="Non-IT">Non-IT</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Engagement</label>
              <select
                value={engagementType}
                onChange={(e) => setEngagementType(e.target.value as AtsEngagementType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                {industryDefaults.engagementTypes.map((et) => (
                  <option key={et} value={et}>
                    {et}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Work Mode</label>
              <select
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value as AtsWorkMode)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="Onsite">Onsite</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Remote">Remote</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Location(s) (comma-separated) *</label>
              <input
                type="text"
                required
                value={locationsText}
                onChange={(e) => setLocationsText(e.target.value)}
                placeholder="Bengaluru, Hyderabad, Pune"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Experience Range</label>
              <input
                type="text"
                value={expRangeText}
                onChange={(e) => setExpRangeText(e.target.value)}
                placeholder="4 – 7 years"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Must-Have Skills (comma-separated)</label>
              <input
                type="text"
                value={mustSkillsText}
                onChange={(e) => setMustSkillsText(e.target.value)}
                placeholder="Java, Spring Boot, SQL"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Nice-to-Have Skills</label>
              <input
                type="text"
                value={niceSkillsText}
                onChange={(e) => setNiceSkillsText(e.target.value)}
                placeholder="Kubernetes, AWS"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Budget / Salary (INR)</label>
              <input
                type="text"
                value={budgetOrSalary}
                onChange={(e) => setBudgetOrSalary(e.target.value)}
                placeholder="15 – 22 LPA"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Openings</label>
              <input
                type="number"
                min={1}
                value={openings}
                onChange={(e) => setOpenings(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Notice Period Pref</label>
              <input
                type="text"
                value={noticePref}
                onChange={(e) => setNoticePref(e.target.value)}
                placeholder="Immediate / 30 days"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as AtsPriority)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AtsRequirementStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="Open">Open</option>
                <option value="On Hold">On Hold</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Visibility</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as AtsRequirementVisibility)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="all_recruiters">All recruiters</option>
                <option value="selected">Selected recruiters/teams</option>
              </select>
            </div>
          </div>

          {visibility === 'selected' && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <div>
                <p className="font-medium mb-1.5">Assigned Recruiters</p>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {users.map((u) => (
                    <label key={u.uid} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={assignedUids.includes(u.uid)}
                        onChange={(e) =>
                          setAssignedUids((prev) =>
                            e.target.checked ? [...prev, u.uid] : prev.filter((id) => id !== u.uid)
                          )
                        }
                      />
                      <span className="truncate">{u.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-medium mb-1.5">Assigned Teams</p>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {teams.map((t) => (
                    <label key={t.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={assignedTeams.includes(t.id)}
                        onChange={(e) =>
                          setAssignedTeams((prev) =>
                            e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                          )
                        }
                      />
                      <span className="truncate">{t.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Phase 2C: Share with Vendors (VMS) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100">Share with Vendors (VMS)</p>
              <span className="text-[11px] text-slate-500">Client name &amp; budget stay hidden unless enabled</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Sharing Mode</label>
                <select
                  value={vendorShareMode}
                  onChange={(e) => setVendorShareMode(e.target.value as 'none' | 'all_approved' | 'selected')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                >
                  <option value="none">Not shared (Internal only)</option>
                  <option value="all_approved">All approved vendors</option>
                  <option value="selected">Selected vendors only</option>
                </select>
              </div>
              {vendorShareMode !== 'none' && (
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Max Submissions / Vendor (optional)</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxSubmissionsPerVendor}
                    onChange={(e) => setMaxSubmissionsPerVendor(e.target.value)}
                    placeholder="Unlimited"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 tabular-nums"
                  />
                </div>
              )}
            </div>
            {vendorShareMode === 'selected' && (
              <div className="space-y-1 max-h-24 overflow-y-auto pt-1">
                {vendors.filter((v) => v.status === 'active' || v.status === 'approved').length === 0 ? (
                  <p className="text-[11px] text-slate-500">No approved vendors yet.</p>
                ) : (
                  vendors
                    .filter((v) => v.status === 'active' || v.status === 'approved')
                    .map((v) => (
                      <label key={v.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={sharedVendorIds.includes(v.id)}
                          onChange={(e) =>
                            setSharedVendorIds((prev) =>
                              e.target.checked ? [...prev, v.id] : prev.filter((id) => id !== v.id)
                            )
                          }
                        />
                        <span>{v.vendorName}</span>
                      </label>
                    ))
                )}
              </div>
            )}
            {vendorShareMode !== 'none' && (
              <div className="flex flex-wrap gap-4 pt-1 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBudgetToVendors}
                    onChange={(e) => setShowBudgetToVendors(e.target.checked)}
                  />
                  Show budget / CTC range to vendors
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revealClientToVendors}
                    onChange={(e) => setRevealClientToVendors(e.target.checked)}
                  />
                  Reveal client &amp; end-client names (default: Confidential)
                </label>
              </div>
            )}
          </div>

          <div>
            <label className="block font-medium mb-1">Job Description (Text)</label>
            <textarea
              rows={4}
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              placeholder="Paste role responsibilities, technical stack, and qualifications..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Optional JD Attachment (PDF/DOC/DOCX, max 2 MB)</label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" />
              <span>{jdFile ? jdFile.name : editingReq?.jdFileName || 'Attach JD file'}</span>
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={(e) => setJdFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingReq ? 'Save Requirement' : 'Post Requirement'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick-Add Client Popup */}
      <Modal open={quickClientOpen} onClose={() => setQuickClientOpen(false)} title="Quick Add Client">
        <form onSubmit={handleQuickAddClient} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Client Name *</label>
            <input
              type="text"
              required
              value={qcName}
              onChange={(e) => setQcName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Client Type</label>
            <select
              value={qcType}
              onChange={(e) => setQcType(e.target.value as AtsClientType)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              <option value="direct">Direct Client</option>
              <option value="has_end_clients">Has End Clients</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQuickClientOpen(false)} className="rounded-lg border px-3 py-1.5">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-[#0F294A] px-3.5 py-1.5 font-semibold text-white">
              Add Client
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick-Add End Client Popup */}
      <Modal open={quickEndClientOpen} onClose={() => setQuickEndClientOpen(false)} title="Quick Add End Client">
        <form onSubmit={handleQuickAddEndClient} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">End Client Name *</label>
            <input
              type="text"
              required
              value={qecName}
              onChange={(e) => setQecName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQuickEndClientOpen(false)} className="rounded-lg border px-3 py-1.5">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-[#0F294A] px-3.5 py-1.5 font-semibold text-white">
              Add End Client
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Confirm Requirement Deletion"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-400">
            Are you sure you want to delete <strong>{deleteTarget?.jobId} — {deleteTarget?.title}</strong>?
            This action is logged in the company audit log.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDelete()}
              className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700"
            >
              Delete Requirement
            </button>
          </div>
        </div>
      </Modal>

      {/* Requirement Detail, Stage Mini-Funnel & Linked Submissions Drawer */}
      {inspectedReq && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-950/40"
          onClick={() => setInspectReqId(null)}
        >
          <aside
            className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <p className="font-mono text-[11px] text-slate-500">
                  {inspectedReq.jobId} · {inspectedReq.clientCode} - {inspectedReq.clientName}
                  {inspectedReq.endClientName ? ` → ${inspectedReq.endClientName}` : ''}
                </p>
                <h3 className="text-base font-display font-bold truncate">{inspectedReq.title}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inspectedReq.status} · {inspectedReq.workMode} · {inspectedReq.experienceRangeText} · {inspectedReq.openings} opening(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectReqId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Close requirement details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Submit Candidate Action */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                <div>
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    {inspectedReq.status === 'Open'
                      ? 'Accepting Candidate Submissions'
                      : `Submissions Blocked (${inspectedReq.status})`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {inspectedReq.status === 'Open'
                      ? 'Submit a candidate from the database or upload a new resume.'
                      : 'Closed and On Hold requirements cannot accept new submissions.'}
                  </p>
                </div>
                {canSubmit && onSubmitToRequirement && (
                  <button
                    type="button"
                    disabled={inspectedReq.status !== 'Open'}
                    onClick={() => onSubmitToRequirement(inspectedReq)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Submit Candidate
                  </button>
                )}
              </div>

              {/* Mini Funnel (Stage Counts within User's Visibility Scope) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-slate-800 dark:text-slate-200">
                    Stage Mini-Funnel
                  </h4>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {inspectedReqSubs.length} visible submission(s)
                  </span>
                </div>
                {inspectedFunnel.length === 0 ? (
                  <p className="text-slate-500">No submissions recorded for this requirement yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {inspectedFunnel.map((item) => (
                      <div key={item.stage} className="grid grid-cols-12 items-center gap-2">
                        <span className="col-span-4 truncate text-slate-700 dark:text-slate-300">
                          {item.stage}
                        </span>
                        <div className="col-span-6 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F294A] dark:bg-sky-500 transition-all"
                            style={{ width: `${Math.max(item.count > 0 ? 8 : 0, item.percentOfTotal)}%` }}
                          />
                        </div>
                        <span className="col-span-2 text-right font-mono tabular-nums font-semibold">
                          {item.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Linked Submissions List */}
              <div className="space-y-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">
                  Linked Submissions
                </h4>
                {inspectedReqSubs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-slate-500">
                    No submissions in your visibility scope yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                    {inspectedReqSubs.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onOpenSubmission?.(sub)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {sub.candidateName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            By {sub.createdByName} · {formatDateTimeIst(sub.submittedAt)}
                          </p>
                        </div>
                        <span className="shrink-0 font-medium text-[#0F294A] dark:text-sky-300">
                          {sub.stage}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

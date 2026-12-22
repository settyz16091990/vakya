import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, limit, onSnapshot, query, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Building2,
  CheckCircle2,
  History,
  Mail,
  MessageCircle,
  Phone,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { atsPaths } from '../../types/ats';
import { crmPaths } from '../../types/crm';
import { normalizeCompanyName, normalizePhone10 } from '../../lib/crmEngine';
import {
  buildWhatsAppUrl,
  deriveStageFromCall,
  isBadNumberReason,
  maskMobileNumber,
  suggestRetryIso,
} from '../../lib/bdEngine';
import { formatDateTimeIST } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  BD_ANSWERED_OUTCOMES,
  BD_LEAD_STAGES,
  BD_NOT_ANSWERED_REASONS,
  BD_NOT_INTERESTED_REASONS,
  bdPaths,
  type BdAnsweredOutcome,
  type BdAssignmentHistoryRecord,
  type BdCallLogRecord,
  type BdCallStatus,
  type BdInterestLevel,
  type BdLeadRecord,
  type BdLeadStage,
  type BdMeetingMode,
  type BdNotAnsweredReason,
  type BdNotInterestedReason,
} from '../../types/bd';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface BdCallDrawerProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  lead: BdLeadRecord;
  teamMembers: CompanyUserRecord[];
  startCallingMode?: boolean;
  onClose: () => void;
  onSavedNext?: () => void;
}

export const BdCallDrawer: React.FC<BdCallDrawerProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  lead,
  teamMembers,
  startCallingMode = false,
  onClose,
  onSavedNext,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => bdPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canWork = !readOnly && (isAdmin || hasPermission(claims, 'bd.leads.work') || hasPermission(claims, 'bd.leads.manage'));
  const canReassign = !readOnly && (isAdmin || hasPermission(claims, 'bd.leads.reassign'));
  const canSeeFullMobile = isAdmin || hasPermission(claims, 'bd.leads.work') || hasPermission(claims, 'bd.leads.export') || hasPermission(claims, 'bd.leads.manage');

  const [calls, setCalls] = useState<BdCallLogRecord[]>([]);
  const [assignHistory, setAssignHistory] = useState<BdAssignmentHistoryRecord[]>([]);
  const [activeView, setActiveView] = useState<'log' | 'history' | 'assignments'>('log');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // 20-second call log form
  const [callStatus, setCallStatus] = useState<BdCallStatus>('Answered');
  const [outcome, setOutcome] = useState<BdAnsweredOutcome>('Interested');
  const [notInterestedReason, setNotInterestedReason] = useState<BdNotInterestedReason>('No hiring currently');
  const [notAnsweredReason, setNotAnsweredReason] = useState<BdNotAnsweredReason>('Ringing with no response');
  const [nextFollowUpAt, setNextFollowUpAt] = useState('');
  const [interestLevel, setInterestLevel] = useState<BdInterestLevel>(lead.interestLevel || 'Warm');
  const [callNotes, setCallNotes] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [stageOverride, setStageOverride] = useState<BdLeadStage>(lead.stage);
  const [expectedRequirement, setExpectedRequirement] = useState(lead.expectedRequirement || '');
  const [decisionMaker, setDecisionMaker] = useState(lead.decisionMaker || '');
  const [bestTimeToCall, setBestTimeToCall] = useState(lead.bestTimeToCall || '');
  const [callDurationSec, setCallDurationSec] = useState('');
  const [meetingAt, setMeetingAt] = useState('');
  const [meetingMode, setMeetingMode] = useState<BdMeetingMode>('Video Call');
  const [reqRoles, setReqRoles] = useState('');
  const [reqCount, setReqCount] = useState('');
  const [reqLocation, setReqLocation] = useState('');
  const [refName, setRefName] = useState('');
  const [refPhone, setRefPhone] = useState('');
  const [updatedPhone, setUpdatedPhone] = useState(lead.mobileNumber);
  const [updatedEmail, setUpdatedEmail] = useState(lead.email || '');

  // Reassign state
  const [reassignUid, setReassignUid] = useState(lead.assigneeId || '');
  const [reassignReason, setReassignReason] = useState('');

  // Admin correction modal
  const [correctingCall, setCorrectingCall] = useState<BdCallLogRecord | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');

  useEffect(() => {
    setStageOverride(lead.stage);
    setUpdatedPhone(lead.mobileNumber);
    setUpdatedEmail(lead.email || '');
    setReassignUid(lead.assigneeId || '');
  }, [lead]);

  useEffect(() => {
    if (callStatus === 'Not Answered') {
      const suggestion = suggestRetryIso(notAnsweredReason);
      if (suggestion && !nextFollowUpAt) {
        setNextFollowUpAt(suggestion.slice(0, 16));
      }
    }
  }, [callStatus, notAnsweredReason, nextFollowUpAt]);

  useEffect(() => {
    const u1 = onSnapshot(
      query(collection(db, paths.leadCalls(lead.id)), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as BdCallLogRecord), id: d.id }))
          .sort((a, b) => (b.calledAt || '').localeCompare(a.calledAt || ''));
        setCalls(list);
      },
      () => setCalls([])
    );
    const u2 = onSnapshot(
      query(collection(db, paths.leadAssignments(lead.id)), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as BdAssignmentHistoryRecord), id: d.id }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setAssignHistory(list);
      },
      () => setAssignHistory([])
    );
    return () => {
      u1();
      u2();
    };
  }, [lead.id, paths]);

  const requiresFollowUpDate =
    callStatus === 'Answered' &&
    ['Call Back', 'Follow-up 1', 'Follow-up 2', 'Follow-up 3', 'Follow-up 4+'].includes(outcome);

  const handleSaveCall = async (advanceNext: boolean) => {
    if (!canWork) return;
    if (lead.isDoNotCall) {
      setNotice({ kind: 'err', text: 'This lead is marked Do Not Call. Further calls are blocked.' });
      return;
    }
    if (requiresFollowUpDate && !nextFollowUpAt) {
      setNotice({ kind: 'err', text: 'Please select a Next Follow-up Date & Time for this outcome.' });
      return;
    }
    if (callStatus === 'Answered' && outcome === 'Meeting Scheduled' && !meetingAt) {
      setNotice({ kind: 'err', text: 'Please enter the scheduled Meeting Date & Time.' });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const now = new Date().toISOString();
      const attemptNumber = (lead.attemptCount || 0) + 1;
      const derived = deriveStageFromCall({
        callStatus,
        outcome: callStatus === 'Answered' ? outcome : undefined,
        notInterestedReason: callStatus === 'Answered' && outcome === 'Not Interested' ? notInterestedReason : undefined,
        notAnsweredReason: callStatus === 'Not Answered' ? notAnsweredReason : undefined,
        currentStage: stageOverride,
      });

      const callId = `call_${Date.now()}`;
      const callEntry: BdCallLogRecord = {
        id: callId,
        companyId,
        leadId: lead.id,
        attemptNumber,
        calledByUid: currentUser.uid,
        calledByName: currentUser.name,
        calledAt: now,
        callStatus,
        outcome: callStatus === 'Answered' ? outcome : undefined,
        notInterestedReason: callStatus === 'Answered' && outcome === 'Not Interested' ? notInterestedReason : undefined,
        notAnsweredReason: callStatus === 'Not Answered' ? notAnsweredReason : undefined,
        callNotes: callNotes.trim() || undefined,
        followUpNotes: followUpNotes.trim() || undefined,
        nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt).toISOString() : undefined,
        interestLevel,
        expectedRequirement: expectedRequirement.trim() || undefined,
        decisionMaker: decisionMaker.trim() || undefined,
        bestTimeToCall: bestTimeToCall.trim() || undefined,
        meetingAt: meetingAt ? new Date(meetingAt).toISOString() : undefined,
        meetingMode: outcome === 'Meeting Scheduled' ? meetingMode : undefined,
        requirementRoles: reqRoles.trim() || undefined,
        requirementCount: reqCount ? Number(reqCount) : undefined,
        requirementLocation: reqLocation.trim() || undefined,
        referredContactName: refName.trim() || undefined,
        referredContactPhone: refPhone.trim() || undefined,
        callDurationSec: callDurationSec ? Number(callDurationSec) : undefined,
        ownerId: lead.ownerId,
        assigneeId: lead.assigneeId,
        teamId: lead.teamId,
        departmentId: lead.departmentId,
        createdAt: now,
      };

      await setDoc(doc(db, paths.leadCallDoc(lead.id, callId)), callEntry);

      await updateDoc(doc(db, paths.leadDoc(lead.id)), {
        stage: derived.stage,
        isDoNotCall: derived.isDoNotCall,
        numberMarkedBad: derived.numberMarkedBad || lead.numberMarkedBad,
        badNumberReason: derived.numberMarkedBad ? notAnsweredReason : lead.badNumberReason || null,
        attemptCount: attemptNumber,
        lastCallStatus: callStatus,
        lastOutcome: callStatus === 'Answered' ? outcome : null,
        lastNotInterestedReason: callStatus === 'Answered' && outcome === 'Not Interested' ? notInterestedReason : null,
        lastNotAnsweredReason: callStatus === 'Not Answered' ? notAnsweredReason : null,
        lastCallNotes: callNotes.trim() || lead.lastCallNotes || null,
        lastCallAt: now,
        lastCalledByUid: currentUser.uid,
        lastCalledByName: currentUser.name,
        nextFollowUpAt: derived.isDoNotCall
          ? null
          : nextFollowUpAt
            ? new Date(nextFollowUpAt).toISOString()
            : outcome === 'Meeting Scheduled' && meetingAt
              ? new Date(meetingAt).toISOString()
              : lead.nextFollowUpAt || null,
        interestLevel,
        expectedRequirement: expectedRequirement.trim() || lead.expectedRequirement || null,
        decisionMaker: decisionMaker.trim() || lead.decisionMaker || null,
        bestTimeToCall: bestTimeToCall.trim() || lead.bestTimeToCall || null,
        mobileNumber: updatedPhone.trim() || lead.mobileNumber,
        email: updatedEmail.trim() || lead.email || null,
        meetingAt: meetingAt ? new Date(meetingAt).toISOString() : lead.meetingAt || null,
        meetingMode: outcome === 'Meeting Scheduled' ? meetingMode : lead.meetingMode || null,
        requirementRoles: reqRoles.trim() || lead.requirementRoles || null,
        requirementCount: reqCount ? Number(reqCount) : lead.requirementCount || null,
        requirementLocation: reqLocation.trim() || lead.requirementLocation || null,
        referredContactName: refName.trim() || lead.referredContactName || null,
        referredContactPhone: refPhone.trim() || lead.referredContactPhone || null,
        updatedAt: now,
      });

      setCallNotes('');
      setFollowUpNotes('');
      setNotice({ kind: 'ok', text: `Call attempt #${attemptNumber} saved. Stage updated to ${derived.stage}.` });
      if (advanceNext && onSavedNext) onSavedNext();
    } catch {
      setNotice({ kind: 'err', text: 'Could not save call result. Please check your connection and permissions.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReassign = async () => {
    if (!canReassign) return;
    const target = teamMembers.find((m) => m.uid === reassignUid);
    if (!target) return;
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.leadDoc(lead.id)), {
        assigneeId: target.uid,
        assigneeName: target.name,
        assigneeEmail: target.email,
        ownerId: target.uid,
        teamId: target.teamId || lead.teamId || null,
        departmentId: target.departmentId || lead.departmentId || null,
        updatedAt: now,
      });
      await addDoc(collection(db, paths.leadAssignments(lead.id)), {
        companyId,
        leadId: lead.id,
        fromAssigneeId: lead.assigneeId || null,
        fromAssigneeName: lead.assigneeName || 'Unassigned',
        toAssigneeId: target.uid,
        toAssigneeName: target.name,
        reassignedByUid: currentUser.uid,
        reassignedByName: currentUser.name,
        reason: reassignReason.trim() || 'Manual reassignment',
        ownerId: target.uid,
        teamId: target.teamId || null,
        departmentId: target.departmentId || null,
        createdAt: now,
      });
      setReassignReason('');
      setNotice({ kind: 'ok', text: `Lead reassigned to ${target.name}. Call history preserved.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not reassign lead.' });
    }
  };

  const handleConvertCustomer = async (target: 'ats_client' | 'crm_account') => {
    if (!canWork) return;
    try {
      const now = new Date().toISOString();
      let newId = '';
      if (target === 'ats_client') {
        const clientId = `cl_bd_${Date.now()}`;
        const code = `CL-${String(Date.now()).slice(-4)}`;
        await setDoc(doc(db, atsPaths(companyId).clientDoc(clientId)), {
          id: clientId,
          companyId,
          clientCode: code,
          name: lead.companyName,
          normalizedName: lead.companyName.toLowerCase().replace(/[^a-z0-9]/g, ''),
          clientType: 'direct',
          status: 'Active',
          contactPerson: lead.contactName,
          email: lead.email || undefined,
          phone: lead.mobileNumber,
          location: [lead.city, lead.state].filter(Boolean).join(', ') || undefined,
          notes: `Converted from BD lead. Hiring needs: ${lead.hiringNeeds || '-'}`,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
        });
        newId = clientId;
      } else {
        const cPaths = crmPaths(companyId);
        const accId = `acc_bd_${lead.id}`;
        const conId = `con_bd_${lead.id}`;
        const historySummary = `Converted from BD lead (${lead.attemptCount || 0} call attempt${lead.attemptCount === 1 ? '' : 's'}). Last outcome: ${lead.lastOutcome || lead.lastNotAnsweredReason || '—'}. Hiring needs: ${lead.hiringNeeds || '—'}. Notes: ${lead.lastCallNotes || lead.remarks || '—'}`;
        await setDoc(doc(db, cPaths.accountDoc(accId)), {
          id: accId,
          companyId,
          name: lead.companyName,
          normalizedName: normalizeCompanyName(lead.companyName),
          industry: lead.industry || undefined,
          companySize: lead.companySize || undefined,
          website: lead.website || undefined,
          phone: lead.mobileNumber,
          email: lead.email || undefined,
          city: lead.city || undefined,
          state: lead.state || undefined,
          tags: ['BD Conversion'],
          sourceModule: 'bd',
          sourceLeadId: lead.id,
          convertedHistoryNote: historySummary,
          ownerId: currentUser.uid,
          ownerName: currentUser.name,
          teamId: currentUser.teamId,
          departmentId: currentUser.departmentId,
          createdAt: now,
          updatedAt: now,
        });
        await setDoc(doc(db, cPaths.contactDoc(conId)), {
          id: conId,
          companyId,
          accountId: accId,
          accountName: lead.companyName,
          fullName: lead.contactName,
          designation: lead.designation || undefined,
          email: lead.email || undefined,
          normalizedEmail: lead.email?.trim().toLowerCase() || undefined,
          phone: lead.mobileNumber,
          normalizedPhone: normalizePhone10(lead.mobileNumber) || undefined,
          city: lead.city || undefined,
          state: lead.state || undefined,
          tags: ['BD Conversion'],
          sourceLeadId: lead.id,
          ownerId: currentUser.uid,
          ownerName: currentUser.name,
          teamId: currentUser.teamId,
          departmentId: currentUser.departmentId,
          createdAt: now,
          updatedAt: now,
        });
        await addDoc(collection(db, cPaths.activities), {
          companyId,
          entityType: 'account',
          entityId: accId,
          entityLabel: lead.companyName,
          kind: 'Note',
          subject: 'Converted from BD module (history preserved)',
          details: historySummary,
          status: 'Done',
          completedAt: now,
          ownerId: currentUser.uid,
          ownerName: currentUser.name,
          teamId: currentUser.teamId,
          departmentId: currentUser.departmentId,
          createdAt: now,
          updatedAt: now,
        });
        newId = accId;
      }
      await updateDoc(doc(db, paths.leadDoc(lead.id)), {
        stage: 'Converted',
        convertedTo: target,
        convertedRecordId: newId,
        convertedAt: now,
        updatedAt: now,
      });
      await addDoc(collection(db, paths.auditLogs), {
        companyId,
        action: 'BD_LEAD_CONVERTED',
        resourceId: lead.id,
        actorUid: currentUser.uid,
        actorName: currentUser.name,
        summary: `Converted ${lead.companyName} to ${target === 'ats_client' ? 'ATS Client' : 'CRM Customer'}.`,
        createdAt: now,
      }).catch(() => {});
      setNotice({ kind: 'ok', text: `Converted ${lead.companyName} to ${target === 'ats_client' ? 'ATS Clients' : 'CRM'}.` });
    } catch {
      setNotice({ kind: 'err', text: `Could not convert to ${target === 'ats_client' ? 'ATS Client (check ATS Clients permission)' : 'CRM'}.` });
    }
  };

  const handleAdminCorrectCall = async () => {
    if (!isAdmin || !correctingCall || correctionReason.trim().length < 5) return;
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.leadCallDoc(lead.id, correctingCall.id)), {
        callNotes: correctionNotes.trim(),
        adminCorrected: true,
        adminCorrectionReason: correctionReason.trim(),
        adminCorrectedByUid: currentUser.uid,
        adminCorrectedByName: currentUser.name,
        adminCorrectedAt: now,
      });
      await addDoc(collection(db, paths.auditLogs), {
        companyId,
        action: 'BD_CALL_ADMIN_CORRECTED',
        resourceId: correctingCall.id,
        actorUid: currentUser.uid,
        actorName: currentUser.name,
        reason: correctionReason.trim(),
        summary: `Admin corrected call attempt #${correctingCall.attemptNumber} for ${lead.companyName}.`,
        createdAt: now,
      }).catch(() => {});
      setCorrectingCall(null);
      setCorrectionReason('');
      setNotice({ kind: 'ok', text: 'Call entry corrected and logged in the BD audit trail.' });
    } catch {
      setNotice({ kind: 'err', text: 'Correction failed.' });
    }
  };

  const badNumSelected = callStatus === 'Not Answered' && isBadNumberReason(notAnsweredReason);
  const displayPhone = maskMobileNumber(lead.mobileNumber, canSeeFullMobile);
  const hasAts = Boolean(company.enabledModules?.includes('ats'));
  const hasCrm = Boolean(company.enabledModules?.includes('crm'));

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
      <div className="bg-white dark:bg-slate-900 w-full max-w-xl h-full flex flex-col shadow-2xl border-l border-slate-200 dark:border-slate-800">
        {/* Top bar */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{lead.companyName}</h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800">{lead.stage}</span>
              <span className="text-[11px] text-slate-500">Attempt #{lead.attemptCount || 0}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {lead.contactName}{lead.designation ? ` · ${lead.designation}` : ''}
              {lead.city || lead.state ? ` · ${[lead.city, lead.state].filter(Boolean).join(', ')}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mobile-first Call Action Buttons */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
          {lead.isDoNotCall ? (
            <div className="rounded-lg bg-red-100 dark:bg-red-950/60 border border-red-300 text-red-800 dark:text-red-200 px-3 py-2 text-xs flex items-center gap-2 font-medium">
              <Ban className="h-4 w-4 shrink-0" />
              Marked Do Not Call — dialer & outreach blocked.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <a
                href={`tel:${lead.mobileNumber.replace(/\s+/g, '')}`}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-xs font-semibold"
              >
                <Phone className="h-4 w-4" /> Call
              </a>
              <a
                href={buildWhatsAppUrl(lead.mobileNumber, lead.contactName, company.name)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-xl bg-green-600 hover:bg-green-700 text-white py-3 text-xs font-semibold"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
              <a
                href={lead.email ? `mailto:${lead.email}` : undefined}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-3 text-xs font-semibold ${
                  lead.email
                    ? 'bg-[#0F294A] text-white hover:opacity-95'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-400 pointer-events-none'
                }`}
              >
                <Mail className="h-4 w-4" /> Email
              </a>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-slate-500">
            <span className="font-mono">{displayPhone}{lead.numberMarkedBad ? ' (BAD NUMBER)' : ''}</span>
            {lead.alternateMobileNumber && (
              <a href={`tel:${lead.alternateMobileNumber.replace(/\s+/g, '')}`} className="text-sky-700 dark:text-sky-400 hover:underline font-mono">
                Alt: {maskMobileNumber(lead.alternateMobileNumber, canSeeFullMobile)}
              </a>
            )}
          </div>
        </div>

        {/* Sub-nav */}
        <div className="px-5 border-b border-slate-200 dark:border-slate-800 flex gap-4 text-xs">
          {[
            { id: 'log' as const, label: 'Log Call (20s)' },
            { id: 'history' as const, label: `Call History (${calls.length})` },
            { id: 'assignments' as const, label: `Reassign & Convert` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveView(t.id)}
              className={`py-2.5 border-b-2 font-medium ${activeView === t.id ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400' : 'border-transparent text-slate-500'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {notice && (
            <div className={`rounded-lg px-3 py-2 flex items-center justify-between ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
              <span>{notice.text}</span>
              <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
            </div>
          )}

          {activeView === 'log' && (
            <div className="space-y-3.5">
              {/* Call Status */}
              <div className="grid grid-cols-2 gap-2">
                {(['Answered', 'Not Answered'] as BdCallStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCallStatus(st)}
                    className={`py-3 rounded-xl font-semibold border text-xs ${
                      callStatus === st
                        ? st === 'Answered'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-amber-600 text-white border-amber-600'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              {callStatus === 'Answered' ? (
                <>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Outcome *</label>
                    <select value={outcome} onChange={(e) => setOutcome(e.target.value as BdAnsweredOutcome)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5">
                      {BD_ANSWERED_OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                  {outcome === 'Not Interested' && (
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Not Interested Reason *</label>
                      <select value={notInterestedReason} onChange={(e) => setNotInterestedReason(e.target.value as BdNotInterestedReason)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        {BD_NOT_INTERESTED_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                  )}
                  {outcome === 'Meeting Scheduled' && (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="datetime-local" value={meetingAt} onChange={(e) => setMeetingAt(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                      <select value={meetingMode} onChange={(e) => setMeetingMode(e.target.value as BdMeetingMode)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2">
                        <option>Video Call</option>
                        <option>Phone Call</option>
                        <option>In Person</option>
                      </select>
                    </div>
                  )}
                  {outcome === 'Requirement Received' && (
                    <div className="grid grid-cols-3 gap-2">
                      <input value={reqRoles} onChange={(e) => setReqRoles(e.target.value)} placeholder="Roles" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                      <input type="number" min={1} value={reqCount} onChange={(e) => setReqCount(e.target.value)} placeholder="# Positions" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                      <input value={reqLocation} onChange={(e) => setReqLocation(e.target.value)} placeholder="Location" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                    </div>
                  )}
                  {outcome === 'Wrong person or referred' && (
                    <div className="grid grid-cols-2 gap-2">
                      <input value={refName} onChange={(e) => setRefName(e.target.value)} placeholder="Referred Contact Name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                      <input value={refPhone} onChange={(e) => setRefPhone(e.target.value)} placeholder="Referred Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Not Answered Reason *</label>
                    <select value={notAnsweredReason} onChange={(e) => setNotAnsweredReason(e.target.value as BdNotAnsweredReason)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5">
                      {BD_NOT_ANSWERED_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  {badNumSelected && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-amber-800 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Number will be marked as bad.</p>
                        {lead.alternateMobileNumber && <p>Try alternate number: {maskMobileNumber(lead.alternateMobileNumber, canSeeFullMobile)}</p>}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Next Follow-up Date & Time {requiresFollowUpDate ? '*' : ''}
                  </label>
                  <input type="datetime-local" value={nextFollowUpAt} onChange={(e) => setNextFollowUpAt(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Interest Level</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(['Hot', 'Warm', 'Cold'] as BdInterestLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setInterestLevel(lvl)}
                        className={`py-2 rounded-lg border font-medium ${interestLevel === lvl ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'border-slate-300 dark:border-slate-700'}`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <textarea rows={2} value={callNotes} onChange={(e) => setCallNotes(e.target.value)} placeholder="Call Notes…" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <textarea rows={2} value={followUpNotes} onChange={(e) => setFollowUpNotes(e.target.value)} placeholder="Follow-up Notes (optional)…" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />

              <div className="grid grid-cols-2 gap-2">
                <input value={expectedRequirement} onChange={(e) => setExpectedRequirement(e.target.value)} placeholder="Expected Requirement" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                <input value={decisionMaker} onChange={(e) => setDecisionMaker(e.target.value)} placeholder="Decision Maker" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                <input value={bestTimeToCall} onChange={(e) => setBestTimeToCall(e.target.value)} placeholder="Best Time to Call" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                <input type="number" min={0} value={callDurationSec} onChange={(e) => setCallDurationSec(e.target.value)} placeholder="Call Duration (sec)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                <input value={updatedPhone} onChange={(e) => setUpdatedPhone(e.target.value)} placeholder="Update Mobile" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
                <input value={updatedEmail} onChange={(e) => setUpdatedEmail(e.target.value)} placeholder="Update Email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-2" />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Lead Stage</label>
                <select value={stageOverride} onChange={(e) => setStageOverride(e.target.value as BdLeadStage)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                  {BD_LEAD_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>

              {canWork && !lead.isDoNotCall && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveCall(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F294A] text-white py-3 font-semibold disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Save Call Result
                  </button>
                  {startCallingMode && onSavedNext && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveCall(true)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 text-white py-3 font-semibold disabled:opacity-50"
                    >
                      Save & Next Lead <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {activeView === 'history' && (
            <div className="space-y-2.5">
              {calls.length === 0 ? (
                <p className="text-center text-slate-400 py-8">No call attempts logged yet.</p>
              ) : (
                calls.map((c) => (
                  <div key={c.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        #{c.attemptNumber} · {c.callStatus} — {c.outcome || c.notAnsweredReason}
                      </span>
                      <span className="text-[11px] text-slate-500">{formatDateTimeIST(c.calledAt)}</span>
                    </div>
                    {c.notInterestedReason && <p className="text-slate-600 dark:text-slate-300">Reason: {c.notInterestedReason}</p>}
                    {c.callNotes && <p className="text-slate-600 dark:text-slate-300">{c.callNotes}</p>}
                    {c.nextFollowUpAt && <p className="text-sky-700 dark:text-sky-400 text-[11px]">Follow-up: {formatDateTimeIST(c.nextFollowUpAt)}</p>}
                    <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                      <span>By {c.calledByName}{c.adminCorrected ? ' (Admin corrected)' : ''}</span>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setCorrectingCall(c);
                            setCorrectionNotes(c.callNotes || '');
                            setCorrectionReason('');
                          }}
                          className="text-amber-700 hover:underline inline-flex items-center gap-1"
                        >
                          <ShieldAlert className="h-3 w-3" /> Correct (Audit Logged)
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeView === 'assignments' && (
            <div className="space-y-4">
              {/* Convert to Customer */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <h4 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Building2 className="h-4 w-4" /> Convert to Customer
                </h4>
                {lead.stage === 'Converted' ? (
                  <p className="text-emerald-700 dark:text-emerald-300">
                    Already converted to {lead.convertedTo === 'ats_client' ? 'ATS Clients' : 'CRM'}.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {hasAts && (
                      <button type="button" onClick={() => handleConvertCustomer('ats_client')} className="rounded-lg bg-[#0F294A] text-white px-3 py-2 font-medium">
                        Add to ATS Clients
                      </button>
                    )}
                    {hasCrm && (
                      <button type="button" onClick={() => handleConvertCustomer('crm_account')} className="rounded-lg bg-sky-700 text-white px-3 py-2 font-medium">
                        Create CRM Account
                      </button>
                    )}
                    {!hasAts && !hasCrm && (
                      <p className="text-slate-500">Enable ATS or CRM on this company plan to convert leads directly.</p>
                    )}
                  </div>
                )}
              </div>

              {/* Reassign */}
              {canReassign && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <h4 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4" /> Reassign Lead
                  </h4>
                  <select value={reassignUid} onChange={(e) => setReassignUid(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                    <option value="">Select team member…</option>
                    {teamMembers.map((m) => <option key={m.uid} value={m.uid}>{m.name} ({m.email})</option>)}
                  </select>
                  <input value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} placeholder="Reason for reassignment" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                  <button type="button" onClick={handleReassign} className="rounded-lg bg-slate-900 dark:bg-sky-600 text-white px-3 py-2 font-medium">
                    Reassign (Keep History)
                  </button>
                </div>
              )}

              {/* Assignment History */}
              <div className="space-y-2">
                <h4 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <History className="h-4 w-4" /> Assignment History ({assignHistory.length})
                </h4>
                {assignHistory.map((h) => (
                  <div key={h.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2.5 text-[11px]">
                    <strong>{h.fromAssigneeName || 'Unassigned'}</strong> → <strong>{h.toAssigneeName}</strong>
                    <span className="text-slate-500"> · {h.reason} · by {h.reassignedByName} ({formatDateTimeIST(h.createdAt)})</span>
                  </div>
                ))}
                {assignHistory.length === 0 && <p className="text-slate-400">No reassignments yet.</p>}
              </div>
            </div>
          )}
        </div>

        {/* Admin Call Correction Modal */}
        {correctingCall && (
          <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-md p-4 space-y-3 border border-slate-200 dark:border-slate-800 text-xs">
              <h3 className="text-sm font-bold">Admin Call Entry Correction</h3>
              <p className="text-slate-500">Reason is permanently logged in the BD audit trail.</p>
              <textarea rows={2} value={correctionNotes} onChange={(e) => setCorrectionNotes(e.target.value)} placeholder="Corrected call notes…" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} placeholder="Audit reason (min 5 characters)…" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCorrectingCall(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
                <button type="button" onClick={handleAdminCorrectCall} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold">Save Correction</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

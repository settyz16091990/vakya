import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { AlertTriangle, Award, Bell, Edit3, Lock, Plus, X } from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { createInAppNotification } from '../../lib/atsPhase2bActions';
import {
  computeExpectedFeeInr,
  computeGuaranteeEndDate,
  formatFeeSummary,
  getGuaranteeDaysRemaining,
  isTimestampInIstDateRange,
} from '../../lib/atsPhase2bEngine';
import { parseIndianSalaryToAnnualInr } from '../../lib/atsParser';
import { db } from '../../lib/firebase';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsClientRecord,
  type AtsFeeType,
  type AtsPlacementFeeRecord,
  type AtsPlacementRecord,
  type AtsPlacementSalaryRecord,
  type AtsPlacementStatus,
  type AtsSettingsRecord,
  type AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsPlacementsViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  placements: AtsPlacementRecord[];
  submissions: AtsSubmissionRecord[];
  clients: AtsClientRecord[];
  settings?: AtsSettingsRecord | null;
  initialPlacementSubmission?: AtsSubmissionRecord | null;
  onClearInitialPlacement?: () => void;
}

const PLACEMENT_STATUSES: AtsPlacementStatus[] = [
  'Offered',
  'Accepted',
  'Joined',
  'Backed out',
  'Replaced',
];

export const AtsPlacementsView: React.FC<AtsPlacementsViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  placements,
  submissions,
  clients,
  settings,
  initialPlacementSubmission,
  onClearInitialPlacement,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canManage = !readOnly && hasPermission(claims, 'ats.placements.manage');
  const canViewFees = hasPermission(claims, 'ats.placements.view_fees');
  const canViewSalary = hasPermission(claims, 'ats.salary.view');
  const guaranteeAlertDays = settings?.guaranteeReminderDays ?? 14;

  // Split sensitive caches (fetched ONLY when user holds permission!)
  const [salaryByPlacement, setSalaryByPlacement] = useState<
    Record<string, AtsPlacementSalaryRecord>
  >({});
  const [feesByPlacement, setFeesByPlacement] = useState<
    Record<string, AtsPlacementFeeRecord>
  >({});

  // Filters
  const [clientFilter, setClientFilter] = useState('');
  const [recruiterFilter, setRecruiterFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | AtsPlacementStatus>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlacement, setEditingPlacement] = useState<AtsPlacementRecord | null>(null);
  const [selSubId, setSelSubId] = useState('');
  const [offeredCtcText, setOfferedCtcText] = useState('');
  const [offerDate, setOfferDate] = useState('');
  const [joiningDate, setJoiningDate] = useState('');
  const [actualJoiningDate, setActualJoiningDate] = useState('');
  const [feeType, setFeeType] = useState<AtsFeeType>('percentage');
  const [feeValue, setFeeValue] = useState('8.33');
  const [guaranteeDays, setGuaranteeDays] = useState('90');
  const [status, setStatus] = useState<AtsPlacementStatus>('Offered');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Load split salary & fees strictly gated by permissions
  useEffect(() => {
    if (placements.length === 0) return;
    let active = true;
    void (async () => {
      if (canViewSalary) {
        const nextSal: Record<string, AtsPlacementSalaryRecord> = {};
        await Promise.all(
          placements.map(async (p) => {
            if (!p.hasSalaryOnFile) return;
            const snap = await getDoc(doc(db, paths.placementSalaryDoc(p.id))).catch(() => null);
            if (snap?.exists()) nextSal[p.id] = snap.data() as AtsPlacementSalaryRecord;
          })
        );
        if (active) setSalaryByPlacement(nextSal);
      }
      if (canViewFees) {
        const nextFees: Record<string, AtsPlacementFeeRecord> = {};
        await Promise.all(
          placements.map(async (p) => {
            if (!p.hasFeeOnFile) return;
            const snap = await getDoc(doc(db, paths.placementFeesDoc(p.id))).catch(() => null);
            if (snap?.exists()) nextFees[p.id] = snap.data() as AtsPlacementFeeRecord;
          })
        );
        if (active) setFeesByPlacement(nextFees);
      }
    })();
    return () => {
      active = false;
    };
  }, [placements, canViewSalary, canViewFees, paths]);

  useEffect(() => {
    if (!initialPlacementSubmission) return;
    const existing = placements.find((p) => p.submissionId === initialPlacementSubmission.id) || null;
    openModal(existing, initialPlacementSubmission);
    onClearInitialPlacement?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPlacementSubmission]);

  const openModal = (
    existing: AtsPlacementRecord | null,
    sub?: AtsSubmissionRecord | null
  ) => {
    setEditingPlacement(existing);
    setSelSubId(existing?.submissionId || sub?.id || submissions[0]?.id || '');
    const sal = existing ? salaryByPlacement[existing.id] : null;
    const fee = existing ? feesByPlacement[existing.id] : null;
    setOfferedCtcText(sal?.offeredCtcText || '');
    setOfferDate(existing?.offerDate || new Date().toISOString().slice(0, 10));
    setJoiningDate(existing?.joiningDate || '');
    setActualJoiningDate(existing?.actualJoiningDate || '');
    setFeeType(fee?.feeType || 'percentage');
    setFeeValue(fee ? String(fee.feeValue) : '8.33');
    setGuaranteeDays(String(existing?.guaranteeDays ?? 90));
    const inferredStatus: AtsPlacementStatus =
      existing?.status ||
      (sub?.stage === 'Joined'
        ? 'Joined'
        : sub?.stage === 'Offer Accepted'
          ? 'Accepted'
          : 'Offered');
    setStatus(inferredStatus);
    setNotes(existing?.notes || '');
    setModalOpen(true);
  };

  const previewAnnualCtc = useMemo(
    () => parseIndianSalaryToAnnualInr(offeredCtcText),
    [offeredCtcText]
  );
  const previewExpectedFee = useMemo(
    () => computeExpectedFeeInr(previewAnnualCtc, feeType, Number(feeValue) || 0),
    [previewAnnualCtc, feeType, feeValue]
  );
  const previewGuaranteeEnd = useMemo(
    () => computeGuaranteeEndDate(actualJoiningDate || joiningDate, Number(guaranteeDays) || 0),
    [actualJoiningDate, joiningDate, guaranteeDays]
  );

  const handleSavePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const sub = submissions.find((s) => s.id === selSubId);
    if (!sub && !editingPlacement) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const targetRef = editingPlacement
        ? doc(db, paths.placementDoc(editingPlacement.id))
        : doc(collection(db, paths.placements));

      const gDays = Math.max(0, Math.min(730, Math.round(Number(guaranteeDays) || 0)));
      const gEnd = computeGuaranteeEndDate(actualJoiningDate || joiningDate, gDays);
      const hasSal = Boolean(offeredCtcText.trim());
      const hasFee = canViewFees && Number(feeValue) > 0;

      const ownerId = editingPlacement?.ownerId || sub!.ownerId;
      const teamId = editingPlacement?.teamId || sub!.teamId || '';
      const departmentId = editingPlacement?.departmentId || sub!.departmentId || '';

      const payload: Omit<AtsPlacementRecord, 'id'> = {
        companyId,
        submissionId: editingPlacement?.submissionId || sub!.id,
        requirementId: editingPlacement?.requirementId || sub!.requirementId,
        requirementJobId: editingPlacement?.requirementJobId || sub!.requirementJobId,
        requirementTitle: editingPlacement?.requirementTitle || sub!.requirementTitle,
        clientId: editingPlacement?.clientId || sub!.clientId,
        clientCode: editingPlacement?.clientCode || sub!.clientCode,
        clientName: editingPlacement?.clientName || sub!.clientName,
        endClientId: editingPlacement?.endClientId ?? sub!.endClientId ?? null,
        endClientCode: editingPlacement?.endClientCode || sub!.endClientCode || '',
        endClientName: editingPlacement?.endClientName || sub!.endClientName || '',
        candidateId: editingPlacement?.candidateId || sub!.candidateId,
        candidateName: editingPlacement?.candidateName || sub!.candidateName,
        offerDate: offerDate || '',
        joiningDate: joiningDate || '',
        actualJoiningDate: actualJoiningDate || '',
        guaranteeDays: gDays,
        guaranteeEndDate: gEnd,
        status,
        notes: notes.trim(),
        hasSalaryOnFile: hasSal || Boolean(editingPlacement?.hasSalaryOnFile),
        hasFeeOnFile: hasFee || Boolean(editingPlacement?.hasFeeOnFile),
        ownerId,
        createdBy: editingPlacement?.createdBy || currentUser.uid,
        createdByName: editingPlacement?.createdByName || currentUser.name,
        teamId,
        departmentId,
        createdAt: editingPlacement?.createdAt || now,
        updatedAt: now,
      };

      if (editingPlacement) {
        await updateDoc(targetRef, payload);
      } else {
        await setDoc(targetRef, payload);
      }

      if (hasSal) {
        const salRec: Omit<AtsPlacementSalaryRecord, 'id'> = {
          companyId,
          placementId: targetRef.id,
          ownerId,
          teamId,
          departmentId,
          offeredCtcText: offeredCtcText.trim(),
          offeredCtcAnnualInr: previewAnnualCtc,
          updatedAt: now,
        };
        await setDoc(doc(db, paths.placementSalaryDoc(targetRef.id)), salRec);
        if (canViewSalary) {
          setSalaryByPlacement((prev) => ({
            ...prev,
            [targetRef.id]: { ...salRec, id: 'current' },
          }));
        }
      }

      if (hasFee) {
        const feeRec: Omit<AtsPlacementFeeRecord, 'id'> = {
          companyId,
          placementId: targetRef.id,
          ownerId,
          teamId,
          departmentId,
          feeType,
          feeValue: Number(feeValue) || 0,
          expectedFeeAmountInr: previewExpectedFee,
          updatedAt: now,
        };
        await setDoc(doc(db, paths.placementFeesDoc(targetRef.id)), feeRec);
        setFeesByPlacement((prev) => ({
          ...prev,
          [targetRef.id]: { ...feeRec, id: 'current' },
        }));
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: editingPlacement ? 'ats.placement.updated' : 'ats.placement.created',
        resourceType: 'ats_placement',
        resourceId: targetRef.id,
        summary: `${editingPlacement ? 'Updated' : 'Created'} placement for ${payload.candidateName} (${payload.requirementJobId}) — Status: ${payload.status}`,
      });

      setFeedback(`Placement saved for ${payload.candidateName}.`);
      setModalOpen(false);
    } catch {
      setFeedback('Could not save placement right now.');
    } finally {
      setSaving(false);
    }
  };

  const recruitersInScope = useMemo(() => {
    const map = new Map<string, string>();
    placements.forEach((p) => {
      if (p.ownerId) map.set(p.ownerId, p.createdByName || 'Recruiter');
    });
    return Array.from(map.entries());
  }, [placements]);

  const filtered = useMemo(() => {
    return placements
      .filter((p) => {
        if (clientFilter && p.clientId !== clientFilter) return false;
        if (recruiterFilter && p.ownerId !== recruiterFilter) return false;
        if (statusFilter && p.status !== statusFilter) return false;
        if (dateFrom || dateTo) {
          const refDate = p.actualJoiningDate || p.joiningDate || p.offerDate || p.createdAt;
          if (!isTimestampInIstDateRange(refDate, dateFrom, dateTo)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [placements, clientFilter, recruiterFilter, statusFilter, dateFrom, dateTo]);

  // Guarantee-expiry alerts (Joined/Accepted expiring within guaranteeAlertDays)
  const expiringGuarantees = useMemo(() => {
    return placements
      .filter((p) => p.status === 'Joined' || p.status === 'Accepted')
      .map((p) => ({
        placement: p,
        daysLeft: getGuaranteeDaysRemaining(p.guaranteeEndDate),
      }))
      .filter(
        (item) =>
          item.daysLeft !== null &&
          item.daysLeft >= 0 &&
          item.daysLeft <= guaranteeAlertDays
      );
  }, [placements, guaranteeAlertDays]);

  const totals = useMemo(() => {
    const joined = filtered.filter((p) => p.status === 'Joined').length;
    const activeGuarantees = filtered.filter((p) => {
      if (p.status !== 'Joined') return false;
      const d = getGuaranteeDaysRemaining(p.guaranteeEndDate);
      return d !== null && d >= 0;
    }).length;
    const totalFees = canViewFees
      ? filtered.reduce((acc, p) => {
          if (p.status === 'Backed out') return acc;
          return acc + (feesByPlacement[p.id]?.expectedFeeAmountInr || 0);
        }, 0)
      : 0;
    return { total: filtered.length, joined, activeGuarantees, totalFees };
  }, [filtered, canViewFees, feesByPlacement]);

  const handleSendGuaranteeReminder = async (p: AtsPlacementRecord, daysLeft: number) => {
    await createInAppNotification({
      companyId,
      recipientUid: p.ownerId,
      title: `Guarantee expiring in ${daysLeft} day(s): ${p.candidateName}`,
      message: `Placement guarantee for ${p.candidateName} (${p.clientCode} - ${p.clientName}, ${p.requirementJobId}) ends on ${formatDateIndia(p.guaranteeEndDate || '')}.`,
      category: 'ats_placement',
    });
    setFeedback(`Guarantee reminder sent for ${p.candidateName}.`);
  };

  return (
    <div className="space-y-4">
      {/* Guarantee-Expiry Reminder Banner */}
      {expiringGuarantees.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 p-3.5 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Guarantee Period Expiring Soon ({expiringGuarantees.length} placement
              {expiringGuarantees.length === 1 ? '' : 's'} within {guaranteeAlertDays} days)
            </span>
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-900/60">
            {expiringGuarantees.map(({ placement: p, daysLeft }) => (
              <div key={p.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{p.candidateName}</strong> · {p.clientCode} - {p.clientName} · Ends{' '}
                  <span className="tabular-nums font-medium">{formatDateIndia(p.guaranteeEndDate || '')}</span> ({daysLeft}d left)
                </span>
                <button
                  type="button"
                  onClick={() => void handleSendGuaranteeReminder(p, daysLeft!)}
                  className="inline-flex items-center gap-1 font-medium text-amber-900 dark:text-amber-200 hover:underline"
                >
                  <Bell className="h-3 w-3" />
                  Send Reminder
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Totals Strip (Fee total shown ONLY when ats.placements.view_fees is permitted!) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Total Placements</p>
          <p className="mt-1 text-xl font-display font-bold tabular-nums">{totals.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Joined</p>
          <p className="mt-1 text-xl font-display font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {totals.joined}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Active Guarantees</p>
          <p className="mt-1 text-xl font-display font-bold tabular-nums">{totals.activeGuarantees}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Expected Fees</p>
          {canViewFees ? (
            <p className="mt-1 text-xl font-display font-bold tabular-nums text-[#0F294A] dark:text-sky-300">
              {formatINR(totals.totalFees)}
            </p>
          ) : (
            <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-400">
              <Lock className="h-3.5 w-3.5" />
              Restricted
            </p>
          )}
        </div>
      </div>

      {/* Filters & Create CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.clientCode} - {c.name}
              </option>
            ))}
          </select>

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
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as '' | AtsPlacementStatus)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">All Statuses</option>
            {PLACEMENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 tabular-nums"
          />
        </div>

        {canManage && (
          <button
            type="button"
            disabled={submissions.length === 0}
            onClick={() => openModal(null, null)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Placement
          </button>
        )}
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Placements Table */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <Award className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No placements recorded yet
          </p>
          <p className="text-xs text-slate-500">
            Placements are created automatically when moving a submission to Offer Released, Offer Accepted, or Joined, or manually using the button above.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="px-3 py-2.5 font-semibold">Candidate &amp; Requirement</th>
                  <th className="px-3 py-2.5 font-semibold">Client</th>
                  <th className="px-3 py-2.5 font-semibold">Offer / Joining</th>
                  <th className="px-3 py-2.5 font-semibold">Guarantee Period</th>
                  {canViewSalary && <th className="px-3 py-2.5 font-semibold">Offered CTC</th>}
                  {canViewFees && <th className="px-3 py-2.5 font-semibold">Fee</th>}
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  {canManage && <th className="px-3 py-2.5 font-semibold text-right">Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((p) => {
                  const sal = salaryByPlacement[p.id];
                  const fee = feesByPlacement[p.id];
                  const daysLeft = getGuaranteeDaysRemaining(p.guaranteeEndDate);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {p.candidateName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                          {p.requirementJobId} · {p.requirementTitle} · {p.createdByName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div>
                          <span className="font-mono text-[10px] text-slate-500">{p.clientCode}</span>{' '}
                          {p.clientName}
                        </div>
                        {p.endClientName && (
                          <div className="text-[11px] text-slate-500">→ {p.endClientName}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <div>Offer: {p.offerDate ? formatDateIndia(p.offerDate) : '—'}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.actualJoiningDate
                            ? `Joined: ${formatDateIndia(p.actualJoiningDate)}`
                            : p.joiningDate
                              ? `Joining: ${formatDateIndia(p.joiningDate)}`
                              : 'Joining: —'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <div>{p.guaranteeDays} days</div>
                        {p.guaranteeEndDate && (
                          <div
                            className={`text-[11px] ${
                              daysLeft !== null && daysLeft >= 0 && daysLeft <= guaranteeAlertDays
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-slate-500'
                            }`}
                          >
                            Ends {formatDateIndia(p.guaranteeEndDate)}
                            {daysLeft !== null && daysLeft >= 0 ? ` (${daysLeft}d)` : ''}
                          </div>
                        )}
                      </td>
                      {canViewSalary && (
                        <td className="px-3 py-2.5 tabular-nums font-medium">
                          {sal?.offeredCtcText ||
                            (sal?.offeredCtcAnnualInr ? formatINR(sal.offeredCtcAnnualInr) : '—')}
                        </td>
                      )}
                      {canViewFees && (
                        <td className="px-3 py-2.5 tabular-nums font-semibold text-[#0F294A] dark:text-sky-300">
                          {fee
                            ? formatFeeSummary(fee.feeType, fee.feeValue, fee.expectedFeeAmountInr)
                            : '—'}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-semibold">{p.status}</td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openModal(p, null)}
                            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                            title="Edit placement"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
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
      )}

      {/* Create / Edit Placement Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPlacement ? `Edit Placement — ${editingPlacement.candidateName}` : 'Record Placement'}
        maxWidth="lg"
      >
        <form onSubmit={handleSavePlacement} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold mb-1">Submission *</label>
            <select
              required
              disabled={Boolean(editingPlacement)}
              value={selSubId}
              onChange={(e) => setSelSubId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-60"
            >
              <option value="">Select submission...</option>
              {submissions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.candidateName} — {s.requirementJobId} ({s.requirementTitle} · {s.clientCode})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AtsPlacementStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                {PLACEMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Offer Date</label>
              <input
                type="date"
                value={offerDate}
                onChange={(e) => setOfferDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Expected Joining Date</label>
              <input
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1">Actual Joining Date</label>
              <input
                type="date"
                value={actualJoiningDate}
                onChange={(e) => setActualJoiningDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Guarantee Period (Days)</label>
              <input
                type="number"
                min={0}
                max={730}
                value={guaranteeDays}
                onChange={(e) => setGuaranteeDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Guarantee End Date (Auto)</label>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
                {previewGuaranteeEnd ? formatDateIndia(previewGuaranteeEnd) : 'Set joining date'}
              </div>
            </div>
          </div>

          {/* Offered CTC (split-collection guarded by ats.salary.view) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Offered CTC (INR / LPA)</label>
              <input
                type="text"
                value={offeredCtcText}
                onChange={(e) => setOfferedCtcText(e.target.value)}
                placeholder="e.g., 18 LPA or 1800000"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            {previewAnnualCtc && (
              <div>
                <label className="block font-medium mb-1">Annualized Offered CTC</label>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 tabular-nums font-semibold">
                  {formatINR(previewAnnualCtc)}
                </div>
              </div>
            )}
          </div>

          {/* Client Fee (strictly shown & writable ONLY for users with ats.placements.view_fees) */}
          {canViewFees && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2.5">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Client Placement Fee (Permission-Protected)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Fee Type</label>
                  <select
                    value={feeType}
                    onChange={(e) => setFeeType(e.target.value as AtsFeeType)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <option value="percentage">% of Annual CTC</option>
                    <option value="fixed">Fixed INR Amount</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    {feeType === 'percentage' ? 'Percentage (%)' : 'Fixed Fee (INR)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={feeValue}
                    onChange={(e) => setFeeValue(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Expected Fee</label>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 tabular-nums font-bold text-[#0F294A] dark:text-sky-300">
                    {formatINR(previewExpectedFee)}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block font-medium mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Offer conditions, relocation, replacement notes..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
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
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Placement'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

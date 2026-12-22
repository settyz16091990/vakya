import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db, storage } from '../../lib/firebase';
import {
  calculateLeaveDaysExcludingHolidays,
  canApproveHrmsRequest,
  canEmployeeApplyLeave,
  computeAccrualForPeriod,
  computeYearEndCarryForward,
  detectTeamLeaveConflicts,
  getWhoIsOutOnDate,
  isoToIstDateYmd,
} from '../../lib/hrmsPhase3bEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsHolidayRecord,
  type HrmsLeaveBalanceRecord,
  type HrmsLeaveLedgerRecord,
  type HrmsLeavePolicyRecord,
  type HrmsLeaveRequestRecord,
  type HrmsSettingsRecord,
  type HrmsShiftRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsLeaveViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  settings: HrmsSettingsRecord | null;
  employees: HrmsEmployeeRecord[];
  shifts: HrmsShiftRecord[];
  holidays: HrmsHolidayRecord[];
  leavePolicies: HrmsLeavePolicyRecord[];
  leaveBalances: HrmsLeaveBalanceRecord[];
  leaveLedger: HrmsLeaveLedgerRecord[];
  leaveRequests: HrmsLeaveRequestRecord[];
}

export const HrmsLeaveView: React.FC<HrmsLeaveViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  settings,
  employees,
  shifts,
  holidays,
  leavePolicies,
  leaveBalances,
  leaveLedger,
  leaveRequests,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManagePolicies = isAdmin || hasPermission(claims, 'hrms.leave.manage_policies');
  const canApprovePerm = isAdmin || hasPermission(claims, 'hrms.leave.approve');
  const todayYmd = useMemo(() => isoToIstDateYmd(new Date().toISOString()), []);
  const currentYear = Number(todayYmd.slice(0, 4));

  const myEmployee = useMemo(
    () =>
      employees.find((e) => e.linkedUid === currentUser.uid) ||
      employees.find((e) => e.workEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
      null,
    [employees, currentUser.uid, currentUser.email]
  );

  const defaultWeeklyOffs = useMemo(() => shifts.find((s) => s.isDefault)?.weeklyOffDays || [0, 6], [shifts]);

  const [section, setSection] = useState<'requests' | 'balances' | 'policies' | 'holidays'>('requests');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  // Apply Leave form
  const [showApply, setShowApply] = useState(false);
  const [policyId, setPolicyId] = useState('');
  const [startDate, setStartDate] = useState(todayYmd);
  const [endDate, setEndDate] = useState(todayYmd);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySession, setHalfDaySession] = useState<'first_half' | 'second_half'>('first_half');
  const [reason, setReason] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

  // Holiday form
  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');

  // Custom leave policy form
  const [showNewPolicy, setShowNewPolicy] = useState(false);
  const [npCode, setNpCode] = useState('');
  const [npName, setNpName] = useState('');
  const [npEntitlement, setNpEntitlement] = useState(6);
  const [npAccrual, setNpAccrual] = useState<'monthly' | 'yearly'>('monthly');
  const [npCfAllowed, setNpCfAllowed] = useState(false);
  const [npCfCap, setNpCfCap] = useState(0);

  const selectedPolicy = useMemo(
    () => leavePolicies.find((p) => p.id === policyId) || leavePolicies[0] || null,
    [leavePolicies, policyId]
  );

  const liveCalc = useMemo(() => {
    return calculateLeaveDaysExcludingHolidays({
      startDate,
      endDate,
      isHalfDay,
      holidays,
      weeklyOffDays: defaultWeeklyOffs,
    });
  }, [startDate, endDate, isHalfDay, holidays, defaultWeeklyOffs]);

  const conflicts = useMemo(() => {
    if (!myEmployee || !startDate || !endDate) return [];
    return detectTeamLeaveConflicts(leaveRequests, myEmployee.departmentId, startDate, endDate, myEmployee.id);
  }, [leaveRequests, myEmployee, startDate, endDate]);

  const outToday = useMemo(() => getWhoIsOutOnDate(leaveRequests, todayYmd), [leaveRequests, todayYmd]);

  const getEmployeeBalance = (empId: string, polId: string): number => {
    const rec = leaveBalances.find((b) => b.employeeId === empId && b.policyId === polId && b.year === currentYear);
    return rec ? rec.available : 0;
  };

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmployee || !selectedPolicy) {
      setError('Your login account must be linked to an employee profile first.');
      return;
    }
    const available = getEmployeeBalance(myEmployee.id, selectedPolicy.id);
    const check = canEmployeeApplyLeave({
      employee: myEmployee,
      policy: selectedPolicy,
      chargeableDays: liveCalc.chargeableDays,
      startDate,
      todayYmd,
      availableBalance: available,
      isHalfDay,
      hasAttachment: Boolean(attachmentFile),
    });
    if (!check.allowed) {
      setError(check.errors.join(' '));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const docRef = doc(collection(db, paths.leaveRequests));
      let attachmentStoragePath = '';
      if (attachmentFile) {
        attachmentStoragePath = paths.storageLeaveAttachment(docRef.id, attachmentFile.name);
        await uploadBytes(ref(storage, attachmentStoragePath), attachmentFile, {
          contentType: attachmentFile.type || 'application/octet-stream',
        });
        await getDownloadURL(ref(storage, attachmentStoragePath)).catch(() => '');
      }
      await setDoc(docRef, {
        id: docRef.id,
        companyId,
        employeeId: myEmployee.id,
        employeeCode: myEmployee.employeeCode,
        employeeName: myEmployee.fullName,
        departmentId: myEmployee.departmentId,
        departmentName: myEmployee.departmentName,
        requesterUid: currentUser.uid,
        reportingManagerUid: myEmployee.reportingManagerUid || '',
        ownerId: currentUser.uid,
        policyId: selectedPolicy.id,
        policyCode: selectedPolicy.code,
        policyName: selectedPolicy.name,
        isLossOfPay: selectedPolicy.isLossOfPay,
        startDate,
        endDate,
        isHalfDay,
        ...(isHalfDay ? { halfDaySession } : {}),
        chargeableDays: liveCalc.chargeableDays,
        excludedDates: liveCalc.excludedDates,
        reason: reason.trim(),
        ...(attachmentFile ? { attachmentName: attachmentFile.name, attachmentStoragePath } : {}),
        teamConflictCount: conflicts.length,
        status: 'pending_manager',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await addDoc(collection(db, `companies/${companyId}/approvals`), {
        companyId,
        requestType: 'leave',
        title: `Leave: ${myEmployee.fullName} · ${selectedPolicy.code} (${liveCalc.chargeableDays}d)`,
        details: `${formatDateIndia(startDate)} to ${formatDateIndia(endDate)} · ${reason.trim().slice(0, 200)}`,
        requesterUid: currentUser.uid,
        requesterName: myEmployee.fullName,
        approverUid: myEmployee.reportingManagerUid || '',
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setShowApply(false);
      setReason('');
      setAttachmentFile(null);
      setNotice('Leave request submitted for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply for leave.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideLeave = async (
    req: HrmsLeaveRequestRecord,
    decision: 'approved' | 'rejected' | 'cancelled'
  ) => {
    const isCancel = decision === 'cancelled';
    if (!isCancel) {
      const check = canApproveHrmsRequest({
        requesterUid: req.requesterUid,
        approverUid: currentUser.uid,
        isAdminOrHrApprover: canManagePolicies,
        isReportingManager: Boolean(req.reportingManagerUid && req.reportingManagerUid === currentUser.uid) || canApprovePerm,
      });
      if (!check.allowed) {
        setError(check.reason || 'You cannot act on this request.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const comment = (decisionNotes[req.id] || '').trim();
      const needsHr =
        decision === 'approved' && req.status === 'pending_manager' && Boolean(settings?.leaveHrSecondStep) && !canManagePolicies;
      const nextStatus = isCancel ? 'cancelled' : needsHr ? 'pending_hr' : decision;
      await updateDoc(doc(db, paths.leaveRequestDoc(req.id)), {
        status: nextStatus,
        ...(req.status === 'pending_manager' && !isCancel ? { managerUid: currentUser.uid, managerComment: comment } : {}),
        ...(req.status === 'pending_hr' && !isCancel ? { hrUid: currentUser.uid, hrComment: comment } : {}),
        updatedAt: nowIso,
      });

      if (nextStatus === 'approved') {
        const year = Number(req.startDate.slice(0, 4));
        const balId = `${req.employeeId}_${req.policyId}_${year}`;
        const existing = leaveBalances.find((b) => b.id === balId);
        const newUsed = Math.round(((existing?.used || 0) + req.chargeableDays) * 100) / 100;
        const newAvail = req.isLossOfPay
          ? 0
          : Math.round(((existing?.carryForward || 0) + (existing?.accrued || 0) + (existing?.adjusted || 0) - newUsed) * 100) / 100;
        await setDoc(doc(db, paths.leaveBalanceDoc(balId)), {
          id: balId,
          companyId,
          employeeId: req.employeeId,
          employeeName: req.employeeName,
          policyId: req.policyId,
          policyCode: req.policyCode,
          policyName: req.policyName,
          year,
          opening: existing?.opening || 0,
          carryForward: existing?.carryForward || 0,
          accrued: existing?.accrued || 0,
          used: newUsed,
          adjusted: existing?.adjusted || 0,
          available: newAvail,
          linkedUid: req.requesterUid,
          reportingManagerUid: req.reportingManagerUid || '',
          departmentId: req.departmentId,
          ownerId: req.ownerId,
          updatedAt: nowIso,
        });
        await addDoc(collection(db, paths.leaveLedger), {
          companyId,
          employeeId: req.employeeId,
          policyId: req.policyId,
          policyCode: req.policyCode,
          year,
          entryType: 'debit',
          days: -req.chargeableDays,
          balanceAfter: newAvail,
          reason: `Approved leave ${formatDateIndia(req.startDate)} to ${formatDateIndia(req.endDate)}${req.isLossOfPay ? ' (LOP)' : ''}`,
          referenceId: req.id,
          actorUid: currentUser.uid,
          actorName: currentUser.name,
          linkedUid: req.requesterUid,
          reportingManagerUid: req.reportingManagerUid || '',
          departmentId: req.departmentId,
          ownerId: req.ownerId,
          createdAt: nowIso,
        });
        if (req.isLossOfPay) {
          const dates = calculateLeaveDaysExcludingHolidays({
            startDate: req.startDate,
            endDate: req.endDate,
            isHalfDay: req.isHalfDay,
            holidays,
            weeklyOffDays: defaultWeeklyOffs,
          }).workingDates;
          for (const d of dates) {
            const attId = `${req.employeeId}_${d}`;
            await setDoc(
              doc(db, paths.attendanceDoc(attId)),
              {
                id: attId,
                companyId,
                employeeId: req.employeeId,
                employeeCode: req.employeeCode,
                employeeName: req.employeeName,
                departmentId: req.departmentId,
                linkedUid: req.requesterUid,
                reportingManagerUid: req.reportingManagerUid || '',
                ownerId: req.ownerId,
                dateYmd: d,
                source: 'manual',
                status: 'On leave',
                lateArrival: false,
                earlyExit: false,
                missingCheckOut: false,
                workedMinutes: 0,
                overtimeMinutes: 0,
                isLop: true,
                notes: `Approved LOP (${req.policyCode})`,
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }
        }
      }
      setNotice(`Leave request marked as ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update leave request.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunMonthlyAccrual = async () => {
    setBusy(true);
    setError('');
    const nowIso = new Date().toISOString();
    let count = 0;
    try {
      for (const emp of employees.filter((e) => e.status !== 'Exited')) {
        for (const pol of leavePolicies.filter((p) => p.isActive && !p.isLossOfPay && p.yearlyEntitlement > 0)) {
          const delta = computeAccrualForPeriod(pol, 1);
          if (delta <= 0) continue;
          const balId = `${emp.id}_${pol.id}_${currentYear}`;
          const existing = leaveBalances.find((b) => b.id === balId);
          const accrued = Math.round(((existing?.accrued || 0) + delta) * 100) / 100;
          const available = Math.round(((existing?.carryForward || 0) + accrued + (existing?.adjusted || 0) - (existing?.used || 0)) * 100) / 100;
          await setDoc(doc(db, paths.leaveBalanceDoc(balId)), {
            id: balId,
            companyId,
            employeeId: emp.id,
            employeeName: emp.fullName,
            policyId: pol.id,
            policyCode: pol.code,
            policyName: pol.name,
            year: currentYear,
            opening: existing?.opening || 0,
            carryForward: existing?.carryForward || 0,
            accrued,
            used: existing?.used || 0,
            adjusted: existing?.adjusted || 0,
            available,
            linkedUid: emp.linkedUid || '',
            reportingManagerUid: emp.reportingManagerUid || '',
            departmentId: emp.departmentId,
            ownerId: emp.ownerId,
            updatedAt: nowIso,
          });
          await addDoc(collection(db, paths.leaveLedger), {
            companyId,
            employeeId: emp.id,
            policyId: pol.id,
            policyCode: pol.code,
            year: currentYear,
            entryType: 'credit',
            days: delta,
            balanceAfter: available,
            reason: `Manual accrual run (${pol.accrualMode})`,
            actorUid: currentUser.uid,
            actorName: currentUser.name,
            linkedUid: emp.linkedUid || '',
            reportingManagerUid: emp.reportingManagerUid || '',
            departmentId: emp.departmentId,
            ownerId: emp.ownerId,
            createdAt: nowIso,
          });
          count += 1;
        }
      }
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.leave.accrual_run',
        resourceType: 'hrms_leave_balance',
        resourceId: String(currentYear),
        summary: `Credited ${count} leave balance entries for ${currentYear}.`,
      });
      setNotice(`Accrual completed: ${count} balance ledger entries credited.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Accrual run failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleYearEndCarryForward = async () => {
    const nextYear = currentYear + 1;
    setBusy(true);
    setError('');
    const nowIso = new Date().toISOString();
    let count = 0;
    try {
      for (const bal of leaveBalances.filter((b) => b.year === currentYear)) {
        const pol = leavePolicies.find((p) => p.id === bal.policyId);
        if (!pol) continue;
        const cf = computeYearEndCarryForward(pol, bal.available);
        if (cf <= 0) continue;
        const nextBalId = `${bal.employeeId}_${bal.policyId}_${nextYear}`;
        await setDoc(doc(db, paths.leaveBalanceDoc(nextBalId)), {
          ...bal,
          id: nextBalId,
          year: nextYear,
          opening: cf,
          carryForward: cf,
          accrued: 0,
          used: 0,
          adjusted: 0,
          available: cf,
          updatedAt: nowIso,
        });
        await addDoc(collection(db, paths.leaveLedger), {
          companyId,
          employeeId: bal.employeeId,
          policyId: bal.policyId,
          policyCode: bal.policyCode,
          year: nextYear,
          entryType: 'carry_forward',
          days: cf,
          balanceAfter: cf,
          reason: `Year-end carry forward from ${currentYear} (cap ${pol.carryForwardCap})`,
          actorUid: currentUser.uid,
          actorName: currentUser.name,
          linkedUid: bal.linkedUid || '',
          reportingManagerUid: bal.reportingManagerUid || '',
          departmentId: bal.departmentId,
          ownerId: bal.ownerId,
          createdAt: nowIso,
        });
        count += 1;
      }
      setNotice(`Carried forward ${count} eligible balances into ${nextYear}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Carry forward failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holDate || !holName.trim()) return;
    const id = `hol_${holDate.replace(/-/g, '')}`;
    await setDoc(doc(db, paths.holidayDoc(id)), {
      id,
      companyId,
      dateYmd: holDate,
      name: holName.trim(),
      isOptional: false,
      createdAt: new Date().toISOString(),
    });
    setHolDate('');
    setHolName('');
    setNotice('Holiday added to company calendar.');
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!npCode.trim() || !npName.trim()) return;
    const nowIso = new Date().toISOString();
    const id = `lp_${npCode.trim().toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36)}`;
    await setDoc(doc(db, paths.leavePolicyDoc(id)), {
      id,
      companyId,
      code: npCode.trim().toUpperCase(),
      name: npName.trim(),
      yearlyEntitlement: Number(npEntitlement) || 0,
      accrualMode: npAccrual,
      carryForwardAllowed: npCfAllowed,
      carryForwardCap: npCfAllowed ? Number(npCfCap) || 0 : 0,
      encashmentAllowed: false,
      maxConsecutiveDays: 30,
      minNoticeDays: 0,
      eligibleDuringProbation: true,
      genderEligibility: 'all',
      halfDayAllowed: true,
      attachmentRequiredAfterDays: 0,
      isLossOfPay: false,
      isPaid: true,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setShowNewPolicy(false);
    setNpCode('');
    setNpName('');
    setNotice('Leave policy added.');
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Who is out today banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="w-4 h-4 text-[#0F294A] dark:text-sky-400" />
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Who is out today ({formatDateIndia(todayYmd)}): {outToday.length}
            </div>
            <div className="text-slate-500">
              {outToday.length === 0
                ? 'Everyone scheduled is available today.'
                : outToday.map((r) => `${r.employeeName} (${r.policyCode})`).join(', ')}
            </div>
          </div>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={() => {
              setPolicyId(leavePolicies[0]?.id || '');
              setShowApply((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> Apply Leave
          </button>
        )}
      </div>

      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-3 py-2">{notice}</div>}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-3 py-2 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
        </div>
      )}

      {/* Apply Leave Form */}
      {showApply && (
        <form onSubmit={handleApplyLeave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-sm font-semibold">Apply for Leave</h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-500">Leave Type</span>
              <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
                {leavePolicies.filter((p) => p.isActive).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">From</span>
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">To</span>
              <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </label>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={isHalfDay} onChange={(e) => setIsHalfDay(e.target.checked)} />
                Half day
              </label>
              {isHalfDay && (
                <select value={halfDaySession} onChange={(e) => setHalfDaySession(e.target.value as 'first_half' | 'second_half')} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1">
                  <option value="first_half">First Half</option>
                  <option value="second_half">Second Half</option>
                </select>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 flex flex-wrap items-center gap-4 text-[11px]">
            <span>Chargeable days: <strong>{liveCalc.chargeableDays}</strong></span>
            <span>Excluded holidays / weekly offs: <strong>{liveCalc.excludedDates.length}</strong></span>
            {myEmployee && selectedPolicy && !selectedPolicy.isLossOfPay && (
              <span>Available {selectedPolicy.code}: <strong>{getEmployeeBalance(myEmployee.id, selectedPolicy.id)}</strong></span>
            )}
          </div>

          {conflicts.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Team conflict notice: {conflicts.length} colleague(s) in your department are also on leave during these dates.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required placeholder="Reason for leave" value={reason} onChange={(e) => setReason(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)} className="text-[11px]" />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowApply(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Submit Request</button>
          </div>
        </form>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
          {([
            ['requests', 'Leave Requests'],
            ['balances', 'Balances & Ledger'],
            ['policies', 'Leave Policies'],
            ['holidays', 'Holidays'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-3 py-1.5 rounded-md font-medium ${
                section === id ? 'bg-[#0F294A] text-white' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {canManagePolicies && !readOnly && section === 'balances' && (
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={handleRunMonthlyAccrual} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
              <RefreshCw className="w-3.5 h-3.5" /> Run Accrual
            </button>
            <button type="button" disabled={busy} onClick={handleYearEndCarryForward} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white">
              Year-End Carry Forward
            </button>
          </div>
        )}
      </div>

      {section === 'requests' && (
        <div className="space-y-2">
          {leaveRequests.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-slate-500">
              No leave requests yet.
            </div>
          ) : (
            leaveRequests.map((req) => {
              const isOwn = req.requesterUid === currentUser.uid;
              const isPending = req.status === 'pending_manager' || req.status === 'pending_hr';
              const canDecide =
                isPending &&
                !isOwn &&
                (canManagePolicies || (req.status === 'pending_manager' && (req.reportingManagerUid === currentUser.uid || canApprovePerm)));
              return (
                <div key={req.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {req.employeeName} · {req.policyCode} · {req.chargeableDays} day(s)
                      {req.isLossOfPay && <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px]">LOP</span>}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      {formatDateIndia(req.startDate)} – {formatDateIndia(req.endDate)} · {req.reason}
                    </div>
                    <div className="text-[11px] text-slate-400 capitalize">
                      Status: {req.status.replace('_', ' ')}
                      {req.excludedDates.length > 0 ? ` · Excluded ${req.excludedDates.length} holiday/off day(s)` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canDecide && !readOnly && (
                      <>
                        <input
                          type="text"
                          placeholder="Comment"
                          value={decisionNotes[req.id] || ''}
                          onChange={(e) => setDecisionNotes((p) => ({ ...p, [req.id]: e.target.value }))}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]"
                        />
                        <button type="button" onClick={() => handleDecideLeave(req, 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button type="button" onClick={() => handleDecideLeave(req, 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white">
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </>
                    )}
                    {isOwn && isPending && !readOnly && (
                      <button type="button" onClick={() => handleDecideLeave(req, 'cancelled')} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700">
                        Withdraw
                      </button>
                    )}
                    {isOwn && isPending && <span className="text-[11px] text-slate-400">Self-approval disabled</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {section === 'balances' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Employee</th>
                  <th className="px-4 py-2.5 font-medium">Leave Type</th>
                  <th className="px-4 py-2.5 font-medium">Year</th>
                  <th className="px-4 py-2.5 font-medium">Carry Fwd</th>
                  <th className="px-4 py-2.5 font-medium">Accrued</th>
                  <th className="px-4 py-2.5 font-medium">Used</th>
                  <th className="px-4 py-2.5 font-medium">Available</th>
                </tr>
              </thead>
              <tbody>
                {leaveBalances.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No leave balances recorded yet. Use &ldquo;Run Accrual&rdquo; to credit employee balances.
                    </td>
                  </tr>
                ) : (
                  leaveBalances.map((b) => (
                    <tr key={b.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="px-4 py-2 font-medium">{b.employeeName}</td>
                      <td className="px-4 py-2">{b.policyName} ({b.policyCode})</td>
                      <td className="px-4 py-2">{b.year}</td>
                      <td className="px-4 py-2">{b.carryForward}</td>
                      <td className="px-4 py-2">{b.accrued}</td>
                      <td className="px-4 py-2">{b.used}</td>
                      <td className="px-4 py-2 font-semibold text-emerald-700 dark:text-emerald-400">{b.available}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <h4 className="text-sm font-semibold">Immutable Balance Audit Ledger ({leaveLedger.length})</h4>
            {leaveLedger.length === 0 ? (
              <p className="text-slate-500">No ledger entries recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {leaveLedger.slice(0, 50).map((entry) => (
                  <div key={entry.id} className="flex flex-wrap items-center justify-between border-b border-slate-100 dark:border-slate-800/60 pb-1.5">
                    <span>
                      <strong className="uppercase">{entry.entryType.replace('_', ' ')}</strong> · {entry.policyCode} · {entry.reason}
                    </span>
                    <span className={entry.days >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                      {entry.days >= 0 ? `+${entry.days}` : entry.days} (bal: {entry.balanceAfter})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'policies' && (
        <div className="space-y-3">
          {canManagePolicies && !readOnly && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowNewPolicy((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white">
                <Plus className="w-3.5 h-3.5" /> Add Custom Leave Type
              </button>
            </div>
          )}
          {showNewPolicy && (
            <form onSubmit={handleAddPolicy} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <input required placeholder="Code (e.g. BL)" value={npCode} onChange={(e) => setNpCode(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <input required placeholder="Name (e.g. Bereavement)" value={npName} onChange={(e) => setNpName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <input type="number" placeholder="Yearly days" value={npEntitlement} onChange={(e) => setNpEntitlement(Number(e.target.value))} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <select value={npAccrual} onChange={(e) => setNpAccrual(e.target.value as 'monthly' | 'yearly')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
                <option value="monthly">Monthly accrual</option>
                <option value="yearly">Yearly grant</option>
              </select>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Create</button>
              <label className="inline-flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" checked={npCfAllowed} onChange={(e) => setNpCfAllowed(e.target.checked)} /> Allow carry forward
              </label>
              {npCfAllowed && (
                <input type="number" placeholder="Carry fwd cap" value={npCfCap} onChange={(e) => setNpCfCap(Number(e.target.value))} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              )}
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {leavePolicies.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">{p.name} ({p.code})</div>
                <div className="text-slate-600 dark:text-slate-300">
                  {p.isLossOfPay ? 'Unpaid (Loss of Pay)' : `${p.yearlyEntitlement} days / yr (${p.accrualMode})`}
                </div>
                <div className="text-[11px] text-slate-500">
                  CF: {p.carryForwardAllowed ? `Up to ${p.carryForwardCap}d` : 'No'} · Encash: {p.encashmentAllowed ? 'Yes' : 'No'} · Half-day: {p.halfDayAllowed ? 'Yes' : 'No'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'holidays' && (
        <div className="space-y-3">
          {canManagePolicies && !readOnly && (
            <form onSubmit={handleAddHoliday} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap gap-2">
              <input type="date" required value={holDate} onChange={(e) => setHolDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <input required placeholder="Holiday name" value={holName} onChange={(e) => setHolName(e.target.value)} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Add Holiday</button>
            </form>
          )}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {holidays.sort((a, b) => a.dateYmd.localeCompare(b.dateYmd)).map((h) => (
              <div key={h.id} className="px-4 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-violet-500" />
                  <span className="font-medium text-slate-900 dark:text-white">{h.name}</span>
                  <span className="text-slate-500">{formatDateIndia(h.dateYmd)}</span>
                </div>
                {canManagePolicies && !readOnly && (
                  <button type="button" onClick={() => deleteDoc(doc(db, paths.holidayDoc(h.id)))} className="text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

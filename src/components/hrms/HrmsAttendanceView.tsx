import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MapPin,
  Settings,
  Upload,
  XCircle,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db } from '../../lib/firebase';
import {
  canApproveHrmsRequest,
  evaluateCheckInOutFlags,
  getRotatingShiftForDate,
  HRMS_ATTENDANCE_STATUSES,
  isIpAllowed,
  isWithinGeoFence,
  isoToIstDateYmd,
  parseBiometricAttendanceCsv,
} from '../../lib/hrmsPhase3bEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsAttendanceRecord,
  type HrmsAttendanceStatus,
  type HrmsEmployeeRecord,
  type HrmsRegularisationRecord,
  type HrmsSettingsRecord,
  type HrmsShiftAssignmentRecord,
  type HrmsShiftRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsAttendanceViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  settings: HrmsSettingsRecord | null;
  employees: HrmsEmployeeRecord[];
  shifts: HrmsShiftRecord[];
  shiftAssignments: HrmsShiftAssignmentRecord[];
  attendance: HrmsAttendanceRecord[];
  regularisations: HrmsRegularisationRecord[];
}

const STATUS_BADGE: Record<HrmsAttendanceStatus, string> = {
  Present: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
  'Work from home': 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900',
  'Half day': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
  'On leave': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-900',
  Holiday: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-900',
  'Weekly off': 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Absent: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900',
};

function formatMins(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export const HrmsAttendanceView: React.FC<HrmsAttendanceViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  settings,
  employees,
  shifts,
  shiftAssignments,
  attendance,
  regularisations,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManage = isAdmin || hasPermission(claims, 'hrms.attendance.manage');
  const canApprovePerm = isAdmin || hasPermission(claims, 'hrms.attendance.approve');

  const todayYmd = useMemo(() => isoToIstDateYmd(new Date().toISOString()), []);
  const myEmployee = useMemo(
    () =>
      employees.find((e) => e.linkedUid === currentUser.uid) ||
      employees.find((e) => e.workEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
      null,
    [employees, currentUser.uid, currentUser.email]
  );

  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly' | 'calendar'>('daily');
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [isWfhCheckIn, setIsWfhCheckIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Regularisation modal/form
  const [showRegForm, setShowRegForm] = useState(false);
  const [regDate, setRegDate] = useState(todayYmd);
  const [regIn, setRegIn] = useState('09:30');
  const [regOut, setRegOut] = useState('18:30');
  const [regStatus, setRegStatus] = useState<HrmsAttendanceStatus>('Present');
  const [regReason, setRegReason] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  // Settings panel
  const [showSettings, setShowSettings] = useState(false);
  const [geoEnabled, setGeoEnabled] = useState(Boolean(settings?.geoRestrictionEnabled));
  const [officeLat, setOfficeLat] = useState(String(settings?.allowedOfficeLat ?? ''));
  const [officeLng, setOfficeLng] = useState(String(settings?.allowedOfficeLng ?? ''));
  const [radiusMeters, setRadiusMeters] = useState(String(settings?.allowedRadiusMeters ?? 250));
  const [ipEnabled, setIpEnabled] = useState(Boolean(settings?.ipRestrictionEnabled));
  const [allowedIpsText, setAllowedIpsText] = useState((settings?.allowedIps || []).join(', '));
  const [hrSecondStep, setHrSecondStep] = useState(Boolean(settings?.regularisationHrSecondStep));
  const [timesheetsEnabled, setTimesheetsEnabled] = useState(Boolean(settings?.timesheetsEnabled));

  // Biometric CSV import
  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState('');

  const resolveShiftForEmployee = (emp: HrmsEmployeeRecord | null, dateYmd: string): HrmsShiftRecord => {
    if (emp) {
      const empAssign = shiftAssignments.find(
        (a) => a.targetType === 'employee' && a.targetId === emp.id && a.effectiveFrom <= dateYmd && (!a.effectiveTo || a.effectiveTo >= dateYmd)
      );
      if (empAssign) {
        const s = getRotatingShiftForDate(empAssign, dateYmd, shifts);
        if (s) return s;
      }
      const deptAssign = shiftAssignments.find(
        (a) => a.targetType === 'department' && a.targetId === emp.departmentId && a.effectiveFrom <= dateYmd && (!a.effectiveTo || a.effectiveTo >= dateYmd)
      );
      if (deptAssign) {
        const s = getRotatingShiftForDate(deptAssign, dateYmd, shifts);
        if (s) return s;
      }
    }
    return (
      shifts.find((s) => s.isDefault) ||
      shifts[0] || {
        id: 'shift_default',
        companyId,
        name: 'General Shift',
        code: 'GEN',
        startTime: '09:30',
        endTime: '18:30',
        breakMinutes: 60,
        graceMinutes: 15,
        weeklyOffDays: [0, 6],
        isNightShift: false,
        overtimeEnabled: false,
        overtimeAfterMinutes: 480,
        halfDayThresholdMinutes: 240,
        createdAt: '',
        updatedAt: '',
      }
    );
  };

  const todayRecord = useMemo(() => {
    if (!myEmployee) return null;
    return attendance.find((a) => a.employeeId === myEmployee.id && a.dateYmd === todayYmd) || null;
  }, [attendance, myEmployee, todayYmd]);

  const myShift = useMemo(
    () => resolveShiftForEmployee(myEmployee, todayYmd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myEmployee, todayYmd, shifts, shiftAssignments]
  );

  const captureGeoIfRequired = (): Promise<{ lat?: number; lng?: number }> =>
    new Promise((resolve, reject) => {
      if (!settings?.geoRestrictionEnabled || !settings.allowedOfficeLat || !settings.allowedOfficeLng) {
        resolve({});
        return;
      }
      if (!navigator.geolocation) {
        reject(new Error('Location access is required by your company policy but unavailable in this browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const check = isWithinGeoFence(
            pos.coords.latitude,
            pos.coords.longitude,
            settings.allowedOfficeLat!,
            settings.allowedOfficeLng!,
            settings.allowedRadiusMeters || 250
          );
          if (!check.allowed) {
            reject(new Error(`You are ${check.distanceMeters}m away from the office boundary (${settings.allowedRadiusMeters || 250}m allowed).`));
            return;
          }
          resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => reject(new Error('Please enable location access to check in.')),
        { timeout: 10000 }
      );
    });

  const handleCheckIn = async () => {
    if (!myEmployee) {
      setError('Your login account is not yet linked to an employee profile.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (settings?.ipRestrictionEnabled && !isIpAllowed(undefined, settings.allowedIps)) {
        // Client browsers cannot verify authoritative public IP without a server call;
        // enforce clearly when IP restriction is active.
        setNotice('IP check is enabled — confirm with HR if you are outside the office network.');
      }
      const geo = isWfhCheckIn ? {} : await captureGeoIfRequired();
      const nowIso = new Date().toISOString();
      const flags = evaluateCheckInOutFlags({
        checkInIso: nowIso,
        shift: myShift,
        isWfh: isWfhCheckIn,
      });
      const id = `${myEmployee.id}_${todayYmd}`;
      await setDoc(doc(db, paths.attendanceDoc(id)), {
        id,
        companyId,
        employeeId: myEmployee.id,
        employeeCode: myEmployee.employeeCode,
        employeeName: myEmployee.fullName,
        departmentId: myEmployee.departmentId,
        linkedUid: currentUser.uid,
        reportingManagerUid: myEmployee.reportingManagerUid || '',
        ownerId: currentUser.uid,
        dateYmd: todayYmd,
        shiftId: myShift.id,
        shiftName: myShift.name,
        checkInAt: nowIso,
        ...(geo.lat !== undefined ? { checkInLat: geo.lat, checkInLng: geo.lng } : {}),
        source: window.matchMedia('(display-mode: standalone)').matches ? 'pwa' : 'web',
        ...flags,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setNotice(isWfhCheckIn ? 'Checked in for Work from home.' : 'Checked in successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check in right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!todayRecord || !todayRecord.checkInAt) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const nowIso = new Date().toISOString();
      const flags = evaluateCheckInOutFlags({
        checkInIso: todayRecord.checkInAt,
        checkOutIso: nowIso,
        shift: myShift,
        isWfh: todayRecord.status === 'Work from home',
      });
      await updateDoc(doc(db, paths.attendanceDoc(todayRecord.id)), {
        checkOutAt: nowIso,
        ...flags,
        updatedAt: nowIso,
      });
      setNotice(`Checked out. Worked ${formatMins(flags.workedMinutes)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check out right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitRegularisation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmployee || !regReason.trim()) return;
    setBusy(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const ref = await addDoc(collection(db, paths.regularisations), {
        companyId,
        employeeId: myEmployee.id,
        employeeCode: myEmployee.employeeCode,
        employeeName: myEmployee.fullName,
        departmentId: myEmployee.departmentId,
        requesterUid: currentUser.uid,
        reportingManagerUid: myEmployee.reportingManagerUid || '',
        ownerId: currentUser.uid,
        dateYmd: regDate,
        requestedCheckInHm: regIn,
        requestedCheckOutHm: regOut,
        requestedStatus: regStatus,
        reason: regReason.trim(),
        status: 'pending_manager',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await addDoc(collection(db, `companies/${companyId}/approvals`), {
        companyId,
        requestType: 'attendance_regularisation',
        title: `Regularisation: ${myEmployee.fullName} (${formatDateIndia(regDate)})`,
        details: `${regIn}–${regOut} · ${regStatus} · ${regReason.trim().slice(0, 200)}`,
        requesterUid: currentUser.uid,
        requesterName: myEmployee.fullName,
        approverUid: myEmployee.reportingManagerUid || '',
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.regularisation.requested',
        resourceType: 'hrms_regularisation',
        resourceId: ref.id,
        summary: `Requested attendance regularisation for ${regDate}.`,
      });
      setShowRegForm(false);
      setRegReason('');
      setNotice('Regularisation request submitted for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideRegularisation = async (
    req: HrmsRegularisationRecord,
    decision: 'approved' | 'rejected' | 'cancelled'
  ) => {
    const isCancel = decision === 'cancelled';
    if (!isCancel) {
      const check = canApproveHrmsRequest({
        requesterUid: req.requesterUid,
        approverUid: currentUser.uid,
        isAdminOrHrApprover: canManage,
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
      const needsSecondStep =
        decision === 'approved' && req.status === 'pending_manager' && Boolean(settings?.regularisationHrSecondStep) && !canManage;
      const nextStatus = isCancel ? 'cancelled' : needsSecondStep ? 'pending_hr' : decision;
      await updateDoc(doc(db, paths.regularisationDoc(req.id)), {
        status: nextStatus,
        ...(req.status === 'pending_manager' && !isCancel ? { managerUid: currentUser.uid, managerComment: comment } : {}),
        ...(req.status === 'pending_hr' && !isCancel ? { hrUid: currentUser.uid, hrComment: comment } : {}),
        updatedAt: nowIso,
      });

      if (nextStatus === 'approved') {
        const emp = employees.find((e) => e.id === req.employeeId) || null;
        const shift = resolveShiftForEmployee(emp, req.dateYmd);
        const inIso = `${req.dateYmd}T${req.requestedCheckInHm}:00+05:30`;
        const outIso = `${req.dateYmd}T${req.requestedCheckOutHm}:00+05:30`;
        const flags = evaluateCheckInOutFlags({ checkInIso: inIso, checkOutIso: outIso, shift });
        const attId = `${req.employeeId}_${req.dateYmd}`;
        await setDoc(doc(db, paths.attendanceDoc(attId)), {
          id: attId,
          companyId,
          employeeId: req.employeeId,
          employeeCode: req.employeeCode,
          employeeName: req.employeeName,
          departmentId: req.departmentId,
          linkedUid: req.requesterUid,
          reportingManagerUid: req.reportingManagerUid || '',
          ownerId: req.ownerId,
          dateYmd: req.dateYmd,
          shiftId: shift.id,
          shiftName: shift.name,
          checkInAt: new Date(inIso).toISOString(),
          checkOutAt: new Date(outIso).toISOString(),
          source: 'regularised',
          ...flags,
          status: req.requestedStatus,
          notes: `Regularised: ${req.reason}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      setNotice(`Request marked as ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update request.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async () => {
    const parsed = parseBiometricAttendanceCsv(csvText);
    if (parsed.length === 0) {
      setError('No valid rows found. Use columns: employeeCode,dateYmd,checkInHm,checkOutHm');
      return;
    }
    setBusy(true);
    setError('');
    let imported = 0;
    const nowIso = new Date().toISOString();
    try {
      for (const row of parsed) {
        const emp = employees.find((e) => e.employeeCode.toLowerCase() === row.employeeCode.toLowerCase());
        if (!emp) continue;
        const shift = resolveShiftForEmployee(emp, row.dateYmd);
        const inIso = row.checkInHm ? new Date(`${row.dateYmd}T${row.checkInHm}:00+05:30`).toISOString() : undefined;
        const outIso = row.checkOutHm ? new Date(`${row.dateYmd}T${row.checkOutHm}:00+05:30`).toISOString() : undefined;
        const flags = evaluateCheckInOutFlags({ checkInIso: inIso, checkOutIso: outIso, shift });
        const id = `${emp.id}_${row.dateYmd}`;
        await setDoc(doc(db, paths.attendanceDoc(id)), {
          id,
          companyId,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.fullName,
          departmentId: emp.departmentId,
          linkedUid: emp.linkedUid || '',
          reportingManagerUid: emp.reportingManagerUid || '',
          ownerId: emp.ownerId,
          dateYmd: row.dateYmd,
          shiftId: shift.id,
          shiftName: shift.name,
          ...(inIso ? { checkInAt: inIso } : {}),
          ...(outIso ? { checkOutAt: outIso } : {}),
          source: 'biometric_csv',
          ...flags,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        imported += 1;
      }
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.attendance.csv_imported',
        resourceType: 'hrms_attendance',
        resourceId: 'biometric_csv',
        summary: `Imported ${imported} biometric attendance rows.`,
      });
      setCsvText('');
      setShowCsv(false);
      setNotice(`Imported ${imported} of ${parsed.length} attendance rows.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async () => {
    setBusy(true);
    setError('');
    try {
      await setDoc(
        doc(db, paths.settingsDoc),
        {
          id: 'default',
          companyId,
          geoRestrictionEnabled: geoEnabled,
          allowedOfficeLat: officeLat ? Number(officeLat) : undefined,
          allowedOfficeLng: officeLng ? Number(officeLng) : undefined,
          allowedRadiusMeters: Number(radiusMeters) || 250,
          ipRestrictionEnabled: ipEnabled,
          allowedIps: allowedIpsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          regularisationHrSecondStep: hrSecondStep,
          timesheetsEnabled,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setShowSettings(false);
      setNotice('Attendance and timesheet settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const sorted = [...attendance].sort((a, b) => b.dateYmd.localeCompare(a.dateYmd));
    if (viewMode === 'daily') return sorted.filter((r) => r.dateYmd === selectedDate);
    if (viewMode === 'weekly') {
      const target = new Date(`${selectedDate}T00:00:00.000Z`).getTime();
      return sorted.filter((r) => {
        const ms = new Date(`${r.dateYmd}T00:00:00.000Z`).getTime();
        return Math.abs(target - ms) <= 6 * 86400000;
      });
    }
    const ym = selectedDate.slice(0, 7);
    return sorted.filter((r) => r.dateYmd.startsWith(ym));
  }, [attendance, viewMode, selectedDate]);

  const calendarDays = useMemo(() => {
    const [y, m] = selectedDate.slice(0, 7).split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = String(i + 1).padStart(2, '0');
      const ymd = `${y}-${String(m).padStart(2, '0')}-${day}`;
      const recs = attendance.filter((a) => a.dateYmd === ymd);
      return { day: i + 1, ymd, recs };
    });
  }, [attendance, selectedDate]);

  return (
    <div className="space-y-5 text-xs">
      {/* Check-in / Check-out Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#0F294A] dark:text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Today&apos;s Attendance · {formatDateIndia(todayYmd)}
            </h3>
            {myShift && (
              <span className="text-[11px] text-slate-500 border border-slate-200 dark:border-slate-700 rounded px-2 py-0.5">
                {myShift.name} ({myShift.startTime}–{myShift.endTime} IST)
              </span>
            )}
          </div>
          <p className="text-slate-500">
            {todayRecord?.checkInAt
              ? `Checked in at ${new Date(todayRecord.checkInAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}${
                  todayRecord.checkOutAt
                    ? ` · Checked out at ${new Date(todayRecord.checkOutAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} (${formatMins(todayRecord.workedMinutes)})`
                    : ' · Currently clocked in'
                }`
              : 'Not checked in yet today.'}
          </p>
          {settings?.geoRestrictionEnabled && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> Geo-fence active ({settings.allowedRadiusMeters || 250}m radius around office)
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!todayRecord?.checkInAt && !readOnly && (
            <>
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 mr-2">
                <input
                  type="checkbox"
                  checked={isWfhCheckIn}
                  onChange={(e) => setIsWfhCheckIn(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Work from home
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={handleCheckIn}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white font-medium hover:bg-[#163a66] disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5" /> Check In
              </button>
            </>
          )}
          {todayRecord?.checkInAt && !todayRecord.checkOutAt && !readOnly && (
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckOut}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" /> Check Out
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={() => setShowRegForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Calendar className="w-3.5 h-3.5" /> Request Regularisation
            </button>
          )}
          {canManage && !readOnly && (
            <>
              <button
                type="button"
                onClick={() => setShowCsv((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Upload className="w-3.5 h-3.5" /> Biometric CSV
              </button>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Settings className="w-3.5 h-3.5" /> Rules
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-3 py-2 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-3 py-2 flex items-center gap-2 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
        </div>
      )}

      {/* Regularisation Request Form */}
      {showRegForm && (
        <form
          onSubmit={handleSubmitRegularisation}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Attendance Regularisation Request</h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Date</span>
              <input
                type="date"
                required
                value={regDate}
                onChange={(e) => setRegDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Check-in (IST)</span>
              <input
                type="time"
                required
                value={regIn}
                onChange={(e) => setRegIn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Check-out (IST)</span>
              <input
                type="time"
                required
                value={regOut}
                onChange={(e) => setRegOut(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 dark:text-slate-400">Status</span>
              <select
                value={regStatus}
                onChange={(e) => setRegStatus(e.target.value as HrmsAttendanceStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
              >
                {HRMS_ATTENDANCE_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-slate-600 dark:text-slate-400">Reason</span>
            <input
              type="text"
              required
              placeholder="e.g., Forgot to punch out after client meeting"
              value={regReason}
              onChange={(e) => setRegReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowRegForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">
              Submit Request
            </button>
          </div>
        </form>
      )}

      {/* Biometric CSV Import */}
      {showCsv && canManage && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Import Biometric Attendance CSV</h4>
          <p className="text-slate-500">
            Paste CSV with header row: <code>employeeCode,dateYmd,checkInHm,checkOutHm</code>
          </p>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={'employeeCode,dateYmd,checkInHm,checkOutHm\nEMP-0001,2026-12-21,09:35,18:40'}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent p-2 font-mono text-[11px]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCsv(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={handleImportCsv} className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">
              Import Rows
            </button>
          </div>
        </div>
      )}

      {/* Attendance & Timesheet Settings */}
      {showSettings && canManage && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Company Attendance & Timesheet Settings</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={geoEnabled} onChange={(e) => setGeoEnabled(e.target.checked)} />
              Enable office geo-location check-in restriction
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={hrSecondStep} onChange={(e) => setHrSecondStep(e.target.checked)} />
              Require HR as 2nd approval step for regularisation
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={ipEnabled} onChange={(e) => setIpEnabled(e.target.checked)} />
              Enable office IP restriction advisory
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={timesheetsEnabled} onChange={(e) => setTimesheetsEnabled(e.target.checked)} />
              Enable Timesheets module for this company
            </label>
          </div>
          {geoEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input type="number" step="any" placeholder="Office Latitude" value={officeLat} onChange={(e) => setOfficeLat(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <input type="number" step="any" placeholder="Office Longitude" value={officeLng} onChange={(e) => setOfficeLng(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <input type="number" placeholder="Radius (meters)" value={radiusMeters} onChange={(e) => setRadiusMeters(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </div>
          )}
          {ipEnabled && (
            <input type="text" placeholder="Allowed office IPs (comma separated)" value={allowedIpsText} onChange={(e) => setAllowedIpsText(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowSettings(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
            <button type="button" disabled={busy} onClick={handleSaveSettings} className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Save Settings</button>
          </div>
        </div>
      )}

      {/* Attendance View Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
          {(['daily', 'weekly', 'monthly', 'calendar'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`px-3 py-1.5 rounded-md capitalize font-medium ${
                viewMode === m ? 'bg-[#0F294A] text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <input
          type={viewMode === 'monthly' || viewMode === 'calendar' ? 'month' : 'date'}
          value={viewMode === 'monthly' || viewMode === 'calendar' ? selectedDate.slice(0, 7) : selectedDate}
          onChange={(e) => setSelectedDate(viewMode === 'monthly' || viewMode === 'calendar' ? `${e.target.value}-01` : e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
        />
      </div>

      {/* Calendar or Table */}
      {viewMode === 'calendar' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
            {calendarDays.map((cell) => (
              <div key={cell.ymd} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 min-h-[72px]">
                <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">{cell.day}</div>
                <div className="space-y-0.5">
                  {cell.recs.slice(0, 3).map((r) => (
                    <div key={r.id} className={`text-[10px] px-1.5 py-0.5 rounded border truncate ${STATUS_BADGE[r.status]}`}>
                      {r.employeeName.split(' ')[0]} · {r.status}
                    </div>
                  ))}
                  {cell.recs.length > 3 && <div className="text-[10px] text-slate-500">+{cell.recs.length - 3} more</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-2.5 font-medium">Employee</th>
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 font-medium">Shift</th>
                <th className="px-4 py-2.5 font-medium">Check-in</th>
                <th className="px-4 py-2.5 font-medium">Check-out</th>
                <th className="px-4 py-2.5 font-medium">Hours</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Flags</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No attendance records found for this period.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                      {r.employeeName} <span className="text-slate-400 font-normal">({r.employeeCode})</span>
                    </td>
                    <td className="px-4 py-2.5">{formatDateIndia(r.dateYmd)}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.shiftName || '—'}</td>
                    <td className="px-4 py-2.5">
                      {r.checkInAt ? new Date(r.checkInAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.checkOutAt ? new Date(r.checkOutAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.workedMinutes ? formatMins(r.workedMinutes) : '—'}
                      {r.overtimeMinutes > 0 && (
                        <span className="ml-1 text-emerald-600">(+{formatMins(r.overtimeMinutes)} OT)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${STATUS_BADGE[r.status]}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 space-x-1">
                      {r.lateArrival && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">Late</span>}
                      {r.earlyExit && <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px]">Early exit</span>}
                      {r.missingCheckOut && <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">No check-out</span>}
                      {!r.lateArrival && !r.earlyExit && !r.missingCheckOut && <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Regularisation Requests Inbox */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
          Regularisation Requests ({regularisations.length})
        </h4>
        {regularisations.length === 0 ? (
          <p className="text-slate-500">No regularisation requests yet.</p>
        ) : (
          <div className="space-y-2">
            {regularisations.map((req) => {
              const isOwn = req.requesterUid === currentUser.uid;
              const isPending = req.status === 'pending_manager' || req.status === 'pending_hr';
              const canDecide =
                isPending &&
                !isOwn &&
                (canManage || (req.status === 'pending_manager' && (req.reportingManagerUid === currentUser.uid || canApprovePerm)));
              return (
                <div key={req.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">
                      {req.employeeName} · {formatDateIndia(req.dateYmd)} ({req.requestedCheckInHm}–{req.requestedCheckOutHm}, {req.requestedStatus})
                    </div>
                    <p className="text-slate-500">{req.reason}</p>
                    <p className="text-[11px] text-slate-400 capitalize">
                      Status: {req.status.replace('_', ' ')}
                      {req.managerComment ? ` · Manager: ${req.managerComment}` : ''}
                      {req.hrComment ? ` · HR: ${req.hrComment}` : ''}
                    </p>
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
                        <button
                          type="button"
                          onClick={() => handleDecideRegularisation(req, 'approved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideRegularisation(req, 'rejected')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white hover:bg-rose-700"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </>
                    )}
                    {isOwn && isPending && !readOnly && (
                      <button
                        type="button"
                        onClick={() => handleDecideRegularisation(req, 'cancelled')}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    )}
                    {isOwn && isPending && (
                      <span className="text-[11px] text-slate-400">Self-approval disabled</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

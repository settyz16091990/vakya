import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc } from 'firebase/firestore';
import { CalendarDays, Moon, Plus, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { addDaysYmd, getMondayOfWeekYmd, getRotatingShiftForDate } from '../../lib/hrmsPhase3bEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsShiftAssignmentRecord,
  type HrmsShiftRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, DepartmentRecord } from '../../types/vakya';

interface HrmsShiftsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  readOnly: boolean;
  departments: DepartmentRecord[];
  employees: HrmsEmployeeRecord[];
  shifts: HrmsShiftRecord[];
  shiftAssignments: HrmsShiftAssignmentRecord[];
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const HrmsShiftsView: React.FC<HrmsShiftsViewProps> = ({
  company,
  claims,
  readOnly,
  departments,
  employees,
  shifts,
  shiftAssignments,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const canManage = claims.role === 'company_admin' || hasPermission(claims, 'hrms.shifts.manage');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [rosterStart, setRosterStart] = useState(() => getMondayOfWeekYmd(new Date().toISOString().slice(0, 10)));

  // Shift form
  const [showShiftForm, setShowShiftForm] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('18:30');
  const [breakMinutes, setBreakMinutes] = useState(60);
  const [graceMinutes, setGraceMinutes] = useState(15);
  const [weeklyOffDays, setWeeklyOffDays] = useState<number[]>([0, 6]);
  const [isNightShift, setIsNightShift] = useState(false);
  const [overtimeEnabled, setOvertimeEnabled] = useState(false);
  const [overtimeAfterMinutes, setOvertimeAfterMinutes] = useState(480);

  // Assignment form
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [targetType, setTargetType] = useState<'employee' | 'department'>('employee');
  const [targetId, setTargetId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [rotatingShiftIds, setRotatingShiftIds] = useState<string[]>([]);
  const [rotationCycleDays, setRotationCycleDays] = useState(7);
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));

  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysYmd(rosterStart, i)), [rosterStart]);

  const toggleOffDay = (day: number) => {
    setWeeklyOffDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    setError('');
    try {
      const now = new Date().toISOString();
      const id = `shift_${code.trim().toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36)}`;
      await setDoc(doc(db, paths.shiftDoc(id)), {
        id,
        companyId,
        name: name.trim(),
        code: code.trim().toUpperCase(),
        startTime,
        endTime,
        breakMinutes: Number(breakMinutes) || 0,
        graceMinutes: Number(graceMinutes) || 0,
        weeklyOffDays,
        isNightShift,
        overtimeEnabled,
        overtimeAfterMinutes: Number(overtimeAfterMinutes) || 480,
        halfDayThresholdMinutes: 240,
        isDefault: shifts.length === 0,
        createdAt: now,
        updatedAt: now,
      });
      setShowShiftForm(false);
      setName('');
      setCode('');
      setNotice('Shift template created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shift.');
    }
  };

  const handleAssignShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || !shiftId) return;
    const shift = shifts.find((s) => s.id === shiftId);
    const targetName =
      targetType === 'employee'
        ? employees.find((emp) => emp.id === targetId)?.fullName || ''
        : departments.find((d) => d.id === targetId)?.name || '';
    if (!shift || !targetName) return;
    setError('');
    try {
      const now = new Date().toISOString();
      await addDoc(collection(db, paths.shiftAssignments), {
        companyId,
        targetType,
        targetId,
        targetName,
        shiftId: shift.id,
        shiftName: shift.name,
        ...(rotatingShiftIds.length > 1 ? { rotatingShiftIds, rotationCycleDays: Number(rotationCycleDays) || 7 } : {}),
        effectiveFrom,
        createdAt: now,
        updatedAt: now,
      });
      setShowAssignForm(false);
      setRotatingShiftIds([]);
      setNotice(`Assigned ${shift.name} to ${targetName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign shift.');
    }
  };

  const getEmployeeShiftOn = (emp: HrmsEmployeeRecord, ymd: string): HrmsShiftRecord | undefined => {
    const empAssign = shiftAssignments.find(
      (a) => a.targetType === 'employee' && a.targetId === emp.id && a.effectiveFrom <= ymd && (!a.effectiveTo || a.effectiveTo >= ymd)
    );
    if (empAssign) return getRotatingShiftForDate(empAssign, ymd, shifts);
    const deptAssign = shiftAssignments.find(
      (a) => a.targetType === 'department' && a.targetId === emp.departmentId && a.effectiveFrom <= ymd && (!a.effectiveTo || a.effectiveTo >= ymd)
    );
    if (deptAssign) return getRotatingShiftForDate(deptAssign, ymd, shifts);
    return shifts.find((s) => s.isDefault) || shifts[0];
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[#0F294A] dark:text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Shifts & Roster</h3>
        </div>
        {canManage && !readOnly && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowShiftForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> New Shift Template
            </button>
            <button
              type="button"
              onClick={() => {
                setShiftId(shifts[0]?.id || '');
                setShowAssignForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Assign / Rotate Shift
            </button>
          </div>
        )}
      </div>

      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-3 py-2">{notice}</div>}
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-3 py-2">{error}</div>}

      {showShiftForm && canManage && (
        <form onSubmit={handleSaveShift} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-sm font-semibold">Create Shift Template</h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input required placeholder="Shift name (e.g. Morning)" value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            <input required placeholder="Code (e.g. MRN)" value={code} onChange={(e) => setCode(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            <label className="space-y-1">
              <span className="text-slate-500">Break (mins)</span>
              <input type="number" value={breakMinutes} onChange={(e) => setBreakMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Grace period (mins)</span>
              <input type="number" value={graceMinutes} onChange={(e) => setGraceMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Overtime after (mins)</span>
              <input type="number" value={overtimeAfterMinutes} onChange={(e) => setOvertimeAfterMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
            </label>
            <div className="flex flex-col justify-center gap-1.5">
              <label className="flex items-center gap-2"><input type="checkbox" checked={isNightShift} onChange={(e) => setIsNightShift(e.target.checked)} /> Night shift</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={overtimeEnabled} onChange={(e) => setOvertimeEnabled(e.target.checked)} /> Track overtime</label>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500">Weekly off:</span>
            {DAY_LABELS.map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                onClick={() => toggleOffDay(idx)}
                className={`px-2 py-1 rounded border ${
                  weeklyOffDays.includes(idx) ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowShiftForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Save Shift</button>
          </div>
        </form>
      )}

      {showAssignForm && canManage && (
        <form onSubmit={handleAssignShift} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-sm font-semibold">Assign Shift (Supports Rotating Roster)</h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select value={targetType} onChange={(e) => { setTargetType(e.target.value as 'employee' | 'department'); setTargetId(''); }} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
              <option value="employee">Employee</option>
              <option value="department">Department / Team</option>
            </select>
            <select required value={targetId} onChange={(e) => setTargetId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
              <option value="">Select {targetType}...</option>
              {targetType === 'employee'
                ? employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName} ({emp.employeeCode})</option>)
                : departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select required value={shiftId} onChange={(e) => setShiftId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </select>
            <input type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-500">Optional rotation order:</span>
            {shifts.map((s) => (
              <label key={s.id} className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={rotatingShiftIds.includes(s.id)}
                  onChange={() =>
                    setRotatingShiftIds((prev) => (prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]))
                  }
                />
                {s.code}
              </label>
            ))}
            {rotatingShiftIds.length > 1 && (
              <label className="inline-flex items-center gap-1.5 ml-2">
                Rotate every
                <input type="number" min={1} value={rotationCycleDays} onChange={(e) => setRotationCycleDays(Number(e.target.value))} className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-0.5" />
                days
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAssignForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">Assign Shift</button>
          </div>
        </form>
      )}

      {/* Shift Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {shifts.map((s) => (
          <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                {s.isNightShift && <Moon className="w-3.5 h-3.5 text-indigo-500" />}
                {s.name} ({s.code})
              </div>
              {canManage && !readOnly && !s.isDefault && (
                <button
                  type="button"
                  onClick={() => deleteDoc(doc(db, paths.shiftDoc(s.id)))}
                  className="text-slate-400 hover:text-rose-600"
                  title="Delete shift"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="text-slate-600 dark:text-slate-300">
              {s.startTime} – {s.endTime} IST · Break {s.breakMinutes}m · Grace {s.graceMinutes}m
            </div>
            <div className="text-[11px] text-slate-500">
              Weekly off: {s.weeklyOffDays.map((d) => DAY_LABELS[d]).join(', ') || 'None'}
              {s.overtimeEnabled ? ` · OT after ${Math.round(s.overtimeAfterMinutes / 60)}h` : ''}
            </div>
          </div>
        ))}
      </div>

      {/* Weekly Roster Calendar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">Weekly Shift Roster</h4>
          <input
            type="date"
            value={rosterStart}
            onChange={(e) => setRosterStart(getMondayOfWeekYmd(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-3 py-2 font-medium">Employee</th>
                {weekDates.map((d) => (
                  <th key={d} className="px-2 py-2 font-medium text-center">
                    {DAY_LABELS[new Date(`${d}T00:00:00.000Z`).getUTCDay()]}
                    <div className="text-[10px] font-normal">{formatDateIndia(d).slice(0, 6)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                    Add employees in the Directory tab to view their shift roster.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => (
                  <tr key={emp.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-white whitespace-nowrap">{emp.fullName}</td>
                    {weekDates.map((d) => {
                      const shift = getEmployeeShiftOn(emp, d);
                      const dow = new Date(`${d}T00:00:00.000Z`).getUTCDay();
                      const isOff = shift?.weeklyOffDays.includes(dow);
                      return (
                        <td key={d} className="px-2 py-2 text-center">
                          {isOff ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px]">OFF</span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[10px] font-medium">
                              {shift?.code || 'GEN'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

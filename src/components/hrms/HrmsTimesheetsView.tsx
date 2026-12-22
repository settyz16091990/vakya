import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Lock, Plus, Timer, Trash2, XCircle } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  addDaysYmd,
  canApproveHrmsRequest,
  canEditTimesheet,
  computeTimesheetTotals,
  getMondayOfWeekYmd,
  isDateInLockedPeriod,
} from '../../lib/hrmsPhase3bEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsProjectRecord,
  type HrmsSettingsRecord,
  type HrmsTimesheetEntry,
  type HrmsTimesheetLockRecord,
  type HrmsTimesheetRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsTimesheetsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  settings: HrmsSettingsRecord | null;
  employees: HrmsEmployeeRecord[];
  projects: HrmsProjectRecord[];
  timesheets: HrmsTimesheetRecord[];
  timesheetLocks: HrmsTimesheetLockRecord[];
}

export const HrmsTimesheetsView: React.FC<HrmsTimesheetsViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  settings,
  employees,
  projects,
  timesheets,
  timesheetLocks,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canApprovePerm = isAdmin || hasPermission(claims, 'hrms.timesheets.approve');

  const myEmployee = useMemo(
    () =>
      employees.find((e) => e.linkedUid === currentUser.uid) ||
      employees.find((e) => e.workEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
      null,
    [employees, currentUser.uid, currentUser.email]
  );

  const [weekStart, setWeekStart] = useState(() => getMondayOfWeekYmd(new Date().toISOString().slice(0, 10)));
  const weekEnd = useMemo(() => addDaysYmd(weekStart, 6), [weekStart]);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Entry builder
  const [entryDate, setEntryDate] = useState(weekStart);
  const [entryProjectId, setEntryProjectId] = useState('');
  const [entryTask, setEntryTask] = useState('Delivery');
  const [entryHours, setEntryHours] = useState(8);
  const [entryBillable, setEntryBillable] = useState(true);
  const [draftEntries, setDraftEntries] = useState<HrmsTimesheetEntry[]>([]);

  // Project form
  const [projCode, setProjCode] = useState('');
  const [projName, setProjName] = useState('');
  const [projClient, setProjClient] = useState('');

  // Lock form
  const [lockLabel, setLockLabel] = useState('');
  const [lockStart, setLockStart] = useState(weekStart);
  const [lockEnd, setLockEnd] = useState(weekEnd);

  const myWeekTimesheet = useMemo(() => {
    if (!myEmployee) return null;
    return timesheets.find((t) => t.employeeId === myEmployee.id && t.weekStartYmd === weekStart) || null;
  }, [timesheets, myEmployee, weekStart]);

  const activeEntries = myWeekTimesheet ? myWeekTimesheet.entries : draftEntries;
  const totals = useMemo(() => computeTimesheetTotals(activeEntries), [activeEntries]);
  const weekLocked = isDateInLockedPeriod(weekStart, timesheetLocks) || isDateInLockedPeriod(weekEnd, timesheetLocks);
  const editable = myWeekTimesheet ? canEditTimesheet(myWeekTimesheet, timesheetLocks) : !weekLocked;

  if (!settings?.timesheetsEnabled) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2 text-xs">
        <Timer className="w-6 h-6 mx-auto text-slate-400" />
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Timesheets are turned off</h3>
        <p className="text-slate-500">
          HR or Company Admin can enable Timesheets from Attendance &rarr; Rules.
        </p>
      </div>
    );
  }

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projCode.trim() || !projName.trim()) return;
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.projects), {
      companyId,
      code: projCode.trim().toUpperCase(),
      name: projName.trim(),
      clientName: projClient.trim(),
      tasks: ['Delivery', 'Meetings', 'Support'],
      billableByDefault: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setProjCode('');
    setProjName('');
    setProjClient('');
    setNotice('Project created.');
  };

  const handleAddEntry = () => {
    if (!editable) return;
    const proj = projects.find((p) => p.id === entryProjectId) || projects[0];
    if (!proj) {
      setError('Create a project first before logging hours.');
      return;
    }
    const newEntry: HrmsTimesheetEntry = {
      id: `e_${Date.now().toString(36)}`,
      dateYmd: entryDate,
      projectId: proj.id,
      projectName: proj.name,
      taskName: entryTask.trim() || 'Delivery',
      hours: Number(entryHours) || 0,
      billable: entryBillable,
    };
    const next = [...activeEntries, newEntry];
    setDraftEntries(next);
    if (myWeekTimesheet) {
      const t = computeTimesheetTotals(next);
      updateDoc(doc(db, paths.timesheetDoc(myWeekTimesheet.id)), {
        entries: next,
        totalHours: t.totalHours,
        billableHours: t.billableHours,
        updatedAt: new Date().toISOString(),
      }).catch((err) => setError(err.message));
    }
  };

  const handleRemoveEntry = (entryId: string) => {
    if (!editable) return;
    const next = activeEntries.filter((e) => e.id !== entryId);
    setDraftEntries(next);
    if (myWeekTimesheet) {
      const t = computeTimesheetTotals(next);
      updateDoc(doc(db, paths.timesheetDoc(myWeekTimesheet.id)), {
        entries: next,
        totalHours: t.totalHours,
        billableHours: t.billableHours,
        updatedAt: new Date().toISOString(),
      }).catch((err) => setError(err.message));
    }
  };

  const handleSaveOrSubmit = async (submit: boolean) => {
    if (!myEmployee || !editable) return;
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const id = `${myEmployee.id}_${weekStart}`;
      const t = computeTimesheetTotals(activeEntries);
      await setDoc(doc(db, paths.timesheetDoc(id)), {
        id,
        companyId,
        employeeId: myEmployee.id,
        employeeCode: myEmployee.employeeCode,
        employeeName: myEmployee.fullName,
        departmentId: myEmployee.departmentId,
        requesterUid: currentUser.uid,
        reportingManagerUid: myEmployee.reportingManagerUid || '',
        ownerId: currentUser.uid,
        weekStartYmd: weekStart,
        weekEndYmd: weekEnd,
        entries: activeEntries,
        totalHours: t.totalHours,
        billableHours: t.billableHours,
        status: submit ? 'submitted' : 'draft',
        isLocked: false,
        ...(submit ? { submittedAt: nowIso } : {}),
        createdAt: myWeekTimesheet?.createdAt || nowIso,
        updatedAt: nowIso,
      });
      if (submit) {
        await addDoc(collection(db, `companies/${companyId}/approvals`), {
          companyId,
          requestType: 'timesheet',
          title: `Timesheet: ${myEmployee.fullName} (${formatDateIndia(weekStart)})`,
          details: `${t.totalHours}h total (${t.billableHours}h billable)`,
          requesterUid: currentUser.uid,
          requesterName: myEmployee.fullName,
          approverUid: myEmployee.reportingManagerUid || '',
          status: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      setNotice(submit ? 'Timesheet submitted for approval.' : 'Draft saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save timesheet.');
    }
  };

  const handleDecideTimesheet = async (ts: HrmsTimesheetRecord, decision: 'approved' | 'rejected' | 'locked') => {
    if (decision !== 'locked') {
      const check = canApproveHrmsRequest({
        requesterUid: ts.requesterUid,
        approverUid: currentUser.uid,
        isAdminOrHrApprover: isAdmin,
        isReportingManager: Boolean(ts.reportingManagerUid && ts.reportingManagerUid === currentUser.uid) || canApprovePerm,
      });
      if (!check.allowed) {
        setError(check.reason || 'You cannot approve your own timesheet.');
        return;
      }
    }
    try {
      await updateDoc(doc(db, paths.timesheetDoc(ts.id)), {
        status: decision,
        isLocked: decision === 'locked',
        approverUid: currentUser.uid,
        updatedAt: new Date().toISOString(),
      });
      setNotice(`Timesheet marked as ${decision}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update timesheet.');
    }
  };

  const handleCreateLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockLabel.trim() || !lockStart || !lockEnd) return;
    await addDoc(collection(db, paths.timesheetLocks), {
      companyId,
      label: lockLabel.trim(),
      startDate: lockStart,
      endDate: lockEnd,
      lockedByUid: currentUser.uid,
      lockedByName: currentUser.name,
      createdAt: new Date().toISOString(),
    });
    setLockLabel('');
    setNotice('Period locked. Timesheets inside these dates can no longer be edited.');
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Timer className="w-4 h-4 text-[#0F294A] dark:text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Weekly Timesheet · {formatDateIndia(weekStart)} – {formatDateIndia(weekEnd)}
          </h3>
          {weekLocked && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]">
              <Lock className="w-3 h-3" /> Period Locked
            </span>
          )}
        </div>
        <input
          type="date"
          value={weekStart}
          onChange={(e) => {
            const mon = getMondayOfWeekYmd(e.target.value);
            setWeekStart(mon);
            setEntryDate(mon);
          }}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
        />
      </div>

      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-3 py-2">{notice}</div>}
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-3 py-2">{error}</div>}

      {/* My Weekly Entry Builder */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">
            Total: {totals.totalHours}h · Billable: {totals.billableHours}h ({totals.billablePct}%)
          </div>
          {myWeekTimesheet && (
            <span className="capitalize px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {myWeekTimesheet.status}
            </span>
          )}
        </div>

        {editable && !readOnly && (
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
            <input type="date" value={entryDate} min={weekStart} max={weekEnd} onChange={(e) => setEntryDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5" />
            <select value={entryProjectId} onChange={(e) => setEntryProjectId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5">
              {projects.length === 0 && <option value="">No projects yet</option>}
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input placeholder="Task" value={entryTask} onChange={(e) => setEntryTask(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5" />
            <input type="number" step="0.5" min="0.5" max="24" value={entryHours} onChange={(e) => setEntryHours(Number(e.target.value))} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5" />
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={entryBillable} onChange={(e) => setEntryBillable(e.target.checked)} /> Billable
            </label>
            <button type="button" onClick={handleAddEntry} className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {activeEntries.length === 0 ? (
            <p className="py-4 text-center text-slate-500">No entries logged for this week.</p>
          ) : (
            activeEntries.map((e) => (
              <div key={e.id} className="py-2 flex items-center justify-between gap-2">
                <span>
                  {formatDateIndia(e.dateYmd)} · <strong>{e.projectName}</strong> · {e.taskName}
                </span>
                <div className="flex items-center gap-3">
                  <span className={e.billable ? 'text-emerald-700' : 'text-slate-500'}>
                    {e.hours}h {e.billable ? '(Billable)' : '(Non-billable)'}
                  </span>
                  {editable && !readOnly && (
                    <button type="button" onClick={() => handleRemoveEntry(e.id)} className="text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {editable && !readOnly && activeEntries.length > 0 && (
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => handleSaveOrSubmit(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
              Save Draft
            </button>
            <button type="button" onClick={() => handleSaveOrSubmit(true)} className="px-4 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">
              Submit for Approval
            </button>
          </div>
        )}
      </div>

      {/* Team Timesheets Approval Queue */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <h4 className="text-sm font-semibold">Timesheets ({timesheets.length})</h4>
        {timesheets.map((ts) => {
          const isOwn = ts.requesterUid === currentUser.uid;
          const canDecide = !isOwn && ts.status === 'submitted' && (isAdmin || canApprovePerm || ts.reportingManagerUid === currentUser.uid);
          return (
            <div key={ts.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium">{ts.employeeName} · {formatDateIndia(ts.weekStartYmd)}</div>
                <div className="text-slate-500">{ts.totalHours}h total ({ts.billableHours}h billable) · <span className="capitalize">{ts.status}</span></div>
              </div>
              <div className="flex items-center gap-2">
                {canDecide && !readOnly && (
                  <>
                    <button type="button" onClick={() => handleDecideTimesheet(ts, 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button type="button" onClick={() => handleDecideTimesheet(ts, 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </>
                )}
                {isAdmin && ts.status === 'approved' && !ts.isLocked && !readOnly && (
                  <button type="button" onClick={() => handleDecideTimesheet(ts, 'locked')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700">
                    <Lock className="w-3 h-3" /> Lock
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Admin: Projects & Period Locks */}
      {canApprovePerm && !readOnly && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleAddProject} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <h4 className="text-sm font-semibold">Projects ({projects.length})</h4>
            <div className="grid grid-cols-3 gap-2">
              <input required placeholder="Code" value={projCode} onChange={(e) => setProjCode(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
              <input required placeholder="Project name" value={projName} onChange={(e) => setProjName(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
              <input placeholder="Client" value={projClient} onChange={(e) => setProjClient(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
            </div>
            <button type="submit" className="px-3 py-1.5 rounded bg-[#0F294A] text-white font-medium">Add Project</button>
          </form>

          <form onSubmit={handleCreateLock} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <h4 className="text-sm font-semibold">Lock Timesheet Period ({timesheetLocks.length})</h4>
            <div className="grid grid-cols-3 gap-2">
              <input required placeholder="Label (e.g. Dec 2026)" value={lockLabel} onChange={(e) => setLockLabel(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
              <input type="date" required value={lockStart} onChange={(e) => setLockStart(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
              <input type="date" required value={lockEnd} onChange={(e) => setLockEnd(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
            </div>
            <button type="submit" className="px-3 py-1.5 rounded bg-[#0F294A] text-white font-medium">Lock Period</button>
          </form>
        </div>
      )}
    </div>
  );
};

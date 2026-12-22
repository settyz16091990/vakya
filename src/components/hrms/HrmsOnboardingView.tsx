import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Plus,
  Save,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db } from '../../lib/firebase';
import { computeHrmsReminders } from '../../lib/hrmsEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsChecklistTaskTemplate,
  type HrmsChecklistTemplateRecord,
  type HrmsEmployeeDocumentRecord,
  type HrmsEmployeeRecord,
  type HrmsExitStatus,
  type HrmsOffboardingRecord,
  type HrmsOwnerRole,
  type HrmsSettingsRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';

interface HrmsOnboardingViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  documents: HrmsEmployeeDocumentRecord[];
  templates: HrmsChecklistTemplateRecord[];
  offboardings: HrmsOffboardingRecord[];
  settings: HrmsSettingsRecord | null;
  onSelectEmployee?: (emp: HrmsEmployeeRecord) => void;
}

const OWNER_ROLES: HrmsOwnerRole[] = ['HR', 'IT', 'Admin', 'Manager', 'Employee'];

export const HrmsOnboardingView: React.FC<HrmsOnboardingViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  employees,
  documents,
  templates,
  offboardings,
  settings,
  onSelectEmployee,
}) => {
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManage = !readOnly && (isAdmin || hasPermission(claims, 'hrms.onboarding.manage'));

  const [subTab, setSubTab] = useState<'joiners' | 'templates' | 'offboarding' | 'reminders'>('joiners');
  const [notice, setNotice] = useState('');

  // Editable template state
  const onboardingTemplate = templates.find((t) => t.kind === 'onboarding');
  const [editKind, setEditKind] = useState<'onboarding' | 'offboarding'>('onboarding');
  const activeTemplate = templates.find((t) => t.kind === editKind);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskRole, setNewTaskRole] = useState<HrmsOwnerRole>('HR');
  const [newTaskOffset, setNewTaskOffset] = useState(3);

  const probationEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Probation'),
    [employees]
  );

  const myEmployee = useMemo(
    () => employees.find((e) => e.linkedUid === currentUser.uid),
    [employees, currentUser.uid]
  );

  const reminders = useMemo(
    () =>
      computeHrmsReminders({
        employees,
        documents,
        windowDays: 45,
        includeBirthdays: settings?.birthdayRemindersEnabled ?? false,
        includeAnniversaries: settings?.anniversaryRemindersEnabled ?? true,
      }),
    [employees, documents, settings]
  );

  const handleAddTemplateTask = async () => {
    if (!canManage || !newTaskTitle.trim()) return;
    const now = new Date().toISOString();
    const task: HrmsChecklistTaskTemplate = {
      id: `tsk_${Date.now()}`,
      title: newTaskTitle.trim(),
      ownerRole: newTaskRole,
      dueOffsetDays: Number(newTaskOffset) || 0,
    };
    const id = activeTemplate?.id || `${editKind}_default`;
    const tasks = [...(activeTemplate?.tasks || []), task];
    await setDoc(doc(db, paths.checklistTemplateDoc(id)), {
      id,
      companyId,
      kind: editKind,
      name: activeTemplate?.name || (editKind === 'onboarding' ? 'Default Onboarding' : 'Default Offboarding'),
      welcomeNote: activeTemplate?.welcomeNote || 'Welcome to the team! Complete your checklist items on time.',
      tasks,
      isDefault: true,
      createdAt: activeTemplate?.createdAt || now,
      updatedAt: now,
    });
    setNewTaskTitle('');
    setNotice('Checklist task added to template.');
  };

  const handleRemoveTemplateTask = async (taskId: string) => {
    if (!canManage || !activeTemplate) return;
    const updated = activeTemplate.tasks.filter((t) => t.id !== taskId);
    await updateDoc(doc(db, paths.checklistTemplateDoc(activeTemplate.id)), {
      tasks: updated,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleClearance = async (off: HrmsOffboardingRecord, itemId: string) => {
    if (!canManage) return;
    const updated = off.clearanceChecklist.map((c) =>
      c.id === itemId
        ? {
            ...c,
            status: c.status === 'done' ? ('pending' as const) : ('done' as const),
            ...(c.status === 'done' ? {} : { completedAt: new Date().toISOString() }),
          }
        : c
    );
    const allDone = updated.length > 0 && updated.every((c) => c.status === 'done');
    await updateDoc(doc(db, paths.offboardingDoc(off.employeeId)), {
      clearanceChecklist: updated,
      exitStatus: allDone ? 'clearance_pending' : 'in_notice',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUpdateExitNotes = async (off: HrmsOffboardingRecord, notes: string, rehireEligible: boolean) => {
    if (!canManage) return;
    await updateDoc(doc(db, paths.offboardingDoc(off.employeeId)), {
      exitInterviewNotes: notes,
      rehireEligible,
      updatedAt: new Date().toISOString(),
    });
    setNotice('Exit interview notes saved.');
  };

  const handleCompleteExit = async (off: HrmsOffboardingRecord) => {
    if (!canManage) return;
    const now = new Date().toISOString();
    await updateDoc(doc(db, paths.offboardingDoc(off.employeeId)), {
      exitStatus: 'completed' as HrmsExitStatus,
      updatedAt: now,
    });
    await updateDoc(doc(db, paths.employeeDoc(off.employeeId)), {
      status: 'Exited',
      lastWorkingDay: off.lastWorkingDay,
      updatedAt: now,
    });
    await addDoc(collection(db, paths.employeeHistory(off.employeeId)), {
      companyId,
      employeeId: off.employeeId,
      eventType: 'Exit',
      effectiveDate: off.lastWorkingDay,
      summary: 'Offboarding completed and employee marked Exited.',
      previousValue: 'On Notice',
      newValue: 'Exited',
      recordedByUid: currentUser.uid,
      recordedByName: currentUser.name,
      createdAt: now,
    });
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.employee.exited',
      resourceType: 'hrms_employee',
      resourceId: off.employeeId,
      summary: `Completed exit for ${off.employeeCode} (${off.employeeName}). Linked account flagged for access removal.`,
    });
    setNotice(`${off.employeeName} marked Exited. Note: If linked to a login account, deactivate the user in Users & Roles to revoke live access immediately.`);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'joiners', label: `New Joiners (${probationEmployees.length})`, icon: ClipboardList },
          { id: 'offboarding', label: `Offboarding (${offboardings.length})`, icon: UserMinus },
          { id: 'reminders', label: `Reminders (${reminders.length})`, icon: Bell },
          ...(canManage ? [{ id: 'templates', label: 'Checklist Templates', icon: CalendarClock }] : []),
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                subTab === t.id
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-slate-700 dark:text-slate-200">
          {notice}
        </div>
      )}

      {/* New Joiner Welcome View */}
      {subTab === 'joiners' && (
        <div className="space-y-4">
          {myEmployee && myEmployee.status === 'Probation' && onboardingTemplate?.welcomeNote && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 p-4 space-y-1.5">
              <p className="text-sm font-semibold text-[#0F294A] dark:text-sky-300">
                Welcome, {myEmployee.fullName}!
              </p>
              <p className="text-slate-600 dark:text-slate-300">{onboardingTemplate.welcomeNote}</p>
              <button type="button" onClick={() => onSelectEmployee?.(myEmployee)} className="text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline pt-1">
                Open my onboarding checklist & upload documents →
              </button>
            </div>
          )}

          {probationEmployees.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-slate-500">
              No employees currently in onboarding / probation.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {probationEmployees.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => onSelectEmployee?.(emp)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-[#0F294A] dark:hover:border-sky-500 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{emp.fullName}</span>
                    <span className="font-mono text-[10px] text-slate-400">{emp.employeeCode}</span>
                  </div>
                  <p className="text-slate-500">{emp.designationName} · {emp.departmentName}</p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    Joined {formatDateIndia(emp.dateOfJoining)}
                    {emp.probationEndDate ? ` · Probation ends ${formatDateIndia(emp.probationEndDate)}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Offboarding Workflow */}
      {subTab === 'offboarding' && (
        <div className="space-y-4">
          {offboardings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-slate-500">
              No active offboarding records. Open any employee profile to initiate resignation and clearance.
            </div>
          ) : (
            offboardings.map((off) => (
              <OffboardingCard
                key={off.id}
                off={off}
                canManage={canManage}
                onToggle={(itemId) => void handleToggleClearance(off, itemId)}
                onSaveNotes={(notes, rehire) => void handleUpdateExitNotes(off, notes, rehire)}
                onComplete={() => void handleCompleteExit(off)}
              />
            ))
          )}
        </div>
      )}

      {/* Reminders */}
      {subTab === 'reminders' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {reminders.length === 0 ? (
            <p className="p-8 text-center text-slate-500">No upcoming probation, document expiry, or anniversary reminders in the next 45 days.</p>
          ) : (
            reminders.map((r) => (
              <div key={r.id} className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{r.employeeName} — {r.title}</p>
                  <p className="text-[11px] text-slate-500">{formatDateIndia(r.dateYmd)}</p>
                </div>
                <span className={`px-2 py-0.5 rounded text-[11px] font-medium tabular-nums ${r.daysUntil < 0 ? 'bg-red-50 text-red-700' : r.daysUntil <= 7 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
                  {r.daysUntil < 0 ? `${Math.abs(r.daysUntil)}d overdue` : r.daysUntil === 0 ? 'Today' : `In ${r.daysUntil}d`}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Editable Templates */}
      {subTab === 'templates' && canManage && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setEditKind('onboarding')} className={`px-3 py-1.5 rounded-lg font-medium ${editKind === 'onboarding' ? 'bg-slate-900 text-white dark:bg-sky-600' : 'bg-slate-100 dark:bg-slate-800'}`}>Onboarding</button>
            <button type="button" onClick={() => setEditKind('offboarding')} className={`px-3 py-1.5 rounded-lg font-medium ${editKind === 'offboarding' ? 'bg-slate-900 text-white dark:bg-sky-600' : 'bg-slate-100 dark:bg-slate-800'}`}>Offboarding</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input placeholder="Task title *" value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
            <select value={newTaskRole} onChange={(e) => setNewTaskRole(e.target.value as HrmsOwnerRole)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
              {OWNER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <input type="number" value={newTaskOffset} onChange={(e) => setNewTaskOffset(Number(e.target.value))} placeholder="Day offset" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 tabular-nums" />
          </div>
          <button type="button" onClick={() => void handleAddTemplateTask()} className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-white font-medium">
            <Plus className="h-3.5 w-3.5" /> Add Task to Template
          </button>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(activeTemplate?.tasks || []).map((t) => (
              <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{t.title}</p>
                  <p className="text-[11px] text-slate-500">Owner: {t.ownerRole} · Offset: {t.dueOffsetDays >= 0 ? `+${t.dueOffsetDays}` : t.dueOffsetDays} day(s)</p>
                </div>
                <button type="button" onClick={() => void handleRemoveTemplateTask(t.id)} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const OffboardingCard: React.FC<{
  off: HrmsOffboardingRecord;
  canManage: boolean;
  onToggle: (itemId: string) => void;
  onSaveNotes: (notes: string, rehireEligible: boolean) => void;
  onComplete: () => void;
}> = ({ off, canManage, onToggle, onSaveNotes, onComplete }) => {
  const [notes, setNotes] = useState(off.exitInterviewNotes || '');
  const [rehire, setRehire] = useState(off.rehireEligible ?? true);
  const doneCount = off.clearanceChecklist.filter((c) => c.status === 'done').length;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {off.employeeName} <span className="font-mono text-xs text-slate-400">({off.employeeCode})</span>
          </p>
          <p className="text-[11px] text-slate-500">
            Resigned {formatDateIndia(off.resignationDate)} · LWD {formatDateIndia(off.lastWorkingDay)} · Notice {off.noticePeriodDays} days
          </p>
        </div>
        <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
          {off.exitStatus.replace('_', ' ')} ({doneCount}/{off.clearanceChecklist.length})
        </span>
      </div>

      <div className="space-y-1.5">
        {off.clearanceChecklist.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={!canManage || off.exitStatus === 'completed'}
            onClick={() => onToggle(c.id)}
            className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-75"
          >
            <span className={`flex items-center gap-2 ${c.status === 'done' ? 'line-through text-slate-400' : ''}`}>
              <CheckCircle2 className={`h-3.5 w-3.5 ${c.status === 'done' ? 'text-emerald-600' : 'text-slate-300'}`} />
              {c.title}
            </span>
            <span className="text-[10px] text-slate-500">{c.ownerRole}</span>
          </button>
        ))}
      </div>

      {canManage && off.exitStatus !== 'completed' && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <textarea rows={2} placeholder="Exit interview notes..." value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={rehire} onChange={(e) => setRehire(e.target.checked)} />
              Eligible for rehire
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => onSaveNotes(notes, rehire)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-medium">
                <Save className="h-3 w-3" /> Save Notes
              </button>
              <button type="button" onClick={onComplete} className="rounded-lg bg-red-600 px-3 py-1.5 text-white font-medium hover:bg-red-700">
                Complete Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Copy, Plus, Search, Shield, Trash2, UserPlus } from 'lucide-react';
import { db, functions, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatDateIndia, isValidEmail, normalizeEmail } from '../../lib/indiaFormat';
import { DESIGNATION_TEMPLATES, PERMISSION_CATALOG } from '../../lib/permissions';
import { parseCsvText } from '../../lib/csvEngine';
import type {
  CompanyRecord,
  CompanyUserRecord,
  DepartmentRecord,
  DesignationRecord,
  DesignationTemplate,
  TeamRecord,
  UserInviteRecord,
  VisibilityScope,
} from '../../types/vakya';
import { Modal } from '../Modal';

interface UsersRolesViewProps {
  company: CompanyRecord;
  currentUid: string;
  readOnly: boolean;
  users: CompanyUserRecord[];
  invites: UserInviteRecord[];
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  teams: TeamRecord[];
}

export const UsersRolesView: React.FC<UsersRolesViewProps> = ({
  company,
  currentUid,
  readOnly,
  users,
  invites,
  departments,
  designations,
  teams,
}) => {
  const [subTab, setSubTab] = useState<'users' | 'invite' | 'cleanup' | 'structure' | 'designations'>('users');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'invited' | 'deactivated'>('all');
  const [notice, setNotice] = useState<string | null>(null);

  // Single invite state
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invDeptId, setInvDeptId] = useState(departments[0]?.id || '');
  const [invDesigId, setInvDesigId] = useState(designations[0]?.id || '');
  const [invTeamId, setInvTeamId] = useState('');
  const [invManagerUid, setInvManagerUid] = useState('');
  const [invMode, setInvMode] = useState<'email_link' | 'temp_password'>('email_link');
  const [generatedTempPassword, setGeneratedTempPassword] = useState<string | null>(null);

  // Bulk invite state
  const [bulkText, setBulkText] = useState('');
  const [bulkResults, setBulkResults] = useState<{ email: string; status: string }[]>([]);

  // Delete / Reassign modal
  const [deleteUserTarget, setDeleteUserTarget] = useState<CompanyUserRecord | null>(null);
  const [reassignUid, setReassignUid] = useState('');

  // Department & Team forms
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamDeptId, setTeamDeptId] = useState(departments[0]?.id || '');

  // Designation editor
  const [desigName, setDesigName] = useState('');
  const [desigDeptId, setDesigDeptId] = useState(departments[0]?.id || '');
  const [desigTemplate, setDesigTemplate] = useState<DesignationTemplate>('Executive');
  const [desigScope, setDesigScope] = useState<VisibilityScope>('own');
  const [desigPerms, setDesigPerms] = useState<string[]>([...DESIGNATION_TEMPLATES.Executive.permissions]);
  const [desigSensitivePerms, setDesigSensitivePerms] = useState<string[]>([]);

  const companyId = company.companyId;
  const usersLimit = company.limits?.users || 0;

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const desigMap = useMemo(() => new Map(designations.map((d) => [d.id, d.name])), [designations]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        return u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s);
      }
      return true;
    });
  }, [users, search, statusFilter]);

  const unusedCleanupCandidates = useMemo(() => {
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const staleUsers = users.filter(
      (u) =>
        u.uid !== currentUid &&
        !u.lastLoginAt &&
        !u.hasRecords &&
        new Date(u.createdAt).getTime() <= thirtyDaysAgo
    );
    const expiredInvites = invites.filter(
      (inv) => inv.status === 'expired' || (inv.status === 'pending' && new Date(inv.expiresAt).getTime() < Date.now())
    );
    return { staleUsers, expiredInvites };
  }, [users, invites, currentUid]);

  const applyTemplate = (tpl: Exclude<DesignationTemplate, 'Custom'>) => {
    setDesigTemplate(tpl);
    setDesigScope(DESIGNATION_TEMPLATES[tpl].visibilityScope);
    setDesigPerms([...DESIGNATION_TEMPLATES[tpl].permissions]);
    setDesigSensitivePerms([...DESIGNATION_TEMPLATES[tpl].sensitivePermissions]);
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setGeneratedTempPassword(null);
    const normalized = normalizeEmail(invEmail);
    if (!invName.trim() || !isValidEmail(normalized)) {
      setNotice('Please provide a valid full name and work email address.');
      return;
    }
    try {
      const fn = httpsCallable(functions, 'manageCompanyUser');
      await fn({
        action: 'invite',
        name: invName.trim(),
        email: normalized,
        departmentId: invDeptId,
        designationId: invDesigId,
        teamId: invTeamId,
        reportingManagerUid: invManagerUid,
        inviteMode: invMode,
      });
      if (invMode === 'temp_password') {
        const tempPw = `Vk!${Math.random().toString(36).slice(2, 8)}9A`;
        setGeneratedTempPassword(tempPw);
      }
      setNotice(`Invitation sent to ${normalized}. Link is single-use and valid for 7 days.`);
      setInvName('');
      setInvEmail('');
    } catch {
      setNotice('User invitations run exclusively in Vakya Cloud Functions. Deploy `/functions` on your Firebase project to execute live.');
    }
  };

  const handleBulkParse = (raw: string) => {
    const sheet = parseCsvText(raw);
    const emails = new Set<string>();
    const results: { email: string; status: string }[] = [];
    const lines = sheet.rows.length > 0 ? [sheet.headers, ...sheet.rows] : raw.split(/[\n,;]+/).map((s) => [s]);

    for (const cols of lines) {
      const candidate = cols.find((c) => c.includes('@')) || cols[0] || '';
      const norm = normalizeEmail(candidate);
      if (!norm) continue;
      if (!isValidEmail(norm)) {
        results.push({ email: candidate, status: 'Invalid email format' });
      } else if (emails.has(norm) || users.some((u) => normalizeEmail(u.email) === norm)) {
        results.push({ email: norm, status: 'Duplicate — skipped' });
      } else {
        emails.add(norm);
        results.push({ email: norm, status: 'Ready to invite' });
      }
    }
    setBulkResults(results);
  };

  const handleUserAction = async (action: 'deactivate' | 'delete_unused', targetUid: string, reassignToUid?: string) => {
    setNotice(null);
    try {
      const fn = httpsCallable(functions, 'manageCompanyUser');
      await fn({ action, targetUid, reassignToUid });
      setNotice(
        action === 'deactivate'
          ? 'User deactivated and active sessions revoked immediately.'
          : 'User account removed.'
      );
      setDeleteUserTarget(null);
    } catch {
      setNotice('User deactivation and permanent deletion execute exclusively via Vakya Cloud Functions.');
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim() || readOnly) return;
    const path = `companies/${companyId}/departments`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        name: deptName.trim(),
        code: (deptCode.trim() || deptName.trim().slice(0, 3)).toUpperCase(),
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDeptName('');
      setDeptCode('');
      setNotice('Department added.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim() || !teamDeptId || readOnly) return;
    const path = `companies/${companyId}/teams`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        departmentId: teamDeptId,
        name: teamName.trim(),
        createdAt: serverTimestamp(),
      });
      setTeamName('');
      setNotice('Team created.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleCreateDesignation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!desigName.trim() || !desigDeptId || readOnly) return;
    const id = `desig_${Date.now().toString(36)}`;
    const path = `companies/${companyId}/designations/${id}`;
    try {
      await setDoc(doc(db, path), {
        companyId,
        departmentId: desigDeptId,
        name: desigName.trim(),
        templateType: desigTemplate,
        visibilityScope: desigScope,
        permissions: desigPerms,
        sensitivePermissions: desigSensitivePerms,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDesigName('');
      setNotice(`Designation "${desigName.trim()}" saved with ${desigScope.replace('_', ' ')} scope.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteDept = async (deptId: string) => {
    if (readOnly) return;
    const path = `companies/${companyId}/departments/${deptId}`;
    try {
      await deleteDoc(doc(db, path));
      setNotice('Department deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleToggleDeptActive = async (dept: DepartmentRecord) => {
    if (readOnly) return;
    const path = `companies/${companyId}/departments/${dept.id}`;
    try {
      await updateDoc(doc(db, path), { isActive: !dept.isActive, updatedAt: serverTimestamp() });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, typeof PERMISSION_CATALOG[number][]>();
    for (const perm of PERMISSION_CATALOG) {
      const list = groups.get(perm.module) || [];
      list.push(perm);
      groups.set(perm.module, list);
    }
    return Array.from(groups.entries());
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold">Users, Departments &amp; Designations</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {users.length} of {usersLimit} users used · Company Admin exclusive control
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'users' as const, label: 'Users' },
            { id: 'invite' as const, label: 'Invite & Bulk' },
            { id: 'cleanup' as const, label: 'Cleanup Unused' },
            { id: 'structure' as const, label: 'Departments & Teams' },
            { id: 'designations' as const, label: 'Designations & RBAC' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-800 dark:text-slate-200">
          {notice}
        </div>
      )}

      {subTab === 'users' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search users..."
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="invited">Invited</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </div>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setSubTab('invite')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add User
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-6 py-3 font-medium">Name &amp; Email</th>
                  <th className="px-4 py-3 font-medium">Department</th>
                  <th className="px-4 py-3 font-medium">Designation</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last Login</th>
                  <th className="px-6 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{u.name}</p>
                      <p className="text-slate-500 dark:text-slate-400">{u.email}</p>
                    </td>
                    <td className="px-4 py-3.5">{u.departmentId ? deptMap.get(u.departmentId) || '—' : '—'}</td>
                    <td className="px-4 py-3.5">
                      {u.role === 'company_admin'
                        ? 'Company Admin'
                        : u.designationId
                          ? desigMap.get(u.designationId) || '—'
                          : 'Default (Own scope)'}
                    </td>
                    <td className="px-4 py-3.5 capitalize font-medium">{u.status}</td>
                    <td className="px-4 py-3.5 tabular-nums text-slate-500 dark:text-slate-400">
                      {u.lastLoginAt ? formatDateIndia(u.lastLoginAt) : 'Never logged in'}
                    </td>
                    <td className="px-6 py-3.5 text-right space-x-2 whitespace-nowrap">
                      {u.uid === currentUid ? (
                        <span className="text-slate-400">Primary Admin</span>
                      ) : (
                        <>
                          {u.status === 'active' && (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => void handleUserAction('deactivate', u.uid)}
                              className="text-amber-700 dark:text-amber-400 hover:underline font-medium"
                            >
                              Deactivate
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              setDeleteUserTarget(u);
                              setReassignUid('');
                            }}
                            className="text-red-700 dark:text-red-400 hover:underline font-medium"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {invites
                  .filter((i) => i.status === 'pending')
                  .map((inv) => {
                    const inviteUrl = `${window.location.origin}/?invite=${encodeURIComponent(inv.id)}&company=${encodeURIComponent(company.name)}&email=${encodeURIComponent(inv.email)}`;
                    return (
                      <tr key={inv.id} className="bg-slate-50/60 dark:bg-slate-900/60">
                        <td className="px-6 py-3.5">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{inv.name}</p>
                          <p className="text-slate-500">{inv.email}</p>
                        </td>
                        <td className="px-4 py-3.5">{inv.departmentId ? deptMap.get(inv.departmentId) || '—' : '—'}</td>
                        <td className="px-4 py-3.5">{inv.designationId ? desigMap.get(inv.designationId) || '—' : '—'}</td>
                        <td className="px-4 py-3.5 font-medium text-amber-700 dark:text-amber-400">Invited</td>
                        <td className="px-4 py-3.5 text-slate-500">Never logged in</td>
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(inviteUrl);
                              setNotice('Invitation link copied to clipboard.');
                            }}
                            className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
                          >
                            <Copy className="h-3 w-3" />
                            Copy invite link
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subTab === 'invite' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleInviteUser}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <h2 className="text-base font-display font-semibold">Invite Single User</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Full Name</label>
                <input type="text" required value={invName} onChange={(e) => setInvName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Work Email ID</label>
                <input type="email" required value={invEmail} onChange={(e) => setInvEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Department</label>
                <select value={invDeptId} onChange={(e) => setInvDeptId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="">Select department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Designation</label>
                <select value={invDesigId} onChange={(e) => setInvDesigId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="">Default (Own scope)</option>
                  {designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Team</label>
                <select value={invTeamId} onChange={(e) => setInvTeamId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="">None</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Reporting Manager</label>
                <select value={invManagerUid} onChange={(e) => setInvManagerUid(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="">None</option>
                  {users.map((u) => <option key={u.uid} value={u.uid}>{u.name}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-medium">Onboarding Method</p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="invMode" checked={invMode === 'email_link'} onChange={() => setInvMode('email_link')} />
                Single-use invitation email link (bound to email, valid 7 days)
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="invMode" checked={invMode === 'temp_password'} onChange={() => setInvMode('temp_password')} />
                Temporary password (shown once, mandatory change at first login)
              </label>
            </div>

            {generatedTempPassword && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs">
                One-time temporary password: <strong className="font-mono">{generatedTempPassword}</strong>
              </div>
            )}

            <button
              type="submit"
              disabled={readOnly}
              className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              Send User Invitation
            </button>
          </form>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="text-base font-display font-semibold">Bulk Invite (Paste Emails or CSV)</h2>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="Paste work emails separated by commas or new lines, or paste CSV rows (Name, Email)..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleBulkParse(bulkText)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Validate Bulk List
              </button>
              <label className="text-xs font-medium text-[#1D4ED8] dark:text-sky-400 cursor-pointer hover:underline">
                Upload CSV file
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    file.text().then((txt) => {
                      setBulkText(txt);
                      handleBulkParse(txt);
                    });
                  }}
                />
              </label>
            </div>
            {bulkResults.length > 0 && (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 text-xs">
                {bulkResults.map((r, i) => (
                  <div key={`${r.email}-${i}`} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-mono truncate">{r.email}</span>
                    <span className={r.status.startsWith('Ready') ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'cleanup' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div>
            <h2 className="text-base font-display font-semibold">Clean Up Unused Accounts &amp; Expired Invitations</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Lists accounts that have never logged in after 30 days with zero records, plus expired invitations, freeing seats and allowing email reuse.
            </p>
          </div>
          {unusedCleanupCandidates.staleUsers.length === 0 && unusedCleanupCandidates.expiredInvites.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No unused accounts older than 30 days or expired invitations found.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {unusedCleanupCandidates.staleUsers.map((u) => (
                <div key={u.uid} className="py-3 flex items-center justify-between">
                  <span>{u.name} ({u.email}) — Never logged in</span>
                  <button
                    type="button"
                    onClick={() => void handleUserAction('delete_unused', u.uid)}
                    className="text-red-700 dark:text-red-400 font-medium hover:underline"
                  >
                    Permanently Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'structure' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="text-base font-display font-semibold">Departments ({departments.length})</h2>
            <form onSubmit={handleCreateDepartment} className="flex gap-2">
              <input
                type="text"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Department name (e.g. Recruitment)"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <input
                type="text"
                maxLength={6}
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                placeholder="Code"
                className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={readOnly}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {departments.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{d.name}</span>{' '}
                    <span className="font-mono text-slate-400">({d.code})</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => void handleToggleDeptActive(d)} className="text-slate-600 dark:text-slate-400 hover:underline">
                      {d.isActive ? 'Active' : 'Inactive'}
                    </button>
                    <button type="button" onClick={() => void handleDeleteDept(d.id)} aria-label={`Delete ${d.name}`} className="text-red-600 hover:text-red-800">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="text-base font-display font-semibold">Teams ({teams.length})</h2>
            <form onSubmit={handleCreateTeam} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Team name"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <select
                value={teamDeptId}
                onChange={(e) => setTeamDeptId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
              >
                <option value="">Department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <button type="submit" disabled={readOnly} className="rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-medium text-white">
                Add Team
              </button>
            </form>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {teams.length === 0 ? (
                <p className="py-6 text-center text-slate-500">No teams created yet.</p>
              ) : (
                teams.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between">
                    <span className="font-medium">{t.name}</span>
                    <span className="text-slate-500">{deptMap.get(t.departmentId) || '—'}</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === 'designations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateDesignation}
            className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-display font-semibold flex items-center gap-2">
                <Shield className="h-4 w-4 text-slate-500" />
                Create Designation &amp; Permission Matrix
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Designation Title</label>
                <input type="text" required value={desigName} onChange={(e) => setDesigName(e.target.value)} placeholder="e.g., Senior Recruiter" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Department</label>
                <select required value={desigDeptId} onChange={(e) => setDesigDeptId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="">Select department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Apply template:</span>
              {(['Manager', 'Team Lead', 'Executive', 'Viewer'] as const).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    desigTemplate === tpl
                      ? 'border-[#0F294A] bg-[#0F294A] text-white'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Visibility Scope (Enforced in Database Rules)</label>
              <select
                value={desigScope}
                onChange={(e) => setDesigScope(e.target.value as VisibilityScope)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="own">Own records only (Default)</option>
                <option value="team">Team records</option>
                <option value="department">Department records</option>
                <option value="all_company">All company records</option>
              </select>
            </div>

            <div className="space-y-4 max-h-80 overflow-y-auto pr-1">
              {groupedPermissions.map(([modKey, perms]) => (
                <div key={modKey} className="border-t border-slate-200 dark:border-slate-800 pt-3">
                  <p className="text-xs font-display font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    {modKey === 'sensitive' ? 'Sensitive Data Permissions' : `${modKey} Permissions`}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {perms.map((p) => {
                      const isSens = modKey === 'sensitive';
                      const checked = isSens
                        ? desigSensitivePerms.includes(p.key)
                        : desigPerms.includes(p.key);
                      return (
                        <label key={p.key} className="flex items-start gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              if (isSens) {
                                setDesigSensitivePerms((prev) =>
                                  prev.includes(p.key) ? prev.filter((k) => k !== p.key) : [...prev, p.key]
                                );
                              } else {
                                setDesigPerms((prev) =>
                                  prev.includes(p.key) ? prev.filter((k) => k !== p.key) : [...prev, p.key]
                                );
                              }
                            }}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="font-medium text-slate-800 dark:text-slate-200">{p.label}</span>
                            <span className="block font-mono text-[10px] text-slate-400">{p.key}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={readOnly}
              className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              Save Designation
            </button>
          </form>

          <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="text-base font-display font-semibold">Configured Designations ({designations.length})</h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {designations.length === 0 ? (
                <p className="py-6 text-center text-slate-500">No designations created yet.</p>
              ) : (
                designations.map((d) => (
                  <div key={d.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{d.name}</span>
                      <span className="capitalize text-slate-500">{d.visibilityScope.replace('_', ' ')}</span>
                    </div>
                    <p className="text-slate-500">
                      {deptMap.get(d.departmentId) || 'Department'} · {d.permissions.length} permissions
                      {d.sensitivePermissions?.length ? ` · ${d.sensitivePermissions.length} sensitive` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      <Modal
        open={Boolean(deleteUserTarget)}
        onClose={() => setDeleteUserTarget(null)}
        title={`Delete ${deleteUserTarget?.name || ''}`}
        subtitle="Unused accounts are permanently erased so the email can be reused."
      >
        {deleteUserTarget && (
          <div className="space-y-4 text-sm">
            {deleteUserTarget.hasRecords ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  This user owns existing records. Select another active user to reassign their records before permanent deletion, or deactivate the account instead.
                </p>
                <select
                  value={reassignUid}
                  onChange={(e) => setReassignUid(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="">Select user to receive records...</option>
                  {users
                    .filter((u) => u.uid !== deleteUserTarget.uid && u.status === 'active')
                    .map((u) => (
                      <option key={u.uid} value={u.uid}>{u.name} ({u.email})</option>
                    ))}
                </select>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                This account has no records. Permanent deletion will remove their login immediately and free the email address.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteUserTarget(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteUserTarget.hasRecords && !reassignUid}
                onClick={() => void handleUserAction('delete_unused', deleteUserTarget.uid, reassignUid || undefined)}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                Confirm Permanent Delete
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

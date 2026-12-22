import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc } from 'firebase/firestore';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  MapPin,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { buildOrgChartTree, formatEmployeeCode, type OrgChartNode } from '../../lib/hrmsEngine';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsBranchRecord,
  type HrmsCostCentreRecord,
  type HrmsEmployeeRecord,
  type HrmsSettingsRecord,
} from '../../types/hrms';
import type { AuthClaims, DepartmentRecord, DesignationRecord } from '../../types/vakya';

interface HrmsOrgViewProps {
  companyId: string;
  claims: AuthClaims;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  branches: HrmsBranchRecord[];
  costCentres: HrmsCostCentreRecord[];
  settings: HrmsSettingsRecord | null;
  onSelectEmployee?: (emp: HrmsEmployeeRecord) => void;
}

const OrgNodeCard: React.FC<{
  node: OrgChartNode;
  highlight: string;
  onSelect?: (emp: HrmsEmployeeRecord) => void;
}> = ({ node, highlight, onSelect }) => {
  const [expanded, setExpanded] = useState(true);
  const matches =
    !highlight ||
    node.employee.fullName.toLowerCase().includes(highlight) ||
    node.employee.designationName.toLowerCase().includes(highlight) ||
    node.employee.departmentName.toLowerCase().includes(highlight);

  return (
    <div className="space-y-2">
      <div
        className={`flex items-center gap-2 rounded-lg border px-3 py-2 bg-white dark:bg-slate-900 ${
          highlight && matches
            ? 'border-[#0F294A] dark:border-sky-500 ring-1 ring-[#0F294A]/20'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {node.reports.length > 0 ? (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="text-slate-400 hover:text-slate-700">
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ) : (
          <span className="w-4" />
        )}
        <button
          type="button"
          onClick={() => onSelect?.(node.employee)}
          className="flex-1 text-left min-w-0"
        >
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {node.employee.fullName}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {node.employee.designationName} · {node.employee.departmentName}
          </p>
        </button>
        {node.reports.length > 0 && (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
            {node.reports.length} report{node.reports.length === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {expanded && node.reports.length > 0 && (
        <div className="pl-6 ml-3 border-l border-slate-200 dark:border-slate-800 space-y-2">
          {node.reports.map((child) => (
            <OrgNodeCard key={child.employee.id} node={child} highlight={highlight} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
};

export const HrmsOrgView: React.FC<HrmsOrgViewProps> = ({
  companyId,
  claims,
  readOnly,
  employees,
  departments,
  designations,
  branches,
  costCentres,
  settings,
  onSelectEmployee,
}) => {
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManage = !readOnly && (isAdmin || hasPermission(claims, 'hrms.employees.edit'));

  const [chartSearch, setChartSearch] = useState('');
  const [notice, setNotice] = useState('');

  // Branch form
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bCity, setBCity] = useState('');
  const [bState, setBState] = useState('');

  // Cost centre form
  const [cName, setCName] = useState('');
  const [cCode, setCCode] = useState('');
  const [cDeptId, setCDeptId] = useState('');

  // Settings form
  const [prefix, setPrefix] = useState(settings?.employeeIdPrefix || 'EMP');
  const [padDigits, setPadDigits] = useState(settings?.employeeIdPadDigits || 4);
  const [probDays, setProbDays] = useState(settings?.defaultProbationDays || 90);
  const [bdayOn, setBdayOn] = useState(settings?.birthdayRemindersEnabled ?? true);
  const [annOn, setAnnOn] = useState(settings?.anniversaryRemindersEnabled ?? true);

  const tree = useMemo(() => buildOrgChartTree(employees), [employees]);
  const activeEmployees = useMemo(() => employees.filter((e) => e.status !== 'Exited'), [employees]);

  const headcountByDept = useMemo(() => {
    const map = new Map<string, number>();
    activeEmployees.forEach((e) => {
      const k = e.departmentName || 'General';
      map.set(k, (map.get(k) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeEmployees]);

  const headcountByLoc = useMemo(() => {
    const map = new Map<string, number>();
    activeEmployees.forEach((e) => {
      const k = e.branchName || 'Unassigned';
      map.set(k, (map.get(k) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeEmployees]);

  const handleAddBranch = async () => {
    if (!canManage || !bName.trim() || !bCity.trim()) return;
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.branches), {
      companyId,
      name: bName.trim(),
      code: (bCode.trim() || bName.trim().slice(0, 3)).toUpperCase(),
      city: bCity.trim(),
      state: bState.trim() || 'India',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setBName('');
    setBCode('');
    setBCity('');
    setBState('');
    setNotice('Branch / location added.');
  };

  const handleAddCostCentre = async () => {
    if (!canManage || !cName.trim() || !cCode.trim()) return;
    const now = new Date().toISOString();
    const dept = departments.find((d) => d.id === cDeptId);
    await addDoc(collection(db, paths.costCentres), {
      companyId,
      name: cName.trim(),
      code: cCode.trim().toUpperCase(),
      ...(dept ? { departmentId: dept.id, departmentName: dept.name } : {}),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setCName('');
    setCCode('');
    setCDeptId('');
    setNotice('Cost centre added.');
  };

  const handleSaveSettings = async () => {
    if (!canManage) return;
    const now = new Date().toISOString();
    await setDoc(doc(db, paths.settingsDoc), {
      id: 'default',
      companyId,
      employeeIdPrefix: (prefix.trim() || 'EMP').toUpperCase(),
      employeeIdPadDigits: Math.max(2, Math.min(8, Number(padDigits) || 4)),
      nextEmployeeSeq: settings?.nextEmployeeSeq || 1,
      defaultProbationDays: Math.max(0, Number(probDays) || 90),
      birthdayRemindersEnabled: bdayOn,
      anniversaryRemindersEnabled: annOn,
      updatedAt: now,
    });
    setNotice('HRMS settings saved.');
  };

  return (
    <div className="space-y-6 text-xs">
      {notice && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-slate-700 dark:text-slate-200">
          {notice}
        </div>
      )}

      {/* Headcount Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-slate-500">Active Headcount</p>
          <p className="text-2xl font-bold text-[#0F294A] dark:text-sky-400 tabular-nums mt-1">{activeEmployees.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-slate-500">Departments</p>
          <p className="text-2xl font-bold tabular-nums mt-1">{departments.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-slate-500">Designations</p>
          <p className="text-2xl font-bold tabular-nums mt-1">{designations.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-slate-500">Branches / Locations</p>
          <p className="text-2xl font-bold tabular-nums mt-1">{branches.length}</p>
        </div>
      </div>

      {/* Headcount Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Headcount by Department</h3>
          {headcountByDept.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">No active employees yet.</p>
          ) : (
            <div className="space-y-2">
              {headcountByDept.map(([dept, count]) => (
                <div key={dept} className="space-y-1">
                  <div className="flex justify-between">
                    <span>{dept}</span>
                    <span className="font-semibold tabular-nums">{count}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#0F294A] dark:bg-sky-500"
                      style={{ width: `${Math.round((count / Math.max(1, activeEmployees.length)) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Headcount by Location</h3>
          {headcountByLoc.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">No active employees yet.</p>
          ) : (
            <div className="space-y-2">
              {headcountByLoc.map(([loc, count]) => (
                <div key={loc} className="space-y-1">
                  <div className="flex justify-between">
                    <span>{loc}</span>
                    <span className="font-semibold tabular-nums">{count}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.round((count / Math.max(1, activeEmployees.length)) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Expandable Org Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Reporting Hierarchy & Org Chart</h3>
          </div>
          <div className="relative w-56">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={chartSearch}
              onChange={(e) => setChartSearch(e.target.value)}
              placeholder="Highlight person or dept..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5"
            />
          </div>
        </div>
        {tree.length === 0 ? (
          <p className="text-slate-500 text-center py-6">Add employees and assign reporting managers to build your org chart.</p>
        ) : (
          <div className="space-y-3">
            {tree.map((node) => (
              <OrgNodeCard
                key={node.employee.id}
                node={node}
                highlight={chartSearch.trim().toLowerCase()}
                onSelect={onSelectEmployee}
              />
            ))}
          </div>
        )}
      </div>

      {/* Branches & Cost Centres */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            <h3 className="font-semibold text-sm">Branches & Locations</h3>
          </div>
          {canManage && (
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Branch Name *" value={bName} onChange={(e) => setBName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <input placeholder="Code (e.g. BLR)" value={bCode} onChange={(e) => setBCode(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <input placeholder="City *" value={bCity} onChange={(e) => setBCity(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <input placeholder="State" value={bState} onChange={(e) => setBState(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <button type="button" onClick={() => void handleAddBranch()} className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-white font-medium">
                <Plus className="h-3.5 w-3.5" /> Add Branch
              </button>
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {branches.length === 0 ? (
              <p className="text-slate-500 py-3 text-center">No branches configured yet.</p>
            ) : (
              branches.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{b.name} <span className="font-mono text-slate-400">({b.code})</span></p>
                    <p className="text-[11px] text-slate-500">{b.city}, {b.state}</p>
                  </div>
                  {canManage && (
                    <button type="button" onClick={() => void deleteDoc(doc(db, paths.branchDoc(b.id)))} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            <h3 className="font-semibold text-sm">Cost Centres</h3>
          </div>
          {canManage && (
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Cost Centre Name *" value={cName} onChange={(e) => setCName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <input placeholder="Code (e.g. CC-101) *" value={cCode} onChange={(e) => setCCode(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
              <select value={cDeptId} onChange={(e) => setCDeptId(e.target.value)} className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
                <option value="">Optional Department Link</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <button type="button" onClick={() => void handleAddCostCentre()} className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-white font-medium">
                <Plus className="h-3.5 w-3.5" /> Add Cost Centre
              </button>
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {costCentres.length === 0 ? (
              <p className="text-slate-500 py-3 text-center">No cost centres configured yet.</p>
            ) : (
              costCentres.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{c.name} <span className="font-mono text-slate-400">({c.code})</span></p>
                    <p className="text-[11px] text-slate-500">{c.departmentName || 'Company-wide'}</p>
                  </div>
                  {canManage && (
                    <button type="button" onClick={() => void deleteDoc(doc(db, paths.costCentreDoc(c.id)))} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* HRMS Settings */}
      {canManage && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm">Employee ID & Reminder Settings</h3>
            <span className="font-mono text-[11px] text-slate-500">
              Preview: {formatEmployeeCode(prefix, settings?.nextEmployeeSeq || 1, padDigits)}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-slate-500">ID Prefix</span>
              <input value={prefix} onChange={(e) => setPrefix(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Zero-pad Digits</span>
              <input type="number" min={2} max={8} value={padDigits} onChange={(e) => setPadDigits(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 tabular-nums" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Default Probation (days)</span>
              <input type="number" min={0} max={365} value={probDays} onChange={(e) => setProbDays(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 tabular-nums" />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={bdayOn} onChange={(e) => setBdayOn(e.target.checked)} />
                Birthday reminders
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={annOn} onChange={(e) => setAnnOn(e.target.checked)} />
                Work anniversary reminders
              </label>
            </div>
            <button type="button" onClick={() => void handleSaveSettings()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-white font-medium">
              <Save className="h-3.5 w-3.5" /> Save Settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

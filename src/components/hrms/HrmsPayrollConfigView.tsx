import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, query, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  History,
  Layers,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  evaluateSafeFormula,
  getDefaultStatutoryConfig,
  PAYROLL_VALIDATION_NOTICE,
  resolveTemplateLines,
} from '../../lib/hrmsPayrollEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsPayrollComponentRecord,
  type HrmsPtSlab,
  type HrmsSalaryAssignmentRecord,
  type HrmsSalaryRevisionRecord,
  type HrmsSalaryTemplateLine,
  type HrmsSalaryTemplateRecord,
  type HrmsStatutoryConfigRecord,
  type HrmsTdsSlab,
  type PayrollCalcType,
  type PayrollComponentKind,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord, DesignationRecord } from '../../types/vakya';

interface HrmsPayrollConfigViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  designations: DesignationRecord[];
  components: HrmsPayrollComponentRecord[];
  templates: HrmsSalaryTemplateRecord[];
  assignments: HrmsSalaryAssignmentRecord[];
  statutoryConfig: HrmsStatutoryConfigRecord | null;
}

type ConfigSubTab = 'components' | 'templates' | 'assignments' | 'statutory';

export const HrmsPayrollConfigView: React.FC<HrmsPayrollConfigViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  designations,
  components,
  templates,
  assignments,
  statutoryConfig,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManage = !readOnly && (isAdmin || hasPermission(claims, 'hrms.payroll.manage'));
  const canViewSalary = isAdmin || hasPermission(claims, 'hrms.salary.view') || hasPermission(claims, 'hrms.payroll.manage') || hasPermission(claims, 'hrms.payroll.approve');

  const [subTab, setSubTab] = useState<ConfigSubTab>('components');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Component form
  const [cmpCode, setCmpCode] = useState('');
  const [cmpName, setCmpName] = useState('');
  const [cmpKind, setCmpKind] = useState<PayrollComponentKind>('earning');
  const [cmpCalcType, setCmpCalcType] = useState<PayrollCalcType>('fixed');
  const [cmpDefaultAmt, setCmpDefaultAmt] = useState('0');
  const [cmpFormula, setCmpFormula] = useState('BASIC * 0.40');
  const [cmpTaxable, setCmpTaxable] = useState(true);
  const [cmpProrate, setCmpProrate] = useState(true);

  // Template form
  const [tplName, setTplName] = useState('');
  const [tplDesignation, setTplDesignation] = useState('');
  const [tplGrade, setTplGrade] = useState('');
  const [tplLines, setTplLines] = useState<HrmsSalaryTemplateLine[]>([]);

  // Assignment form
  const [assignEmpId, setAssignEmpId] = useState('');
  const [assignTplId, setAssignTplId] = useState('');
  const [assignEffective, setAssignEffective] = useState(() => new Date().toISOString().slice(0, 10));
  const [assignReason, setAssignReason] = useState('');
  const [assignBankName, setAssignBankName] = useState('');
  const [assignBankIfsc, setAssignBankIfsc] = useState('');
  const [assignBankLast4, setAssignBankLast4] = useState('');
  const [assignLines, setAssignLines] = useState<HrmsSalaryTemplateLine[]>([]);

  // Revision history drawer
  const [historyEmp, setHistoryEmp] = useState<HrmsSalaryAssignmentRecord | null>(null);
  const [revisions, setRevisions] = useState<HrmsSalaryRevisionRecord[]>([]);

  // Statutory draft state
  const [statDraft, setStatDraft] = useState<HrmsStatutoryConfigRecord>(() =>
    statutoryConfig || getDefaultStatutoryConfig(companyId, currentUser.uid)
  );
  const [ptState, setPtState] = useState('Karnataka');
  const [ptMin, setPtMin] = useState('0');
  const [ptMax, setPtMax] = useState('0');
  const [ptTax, setPtTax] = useState('0');
  const [tdsRegime, setTdsRegime] = useState<'new' | 'old'>('new');
  const [tdsMin, setTdsMin] = useState('0');
  const [tdsMax, setTdsMax] = useState('0');
  const [tdsRate, setTdsRate] = useState('0');

  useEffect(() => {
    if (statutoryConfig) setStatDraft(statutoryConfig);
  }, [statutoryConfig]);

  useEffect(() => {
    if (!historyEmp) {
      setRevisions([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, paths.salaryRevisions(historyEmp.employeeId)), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as HrmsSalaryRevisionRecord), id: d.id }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setRevisions(list);
      },
      () => setRevisions([])
    );
    return () => unsub();
  }, [historyEmp, paths]);

  const logPayrollAudit = async (action: string, summary: string, employeeId?: string, reason?: string) => {
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.payrollAuditLogs), {
      companyId,
      action,
      employeeId: employeeId || undefined,
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      reason: reason || undefined,
      summary,
      createdAt: now,
    }).catch(() => {});
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action,
      resourceType: 'hrms_payroll',
      resourceId: employeeId || 'config',
      summary,
    });
  };

  const formulaPreview = useMemo(() => {
    if (cmpCalcType !== 'formula') return null;
    try {
      const val = evaluateSafeFormula(cmpFormula, { BASIC: 30000, GROSS: 60000 });
      return { ok: true, value: val };
    } catch {
      return { ok: false, value: 0 };
    }
  }, [cmpCalcType, cmpFormula]);

  const handleSaveComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const code = cmpCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (!code || !cmpName.trim()) {
      setNotice({ kind: 'err', text: 'Please enter a component code and name.' });
      return;
    }
    if (cmpCalcType === 'formula' && formulaPreview && !formulaPreview.ok) {
      setNotice({ kind: 'err', text: 'Formula contains unsupported characters. Use numbers, +, -, *, /, parentheses, BASIC, or GROSS.' });
      return;
    }
    try {
      const id = `cmp_${code.toLowerCase()}`;
      const now = new Date().toISOString();
      await setDoc(doc(db, paths.payrollComponentDoc(id)), {
        id,
        companyId,
        code,
        name: cmpName.trim(),
        kind: cmpKind,
        calcType: cmpCalcType,
        defaultAmountInr: cmpCalcType === 'fixed' ? Math.max(0, Number(cmpDefaultAmt) || 0) : 0,
        formula: cmpCalcType === 'formula' ? cmpFormula.trim() : '',
        taxable: cmpTaxable,
        prorateByLop: cmpProrate,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      await logPayrollAudit('PAYROLL_COMPONENT_SAVED', `Saved salary component ${code} (${cmpName.trim()}).`);
      setCmpCode('');
      setCmpName('');
      setCmpDefaultAmt('0');
      setNotice({ kind: 'ok', text: `Component ${code} saved.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not save component. Please try again.' });
    }
  };

  const handleDeleteComponent = async (comp: HrmsPayrollComponentRecord) => {
    if (!canManage) return;
    try {
      await deleteDoc(doc(db, paths.payrollComponentDoc(comp.id)));
      await logPayrollAudit('PAYROLL_COMPONENT_DELETED', `Deleted salary component ${comp.code}.`);
      setNotice({ kind: 'ok', text: `Removed ${comp.code}.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not remove component.' });
    }
  };

  const handleAddLineToTemplate = (comp: HrmsPayrollComponentRecord) => {
    if (tplLines.some((l) => l.componentId === comp.id)) return;
    setTplLines((prev) => [
      ...prev,
      {
        componentId: comp.id,
        code: comp.code,
        name: comp.name,
        kind: comp.kind,
        calcType: comp.calcType,
        value: comp.defaultAmountInr || 0,
        formula: comp.formula,
        taxable: comp.taxable,
        prorateByLop: comp.prorateByLop,
      },
    ]);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !tplName.trim() || tplLines.length === 0) {
      setNotice({ kind: 'err', text: 'Enter a template name and add at least one salary component.' });
      return;
    }
    try {
      const id = `tpl_${Date.now()}`;
      const now = new Date().toISOString();
      await setDoc(doc(db, paths.salaryTemplateDoc(id)), {
        id,
        companyId,
        name: tplName.trim(),
        designationName: tplDesignation || undefined,
        grade: tplGrade.trim() || undefined,
        lines: tplLines,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      await logPayrollAudit('SALARY_TEMPLATE_CREATED', `Created salary template ${tplName.trim()}.`);
      setTplName('');
      setTplGrade('');
      setTplLines([]);
      setNotice({ kind: 'ok', text: 'Salary template saved.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not save template.' });
    }
  };

  const handleSelectAssignEmp = (empId: string) => {
    setAssignEmpId(empId);
    const existing = assignments.find((a) => a.employeeId === empId);
    if (existing) {
      setAssignTplId(existing.templateId || '');
      setAssignEffective(existing.effectiveFrom);
      setAssignBankName(existing.bankName || '');
      setAssignBankIfsc(existing.bankIfsc || '');
      setAssignBankLast4(existing.bankAccountLast4 || '');
      setAssignLines(existing.components.map((c) => ({ ...c })));
    } else {
      setAssignTplId('');
      setAssignBankName('');
      setAssignBankIfsc('');
      setAssignBankLast4('');
      setAssignLines(
        components.filter((c) => c.isActive).map((c) => ({
          componentId: c.id,
          code: c.code,
          name: c.name,
          kind: c.kind,
          calcType: c.calcType,
          value: c.defaultAmountInr || 0,
          formula: c.formula,
          taxable: c.taxable,
          prorateByLop: c.prorateByLop,
        }))
      );
    }
  };

  const handleApplyTemplate = (tplId: string) => {
    setAssignTplId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) setAssignLines(tpl.lines.map((l) => ({ ...l })));
  };

  const assignPreview = useMemo(() => {
    const resolved = resolveTemplateLines(assignLines, 0);
    const monthlyGross = resolved.earnings.reduce((s, e) => s + e.amountInr, 0);
    const monthlyEmployer = resolved.employerContributions.reduce((s, c) => s + c.amountInr, 0);
    const annualCtc = Math.round((monthlyGross + monthlyEmployer) * 12);
    return { monthlyGross, annualCtc, resolved };
  }, [assignLines]);

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const emp = employees.find((x) => x.id === assignEmpId);
    if (!emp) {
      setNotice({ kind: 'err', text: 'Select an employee first.' });
      return;
    }
    if (assignLines.length === 0) {
      setNotice({ kind: 'err', text: 'Add at least one salary component line.' });
      return;
    }
    const existing = assignments.find((a) => a.employeeId === emp.id);
    if (existing && !assignReason.trim()) {
      setNotice({ kind: 'err', text: 'Please enter a revision reason for audit history.' });
      return;
    }
    try {
      const now = new Date().toISOString();
      const tpl = templates.find((t) => t.id === assignTplId);
      const record: HrmsSalaryAssignmentRecord = {
        id: emp.id,
        companyId,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        departmentId: emp.departmentId,
        departmentName: emp.departmentName,
        designationName: emp.designationName,
        linkedUid: emp.linkedUid,
        templateId: tpl?.id,
        templateName: tpl?.name,
        effectiveFrom: assignEffective,
        annualCtcInr: assignPreview.annualCtc,
        monthlyGrossInr: assignPreview.monthlyGross,
        components: assignLines,
        bankAccountLast4: assignBankLast4.replace(/\D/g, '').slice(-4) || undefined,
        bankIfsc: assignBankIfsc.trim().toUpperCase() || undefined,
        bankName: assignBankName.trim() || undefined,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.name,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await setDoc(doc(db, paths.salaryAssignmentDoc(emp.id)), record);
      const revId = `rev_${Date.now()}`;
      await setDoc(doc(db, paths.salaryRevisionDoc(emp.id, revId)), {
        id: revId,
        companyId,
        employeeId: emp.id,
        effectiveFrom: assignEffective,
        previousAnnualCtcInr: existing?.annualCtcInr || 0,
        newAnnualCtcInr: assignPreview.annualCtc,
        previousMonthlyGrossInr: existing?.monthlyGrossInr || 0,
        newMonthlyGrossInr: assignPreview.monthlyGross,
        reason: assignReason.trim() || 'Initial salary assignment',
        changedByUid: currentUser.uid,
        changedByName: currentUser.name,
        createdAt: now,
      });
      await logPayrollAudit(
        existing ? 'SALARY_REVISED' : 'SALARY_ASSIGNED',
        `${existing ? 'Revised' : 'Assigned'} salary for ${emp.fullName} (CTC ${formatINR(assignPreview.annualCtc)}/yr, effective ${formatDateIndia(assignEffective)}).`,
        emp.id,
        assignReason.trim() || 'Initial assignment'
      );
      setAssignReason('');
      setNotice({ kind: 'ok', text: `Salary saved for ${emp.fullName} with audit revision logged.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not save salary assignment.' });
    }
  };

  const handleSaveStatutory = async () => {
    if (!canManage) return;
    try {
      const now = new Date().toISOString();
      await setDoc(doc(db, paths.statutoryConfigDoc), {
        ...statDraft,
        id: 'default',
        companyId,
        updatedByUid: currentUser.uid,
        updatedAt: now,
      });
      await logPayrollAudit(
        'STATUTORY_CONFIG_UPDATED',
        `Updated statutory placeholders (status: ${statDraft.validationStatus}, PF=${statDraft.pfEnabled}, ESI=${statDraft.esiEnabled}, PT=${statDraft.ptEnabled}, TDS=${statDraft.tdsEnabled}, Form16=${statDraft.form16Enabled}).`
      );
      setNotice({ kind: 'ok', text: 'Statutory configuration saved. Remember to have a CA validate before real payroll.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not save statutory configuration.' });
    }
  };

  const handleAddPtSlab = () => {
    const slab: HrmsPtSlab = {
      id: `pt_${Date.now()}`,
      state: ptState.trim() || 'State',
      minMonthlyGrossInr: Math.max(0, Number(ptMin) || 0),
      maxMonthlyGrossInr: Math.max(0, Number(ptMax) || 0),
      monthlyTaxInr: Math.max(0, Number(ptTax) || 0),
    };
    setStatDraft((prev) => ({ ...prev, ptSlabs: [...prev.ptSlabs, slab] }));
    setPtMin('0');
    setPtMax('0');
    setPtTax('0');
  };

  const handleAddTdsSlab = () => {
    const slab: HrmsTdsSlab = {
      id: `tds_${Date.now()}`,
      regime: tdsRegime,
      minAnnualInr: Math.max(0, Number(tdsMin) || 0),
      maxAnnualInr: Math.max(0, Number(tdsMax) || 0),
      ratePct: Math.max(0, Number(tdsRate) || 0),
    };
    setStatDraft((prev) => ({ ...prev, tdsSlabs: [...prev.tdsSlabs, slab] }));
    setTdsMin('0');
    setTdsMax('0');
    setTdsRate('0');
  };

  if (!canViewSalary) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
        <ShieldAlert className="h-8 w-8 text-amber-600 mx-auto mb-2" />
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Restricted Salary Configuration</p>
        <p className="text-xs text-slate-500 mt-1">
          Only authorised payroll administrators can view or edit salary structures and statutory tables.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mandatory disclaimer banner */}
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <strong className="font-semibold">Professional validation required: </strong>
          {PAYROLL_VALIDATION_NOTICE}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center justify-between ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'components' as ConfigSubTab, label: 'Salary Components', icon: Layers },
          { id: 'templates' as ConfigSubTab, label: 'Structure Templates', icon: Layers },
          { id: 'assignments' as ConfigSubTab, label: 'Employee Salaries', icon: Users },
          { id: 'statutory' as ConfigSubTab, label: 'Statutory Tables (CA Required)', icon: ShieldAlert },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* COMPONENTS */}
      {subTab === 'components' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Configured Components ({components.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Code</th>
                    <th className="text-left px-4 py-2 font-medium">Name</th>
                    <th className="text-left px-4 py-2 font-medium">Type</th>
                    <th className="text-left px-4 py-2 font-medium">Calculation</th>
                    <th className="text-left px-4 py-2 font-medium">Flags</th>
                    {canManage && <th className="text-right px-4 py-2 font-medium">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {components.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100">{c.code}</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">{c.name}</td>
                      <td className="px-4 py-2.5 capitalize text-slate-600 dark:text-slate-400">{c.kind.replace('_', ' ')}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                        {c.calcType === 'formula' ? c.formula : formatINR(c.defaultAmountInr || 0)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">
                        {[c.taxable ? 'Taxable' : 'Non-taxable', c.prorateByLop ? 'LOP-prorated' : 'Fixed'].join(' · ')}
                      </td>
                      {canManage && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteComponent(c)}
                            className="text-red-500 hover:text-red-700 p-1"
                            title="Delete component"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {components.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No salary components yet. Add your first earning or deduction component.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {canManage && (
            <form onSubmit={handleSaveComponent} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 h-fit">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Add / Update Component</h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Code</label>
                  <input value={cmpCode} onChange={(e) => setCmpCode(e.target.value)} placeholder="CONVEYANCE" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs uppercase" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Kind</label>
                  <select value={cmpKind} onChange={(e) => setCmpKind(e.target.value as PayrollComponentKind)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                    <option value="earning">Earning</option>
                    <option value="deduction">Deduction</option>
                    <option value="employer_contribution">Employer Contribution</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Display Name</label>
                <input value={cmpName} onChange={(e) => setCmpName(e.target.value)} placeholder="Conveyance Allowance" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Mode</label>
                  <select value={cmpCalcType} onChange={(e) => setCmpCalcType(e.target.value as PayrollCalcType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                    <option value="fixed">Fixed INR</option>
                    <option value="formula">Safe Formula</option>
                  </select>
                </div>
                {cmpCalcType === 'fixed' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Default INR</label>
                    <input type="number" min={0} value={cmpDefaultAmt} onChange={(e) => setCmpDefaultAmt(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Formula</label>
                    <input value={cmpFormula} onChange={(e) => setCmpFormula(e.target.value)} placeholder="BASIC * 0.40" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs font-mono" />
                  </div>
                )}
              </div>
              {cmpCalcType === 'formula' && formulaPreview && (
                <p className={`text-[11px] ${formulaPreview.ok ? 'text-emerald-600' : 'text-red-600'}`}>
                  {formulaPreview.ok
                    ? `Preview (BASIC=₹30,000, GROSS=₹60,000): ${formatINR(formulaPreview.value)}`
                    : 'Invalid formula syntax.'}
                </p>
              )}
              <div className="flex items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={cmpTaxable} onChange={(e) => setCmpTaxable(e.target.checked)} />
                  Taxable
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={cmpProrate} onChange={(e) => setCmpProrate(e.target.checked)} />
                  Prorate by LOP
                </label>
              </div>
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium py-2 hover:opacity-95">
                <Plus className="h-3.5 w-3.5" /> Save Component
              </button>
            </form>
          )}
        </div>
      )}

      {/* TEMPLATES */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Salary Templates ({templates.length})</h3>
            {templates.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No salary templates created yet.</p>
            ) : (
              <div className="space-y-2">
                {templates.map((tpl) => (
                  <div key={tpl.id} className="border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {[tpl.designationName, tpl.grade].filter(Boolean).join(' · ') || 'General'} · {tpl.lines.length} components
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {canManage && (
            <form onSubmit={handleSaveTemplate} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Create Salary Template</h3>
              <input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name (e.g., Senior Engineer Band)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <select value={tplDesignation} onChange={(e) => setTplDesignation(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                  <option value="">All designations</option>
                  {designations.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
                <input value={tplGrade} onChange={(e) => setTplGrade(e.target.value)} placeholder="Grade (e.g., L3)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {components.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleAddLineToTemplate(c)}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    + {c.code}
                  </button>
                ))}
              </div>
              {tplLines.length > 0 && (
                <div className="space-y-1.5">
                  {tplLines.map((l, idx) => (
                    <div key={l.componentId} className="flex items-center gap-2 text-xs">
                      <span className="font-mono w-24 truncate">{l.code}</span>
                      {l.calcType === 'fixed' ? (
                        <input
                          type="number"
                          min={0}
                          value={l.value}
                          onChange={(e) => {
                            const next = [...tplLines];
                            next[idx] = { ...l, value: Number(e.target.value) || 0 };
                            setTplLines(next);
                          }}
                          className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                        />
                      ) : (
                        <input
                          value={l.formula || ''}
                          onChange={(e) => {
                            const next = [...tplLines];
                            next[idx] = { ...l, formula: e.target.value };
                            setTplLines(next);
                          }}
                          className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs font-mono"
                        />
                      )}
                      <button type="button" onClick={() => setTplLines(tplLines.filter((_, i) => i !== idx))} className="text-red-500">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium py-2">
                <Save className="h-3.5 w-3.5" /> Save Template
              </button>
            </form>
          )}
        </div>
      )}

      {/* ASSIGNMENTS */}
      {subTab === 'assignments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Employee Salary Assignments ({assignments.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Employee</th>
                    <th className="text-left px-4 py-2 font-medium">Effective</th>
                    <th className="text-right px-4 py-2 font-medium">Monthly Gross</th>
                    <th className="text-right px-4 py-2 font-medium">Annual CTC</th>
                    <th className="text-left px-4 py-2 font-medium">Bank</th>
                    <th className="text-right px-4 py-2 font-medium">History</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {assignments.map((a) => (
                    <tr key={a.employeeId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{a.employeeName}</div>
                        <div className="text-[11px] text-slate-500">{a.employeeCode} · {a.departmentName}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{formatDateIndia(a.effectiveFrom)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatINR(a.monthlyGrossInr)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">{formatINR(a.annualCtcInr)}</td>
                      <td className="px-4 py-2.5 text-slate-500">
                        {a.bankAccountLast4 ? `${a.bankName || 'Bank'} ••••${a.bankAccountLast4}` : 'Missing'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setHistoryEmp(a)}
                          className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline text-[11px]"
                        >
                          <History className="h-3 w-3" /> Revisions
                        </button>
                      </td>
                    </tr>
                  ))}
                  {assignments.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No employee salaries assigned yet. Use the form to assign compensation structures.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {canManage && (
            <form onSubmit={handleSaveAssignment} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 h-fit">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Assign / Revise Salary</h3>
              <select value={assignEmpId} onChange={(e) => handleSelectAssignEmp(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>{emp.employeeCode} — {emp.fullName}</option>
                ))}
              </select>
              <select value={assignTplId} onChange={(e) => handleApplyTemplate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                <option value="">Optional: Apply template...</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Effective From</label>
                <input type="date" value={assignEffective} onChange={(e) => setAssignEffective(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {assignLines.map((l, idx) => (
                  <div key={l.componentId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[11px] w-24 truncate">{l.code}</span>
                    {l.calcType === 'fixed' ? (
                      <input
                        type="number"
                        min={0}
                        value={l.value}
                        onChange={(e) => {
                          const next = [...assignLines];
                          next[idx] = { ...l, value: Number(e.target.value) || 0 };
                          setAssignLines(next);
                        }}
                        className="w-28 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-right text-xs"
                      />
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500">{l.formula}</span>
                    )}
                  </div>
                ))}
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs flex justify-between">
                <span>Monthly Gross: <strong>{formatINR(assignPreview.monthlyGross)}</strong></span>
                <span>Annual CTC: <strong>{formatINR(assignPreview.annualCtc)}</strong></span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <input value={assignBankName} onChange={(e) => setAssignBankName(e.target.value)} placeholder="Bank Name" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]" />
                <input value={assignBankIfsc} onChange={(e) => setAssignBankIfsc(e.target.value)} placeholder="IFSC" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px] uppercase" />
                <input value={assignBankLast4} onChange={(e) => setAssignBankLast4(e.target.value)} placeholder="Last 4 digits" maxLength={4} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]" />
              </div>
              <input value={assignReason} onChange={(e) => setAssignReason(e.target.value)} placeholder="Revision reason (required for updates)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium py-2">
                <Save className="h-3.5 w-3.5" /> Save Salary Assignment
              </button>
            </form>
          )}
        </div>
      )}

      {/* STATUTORY PLACEHOLDERS (ALL OFF BY DEFAULT) */}
      {subTab === 'statutory' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Statutory Feature Flags & Editable Tables
                </h3>
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  All switches start OFF by default. Zero statutory rates are pre-filled. Every item requires professional validation by a CA.
                </p>
              </div>
              {canManage && (
                <button type="button" onClick={handleSaveStatutory} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium px-3.5 py-2">
                  <Save className="h-3.5 w-3.5" /> Save Configuration
                </button>
              )}
            </div>

            {/* PF */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Provident Fund (PF) — <span className="text-amber-600 font-normal">requires professional validation</span></span>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={statDraft.pfEnabled} onChange={(e) => setStatDraft({ ...statDraft, pfEnabled: e.target.checked })} disabled={!canManage} />
                  Enabled
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="number" step="0.01" placeholder="Employee Rate %" value={statDraft.pfEmployeeRatePct ?? ''} onChange={(e) => setStatDraft({ ...statDraft, pfEmployeeRatePct: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                <input type="number" step="0.01" placeholder="Employer Rate %" value={statDraft.pfEmployerRatePct ?? ''} onChange={(e) => setStatDraft({ ...statDraft, pfEmployerRatePct: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                <input type="number" placeholder="Wage Ceiling INR (0 = uncapped)" value={statDraft.pfWageCeilingInr ?? ''} onChange={(e) => setStatDraft({ ...statDraft, pfWageCeilingInr: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            {/* ESI */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">ESI — <span className="text-amber-600 font-normal">requires professional validation</span></span>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={statDraft.esiEnabled} onChange={(e) => setStatDraft({ ...statDraft, esiEnabled: e.target.checked })} disabled={!canManage} />
                  Enabled
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="number" step="0.01" placeholder="Employee Rate %" value={statDraft.esiEmployeeRatePct ?? ''} onChange={(e) => setStatDraft({ ...statDraft, esiEmployeeRatePct: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                <input type="number" step="0.01" placeholder="Employer Rate %" value={statDraft.esiEmployerRatePct ?? ''} onChange={(e) => setStatDraft({ ...statDraft, esiEmployerRatePct: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                <input type="number" placeholder="Gross Ceiling INR" value={statDraft.esiWageCeilingInr ?? ''} onChange={(e) => setStatDraft({ ...statDraft, esiWageCeilingInr: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canManage} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            {/* PT */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Professional Tax by State — <span className="text-amber-600 font-normal">requires professional validation</span></span>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={statDraft.ptEnabled} onChange={(e) => setStatDraft({ ...statDraft, ptEnabled: e.target.checked })} disabled={!canManage} />
                  Enabled
                </label>
              </div>
              {canManage && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <input value={ptState} onChange={(e) => setPtState(e.target.value)} placeholder="State" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" value={ptMin} onChange={(e) => setPtMin(e.target.value)} placeholder="Min Gross" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" value={ptMax} onChange={(e) => setPtMax(e.target.value)} placeholder="Max Gross" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" value={ptTax} onChange={(e) => setPtTax(e.target.value)} placeholder="Tax INR" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <button type="button" onClick={handleAddPtSlab} className="rounded bg-slate-200 dark:bg-slate-800 text-xs font-medium px-2 py-1">+ Slab</button>
                </div>
              )}
              {statDraft.ptSlabs.length > 0 && (
                <div className="text-[11px] space-y-1">
                  {statDraft.ptSlabs.map((s) => (
                    <div key={s.id} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 rounded px-2 py-1">
                      <span>{s.state}: {formatINR(s.minMonthlyGrossInr)} – {formatINR(s.maxMonthlyGrossInr)} → {formatINR(s.monthlyTaxInr)}/mo</span>
                      {canManage && (
                        <button type="button" onClick={() => setStatDraft({ ...statDraft, ptSlabs: statDraft.ptSlabs.filter((x) => x.id !== s.id) })} className="text-red-500">
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* TDS */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">TDS Slabs — <span className="text-amber-600 font-normal">requires professional validation</span></span>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={statDraft.tdsEnabled} onChange={(e) => setStatDraft({ ...statDraft, tdsEnabled: e.target.checked })} disabled={!canManage} />
                  Enabled
                </label>
              </div>
              {canManage && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select value={tdsRegime} onChange={(e) => setTdsRegime(e.target.value as 'new' | 'old')} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs">
                    <option value="new">New Regime</option>
                    <option value="old">Old Regime</option>
                  </select>
                  <input type="number" value={tdsMin} onChange={(e) => setTdsMin(e.target.value)} placeholder="Min Annual" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" value={tdsMax} onChange={(e) => setTdsMax(e.target.value)} placeholder="Max Annual (0=open)" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" step="0.1" value={tdsRate} onChange={(e) => setTdsRate(e.target.value)} placeholder="Rate %" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs" />
                  <button type="button" onClick={handleAddTdsSlab} className="rounded bg-slate-200 dark:bg-slate-800 text-xs font-medium px-2 py-1">+ Slab</button>
                </div>
              )}
              {statDraft.tdsSlabs.length > 0 && (
                <div className="text-[11px] space-y-1">
                  {statDraft.tdsSlabs.map((s) => (
                    <div key={s.id} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 rounded px-2 py-1">
                      <span>[{s.regime}] {formatINR(s.minAnnualInr)} – {s.maxAnnualInr ? formatINR(s.maxAnnualInr) : 'Above'} → {s.ratePct}%</span>
                      {canManage && (
                        <button type="button" onClick={() => setStatDraft({ ...statDraft, tdsSlabs: statDraft.tdsSlabs.filter((x) => x.id !== s.id) })} className="text-red-500">
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Form 16 Checklist */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Form 16 Workflow Checklist — <span className="text-amber-600 font-normal">requires professional validation</span></span>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={statDraft.form16Enabled} onChange={(e) => setStatDraft({ ...statDraft, form16Enabled: e.target.checked })} disabled={!canManage} />
                  Enabled
                </label>
              </div>
              <div className="space-y-1.5">
                {statDraft.form16Checklist.map((item, idx) => (
                  <label key={item.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      disabled={!canManage}
                      onChange={(e) => {
                        const next = [...statDraft.form16Checklist];
                        next[idx] = { ...item, completed: e.target.checked };
                        setStatDraft({ ...statDraft, form16Checklist: next });
                      }}
                    />
                    {item.step}
                  </label>
                ))}
              </div>
            </div>

            {/* CA sign-off attestation */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-wrap items-center gap-3">
              <select
                value={statDraft.validationStatus}
                disabled={!canManage}
                onChange={(e) => setStatDraft({ ...statDraft, validationStatus: e.target.value as 'unvalidated' | 'validated_by_professional' })}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="unvalidated">Not yet validated by CA</option>
                <option value="validated_by_professional">Validated by qualified CA / Payroll Professional</option>
              </select>
              <input
                value={statDraft.validatedByName || ''}
                disabled={!canManage}
                onChange={(e) => setStatDraft({ ...statDraft, validatedByName: e.target.value })}
                placeholder="CA / Firm Name (attestation)"
                className="flex-1 min-w-48 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>
      )}

      {/* Revision history modal */}
      {historyEmp && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Salary Revision History — {historyEmp.employeeName}
              </h3>
              <button type="button" onClick={() => setHistoryEmp(null)} className="text-slate-500 hover:text-slate-900">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {revisions.map((r) => (
                <div key={r.id} className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs space-y-1">
                  <div className="flex justify-between font-medium">
                    <span>Effective {formatDateIndia(r.effectiveFrom)}</span>
                    <span className="font-mono">{formatINR(r.previousAnnualCtcInr)} → {formatINR(r.newAnnualCtcInr)}</span>
                  </div>
                  <p className="text-slate-500">{r.reason}</p>
                  <p className="text-[11px] text-slate-400">Updated by {r.changedByName} on {formatDateIndia(r.createdAt)}</p>
                </div>
              ))}
              {revisions.length === 0 && <p className="text-xs text-slate-400 py-6 text-center">No revisions recorded yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

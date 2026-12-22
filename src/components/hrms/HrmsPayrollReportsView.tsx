import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, limit, onSnapshot, query } from 'firebase/firestore';
import { AlertTriangle, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import {
  buildBankAdviceRows,
  computePayrollReports,
  PAYROLL_VALIDATION_NOTICE,
} from '../../lib/hrmsPayrollEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsPayrollAuditRecord,
  type HrmsPayrollRunLineRecord,
  type HrmsPayrollRunRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsPayrollReportsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  runs: HrmsPayrollRunRecord[];
  auditLogs: HrmsPayrollAuditRecord[];
}

export const HrmsPayrollReportsView: React.FC<HrmsPayrollReportsViewProps> = ({
  company,
  claims,
  currentUser,
  runs,
  auditLogs,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canExport = isAdmin || hasPermission(claims, 'hrms.export') || hasPermission(claims, 'hrms.payroll.manage') || hasPermission(claims, 'hrms.payroll.approve');

  const [selectedRunId, setSelectedRunId] = useState(runs[0]?.id || '');
  const [lines, setLines] = useState<HrmsPayrollRunLineRecord[]>([]);
  const [exportMsg, setExportMsg] = useState('');

  const activeRun = runs.find((r) => r.id === selectedRunId) || runs[0] || null;

  useEffect(() => {
    if (!activeRun) {
      setLines([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, paths.payrollRunLines(activeRun.id)), limit(300)),
      (snap) => setLines(snap.docs.map((d) => ({ ...(d.data() as HrmsPayrollRunLineRecord), id: d.id }))),
      () => setLines([])
    );
    return () => unsub();
  }, [activeRun, paths]);

  const report = useMemo(() => computePayrollReports(lines), [lines]);

  const auditExport = async (action: string, summary: string) => {
    await addDoc(collection(db, paths.payrollAuditLogs), {
      companyId,
      action,
      runId: activeRun?.id,
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      summary,
      createdAt: new Date().toISOString(),
    }).catch(() => {});
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action,
      resourceType: 'hrms_payroll_report',
      resourceId: activeRun?.id || 'all',
      summary,
    });
    setExportMsg('Report exported and logged in the payroll audit trail.');
  };

  const exportRegister = async () => {
    if (!activeRun || !canExport) return;
    downloadExcelWorkbook(
      `Payroll_Register_${activeRun.periodMonth}.xlsx`,
      'Register',
      ['Code', 'Employee', 'Department', 'Cal Days', 'LOP Days', 'Paid Days', 'Gross INR', 'Reimb. INR', 'Deductions INR', 'Net Pay INR', 'Variance INR'],
      lines.map((l) => [
        l.employeeCode, l.employeeName, l.departmentName || '', l.calendarDays, l.lopDays, l.paidDays,
        l.grossEarningsInr, l.reimbursementsInr, l.totalDeductionsInr, l.netPayInr, l.varianceInr,
      ])
    );
    await auditExport('PAYROLL_REGISTER_EXPORTED', `Exported payroll register for ${activeRun.periodMonth}.`);
  };

  const exportBankAdvice = async () => {
    if (!activeRun || !canExport) return;
    downloadExcelWorkbook(
      `Bank_Advice_${activeRun.periodMonth}.xlsx`,
      'BankAdvice',
      ['Period', 'Employee Code', 'Employee Name', 'Bank', 'Account (Masked)', 'IFSC', 'Net Pay INR', 'Mode', 'Narration'],
      buildBankAdviceRows(lines, activeRun.periodMonth)
    );
    await auditExport('PAYROLL_BANK_ADVICE_EXPORTED', `Exported bank transfer advice for ${activeRun.periodMonth}.`);
  };

  const exportStatutory = async () => {
    if (!activeRun || !canExport) return;
    const rows = Object.entries(report.statutoryTotals).map(([code, total]) => [
      activeRun.periodMonth, code, total, 'Requires professional validation (CA)',
    ]);
    downloadExcelWorkbook(
      `Statutory_Summary_${activeRun.periodMonth}.xlsx`,
      'StatutoryDraft',
      ['Period', 'Placeholder Code', 'Total INR', 'Status'],
      rows
    );
    await auditExport('PAYROLL_STATUTORY_SUMMARY_EXPORTED', `Exported draft statutory summary for ${activeRun.periodMonth}.`);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <span><strong>Notice: </strong>{PAYROLL_VALIDATION_NOTICE}</span>
      </div>

      {exportMsg && (
        <div className="rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 px-3.5 py-2 text-xs">
          {exportMsg}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Select Run:</label>
          <select value={activeRun?.id || ''} onChange={(e) => setSelectedRunId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs">
            {runs.length === 0 && <option value="">No payroll runs yet</option>}
            {runs.map((r) => (
              <option key={r.id} value={r.id}>{r.periodMonth} ({r.status.replace('_', ' ')})</option>
            ))}
          </select>
        </div>
        {canExport && activeRun && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportRegister} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Register
            </button>
            <button type="button" onClick={exportBankAdvice} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Bank Advice
            </button>
            <button type="button" onClick={exportStatutory} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 px-3 py-1.5 text-xs font-medium">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Statutory Draft
            </button>
          </div>
        )}
      </div>

      {activeRun && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Headcount cost by department */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Headcount Cost by Department ({activeRun.periodMonth})</h3>
            {report.byDepartment.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No payroll lines in this run.</p>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byDepartment}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(value) => formatINR(Number(value))} />
                    <Bar dataKey="grossInr" name="Gross INR" fill="#0F294A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="netInr" name="Net Pay INR" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Statutory summary placeholders */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Statutory Placeholder Summary
            </h3>
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              All statutory totals below are draft placeholders — requires professional validation.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {Object.entries(report.statutoryTotals).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2.5 flex justify-between">
                  <span className="font-mono text-slate-600 dark:text-slate-300">{k}</span>
                  <span className="font-mono font-semibold">{formatINR(v)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs flex justify-between">
              <span className="text-slate-500">Month-over-Month Variance</span>
              <span className="font-mono font-semibold">
                {activeRun.varianceAmountInr >= 0 ? '+' : ''}{formatINR(activeRun.varianceAmountInr)} ({activeRun.variancePct}%)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Payroll Audit Trail */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Payroll Audit Trail ({auditLogs.length})</h3>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No payroll audit events recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {auditLogs.map((a) => (
              <div key={a.id} className="py-2 text-xs flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 mr-2">{a.action}</span>
                  <span className="text-slate-700 dark:text-slate-300">{a.summary}</span>
                </div>
                <span className="text-[11px] text-slate-400">{a.actorName} · {formatDateIndia(a.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

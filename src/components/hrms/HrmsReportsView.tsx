import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download } from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { computeHrmsReports } from '../../lib/hrmsEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import type {
  HrmsEmployeeDocumentRecord,
  HrmsEmployeeRecord,
  HrmsOnboardingTaskRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsReportsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  employees: HrmsEmployeeRecord[];
  documents: HrmsEmployeeDocumentRecord[];
  onboardingTasks: HrmsOnboardingTaskRecord[];
}

const COLORS = ['#0F294A', '#1D4ED8', '#0284C7', '#059669', '#D97706', '#64748B'];

export const HrmsReportsView: React.FC<HrmsReportsViewProps> = ({
  company,
  claims,
  currentUser,
  employees,
  documents,
  onboardingTasks,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const canView = isAdmin || hasPermission(claims, 'hrms.reports.view');
  const canExport = isAdmin || hasPermission(claims, 'hrms.export');
  const [notice, setNotice] = useState('');

  const report = useMemo(
    () => computeHrmsReports({ employees, documents, onboardingTasks }),
    [employees, documents, onboardingTasks]
  );

  if (!canView) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
        You do not have permission to view HRMS reports.
      </div>
    );
  }

  const handleExport = async () => {
    if (!canExport) return;
    downloadExcelWorkbook(
      `Vakya_HRMS_Report_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Headcount',
      ['Metric', 'Value'],
      [
        ['Active Headcount', report.headcountActive],
        ['Exited Employees', report.headcountExited],
        ['On Probation', report.probationCount],
        ['On Notice', report.onNoticeCount],
        ['Attrition Rate (%)', report.attritionRatePct],
        ['Average Tenure (months)', report.avgTenureMonths],
        ['Probation Due (30d)', report.probationDue.length],
        ['Documents Expiring (30d)', report.expiringDocs.length],
        ['Onboarding Progress (%)', report.onboardingProgressPct],
      ]
    );
    await writeAtsAuditLog({
      companyId: company.companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.report.exported',
      resourceType: 'hrms_report',
      resourceId: 'summary',
      summary: 'Exported HRMS headcount and movement summary report.',
    });
    setNotice('HRMS report exported and recorded in audit log.');
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">HRMS Analytics & Compliance</h3>
        </div>
        {canExport && (
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-white font-medium hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" /> Export Report
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-slate-700 dark:text-slate-200">
          {notice}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Active Headcount', String(report.headcountActive)],
          ['Attrition Rate', `${report.attritionRatePct}%`],
          ['Avg Tenure', `${report.avgTenureMonths} mo`],
          ['Onboarding Progress', `${report.onboardingProgressPct}%`],
          ['On Probation', String(report.probationCount)],
          ['On Notice', String(report.onNoticeCount)],
          ['Probation Due (30d)', String(report.probationDue.length)],
          ['Docs Expiring (30d)', String(report.expiringDocs.length)],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-slate-500">{label}</p>
            <p className="text-xl font-bold text-[#0F294A] dark:text-sky-400 tabular-nums mt-1">{val}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h4 className="font-semibold">Headcount by Department</h4>
          {report.byDepartment.length === 0 ? (
            <p className="py-12 text-center text-slate-500">No data yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.byDepartment}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0F294A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h4 className="font-semibold">Status Distribution</h4>
          {report.byStatus.length === 0 ? (
            <p className="py-12 text-center text-slate-500">No data yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={report.byStatus} dataKey="count" nameKey="name" outerRadius={75} label>
                    {report.byStatus.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 lg:col-span-2">
          <h4 className="font-semibold">Joiners & Leavers by Month</h4>
          {report.monthlyMovements.length === 0 ? (
            <p className="py-10 text-center text-slate-500">No movement data yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={report.monthlyMovements}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line type="monotone" dataKey="joiners" stroke="#059669" strokeWidth={2} />
                  <Line type="monotone" dataKey="leavers" stroke="#DC2626" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Actionable Due Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h4 className="font-semibold">Probation Ending Within 30 Days</h4>
          {report.probationDue.length === 0 ? (
            <p className="text-slate-500 py-3">None due.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.probationDue.map((e) => (
                <div key={e.id} className="py-2 flex justify-between">
                  <span>{e.fullName} ({e.employeeCode})</span>
                  <span className="tabular-nums text-amber-700 dark:text-amber-400">{e.probationEndDate ? formatDateIndia(e.probationEndDate) : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h4 className="font-semibold">Documents Expiring Within 30 Days</h4>
          {report.expiringDocs.length === 0 ? (
            <p className="text-slate-500 py-3">None expiring soon.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.expiringDocs.map((d) => (
                <div key={d.id} className="py-2 flex justify-between">
                  <span className="truncate pr-2">{d.title} ({d.documentType})</span>
                  <span className="tabular-nums text-amber-700 dark:text-amber-400 shrink-0">{d.expiryDate ? formatDateIndia(d.expiryDate) : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

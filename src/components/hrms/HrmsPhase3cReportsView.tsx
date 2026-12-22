import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download } from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { computePhase3cReports } from '../../lib/hrmsPhase3cEngine';
import { formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import type {
  HrmsAssetRecord,
  HrmsCourseAssignmentRecord,
  HrmsExpenseClaimRecord,
  HrmsGoalRecord,
  HrmsHelpdeskTicketRecord,
  HrmsReviewManagerRatingRecord,
  HrmsReviewRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsPhase3cReportsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  goals: HrmsGoalRecord[];
  reviews: HrmsReviewRecord[];
  managerRatings: HrmsReviewManagerRatingRecord[];
  expenses: HrmsExpenseClaimRecord[];
  tickets: HrmsHelpdeskTicketRecord[];
  assets: HrmsAssetRecord[];
  courseAssignments: HrmsCourseAssignmentRecord[];
}

export const HrmsPhase3cReportsView: React.FC<HrmsPhase3cReportsViewProps> = ({
  company,
  claims,
  currentUser,
  goals,
  reviews,
  managerRatings,
  expenses,
  tickets,
  assets,
  courseAssignments,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const canView = isAdmin || hasPermission(claims, 'hrms.reports.view');
  const canExport = isAdmin || hasPermission(claims, 'hrms.export');
  const [notice, setNotice] = useState('');

  const rep = useMemo(
    () =>
      computePhase3cReports({
        goals,
        reviews,
        managerRatings,
        expenses,
        tickets,
        assets,
        courseAssignments,
      }),
    [goals, reviews, managerRatings, expenses, tickets, assets, courseAssignments]
  );

  if (!canView) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
        You do not have permission to view people, expense, and operations reports.
      </div>
    );
  }

  const handleExport = async () => {
    if (!canExport) return;
    downloadExcelWorkbook(
      `Vakya_HRMS_PeopleOps_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Summary',
      ['Metric', 'Value'],
      [
        ['Avg Goal Progress (%)', rep.avgGoalProgressPct],
        ['Review Forms Total', rep.reviewTotal],
        ['Reviews Completed', rep.reviewCompleted],
        ['Review Completion (%)', rep.reviewCompletionPct],
        ['Approved/Paid Expenses (INR)', rep.expenseTotalInr],
        ['Helpdesk Tickets Total', rep.ticketTotal],
        ['Helpdesk SLA Breaches', rep.ticketBreaches],
        ['Assets Total', rep.assetTotal],
        ['Assets Assigned', rep.assetAssigned],
        ['Assets Available', rep.assetAvailable],
        ['Assets In Repair', rep.assetInRepair],
        ['Training Assignments', rep.trainingTotal],
        ['Training Completed', rep.trainingCompleted],
        ['Training Completion (%)', rep.trainingCompletionPct],
      ]
    );
    await writeAtsAuditLog({
      companyId: company.companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.phase3c_reports.exported',
      resourceType: 'hrms_reports',
      resourceId: company.companyId,
      summary: 'Exported Phase 3C people, performance, expense, helpdesk, asset, and learning report to Excel.',
    });
    setNotice('Report exported to Excel and recorded in the audit log.');
    setTimeout(() => setNotice(''), 4000);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            People &amp; Operations Reports
          </h2>
          <p className="text-xs text-slate-500">Performance completion, rating distribution, expenses, helpdesk SLA breaches, assets, and training progress.</p>
        </div>
        {canExport && (
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#173a66]">
            <Download className="h-3.5 w-3.5" /> Export Excel
          </button>
        )}
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Avg Goal Progress', value: `${rep.avgGoalProgressPct}%` },
          { label: 'Review Completion', value: `${rep.reviewCompletionPct}%` },
          { label: 'Approved Expenses', value: formatINR(rep.expenseTotalInr) },
          { label: 'SLA Breaches', value: `${rep.ticketBreaches} / ${rep.ticketTotal}` },
          { label: 'Assets Assigned', value: `${rep.assetAssigned} / ${rep.assetTotal}` },
          { label: 'Training Done', value: `${rep.trainingCompletionPct}%` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <div className="text-[11px] text-slate-500">{k.label}</div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="text-xs font-semibold mb-3">Performance Rating Distribution</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rep.ratingDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="rating" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0F294A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="text-xs font-semibold mb-3">Expenses by Category (INR)</h3>
          {rep.expenseByCategory.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">No expense data yet.</div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rep.expenseByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="amount" fill="#0284c7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="text-xs font-semibold">Expenses by Department &amp; Month</h3>
          {rep.expenseByDepartment.length === 0 ? (
            <p className="text-xs text-slate-400">No department spend recorded.</p>
          ) : (
            <div className="space-y-1 text-xs">
              {rep.expenseByDepartment.map((d) => (
                <div key={d.name} className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-1">
                  <span>{d.name}</span><strong>{formatINR(d.amount)}</strong>
                </div>
              ))}
            </div>
          )}
          {rep.expenseByMonth.length > 0 && (
            <div className="pt-2 space-y-1 text-xs">
              <div className="text-[11px] text-slate-500 font-medium">Monthly Trend</div>
              {rep.expenseByMonth.map((m) => (
                <div key={m.month} className="flex justify-between py-0.5">
                  <span>{m.month}</span><span>{formatINR(m.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="text-xs font-semibold">Helpdesk Volume &amp; Expenses by Employee</h3>
          {rep.ticketByCategory.length === 0 ? (
            <p className="text-xs text-slate-400">No tickets raised yet.</p>
          ) : (
            <div className="space-y-1 text-xs">
              {rep.ticketByCategory.map((t) => (
                <div key={t.name} className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-1">
                  <span>{t.name} Tickets</span><strong>{t.count}</strong>
                </div>
              ))}
            </div>
          )}
          {rep.expenseByEmployee.length > 0 && (
            <div className="pt-2 space-y-1 text-xs">
              <div className="text-[11px] text-slate-500 font-medium">Top Employee Reimbursements</div>
              {rep.expenseByEmployee.slice(0, 6).map((e) => (
                <div key={e.name} className="flex justify-between py-0.5">
                  <span>{e.name}</span><span>{formatINR(e.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

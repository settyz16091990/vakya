import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download } from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import {
  computeAttendanceReport,
  computeLeaveReport,
  computeTimesheetReport,
} from '../../lib/hrmsPhase3bEngine';
import { hasPermission } from '../../lib/permissions';
import type {
  HrmsAttendanceRecord,
  HrmsLeaveBalanceRecord,
  HrmsLeaveRequestRecord,
  HrmsTimesheetRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsPhase3bReportsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  attendance: HrmsAttendanceRecord[];
  leaveBalances: HrmsLeaveBalanceRecord[];
  leaveRequests: HrmsLeaveRequestRecord[];
  timesheets: HrmsTimesheetRecord[];
}

export const HrmsPhase3bReportsView: React.FC<HrmsPhase3bReportsViewProps> = ({
  company,
  claims,
  currentUser,
  attendance,
  leaveBalances,
  leaveRequests,
  timesheets,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const canView = isAdmin || hasPermission(claims, 'hrms.reports.view');
  const canExport = isAdmin || hasPermission(claims, 'hrms.export');
  const [notice, setNotice] = useState('');

  const attReport = useMemo(() => computeAttendanceReport(attendance), [attendance]);
  const leaveReport = useMemo(() => computeLeaveReport(leaveBalances, leaveRequests), [leaveBalances, leaveRequests]);
  const tsReport = useMemo(() => computeTimesheetReport(timesheets), [timesheets]);

  if (!canView) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
        You do not have permission to view attendance, leave, and timesheet reports.
      </div>
    );
  }

  const handleExport = async () => {
    if (!canExport) return;
    downloadExcelWorkbook(
      `Vakya_HRMS_TimeLeave_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Summary',
      ['Metric', 'Value'],
      [
        ['Present Days', attReport.present],
        ['Work From Home Days', attReport.wfh],
        ['Half Days', attReport.halfDay],
        ['Absent Days', attReport.absent],
        ['Late Arrivals', attReport.lateCount],
        ['Early Exits', attReport.earlyExitCount],
        ['Missing Check-Outs', attReport.missingOutCount],
        ['Overtime Hours', attReport.totalOvertimeHours],
        ['Approved LOP Days', leaveReport.lopDays],
        ['Pending Leave Requests', leaveReport.pendingCount],
        ['Total Timesheet Hours', tsReport.totalHours],
        ['Billable Timesheet Hours', tsReport.billableHours],
        ['Billable Utilisation (%)', tsReport.billablePct],
      ]
    );
    await writeAtsAuditLog({
      companyId: company.companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.time_leave_report.exported',
      resourceType: 'hrms_report',
      resourceId: 'time_leave',
      summary: 'Exported attendance, leave, and timesheet utilisation report.',
    });
    setNotice('Report exported and recorded in the audit log.');
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#0F294A] dark:text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Attendance, Leave & Timesheet Reports</h3>
        </div>
        {canExport && (
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-medium">
            <Download className="w-3.5 h-3.5" /> Export Excel
          </button>
        )}
      </div>

      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-3 py-2">{notice}</div>}

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Present', value: attReport.present },
          { label: 'WFH', value: attReport.wfh },
          { label: 'Late Comers', value: attReport.lateCount },
          { label: 'Absent', value: attReport.absent },
          { label: 'Overtime (hrs)', value: attReport.totalOvertimeHours },
          { label: 'LOP Days', value: leaveReport.lopDays },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500">{k.label}</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h4 className="text-sm font-semibold mb-3">Leave Utilisation by Type</h4>
          {leaveReport.byType.length === 0 ? (
            <p className="text-slate-500 py-8 text-center">No leave balances yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={leaveReport.byType}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="code" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="used" name="Used" fill="#0F294A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="available" name="Available" fill="#0284C7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h4 className="text-sm font-semibold mb-3">
            Timesheet Utilisation ({tsReport.billablePct}% Billable)
          </h4>
          {tsReport.byProject.length === 0 ? (
            <p className="text-slate-500 py-8 text-center">No timesheet hours logged yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tsReport.byProject}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="billable" name="Billable" fill="#059669" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="nonBillable" name="Non-billable" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Top Late Comers */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
        <h4 className="text-sm font-semibold">Frequent Late Arrivals</h4>
        {attReport.topLateComers.length === 0 ? (
          <p className="text-slate-500">No late arrivals recorded.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {attReport.topLateComers.map((item) => (
              <div key={item.employeeName} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between">
                <span className="font-medium">{item.employeeName}</span>
                <span className="text-amber-700 font-semibold">{item.count} late</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

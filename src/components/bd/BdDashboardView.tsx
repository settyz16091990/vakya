import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, setDoc } from 'firebase/firestore';
import { FileSpreadsheet, Target } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { computeBdDashboardStats, maskMobileNumber } from '../../lib/bdEngine';
import { formatDateTimeIST } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  bdPaths,
  type BdBatchRecord,
  type BdCallLogRecord,
  type BdLeadRecord,
  type BdTargetRecord,
} from '../../types/bd';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface BdDashboardViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  leads: BdLeadRecord[];
  calls: BdCallLogRecord[];
  batches: BdBatchRecord[];
  targets: BdTargetRecord[];
  teamMembers: CompanyUserRecord[];
  onDrillDownMember: (uid: string) => void;
}

export const BdDashboardView: React.FC<BdDashboardViewProps> = ({
  company,
  claims,
  currentUser,
  leads,
  calls,
  batches,
  targets,
  teamMembers,
  onDrillDownMember,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => bdPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canSetTargets = isAdmin || hasPermission(claims, 'bd.targets.manage');
  const canExport = isAdmin || hasPermission(claims, 'bd.leads.export');

  const [filterMember, setFilterMember] = useState('');
  const [filterBatch, setFilterBatch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [targetEditMsg, setTargetEditMsg] = useState('');

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (filterMember && l.assigneeId !== filterMember && l.ownerId !== filterMember) return false;
      if (filterBatch && l.batchId !== filterBatch) return false;
      if (dateFrom && (l.createdAt || '').slice(0, 10) < dateFrom) return false;
      if (dateTo && (l.createdAt || '').slice(0, 10) > dateTo) return false;
      return true;
    });
  }, [leads, filterMember, filterBatch, dateFrom, dateTo]);

  const filteredCalls = useMemo(() => {
    const leadIds = new Set(filteredLeads.map((l) => l.id));
    return calls.filter((c) => {
      if (filterMember && c.calledByUid !== filterMember) return false;
      if (filterBatch && !leadIds.has(c.leadId)) return false;
      if (dateFrom && (c.calledAt || '').slice(0, 10) < dateFrom) return false;
      if (dateTo && (c.calledAt || '').slice(0, 10) > dateTo) return false;
      return true;
    });
  }, [calls, filteredLeads, filterMember, filterBatch, dateFrom, dateTo]);

  const stats = useMemo(() => {
    const membersWithTargets = teamMembers.map((m) => ({
      uid: m.uid,
      name: m.name,
      dailyTarget: targets.find((t) => t.userUid === m.uid)?.dailyCallTarget || 40,
    }));
    return computeBdDashboardStats({
      leads: filteredLeads,
      calls: filteredCalls,
      members: membersWithTargets,
    });
  }, [filteredLeads, filteredCalls, teamMembers, targets]);

  const handleSaveTarget = async (m: CompanyUserRecord, value: number) => {
    if (!canSetTargets) return;
    const clean = Math.max(1, Math.min(500, Math.round(value) || 40));
    try {
      await setDoc(doc(db, paths.targetDoc(m.uid)), {
        id: m.uid,
        companyId,
        userUid: m.uid,
        userName: m.name,
        dailyCallTarget: clean,
        updatedByUid: currentUser.uid,
        updatedAt: new Date().toISOString(),
      });
      setTargetEditMsg(`Updated daily target for ${m.name} to ${clean} calls/day.`);
    } catch {
      setTargetEditMsg('Could not update target.');
    }
  };

  const handleExport = async () => {
    downloadExcelWorkbook(
      `BD_Report_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Leads',
      ['Company', 'Contact', 'Mobile', 'City', 'State', 'Stage', 'Attempts', 'Last Outcome / Reason', 'Next Follow-up', 'Assignee'],
      filteredLeads.map((l) => [
        l.companyName,
        l.contactName,
        maskMobileNumber(l.mobileNumber, canExport),
        l.city || '',
        l.state || '',
        l.stage,
        l.attemptCount,
        l.lastOutcome || l.lastNotAnsweredReason || '',
        l.nextFollowUpAt ? formatDateTimeIST(l.nextFollowUpAt) : '',
        l.assigneeName || 'Unassigned',
      ])
    );
    await addDoc(collection(db, paths.auditLogs), {
      companyId,
      action: 'BD_DASHBOARD_EXPORTED',
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      summary: `Exported ${filteredLeads.length} BD leads (${canExport ? 'full mobile' : 'masked mobile'}).`,
      createdAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const ansPie = [
    { name: 'Answered', value: stats.cards.answeredCalls, color: '#059669' },
    { name: 'Not Answered', value: stats.cards.notAnsweredCalls, color: '#D97706' },
  ];

  const kpiCards = [
    { label: 'Leads Assigned', value: stats.cards.leadsAssigned },
    { label: 'Not Yet Called', value: stats.cards.notYetCalled },
    { label: 'Calls Made', value: stats.cards.callsMade },
    { label: 'Answered', value: stats.cards.answeredCalls },
    { label: 'Not Answered', value: stats.cards.notAnsweredCalls },
    { label: 'Interested', value: stats.cards.interested },
    { label: 'Not Interested', value: stats.cards.notInterested },
    { label: 'Call Backs', value: stats.cards.callBacks },
    { label: 'Follow-ups Due', value: stats.cards.followUpsDue },
    { label: 'Overdue', value: stats.cards.overdue },
    { label: 'Meetings', value: stats.cards.meetings },
    { label: 'Req. Received', value: stats.cards.requirementsReceived },
    { label: 'Converted', value: stats.cards.converted },
  ];

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-end justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">From Date</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">To Date</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Team Member</label>
            <select value={filterMember} onChange={(e) => setFilterMember(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
              <option value="">All Members</option>
              {teamMembers.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Batch</label>
            <select value={filterBatch} onChange={(e) => setFilterBatch(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
              <option value="">All Batches</option>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        </div>
        <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
          <FileSpreadsheet className="h-3.5 w-3.5" /> Export {canExport ? '' : '(Masked)'}
        </button>
      </div>

      {targetEditMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 text-xs">
          {targetEditMsg}
        </div>
      )}

      {/* 13 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {kpiCards.map((c) => (
          <div key={c.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">{c.label}</p>
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{c.value}</p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">Calls Per Day</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.callsPerDay}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="answered" stackId="a" name="Answered" fill="#059669" />
                <Bar dataKey="notAnswered" stackId="a" name="Not Answered" fill="#D97706" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">Answered vs Not Answered</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={ansPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72}>
                  {ansPie.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">Acquisition Funnel</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.funnel} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="stage" width={72} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0F294A" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Team Table with Daily Target Progress */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Target className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Team Performance & Daily Targets</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
              <tr>
                <th className="text-left px-4 py-2 font-medium">Member</th>
                <th className="text-right px-3 py-2 font-medium">Today / Target</th>
                <th className="text-right px-3 py-2 font-medium">Week</th>
                <th className="text-right px-3 py-2 font-medium">Month</th>
                <th className="text-right px-3 py-2 font-medium">Ans %</th>
                <th className="text-right px-3 py-2 font-medium">Not Ans %</th>
                <th className="text-right px-3 py-2 font-medium">Interested</th>
                <th className="text-right px-3 py-2 font-medium">Due / Overdue</th>
                <th className="text-right px-3 py-2 font-medium">Meetings</th>
                <th className="text-right px-3 py-2 font-medium">Converted</th>
                <th className="text-left px-3 py-2 font-medium">Last Activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.teamRows.map((row) => {
                const memberObj = teamMembers.find((m) => m.uid === row.uid);
                const pct = Math.min(100, Math.round((row.callsToday / Math.max(1, row.dailyTarget)) * 100));
                return (
                  <tr key={row.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <button type="button" onClick={() => onDrillDownMember(row.uid)} className="font-semibold text-[#0F294A] dark:text-sky-400 hover:underline">
                        {row.name}
                      </button>
                      <div className="text-[10px] text-slate-500">{row.leadsCount} leads</div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5 font-mono">
                        <span>{row.callsToday} /</span>
                        {canSetTargets && memberObj ? (
                          <input
                            type="number"
                            min={1}
                            max={500}
                            defaultValue={row.dailyTarget}
                            onBlur={(e) => handleSaveTarget(memberObj, Number(e.target.value))}
                            className="w-12 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1 py-0.5 text-right text-[11px]"
                          />
                        ) : (
                          <span>{row.dailyTarget}</span>
                        )}
                      </div>
                      <div className="w-24 ml-auto h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 mt-1 overflow-hidden">
                        <div className="h-full bg-emerald-600" style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{row.callsWeek}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{row.callsMonth}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-700">{row.answeredPct}%</td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">{row.notAnsweredPct}%</td>
                    <td className="px-3 py-2.5 text-right font-mono">{row.interested}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{row.pendingFollowUps} / <span className="text-red-600">{row.overdueFollowUps}</span></td>
                    <td className="px-3 py-2.5 text-right font-mono">{row.meetings}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">{row.conversions}</td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-500">{row.lastActivity ? formatDateTimeIST(row.lastActivity) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Answered Outcome Breakdown</h3>
          {stats.answeredBreakdown.length === 0 ? (
            <p className="text-slate-400 py-4 text-center">No answered calls yet.</p>
          ) : (
            stats.answeredBreakdown.map((item) => (
              <div key={item.name} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>{item.name}</span>
                <span className="font-mono font-semibold">{item.count}</span>
              </div>
            ))
          )}
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Not Answered Reason Breakdown</h3>
          {stats.notAnsweredBreakdown.length === 0 ? (
            <p className="text-slate-400 py-4 text-center">No unanswered calls yet.</p>
          ) : (
            stats.notAnsweredBreakdown.map((item) => (
              <div key={item.name} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>{item.name}</span>
                <span className="font-mono font-semibold">{item.count}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

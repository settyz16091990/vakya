import React, { useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Plus, Trophy } from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { computeCrmForecastAndReports, getPeriodKey } from '../../lib/crmEngine';
import { formatINR } from '../../lib/indiaFormat';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmActivityRecord,
  type CrmContactRecord,
  type CrmDealRecord,
  type CrmInvoiceRecord,
  type CrmLeadRecord,
  type CrmQuoteRecord,
  type CrmSettingsRecord,
  type CrmTargetRecord,
} from '../../types/crm';
import type { CompanyUserRecord } from '../../types/vakya';

interface CrmDashboardAndTargetsViewProps {
  mode: 'dashboard' | 'targets';
  companyId: string;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  canExport: boolean;
  canManageTargets: boolean;
  accounts: CrmAccountRecord[];
  contacts: CrmContactRecord[];
  leads: CrmLeadRecord[];
  deals: CrmDealRecord[];
  quotes: CrmQuoteRecord[];
  invoices: CrmInvoiceRecord[];
  activities: CrmActivityRecord[];
  targets: CrmTargetRecord[];
  users: CompanyUserRecord[];
  settings: CrmSettingsRecord;
  onUpdateSettings: (patch: Partial<CrmSettingsRecord>) => Promise<void>;
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmDashboardAndTargetsView: React.FC<CrmDashboardAndTargetsViewProps> = ({
  mode,
  companyId,
  currentUser,
  readOnly,
  canExport,
  canManageTargets,
  accounts,
  contacts,
  leads,
  deals,
  quotes,
  invoices,
  activities,
  targets,
  users,
  settings,
  onUpdateSettings,
  onAudit,
}) => {
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [periodType, setPeriodType] = useState<'monthly' | 'quarterly'>('monthly');
  const [scopeType, setScopeType] = useState<'rep' | 'team' | 'company'>('rep');
  const [scopeId, setScopeId] = useState(currentUser.uid);
  const [targetAmt, setTargetAmt] = useState('');

  const members = useMemo(
    () => users.filter((u) => u.status === 'active').map((u) => ({ uid: u.uid, name: u.name })),
    [users]
  );

  const stats = useMemo(
    () =>
      computeCrmForecastAndReports({
        accounts,
        contacts,
        leads,
        deals,
        quotes,
        invoices,
        activities,
        targets,
        members,
        stalledDealDays: settings.stalledDealDays,
      }),
    [accounts, contacts, leads, deals, quotes, invoices, activities, targets, members, settings.stalledDealDays]
  );

  const handleSaveTarget = async () => {
    const amount = Number(targetAmt);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const periodKey = getPeriodKey(new Date(), periodType);
    const id = `${periodType}_${periodKey}_${scopeType}_${scopeType === 'company' ? 'company' : scopeId}`;
    const label = scopeType === 'company' ? 'Company Total' : members.find((m) => m.uid === scopeId)?.name || scopeId;
    await setDoc(doc(db, paths.targetDoc(id)), {
      id,
      companyId,
      periodType,
      periodKey,
      scopeType,
      scopeId: scopeType === 'company' ? 'company' : scopeId,
      scopeLabel: label,
      targetAmountInr: amount,
      updatedByUid: currentUser.uid,
      updatedAt: new Date().toISOString(),
    } satisfies CrmTargetRecord);
    onAudit('CRM_TARGET_SAVED', `Set ${periodType} target of ${formatINR(amount)} for ${label}.`, id);
    setTargetAmt('');
  };

  if (mode === 'targets') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-slate-500">Total Open Pipeline</div>
            <div className="text-lg font-bold mt-1">{formatINR(stats.kpis.totalPipelineInr)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-slate-500">Weighted Forecast</div>
            <div className="text-lg font-bold text-indigo-600 dark:text-indigo-400 mt-1">{formatINR(stats.kpis.weightedForecastInr)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-slate-500">Closed Won Revenue</div>
            <div className="text-lg font-bold text-emerald-600 mt-1">{formatINR(stats.kpis.wonRevenueInr)}</div>
          </div>
        </div>

        {!readOnly && canManageTargets && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold">Set Target</div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={settings.showLeaderboard} onChange={(e) => void onUpdateSettings({ showLeaderboard: e.target.checked })} />
                <span>Show Rep Leaderboard</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select value={periodType} onChange={(e) => setPeriodType(e.target.value as 'monthly' | 'quarterly')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="monthly">Monthly ({getPeriodKey(new Date(), 'monthly')})</option>
                <option value="quarterly">Quarterly ({getPeriodKey(new Date(), 'quarterly')})</option>
              </select>
              <select value={scopeType} onChange={(e) => setScopeType(e.target.value as 'rep' | 'team' | 'company')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="rep">Sales Rep</option>
                <option value="team">Team</option>
                <option value="company">Company</option>
              </select>
              {scopeType === 'rep' ? (
                <select value={scopeId} onChange={(e) => setScopeId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                  {members.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
                </select>
              ) : (
                <input value={scopeType === 'company' ? 'Company Total' : scopeId} disabled={scopeType === 'company'} onChange={(e) => setScopeId(e.target.value)} placeholder="Team ID" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              )}
              <div className="flex gap-2">
                <input type="number" min={1} value={targetAmt} onChange={(e) => setTargetAmt(e.target.value)} placeholder="Target ₹" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <button type="button" onClick={() => void handleSaveTarget()} className="px-3 py-2 rounded-lg bg-indigo-600 text-white font-semibold shrink-0"><Plus className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
        )}

        {settings.showLeaderboard && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 text-xs font-bold flex items-center gap-2"><Trophy className="h-4 w-4 text-amber-500" /> Achievement & Leaderboard</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
                <tr><th className="p-3">Rep</th><th className="p-3 text-right">Target</th><th className="p-3 text-right">Won Revenue</th><th className="p-3 text-right">Forecast</th><th className="p-3 text-right">Achievement</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.repPerformance.map((r) => (
                  <tr key={r.uid}>
                    <td className="p-3 font-semibold">{r.name}</td>
                    <td className="p-3 text-right">{r.targetInr > 0 ? formatINR(r.targetInr) : '—'}</td>
                    <td className="p-3 text-right font-semibold text-emerald-600">{formatINR(r.wonRevenueInr)}</td>
                    <td className="p-3 text-right">{formatINR(r.weightedForecastInr)}</td>
                    <td className="p-3 text-right font-bold">{r.targetInr > 0 ? `${r.achievementPct}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {canExport && (
          <button type="button" onClick={() => {
            downloadExcelWorkbook(
              'crm_report.xlsx',
              'Pipeline',
              ['Stage', 'Open Deals', 'Value (INR)', 'Weighted (INR)'],
              stats.pipelineByStage.map((s) => [s.stage, s.count, s.valueInr, s.weightedInr])
            );
            onAudit('CRM_REPORT_EXPORTED', 'Exported CRM pipeline & forecast report.');
          }} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5">
            <Download className="h-3.5 w-3.5" /> Export Report
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        {[
          ['Open Pipeline', formatINR(stats.kpis.totalPipelineInr)],
          ['Weighted Forecast', formatINR(stats.kpis.weightedForecastInr)],
          ['Win Rate', `${stats.kpis.winRatePct}%`],
          ['Avg Deal Size', formatINR(stats.kpis.avgDealSizeInr)],
          ['Avg Sales Cycle', `${stats.kpis.avgSalesCycleDays} days`],
          ['Stalled Deals', String(stats.kpis.stalledDealsCount)],
          ['Pending Approvals', String(stats.kpis.pendingQuoteApprovals)],
          ['Overdue Activities', String(stats.kpis.overdueActivitiesCount)],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <div className="text-[11px] text-slate-500">{label}</div>
            <div className="text-base font-bold mt-0.5">{val}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold mb-3">Pipeline Value by Stage (INR)</div>
          <div className="h-56">
            {stats.pipelineByStage.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No open deals yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.pipelineByStage}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v) => formatINR(Number(v))} />
                  <Bar dataKey="valueInr" name="Pipeline" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="weightedInr" name="Weighted" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold mb-3">Lead Source Performance</div>
          <div className="h-56">
            {stats.leadSourcePerformance.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No leads captured yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.leadSourcePerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="source" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="leads" name="Leads" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="converted" name="Converted" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="font-bold mb-2">Revenue by Customer (Invoiced)</div>
          {stats.revenueByCustomer.length === 0 ? <p className="text-slate-500">No invoiced revenue yet.</p> : (
            <div className="space-y-1.5">
              {stats.revenueByCustomer.slice(0, 6).map((c) => (
                <div key={c.accountName} className="flex justify-between">
                  <span className="truncate">{c.accountName}</span>
                  <span className="font-semibold">{formatINR(c.invoicedInr)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="font-bold mb-2">Revenue by Product</div>
          {stats.revenueByProduct.length === 0 ? <p className="text-slate-500">No product revenue yet.</p> : (
            <div className="space-y-1.5">
              {stats.revenueByProduct.slice(0, 6).map((p) => (
                <div key={p.sku} className="flex justify-between">
                  <span className="truncate">{p.name} ({p.qty})</span>
                  <span className="font-semibold">{formatINR(p.revenueInr)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

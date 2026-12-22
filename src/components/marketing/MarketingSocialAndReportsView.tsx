import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, updateDoc } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarDays, Download, Plus, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { computeMarketingReports } from '../../lib/marketingEngine';
import { hasPermission } from '../../lib/permissions';
import {
  MARKETING_SOCIAL_PLATFORMS,
  marketingPaths,
  type MarketingCampaignRecord,
  type MarketingFormRecord,
  type MarketingLeadRecord,
  type MarketingSequenceRecord,
  type MarketingSocialPlatform,
  type MarketingSocialPostRecord,
  type MarketingSocialStatus,
  type MarketingSpendRecord,
} from '../../types/marketing';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface Props {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  leads: MarketingLeadRecord[];
  campaigns: MarketingCampaignRecord[];
  spend: MarketingSpendRecord[];
  sequences: MarketingSequenceRecord[];
  forms: MarketingFormRecord[];
  socialPosts: MarketingSocialPostRecord[];
  mode: 'social' | 'reports';
}

const SOCIAL_STATUSES: MarketingSocialStatus[] = ['Idea', 'Draft', 'Approved', 'Scheduled', 'Published'];

export const MarketingSocialAndReportsView: React.FC<Props> = ({
  company,
  claims,
  currentUser,
  readOnly,
  leads,
  campaigns,
  spend,
  sequences,
  forms,
  socialPosts,
  mode,
}) => {
  const companyId = company.companyId;
  const p = marketingPaths(companyId);
  const canManageContent = !readOnly && hasPermission(claims, 'marketing.content.manage');
  const canExport = hasPermission(claims, 'marketing.export');

  const [postForm, setPostForm] = useState({
    title: '',
    platform: 'LinkedIn' as MarketingSocialPlatform,
    scheduledDate: new Date().toISOString().slice(0, 10),
    caption: '',
    assetUrl: '',
    status: 'Idea' as MarketingSocialStatus,
  });
  const [monthKey, setMonthKey] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');

  const report = useMemo(
    () =>
      computeMarketingReports({
        leads,
        campaigns,
        spend,
        sequences,
        forms,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        channelFilter,
        ownerFilter,
      }),
    [leads, campaigns, spend, sequences, forms, dateFrom, dateTo, channelFilter, ownerFilter]
  );

  const handleAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageContent || !postForm.title.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.socialPosts), {
      companyId,
      title: postForm.title.trim(),
      platform: postForm.platform,
      status: postForm.status,
      scheduledDate: postForm.scheduledDate,
      caption: postForm.caption.trim(),
      assetUrl: postForm.assetUrl.trim() || undefined,
      ownerId: currentUser.uid,
      ownerName: currentUser.name,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setPostForm({ ...postForm, title: '', caption: '', assetUrl: '' });
  };

  const handlePostStatus = async (post: MarketingSocialPostRecord, status: MarketingSocialStatus) => {
    if (!canManageContent) return;
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, p.socialPostDoc(post.id)), {
      status,
      approvedByUid: status === 'Approved' ? currentUser.uid : post.approvedByUid,
      approvedByName: status === 'Approved' ? currentUser.name : post.approvedByName,
      publishedAt: status === 'Published' ? nowIso : post.publishedAt,
      updatedAt: nowIso,
    });
  };

  const handleExportReport = async () => {
    if (!canExport) return;
    const headers = ['Lead Name', 'Company', 'Email', 'Phone', 'Source', 'Campaign', 'Stage', 'Score', 'DPDP Consent', 'DNC', 'Owner', 'Created'];
    const rows = leads.map((l) => [
      l.fullName,
      l.companyName || '',
      l.email || '',
      l.phone || '',
      l.source,
      l.attribution?.utmCampaign || l.attribution?.campaignName || '',
      l.stage,
      l.score,
      l.dpdpConsentGranted ? 'Yes' : 'No',
      l.doNotContact ? 'Yes' : 'No',
      l.ownerName || l.ownerId,
      formatDateIndia(l.createdAt),
    ]);
    downloadExcelWorkbook(`${company.name.replace(/\s+/g, '_')}_Marketing_Report.xlsx`, 'Marketing Leads', headers, rows);
    await addDoc(collection(db, p.audit), {
      companyId,
      action: 'marketing.export',
      entityType: 'report',
      entityId: `exp_${Date.now()}`,
      summary: `Exported ${rows.length} marketing lead row(s) to Excel.`,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      createdAt: new Date().toISOString(),
    });
  };

  if (mode === 'social') {
    const [yr, mo] = monthKey.split('-').map(Number);
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const firstWeekday = new Date(yr, mo - 1, 1).getDay();
    const monthPosts = socialPosts.filter((sp) => sp.scheduledDate?.startsWith(monthKey));

    return (
      <div className="space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-1.5"><CalendarDays className="h-4 w-4" /> Social Content Calendar (Manual Publishing)</h3>
            <p className="text-slate-500">Plan, review, approve, and schedule posts by platform. Publishing is manual.</p>
          </div>
          <input type="month" value={monthKey} onChange={(e) => setMonthKey(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5" />
        </div>

        {canManageContent && (
          <form onSubmit={handleAddPost} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-6 gap-2.5">
            <input required placeholder="Post title" value={postForm.title} onChange={(e) => setPostForm({ ...postForm, title: e.target.value })} className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <select value={postForm.platform} onChange={(e) => setPostForm({ ...postForm, platform: e.target.value as MarketingSocialPlatform })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
              {MARKETING_SOCIAL_PLATFORMS.map((pl) => <option key={pl} value={pl}>{pl}</option>)}
            </select>
            <input type="date" value={postForm.scheduledDate} onChange={(e) => setPostForm({ ...postForm, scheduledDate: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2" />
            <input placeholder="Asset URL (optional)" value={postForm.assetUrl} onChange={(e) => setPostForm({ ...postForm, assetUrl: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white inline-flex items-center justify-center gap-1"><Plus className="h-3.5 w-3.5" /> Add Post</button>
            <input placeholder="Caption / copy notes" value={postForm.caption} onChange={(e) => setPostForm({ ...postForm, caption: e.target.value })} className="md:col-span-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
          </form>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 overflow-x-auto">
          <div className="grid grid-cols-7 gap-1 min-w-[680px]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="text-center font-medium text-slate-500 py-1">{d}</div>
            ))}
            {Array.from({ length: firstWeekday }).map((_, i) => <div key={`empty-${i}`} className="h-20 rounded bg-slate-50/50 dark:bg-slate-800/20" />)}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const ymd = `${monthKey}-${String(day).padStart(2, '0')}`;
              const dayPosts = monthPosts.filter((sp) => sp.scheduledDate === ymd);
              return (
                <div key={ymd} className="min-h-20 rounded border border-slate-200/80 dark:border-slate-800 p-1.5 space-y-1">
                  <div className="text-[10px] font-semibold text-slate-500">{day}</div>
                  {dayPosts.map((sp) => (
                    <div key={sp.id} className="rounded bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-1 text-[10px] leading-tight">
                      <div className="font-semibold text-indigo-800 dark:text-indigo-200 truncate">{sp.platform}: {sp.title}</div>
                      <div className="text-slate-500">{sp.status}</div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {socialPosts.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-left">Post</th>
                  <th className="px-3 py-2 text-left">Platform</th>
                  <th className="px-3 py-2 text-left">Date</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {socialPosts.map((sp) => (
                  <tr key={sp.id}>
                    <td className="px-3 py-2 font-medium">{sp.title}</td>
                    <td className="px-3 py-2">{sp.platform}</td>
                    <td className="px-3 py-2">{formatDateIndia(sp.scheduledDate)}</td>
                    <td className="px-3 py-2">
                      <select disabled={!canManageContent} value={sp.status} onChange={(e) => handlePostStatus(sp, e.target.value as MarketingSocialStatus)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]">
                        {SOCIAL_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canManageContent && <button onClick={() => deleteDoc(doc(db, p.socialPostDoc(sp.id)))} className="text-slate-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  const sources = Array.from(new Set(leads.map((l) => l.source))).filter(Boolean);
  const owners = Array.from(new Map(leads.map((l) => [l.ownerId, l.ownerName || l.ownerId])).entries());

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5" />
          <span className="text-slate-400">to</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5" />
          <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
            <option value="all">All sources</option>
            {sources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
            <option value="all">All owners</option>
            {owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        {canExport && (
          <button onClick={handleExportReport} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-medium hover:bg-slate-50">
            <Download className="h-3.5 w-3.5" /> Export Excel
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Leads', value: report.kpis.totalLeads },
          { label: 'Qualified', value: report.kpis.qualifiedLeads },
          { label: 'Converted', value: report.kpis.convertedLeads },
          { label: 'Spend', value: formatINR(report.kpis.totalSpendInr) },
          { label: 'CPL', value: formatINR(report.kpis.cpl) },
          { label: 'CPQL', value: formatINR(report.kpis.cpql) },
          { label: 'Cost / Conv.', value: formatINR(report.kpis.cpc) },
          { label: 'ROI / ROAS', value: `${report.kpis.roiPct}% / ${report.kpis.roas}x` },
          { label: 'Avg Response SLA', value: `${report.kpis.avgResponseMins}m (${report.kpis.slaBreachedCount} breached)` },
          { label: 'Avg Time to Convert', value: `${report.kpis.avgTimeToConvertDays}d` },
          { label: 'Email Open Rate', value: `${report.kpis.emailOpenRatePct}%` },
          { label: 'Email Click Rate', value: `${report.kpis.emailClickRatePct}%` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500">{k.label}</div>
            <div className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">{k.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h4 className="text-sm font-semibold mb-3">Conversion Funnel</h4>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.funnel}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h4 className="text-sm font-semibold mb-3">Lead Score Distribution</h4>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.scoreDistribution}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="band" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0d9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[
          { title: 'Leads by Source', items: report.bySource },
          { title: 'Leads by Campaign', items: report.byCampaign },
          { title: 'Leads by Medium / Owner', items: [...report.byMedium.slice(0, 4), ...report.byOwner.slice(0, 4)] },
        ].map((box) => (
          <div key={box.title} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <h4 className="text-sm font-semibold">{box.title}</h4>
            {box.items.length === 0 ? <p className="text-slate-500 py-3">No data in range.</p> : box.items.map((row, idx) => (
              <div key={`${row.name}-${idx}`} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span className="truncate">{row.name}</span>
                <span className="font-semibold">{row.count}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      {report.formPerformance.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 overflow-x-auto">
          <h4 className="text-sm font-semibold mb-3">Form Performance</h4>
          <table className="min-w-full">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 text-left">Form</th>
                <th className="px-3 py-2 text-right">Submissions</th>
                <th className="px-3 py-2 text-right">Spam Blocked</th>
                <th className="px-3 py-2 text-right">Qualified</th>
                <th className="px-3 py-2 text-right">Qual. Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.formPerformance.map((fp) => (
                <tr key={fp.formId}>
                  <td className="px-3 py-2 font-medium">{fp.name}</td>
                  <td className="px-3 py-2 text-right">{fp.submissions}</td>
                  <td className="px-3 py-2 text-right text-amber-600">{fp.spamBlocked}</td>
                  <td className="px-3 py-2 text-right">{fp.qualified}</td>
                  <td className="px-3 py-2 text-right">{fp.qualificationRatePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
import {
  formatDateTimeIst,
  getIstDatePresetRange,
} from '../../lib/atsPhase2bEngine';
import { computeAtsReports } from '../../lib/atsReportsEngine';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { formatIndianNumber } from '../../lib/indiaFormat';
import { DEFAULT_ATS_PIPELINE_STAGES } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import type {
  AtsClientRecord,
  AtsDateRangePreset,
  AtsInterviewRecord,
  AtsPlacementRecord,
  AtsRequirementRecord,
  AtsSettingsRecord,
  AtsSubmissionRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface AtsReportsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  requirements: AtsRequirementRecord[];
  submissions: AtsSubmissionRecord[];
  interviews: AtsInterviewRecord[];
  placements: AtsPlacementRecord[];
  clients: AtsClientRecord[];
  settings?: AtsSettingsRecord | null;
}

const CHART_COLORS = ['#0F294A', '#1D4ED8', '#0284C7', '#059669', '#D97706', '#64748B'];

export const AtsReportsView: React.FC<AtsReportsViewProps> = ({
  company,
  claims,
  currentUser,
  requirements,
  submissions,
  interviews,
  placements,
  clients,
  settings,
}) => {
  const canView =
    hasPermission(claims, 'ats.reports.view') ||
    hasPermission(claims, 'shared.reports.view') ||
    hasPermission(claims, 'ats.submissions.view');
  const canExport =
    hasPermission(claims, 'ats.reports.export') ||
    hasPermission(claims, 'ats.candidates.export') ||
    hasPermission(claims, 'sensitive.export_data');

  const [preset, setPreset] = useState<AtsDateRangePreset>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [recruiterUid, setRecruiterUid] = useState('');
  const [clientId, setClientId] = useState('');
  const [requirementId, setRequirementId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const pipelineStages = useMemo(
    () =>
      settings?.pipelineStages?.length
        ? settings.pipelineStages
        : [...DEFAULT_ATS_PIPELINE_STAGES],
    [settings]
  );

  const recruiterOptions = useMemo(() => {
    const map = new Map<string, string>();
    submissions.forEach((s) => {
      if (s.sourceType !== 'vendor' && s.createdBy) {
        map.set(s.createdBy, s.createdByName || 'Recruiter');
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [submissions]);

  const vendorOptions = useMemo(() => {
    const map = new Map<string, string>();
    submissions.forEach((s) => {
      if (s.sourceType === 'vendor' && s.vendorId) {
        map.set(s.vendorId, s.vendorName || 'Vendor');
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [submissions]);

  const computed = useMemo(
    () =>
      computeAtsReports({
        requirements,
        submissions,
        interviews,
        placements,
        pipelineStages,
        filters: {
          dateFrom,
          dateTo,
          recruiterUid,
          clientId,
          requirementId,
          vendorId,
        },
      }),
    [requirements, submissions, interviews, placements, pipelineStages, dateFrom, dateTo, recruiterUid, clientId, requirementId, vendorId]
  );

  if (!canView) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
        Your designation does not include ATS report access.
      </div>
    );
  }

  const applyPreset = (p: AtsDateRangePreset) => {
    setPreset(p);
    if (p === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (p === 'custom') return;
    const range = getIstDatePresetRange(p);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  const handleExportExcel = async () => {
    if (!canExport) return;
    const rows = computed.filteredSubmissions.map((s) => ({
      Candidate: s.candidateName,
      RequirementCode: s.requirementJobId,
      RequirementTitle: s.requirementTitle,
      Type: s.requirementType || 'IT',
      Client: `${s.clientCode} ${s.clientName}`,
      EndClient: s.endClientName || 'Direct',
      Source: s.sourceType === 'vendor' ? `Vendor: ${s.vendorName || ''}` : 'Internal',
      Recruiter: s.createdByName,
      Stage: s.stage,
      AiScore: s.aiScore ?? '',
      AiRecommendation: s.aiRecommendation ?? '',
      SubmittedIST: formatDateTimeIst(s.submittedAt),
    }));
    const headers = [
      'Candidate',
      'Requirement Code',
      'Requirement Title',
      'Type',
      'Client',
      'End Client',
      'Source',
      'Recruiter',
      'Stage',
      'AI Score',
      'AI Recommendation',
      'Submitted (IST)',
    ] as const;
    const matrix = rows.map((r) => [
      r.Candidate,
      r.RequirementCode,
      r.RequirementTitle,
      r.Type,
      r.Client,
      r.EndClient,
      r.Source,
      r.Recruiter,
      r.Stage,
      r.AiScore,
      r.AiRecommendation,
      r.SubmittedIST,
    ]);
    downloadExcelWorkbook(
      `${company.name.replace(/\s+/g, '_')}_ATS_Report.xlsx`,
      'ATS Report',
      headers,
      matrix
    );
    await writeAtsAuditLog({
      companyId: company.companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'ats.reports.exported',
      resourceType: 'report',
      resourceId: 'ats_reports',
      summary: `Exported ${rows.length} scoped ATS submission record(s) to Excel`,
    });
    setExportNotice(`Exported ${rows.length} row(s) to Excel and recorded in Audit Log.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
            ATS Analytics &amp; Reports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Strictly scoped to your visibility level ({claims.role === 'company_admin' ? 'All company' : claims.visibilityScope || 'own'}).
          </p>
        </div>
        {canExport && (
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel
          </button>
        )}
      </div>

      {exportNotice && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          {exportNotice}
        </div>
      )}

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
        <select
          value={preset}
          onChange={(e) => applyPreset(e.target.value as AtsDateRangePreset)}
          aria-label="Date range preset"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        >
          <option value="all">All dates</option>
          <option value="today">Today (IST)</option>
          <option value="yesterday">Yesterday</option>
          <option value="last_7_days">Last 7 days</option>
          <option value="last_30_days">Last 30 days</option>
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="custom">Custom range</option>
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setPreset('custom');
            setDateFrom(e.target.value);
          }}
          aria-label="From date"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setPreset('custom');
            setDateTo(e.target.value);
          }}
          aria-label="To date"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        />
        <select
          value={recruiterUid}
          onChange={(e) => setRecruiterUid(e.target.value)}
          aria-label="Filter by recruiter"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        >
          <option value="">All recruiters</option>
          {recruiterOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          aria-label="Filter by client"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        >
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.clientCode} — {c.name}
            </option>
          ))}
        </select>
        <select
          value={vendorId}
          onChange={(e) => setVendorId(e.target.value)}
          aria-label="Filter by source or vendor"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        >
          <option value="">Internal &amp; Vendors</option>
          <option value="__internal__">Internal only</option>
          {vendorOptions.map(([id, name]) => (
            <option key={id} value={id}>
              Vendor: {name}
            </option>
          ))}
        </select>
        <select
          value={requirementId}
          onChange={(e) => setRequirementId(e.target.value)}
          aria-label="Filter by requirement"
          className="sm:col-span-2 lg:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
        >
          <option value="">All requirements</option>
          {requirements.map((r) => (
            <option key={r.id} value={r.id}>
              {r.jobId} — {r.title}
            </option>
          ))}
        </select>
      </section>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Open Requirements', value: computed.kpis.openRequirements },
          { label: 'Submissions', value: computed.kpis.submissions },
          { label: 'Interviews', value: computed.kpis.interviews },
          { label: 'Offers', value: computed.kpis.offers },
          { label: 'Joinings', value: computed.kpis.joinings },
          { label: 'Rejections', value: computed.kpis.rejections },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
          >
            <p className="text-[11px] text-slate-500">{card.label}</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatIndianNumber(card.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Conversion & Time-to-Fill Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Submission → Interview</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-[#0F294A] dark:text-sky-400">
            {computed.metrics.subToInterviewPct}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Interview → Offer</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-[#0F294A] dark:text-sky-400">
            {computed.metrics.interviewToOfferPct}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Offer → Joining</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {computed.metrics.offerToJoiningPct}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] text-slate-500">Avg. Time to Fill</p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {computed.metrics.avgTimeToFillDays !== null
              ? `${computed.metrics.avgTimeToFillDays} days`
              : '—'}
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-xs font-semibold mb-4">Pipeline Funnel</h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={computed.pipelineFunnel} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="stage" width={115} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0F294A" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-xs font-semibold mb-4">Submissions per Requirement</h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={computed.submissionsPerRequirement}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="jobId" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-xs font-semibold mb-4">Monthly Trends (IST)</h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={computed.monthlyTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="submissions" stroke="#0F294A" strokeWidth={2} />
                <Line type="monotone" dataKey="interviews" stroke="#0284C7" strokeWidth={2} />
                <Line type="monotone" dataKey="joinings" stroke="#059669" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-xs font-semibold mb-4">IT vs Non-IT Submissions</h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={computed.itVsNonIt}
                  dataKey="submissions"
                  nameKey="type"
                  cx="50%"
                  cy="50%"
                  outerRadius={75}
                  label={(e) => `${e.name}: ${e.value}`}
                >
                  {computed.itVsNonIt.map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Breakdown Tables: Recruiter, Client, End Client, Vendor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 font-semibold">
            Recruiter-wise Performance (Within Scope)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2">Recruiter</th>
                  <th className="px-2 py-2 text-right">Subs</th>
                  <th className="px-2 py-2 text-right">Int.</th>
                  <th className="px-2 py-2 text-right">Offers</th>
                  <th className="px-4 py-2 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {computed.recruiterWise.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">No data</td>
                  </tr>
                ) : (
                  computed.recruiterWise.map((r) => (
                    <tr key={r.uid}>
                      <td className="px-4 py-2 font-medium">{r.name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.submissions}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.interviews}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.offers}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold">{r.joinings}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 font-semibold">
            Vendor-wise Performance
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2">Vendor</th>
                  <th className="px-2 py-2 text-right">Subs</th>
                  <th className="px-2 py-2 text-right">Short.</th>
                  <th className="px-2 py-2 text-right">Sel.</th>
                  <th className="px-4 py-2 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {computed.vendorWise.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">No vendor submissions</td>
                  </tr>
                ) : (
                  computed.vendorWise.map((v) => (
                    <tr key={v.vendorId}>
                      <td className="px-4 py-2 font-medium">{v.name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{v.submissions}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{v.shortlisted}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{v.selected}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold">{v.joined}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 font-semibold">
            Client-wise Breakdown
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2">Client</th>
                  <th className="px-2 py-2 text-right">Subs</th>
                  <th className="px-2 py-2 text-right">Offers</th>
                  <th className="px-4 py-2 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {computed.clientWise.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">No data</td>
                  </tr>
                ) : (
                  computed.clientWise.map((c) => (
                    <tr key={c.clientId}>
                      <td className="px-4 py-2 font-medium">{c.name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{c.submissions}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{c.offers}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold">{c.joinings}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 font-semibold">
            End-Client-wise Breakdown
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2">End Client</th>
                  <th className="px-2 py-2 text-right">Submissions</th>
                  <th className="px-4 py-2 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {computed.endClientWise.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-6 text-center text-slate-500">No data</td>
                  </tr>
                ) : (
                  computed.endClientWise.map((ec) => (
                    <tr key={ec.name}>
                      <td className="px-4 py-2 font-medium">{ec.name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{ec.submissions}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold">{ec.joinings}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};

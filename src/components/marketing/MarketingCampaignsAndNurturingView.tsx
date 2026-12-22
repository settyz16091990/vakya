import React, { useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Ban,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, functions } from '../../lib/firebase';
import { readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { canEmailRecipient, normalizeMarketingEmail, renderMarketingMergeTemplate, suppressionDocIdForEmail } from '../../lib/marketingEngine';
import { hasPermission } from '../../lib/permissions';
import {
  MARKETING_CHANNELS,
  marketingPaths,
  type MarketingCampaignChannel,
  type MarketingCampaignRecord,
  type MarketingChannelLogRecord,
  type MarketingChannelTemplateRecord,
  type MarketingEmailTemplateRecord,
  type MarketingLeadRecord,
  type MarketingSequenceRecord,
  type MarketingSettingsRecord,
  type MarketingSpendRecord,
  type MarketingSuppressionRecord,
} from '../../types/marketing';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface Props {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  settings: MarketingSettingsRecord;
  campaigns: MarketingCampaignRecord[];
  spend: MarketingSpendRecord[];
  leads: MarketingLeadRecord[];
  emailTemplates: MarketingEmailTemplateRecord[];
  sequences: MarketingSequenceRecord[];
  suppressionList: MarketingSuppressionRecord[];
  channelTemplates: MarketingChannelTemplateRecord[];
  channelLogs: MarketingChannelLogRecord[];
  mode: 'campaigns' | 'sequences' | 'channels';
}

export const MarketingCampaignsAndNurturingView: React.FC<Props> = ({
  company,
  claims,
  currentUser,
  readOnly,
  settings,
  campaigns,
  spend,
  leads,
  emailTemplates,
  sequences,
  suppressionList,
  channelTemplates,
  channelLogs,
  mode,
}) => {
  const companyId = company.companyId;
  const p = marketingPaths(companyId);
  const canManageCampaigns = !readOnly && hasPermission(claims, 'marketing.campaigns.manage');
  const canManageSpend = !readOnly && hasPermission(claims, 'marketing.spend.manage');
  const canManageSeq = !readOnly && hasPermission(claims, 'marketing.sequences.manage');

  const [notice, setNotice] = useState<string | null>(null);
  const [campForm, setCampForm] = useState({
    name: '',
    channel: 'Search Ads' as MarketingCampaignChannel,
    objective: 'Lead Generation',
    budgetInr: 50000,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
    utmCampaign: '',
    attributedRevenueInr: 0,
  });
  const [spendForm, setSpendForm] = useState({
    campaignId: '',
    date: new Date().toISOString().slice(0, 10),
    amountInr: 0,
    clicks: 0,
    impressions: 0,
    notes: '',
  });
  const [tplForm, setTplForm] = useState({ name: '', subject: '', bodyHtml: 'Hi {{fullName}},\n\nThanks for your interest in {{companyName}}.' });
  const [seqForm, setSeqForm] = useState({ name: '', templateId: '', delayDays: 2, minScore: 0 });
  const [supEmail, setSupEmail] = useState('');
  const [waTpl, setWaTpl] = useState({ channel: 'whatsapp' as 'whatsapp' | 'sms', name: '', dltOrMetaTemplateId: '', body: '' });
  const [testEmailLeadId, setTestEmailLeadId] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 5000);
  };

  const handleAddCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCampaigns || !campForm.name.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.campaigns), {
      companyId,
      ...campForm,
      budgetInr: Number(campForm.budgetInr),
      attributedRevenueInr: Number(campForm.attributedRevenueInr || 0),
      utmCampaign: campForm.utmCampaign.trim() || campForm.name.trim().toLowerCase().replace(/\s+/g, '_'),
      status: 'Active',
      ownerId: currentUser.uid,
      ownerName: currentUser.name,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setCampForm({ ...campForm, name: '', utmCampaign: '', attributedRevenueInr: 0 });
    showNotice('Campaign created.');
  };

  const handleAddSpend = async (e: React.FormEvent) => {
    e.preventDefault();
    const camp = campaigns.find((c) => c.id === spendForm.campaignId);
    if (!canManageSpend || !camp || Number(spendForm.amountInr) <= 0) return;
    await addDoc(collection(db, p.spend), {
      companyId,
      campaignId: camp.id,
      campaignName: camp.name,
      date: spendForm.date,
      channel: camp.channel,
      amountInr: Number(spendForm.amountInr),
      clicks: Number(spendForm.clicks || 0),
      impressions: Number(spendForm.impressions || 0),
      notes: spendForm.notes.trim() || undefined,
      source: 'manual',
      ownerId: currentUser.uid,
      createdAt: new Date().toISOString(),
    });
    setSpendForm({ ...spendForm, amountInr: 0, clicks: 0, impressions: 0, notes: '' });
    showNotice('Spend entry logged.');
  };

  const handleImportSpendCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canManageSpend) return;
    try {
      const sheet = await readSpreadsheetFile(file);
      let count = 0;
      for (const row of sheet.rows.slice(0, 300)) {
        const campaignName = String(row[0] || '').trim();
        const amountInr = Number(row[1] || 0);
        const date = String(row[2] || new Date().toISOString().slice(0, 10)).slice(0, 10);
        const camp = campaigns.find((c) => c.name.toLowerCase() === campaignName.toLowerCase()) || campaigns[0];
        if (!camp || !(amountInr > 0)) continue;
        await addDoc(collection(db, p.spend), {
          companyId,
          campaignId: camp.id,
          campaignName: camp.name,
          date,
          channel: camp.channel,
          amountInr,
          source: 'csv_import',
          ownerId: currentUser.uid,
          createdAt: new Date().toISOString(),
        });
        count += 1;
      }
      showNotice(`Imported ${count} spend record(s).`);
    } catch {
      showNotice('Could not read spend CSV. Format: Campaign Name, Amount INR, Date (YYYY-MM-DD).');
    }
    e.target.value = '';
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSeq || !tplForm.name.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.emailTemplates), {
      companyId,
      name: tplForm.name.trim(),
      subject: tplForm.subject.trim(),
      bodyHtml: tplForm.bodyHtml,
      category: 'nurture',
      active: true,
      ownerId: currentUser.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setTplForm({ name: '', subject: '', bodyHtml: 'Hi {{fullName}},\n\nThanks for your interest in {{companyName}}.' });
    showNotice('Email template saved.');
  };

  const handleAddSequence = async (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = emailTemplates.find((t) => t.id === seqForm.templateId);
    if (!canManageSeq || !seqForm.name.trim() || !tpl) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.sequences), {
      companyId,
      name: seqForm.name.trim(),
      status: 'Draft',
      segment: { sources: [], stages: ['New', 'Engaged'], minScore: Number(seqForm.minScore || 0), tags: [], locations: [] },
      steps: [{ id: `st_${Date.now()}`, order: 1, templateId: tpl.id, templateName: tpl.name, delayDays: Number(seqForm.delayDays), condition: 'if_not_replied' }],
      sentCount: 0,
      openedCount: 0,
      clickedCount: 0,
      bouncedCount: 0,
      unsubscribedCount: 0,
      ownerId: currentUser.uid,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setSeqForm({ name: '', templateId: '', delayDays: 2, minScore: 0 });
    showNotice('Drip sequence created.');
  };

  const handleSuppressEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeMarketingEmail(supEmail);
    if (!canManageSeq || !normalized.includes('@')) return;
    await setDoc(doc(db, p.suppressionDoc(suppressionDocIdForEmail(normalized))), {
      id: suppressionDocIdForEmail(normalized),
      companyId,
      email: normalized,
      reason: 'manual_dnc',
      createdAt: new Date().toISOString(),
    }, { merge: true });
    setSupEmail('');
    showNotice('Email added to suppression list. It will never be emailed.');
  };

  const handleSendStep = async (tpl: MarketingEmailTemplateRecord) => {
    const lead = leads.find((l) => l.id === testEmailLeadId);
    if (!lead || !lead.email) {
      showNotice('Select a lead with an email address first.');
      return;
    }
    const check = canEmailRecipient({ email: lead.email, lead, suppressionList });
    if (!check.allowed) {
      showNotice(`Blocked: recipient cannot be emailed (${check.reason?.replace(/_/g, ' ')}).`);
      return;
    }
    try {
      const fn = httpsCallable(functions, 'sendMarketingEmailStep');
      const res = await fn({
        recipientEmail: lead.email,
        subject: renderMarketingMergeTemplate(tpl.subject, { fullName: lead.fullName, companyName: lead.companyName || company.name }),
        bodyText: renderMarketingMergeTemplate(tpl.bodyHtml, { fullName: lead.fullName, companyName: lead.companyName || company.name }),
        templateName: tpl.name,
        leadId: lead.id,
      });
      const data = res.data as { message?: string };
      showNotice(data?.message || 'Dispatch processed.');
    } catch {
      showNotice('Email sending adapter is deployed with Cloud Functions and requires RESEND_API_KEY or SENDGRID_API_KEY secret configured.');
    }
  };

  const handleSaveChannelTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSeq || !waTpl.name.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.channelTemplates), {
      companyId,
      ...waTpl,
      approvalStatus: 'Pending Provider Setup',
      ownerId: currentUser.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setWaTpl({ channel: waTpl.channel, name: '', dltOrMetaTemplateId: '', body: '' });
    showNotice('Template saved. Live sending stays disabled until provider & template approvals are configured.');
  };

  if (mode === 'campaigns') {
    return (
      <div className="space-y-5">
        {notice && <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">{notice}</div>}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold">Campaigns</h3>
            {canManageCampaigns && (
              <form onSubmit={handleAddCampaign} className="grid grid-cols-2 gap-2 text-xs border-b border-slate-200 dark:border-slate-800 pb-3">
                <input required placeholder="Campaign name" value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <select value={campForm.channel} onChange={(e) => setCampForm({ ...campForm, channel: e.target.value as MarketingCampaignChannel })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  {MARKETING_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="number" placeholder="Budget (INR)" value={campForm.budgetInr} onChange={(e) => setCampForm({ ...campForm, budgetInr: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input placeholder="UTM campaign" value={campForm.utmCampaign} onChange={(e) => setCampForm({ ...campForm, utmCampaign: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input type="number" placeholder="Attributed Rev (INR)" value={campForm.attributedRevenueInr} onChange={(e) => setCampForm({ ...campForm, attributedRevenueInr: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <button type="submit" className="col-span-2 rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white inline-flex items-center justify-center gap-1"><Plus className="h-3.5 w-3.5" /> Create Campaign</button>
              </form>
            )}
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {campaigns.length === 0 ? <p className="text-xs text-slate-500 text-center py-4">No campaigns yet.</p> : campaigns.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{c.name}</div>
                    <div className="text-[11px] text-slate-500">{c.channel} · utm: {c.utmCampaign} · Budget {formatINR(c.budgetInr)}</div>
                  </div>
                  {canManageCampaigns && <button onClick={() => deleteDoc(doc(db, p.campaignDoc(c.id)))} className="text-slate-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Campaign Spend Entries</h3>
              {canManageSpend && (
                <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium">
                  <Upload className="h-3 w-3" /> CSV Import
                  <input type="file" accept=".csv,.xlsx" className="hidden" onChange={handleImportSpendCsv} />
                </label>
              )}
            </div>
            {canManageSpend && (
              <form onSubmit={handleAddSpend} className="grid grid-cols-2 gap-2 text-xs border-b border-slate-200 dark:border-slate-800 pb-3">
                <select required value={spendForm.campaignId} onChange={(e) => setSpendForm({ ...spendForm, campaignId: e.target.value })} className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="">Select campaign...</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input type="number" min={1} required placeholder="Amount (INR)" value={spendForm.amountInr || ''} onChange={(e) => setSpendForm({ ...spendForm, amountInr: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input type="date" value={spendForm.date} onChange={(e) => setSpendForm({ ...spendForm, date: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <button type="submit" className="col-span-2 rounded-lg bg-slate-900 dark:bg-white dark:text-slate-900 text-white px-3 py-2 font-medium">Log Spend</button>
              </form>
            )}
            <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
              {spend.length === 0 ? <p className="text-slate-500 text-center py-4">No spend entries logged yet.</p> : spend.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div>
                    <div className="font-medium">{s.campaignName}</div>
                    <div className="text-[11px] text-slate-500">{formatDateIndia(s.date)} · {s.source === 'csv_import' ? 'CSV' : 'Manual'}</div>
                  </div>
                  <div className="font-semibold">{formatINR(s.amountInr)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'channels') {
    return (
      <div className="space-y-4">
        {notice && <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">{notice}</div>}
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">WhatsApp & SMS sending is disabled pending provider setup</div>
            <p className="mt-0.5">Prepare and save templates now. Live outbound WhatsApp Business and DLT SMS dispatch remain locked until provider credentials and template approvals are configured in the Integrations phase.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold flex items-center gap-1.5"><MessageSquare className="h-4 w-4" /> Templates (Draft)</h3>
            {canManageSeq && (
              <form onSubmit={handleSaveChannelTemplate} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="grid grid-cols-2 gap-2">
                  <select value={waTpl.channel} onChange={(e) => setWaTpl({ ...waTpl, channel: e.target.value as 'whatsapp' | 'sms' })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                    <option value="whatsapp">WhatsApp</option>
                    <option value="sms">SMS (DLT)</option>
                  </select>
                  <input required placeholder="Template name" value={waTpl.name} onChange={(e) => setWaTpl({ ...waTpl, name: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </div>
                <input placeholder="Meta / DLT Template ID (optional)" value={waTpl.dltOrMetaTemplateId} onChange={(e) => setWaTpl({ ...waTpl, dltOrMetaTemplateId: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <textarea rows={3} required placeholder="Message body..." value={waTpl.body} onChange={(e) => setWaTpl({ ...waTpl, body: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <button type="submit" className="rounded-lg bg-indigo-600 px-3.5 py-2 font-medium text-white">Save Draft Template</button>
              </form>
            )}
            <div className="space-y-2">
              {channelTemplates.length === 0 ? <p className="text-slate-500 text-center py-4">No WhatsApp or SMS templates yet.</p> : channelTemplates.map((t) => (
                <div key={t.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{t.name} ({t.channel.toUpperCase()})</span>
                    <span className="text-[10px] rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5">{t.approvalStatus}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{t.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold">Outbound Channel Logs</h3>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {channelLogs.length === 0 ? <p className="text-slate-500 text-center py-6">No dispatch logs recorded yet.</p> : channelLogs.map((l) => (
                <div key={l.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 flex items-center justify-between">
                  <div>
                    <div className="font-medium">{l.channel.toUpperCase()} · {l.templateName}</div>
                    <div className="text-[11px] text-slate-500">{l.recipientContact} · {l.reason || l.status}</div>
                  </div>
                  <span className="text-[11px] font-medium">{l.status.replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-xs">
      {notice && <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-emerald-800 dark:text-emerald-200">{notice}</div>}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-indigo-600" />
          <span>Email Sender Adapter: <strong>{settings.emailProviderStatus === 'configured' ? settings.emailProviderName : 'Requires server secret (SES / SendGrid / Resend)'}</strong> · Plan limit: {settings.dailyEmailSendLimit}/day</span>
        </div>
        <select value={testEmailLeadId} onChange={(e) => setTestEmailLeadId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1">
          <option value="">Select lead for step send...</option>
          {leads.filter((l) => l.email).map((l) => <option key={l.id} value={l.id}>{l.fullName} ({l.email}){l.doNotContact ? ' [DNC]' : ''}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold">Email Templates</h3>
          {canManageSeq && (
            <form onSubmit={handleAddTemplate} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <input required placeholder="Template name" value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <input required placeholder="Subject ({{fullName}}, {{companyName}})" value={tplForm.subject} onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <textarea rows={3} value={tplForm.bodyHtml} onChange={(e) => setTplForm({ ...tplForm, bodyHtml: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white">Save Template</button>
            </form>
          )}
          <div className="space-y-2">
            {emailTemplates.map((t) => (
              <div key={t.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium">{t.name}</div>
                  <div className="text-[11px] text-slate-500">{t.subject}</div>
                </div>
                <button onClick={() => handleSendStep(t)} className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800 px-2 py-1 text-[11px] text-indigo-600"><Send className="h-3 w-3" /> Send</button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold">Drip Sequences</h3>
          {canManageSeq && (
            <form onSubmit={handleAddSequence} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <input required placeholder="Sequence name" value={seqForm.name} onChange={(e) => setSeqForm({ ...seqForm, name: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <select required value={seqForm.templateId} onChange={(e) => setSeqForm({ ...seqForm, templateId: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                <option value="">First step template...</option>
                {emailTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={0} placeholder="Delay (days)" value={seqForm.delayDays} onChange={(e) => setSeqForm({ ...seqForm, delayDays: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input type="number" min={0} placeholder="Min lead score" value={seqForm.minScore} onChange={(e) => setSeqForm({ ...seqForm, minScore: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              </div>
              <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white">Create Sequence</button>
            </form>
          )}
          <div className="space-y-2">
            {sequences.map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                <div className="font-medium">{s.name}</div>
                <div className="text-[11px] text-slate-500">{s.status} · Sent: {s.sentCount} · Opened: {s.openedCount} · Clicked: {s.clickedCount}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><Ban className="h-4 w-4 text-rose-600" /> Unsubscribe & Suppression</h3>
          <p className="text-[11px] text-slate-500">Contacts listed here are permanently skipped by the server-side email sender adapter.</p>
          {canManageSeq && (
            <form onSubmit={handleSuppressEmail} className="flex gap-2">
              <input type="email" required placeholder="email@domain.com" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white">Block</button>
            </form>
          )}
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {suppressionList.length === 0 ? <p className="text-slate-500 text-center py-4">No suppressed emails.</p> : suppressionList.map((s) => (
              <div key={s.id} className="rounded-lg bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex items-center justify-between">
                <span className="truncate">{s.email}</span>
                <span className="text-[10px] text-rose-700 dark:text-rose-300">{s.reason.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

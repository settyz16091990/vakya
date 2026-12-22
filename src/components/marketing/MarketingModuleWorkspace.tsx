import React, { useEffect, useState } from 'react';
import { addDoc, collection, doc, limit, onSnapshot, query, setDoc } from 'firebase/firestore';
import {
  BarChart3,
  CalendarDays,
  Code2,
  Mail,
  Megaphone,
  MessageSquare,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { getMarketingDefaultsForIndustryPack } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  marketingPaths,
  type MarketingAssignmentRuleRecord,
  type MarketingCampaignRecord,
  type MarketingChannelLogRecord,
  type MarketingChannelTemplateRecord,
  type MarketingEmailTemplateRecord,
  type MarketingFormRecord,
  type MarketingLeadRecord,
  type MarketingScoringRuleRecord,
  type MarketingSequenceRecord,
  type MarketingSettingsRecord,
  type MarketingSocialPostRecord,
  type MarketingSpendRecord,
  type MarketingSuppressionRecord,
} from '../../types/marketing';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';
import { MarketingCampaignsAndNurturingView } from './MarketingCampaignsAndNurturingView';
import { MarketingLeadsAndFormsView } from './MarketingLeadsAndFormsView';
import { MarketingSocialAndReportsView } from './MarketingSocialAndReportsView';

type MarketingTab = 'leads' | 'forms' | 'rules' | 'campaigns' | 'sequences' | 'channels' | 'social' | 'reports';

interface MarketingModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
}

const DEFAULT_SETTINGS = (companyId: string, uid: string): MarketingSettingsRecord => ({
  id: 'default',
  companyId,
  lifecycleStages: ['New', 'Contacted', 'Engaged', 'Marketing Qualified', 'Sales Qualified', 'Converted', 'Lost'],
  hotLeadScoreThreshold: 60,
  firstResponseSlaMinutes: 60,
  dailyEmailSendLimit: 500,
  emailProviderStatus: 'not_configured',
  whatsappEnabled: false,
  smsEnabled: false,
  rateLimitMaxPerHourPerIp: 30,
  rateLimitMaxPerHourPerForm: 300,
  workingHoursStart: '09:30',
  workingHoursEnd: '18:30',
  workingDays: [1, 2, 3, 4, 5, 6],
  updatedAt: new Date().toISOString(),
  updatedByUid: uid,
});

export const MarketingModuleWorkspace: React.FC<MarketingModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
}) => {
  const companyId = company.companyId;
  const p = marketingPaths(companyId);
  const isAdmin = claims.role === 'company_admin';

  const [tab, setTab] = useState<MarketingTab>('leads');
  const [settings, setSettings] = useState<MarketingSettingsRecord>(() => DEFAULT_SETTINGS(companyId, currentUser.uid));
  const [leads, setLeads] = useState<MarketingLeadRecord[]>([]);
  const [forms, setForms] = useState<MarketingFormRecord[]>([]);
  const [scoringRules, setScoringRules] = useState<MarketingScoringRuleRecord[]>([]);
  const [assignmentRules, setAssignmentRules] = useState<MarketingAssignmentRuleRecord[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaignRecord[]>([]);
  const [spend, setSpend] = useState<MarketingSpendRecord[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<MarketingEmailTemplateRecord[]>([]);
  const [sequences, setSequences] = useState<MarketingSequenceRecord[]>([]);
  const [suppressionList, setSuppressionList] = useState<MarketingSuppressionRecord[]>([]);
  const [channelTemplates, setChannelTemplates] = useState<MarketingChannelTemplateRecord[]>([]);
  const [channelLogs, setChannelLogs] = useState<MarketingChannelLogRecord[]>([]);
  const [socialPosts, setSocialPosts] = useState<MarketingSocialPostRecord[]>([]);

  // Live tenant-isolated listeners (zero cross-tenant paths)
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    const listenCol = <T,>(colPath: string, setter: (rows: T[]) => void) => {
      unsubs.push(
        onSnapshot(
          query(collection(db, colPath), limit(250)),
          (snap) => setter(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
          () => setter([])
        )
      );
    };

    unsubs.push(
      onSnapshot(
        doc(db, p.settingsDoc),
        (snap) => {
          if (snap.exists()) {
            setSettings({ ...(snap.data() as MarketingSettingsRecord), id: snap.id });
          } else if (isAdmin && !readOnly) {
            const defaults = getMarketingDefaultsForIndustryPack(company.industryPackId);
            const init = {
              ...DEFAULT_SETTINGS(companyId, currentUser.uid),
              lifecycleStages: [...defaults.lifecycleStages],
              hotLeadScoreThreshold: defaults.hotLeadScoreThreshold,
              firstResponseSlaMinutes: defaults.firstResponseSlaMinutes,
            };
            void setDoc(doc(db, p.settingsDoc), init, { merge: true });
            // Seed starter scoring rules only (never demo leads)
            const nowIso = new Date().toISOString();
            defaults.starterScoringRules.forEach((rule) => {
              void addDoc(collection(db, p.scoringRules), {
                companyId,
                ...rule,
                active: true,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            });
          }
        },
        () => {}
      )
    );

    listenCol<MarketingLeadRecord>(p.leads, setLeads);
    listenCol<MarketingFormRecord>(p.forms, setForms);
    listenCol<MarketingScoringRuleRecord>(p.scoringRules, setScoringRules);
    listenCol<MarketingAssignmentRuleRecord>(p.assignmentRules, setAssignmentRules);
    listenCol<MarketingCampaignRecord>(p.campaigns, setCampaigns);
    listenCol<MarketingSpendRecord>(p.spend, setSpend);
    listenCol<MarketingEmailTemplateRecord>(p.emailTemplates, setEmailTemplates);
    listenCol<MarketingSequenceRecord>(p.sequences, setSequences);
    listenCol<MarketingSuppressionRecord>(p.suppressionList, setSuppressionList);
    listenCol<MarketingChannelTemplateRecord>(p.channelTemplates, setChannelTemplates);
    listenCol<MarketingChannelLogRecord>(p.channelLogs, setChannelLogs);
    listenCol<MarketingSocialPostRecord>(p.socialPosts, setSocialPosts);

    return () => unsubs.forEach((u) => u());
  }, [companyId, company.industryPackId, currentUser.uid, isAdmin, readOnly]);

  const tabs: Array<{ id: MarketingTab; label: string; icon: React.ReactNode; show: boolean }> = [
    { id: 'leads', label: 'Leads', icon: <Users className="h-3.5 w-3.5" />, show: true },
    { id: 'forms', label: 'Web Forms', icon: <Code2 className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.forms.manage') || hasPermission(claims, 'marketing.leads.view') },
    { id: 'rules', label: 'Scoring & Routing', icon: <SlidersHorizontal className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.campaigns.manage') },
    { id: 'campaigns', label: 'Campaigns & Spend', icon: <Megaphone className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.campaigns.view') || hasPermission(claims, 'marketing.campaigns.manage') },
    { id: 'sequences', label: 'Email Sequences', icon: <Mail className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.sequences.manage') },
    { id: 'channels', label: 'WhatsApp / SMS', icon: <MessageSquare className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.sequences.manage') },
    { id: 'social', label: 'Social Calendar', icon: <CalendarDays className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.content.manage') || hasPermission(claims, 'marketing.campaigns.view') },
    { id: 'reports', label: 'Reports & ROI', icon: <BarChart3 className="h-3.5 w-3.5" />, show: isAdmin || hasPermission(claims, 'marketing.reports.view') },
  ];

  const hotCount = leads.filter((l) => l.isHotLead).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Digital Marketing & Lead Management</h2>
          <p className="text-xs text-slate-500">
            {company.name} · {leads.length} lead(s) · {hotCount} hot lead(s) · {suppressionList.length} suppressed
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {tabs.filter((t) => t.show).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {(tab === 'leads' || tab === 'forms' || tab === 'rules') && (
        <MarketingLeadsAndFormsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          users={users}
          settings={settings}
          leads={leads}
          forms={forms}
          scoringRules={scoringRules}
          assignmentRules={assignmentRules}
          campaigns={campaigns}
          mode={tab}
        />
      )}

      {(tab === 'campaigns' || tab === 'sequences' || tab === 'channels') && (
        <MarketingCampaignsAndNurturingView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          settings={settings}
          campaigns={campaigns}
          spend={spend}
          leads={leads}
          emailTemplates={emailTemplates}
          sequences={sequences}
          suppressionList={suppressionList}
          channelTemplates={channelTemplates}
          channelLogs={channelLogs}
          mode={tab}
        />
      )}

      {(tab === 'social' || tab === 'reports') && (
        <MarketingSocialAndReportsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          leads={leads}
          campaigns={campaigns}
          spend={spend}
          sequences={sequences}
          forms={forms}
          socialPosts={socialPosts}
          mode={tab}
        />
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowUpRight,
  Code2,
  Copy,
  Flame,
  GitMerge,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Clock,
  Ban,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import {
  buildFormEmbedSnippet,
  calculateLeadScore,
  computeFirstResponseSlaDueIso,
  detectDuplicateMarketingLeads,
  generateFormKey,
  isSlaBreached,
  mergeMarketingLeads,
  normalizeMarketingEmail,
  normalizeMarketingPhone,
  selectLeadAssignee,
  suppressionDocIdForEmail,
} from '../../lib/marketingEngine';
import { hasPermission } from '../../lib/permissions';
import { bdPaths } from '../../types/bd';
import { crmPaths } from '../../types/crm';
import {
  MARKETING_LEAD_STAGES,
  marketingPaths,
  type MarketingAssignmentMode,
  type MarketingAssignmentRuleRecord,
  type MarketingCampaignRecord,
  type MarketingFormRecord,
  type MarketingLeadRecord,
  type MarketingLeadStage,
  type MarketingScoringRuleRecord,
  type MarketingSettingsRecord,
} from '../../types/marketing';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface Props {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
  settings: MarketingSettingsRecord;
  leads: MarketingLeadRecord[];
  forms: MarketingFormRecord[];
  scoringRules: MarketingScoringRuleRecord[];
  assignmentRules: MarketingAssignmentRuleRecord[];
  campaigns: MarketingCampaignRecord[];
  mode: 'leads' | 'forms' | 'rules';
}

export const MarketingLeadsAndFormsView: React.FC<Props> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
  settings,
  leads,
  forms,
  scoringRules,
  assignmentRules,
  campaigns,
  mode,
}) => {
  const companyId = company.companyId;
  const p = marketingPaths(companyId);
  const canCreateLead = !readOnly && hasPermission(claims, 'marketing.leads.create');
  const canEditLead = !readOnly && hasPermission(claims, 'marketing.leads.edit');
  const canDeleteLead = !readOnly && hasPermission(claims, 'marketing.leads.delete');
  const canManageForms = !readOnly && hasPermission(claims, 'marketing.forms.manage');
  const canManageCampaigns = !readOnly && hasPermission(claims, 'marketing.campaigns.manage');
  const crmEnabled = company.enabledModules?.includes('crm');
  const bdEnabled = company.enabledModules?.includes('bd');

  const [notice, setNotice] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedLead, setSelectedLead] = useState<MarketingLeadRecord | null>(null);
  const [noteText, setNoteText] = useState('');

  // Manual Lead Modal
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [leadForm, setLeadForm] = useState({
    fullName: '',
    companyName: '',
    designation: '',
    email: '',
    phone: '',
    city: '',
    state: '',
    productInterest: '',
    source: 'Website',
    utmCampaign: '',
    dpdpConsentGranted: true,
  });

  // Form Builder Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [embedModalForm, setEmbedModalForm] = useState<MarketingFormRecord | null>(null);
  const [newForm, setNewForm] = useState({
    name: '',
    description: '',
    defaultSource: 'Web Form',
    defaultCampaignId: '',
    defaultProduct: '',
    dpdpConsentText: `I agree to let ${company.name} store and process my contact details to respond to my inquiry under India's DPDP Act.`,
    requireDpdpConsent: true,
    thankYouMessage: 'Thank you for reaching out. Our team will contact you shortly.',
  });

  // Scoring Rule Form
  const [ruleForm, setRuleForm] = useState({
    name: '',
    category: 'profile_fit' as MarketingScoringRuleRecord['category'],
    field: 'designation',
    operator: 'contains' as MarketingScoringRuleRecord['operator'],
    value: '',
    points: 20,
  });

  // Assignment Rule Form
  const [assignForm, setAssignForm] = useState({
    name: '',
    mode: 'round_robin' as MarketingAssignmentMode,
    matchValue: '',
    assigneeUids: [] as string[],
    maxLeadsPerRepPerDay: 20,
    respectWorkingHours: true,
  });

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== 'all' && l.stage !== stageFilter) return false;
      if (!q) return true;
      return [l.fullName, l.companyName, l.email, l.phone, l.source, l.attribution?.utmCampaign]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [leads, stageFilter, search]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 5000);
  };

  const dailyCountsByUid = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const map: Record<string, number> = {};
    leads.forEach((l) => {
      if (l.createdAt?.slice(0, 10) === today && l.ownerId) {
        map[l.ownerId] = (map[l.ownerId] || 0) + 1;
      }
    });
    return map;
  }, [leads]);

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateLead || !leadForm.fullName.trim()) return;
    const nowIso = new Date().toISOString();
    const normEmail = normalizeMarketingEmail(leadForm.email);
    const normPhone = normalizeMarketingPhone(leadForm.phone);
    const dupes = detectDuplicateMarketingLeads(leads, { email: normEmail, phone: normPhone });
    const scoreRes = calculateLeadScore(
      {
        ...leadForm,
        emailOpenedCount: 0,
        emailClickedCount: 0,
        lastActivityAt: nowIso,
      },
      scoringRules,
      settings.hotLeadScoreThreshold
    );
    const assignRes = selectLeadAssignee({
      lead: {
        source: leadForm.source,
        city: leadForm.city,
        state: leadForm.state,
        productInterest: leadForm.productInterest,
        attribution: { utmCampaign: leadForm.utmCampaign || undefined },
      },
      rules: assignmentRules,
      dailyCountsByUid,
      fallbackUid: currentUser.uid,
      settings,
      nowIso,
    });
    const assignedUser = users.find((u) => u.uid === assignRes.assigneeUid);

    if (dupes.length > 0) {
      const target = dupes[0];
      const merged = mergeMarketingLeads(
        target,
        {
          id: `temp_${Date.now()}`,
          companyId,
          fullName: leadForm.fullName.trim(),
          companyName: leadForm.companyName.trim() || undefined,
          designation: leadForm.designation.trim() || undefined,
          email: normEmail || undefined,
          normalizedEmail: normEmail || undefined,
          phone: leadForm.phone.trim() || undefined,
          normalizedPhone: normPhone || undefined,
          city: leadForm.city.trim() || undefined,
          state: leadForm.state.trim() || undefined,
          productInterest: leadForm.productInterest.trim() || undefined,
          source: leadForm.source,
          stage: target.stage,
          score: scoreRes.score,
          isHotLead: scoreRes.isHotLead,
          tags: [],
          attribution: { utmCampaign: leadForm.utmCampaign || undefined },
          dpdpConsentGranted: leadForm.dpdpConsentGranted,
          doNotContact: false,
          lastActivityAt: nowIso,
          activities: [],
          ownerId: target.ownerId,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        currentUser.uid,
        currentUser.name,
        nowIso
      );
      await updateDoc(doc(db, p.leadDoc(target.id)), {
        ...merged,
        updatedAt: nowIso,
      });
      showNotice(`Duplicate detected — merged into existing lead "${target.fullName}".`);
    } else {
      const docRef = doc(collection(db, p.leads));
      await setDoc(docRef, {
        id: docRef.id,
        companyId,
        fullName: leadForm.fullName.trim(),
        companyName: leadForm.companyName.trim() || undefined,
        designation: leadForm.designation.trim() || undefined,
        email: normEmail || undefined,
        normalizedEmail: normEmail || undefined,
        phone: leadForm.phone.trim() || undefined,
        normalizedPhone: normPhone || undefined,
        city: leadForm.city.trim() || undefined,
        state: leadForm.state.trim() || undefined,
        productInterest: leadForm.productInterest.trim() || undefined,
        source: leadForm.source,
        stage: 'New',
        score: scoreRes.score,
        isHotLead: scoreRes.isHotLead,
        tags: scoreRes.isHotLead ? ['Hot Lead'] : [],
        attribution: { utmCampaign: leadForm.utmCampaign || undefined },
        dpdpConsentGranted: leadForm.dpdpConsentGranted,
        dpdpConsentAt: leadForm.dpdpConsentGranted ? nowIso : undefined,
        doNotContact: false,
        slaDueAt: computeFirstResponseSlaDueIso(nowIso, settings.firstResponseSlaMinutes),
        lastActivityAt: nowIso,
        activities: [
          {
            id: `act_${Date.now()}`,
            type: 'note',
            summary: 'Lead added manually',
            actorUid: currentUser.uid,
            actorName: currentUser.name,
            createdAt: nowIso,
          },
        ],
        ownerId: assignRes.assigneeUid,
        ownerName: assignedUser?.name || currentUser.name,
        teamId: assignedUser?.teamId || currentUser.teamId || undefined,
        departmentId: assignedUser?.departmentId || currentUser.departmentId || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      if (assignRes.ruleId && assignRes.nextCursor !== undefined) {
        await updateDoc(doc(db, p.assignmentRuleDoc(assignRes.ruleId)), {
          roundRobinCursor: assignRes.nextCursor,
          updatedAt: nowIso,
        });
      }
      showNotice(scoreRes.isHotLead ? 'Hot lead created and assigned!' : 'Marketing lead created.');
    }

    setLeadModalOpen(false);
    setLeadForm({
      fullName: '',
      companyName: '',
      designation: '',
      email: '',
      phone: '',
      city: '',
      state: '',
      productInterest: '',
      source: 'Website',
      utmCampaign: '',
      dpdpConsentGranted: true,
    });
  };

  const handleImportLeadsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canCreateLead) return;
    try {
      const sheet = await readSpreadsheetFile(file);
      const headerMap = sheet.headers.map((h) => h.toLowerCase().trim());
      const findCol = (aliases: string[]) => headerMap.findIndex((h) => aliases.some((a) => h.includes(a)));
      const iName = findCol(['full name', 'full_name', 'name', 'first name']);
      const iEmail = findCol(['email']);
      const iPhone = findCol(['phone', 'mobile', 'whatsapp']);
      const iCompany = findCol(['company', 'organization']);
      const iCity = findCol(['city', 'location']);
      const iCampaign = findCol(['campaign_name', 'campaign', 'ad_name']);
      const iSource = findCol(['platform', 'source', 'channel']);

      const nowIso = new Date().toISOString();
      let created = 0;
      let merged = 0;
      const workingList = [...leads];

      for (const row of sheet.rows.slice(0, 500)) {
        const fullName = String(iName >= 0 ? row[iName] || '' : row[0] || '').trim();
        const email = normalizeMarketingEmail(iEmail >= 0 ? String(row[iEmail] || '') : '');
        const phone = String(iPhone >= 0 ? row[iPhone] || '' : '').trim();
        const normPhone = normalizeMarketingPhone(phone);
        if (!fullName || (!email && normPhone.length < 10)) continue;

        const sourceVal = String(iSource >= 0 && row[iSource] ? row[iSource] : 'Ad Lead Import').trim();
        const campaignVal = String(iCampaign >= 0 ? row[iCampaign] || '' : '').trim();
        const cityVal = String(iCity >= 0 ? row[iCity] || '' : '').trim();
        const compVal = String(iCompany >= 0 ? row[iCompany] || '' : '').trim();

        const dupes = detectDuplicateMarketingLeads(workingList, { email, phone: normPhone });
        if (dupes.length > 0) {
          const target = dupes[0];
          const next = mergeMarketingLeads(
            target,
            {
              ...target,
              id: `imp_${Date.now()}_${merged}`,
              fullName,
              companyName: compVal || target.companyName,
              email: email || target.email,
              normalizedEmail: email || target.normalizedEmail,
              phone: phone || target.phone,
              normalizedPhone: normPhone || target.normalizedPhone,
              city: cityVal || target.city,
              source: sourceVal,
              attribution: { utmCampaign: campaignVal || undefined },
              activities: [],
            },
            currentUser.uid,
            currentUser.name,
            nowIso
          );
          await updateDoc(doc(db, p.leadDoc(target.id)), { ...next, updatedAt: nowIso });
          merged += 1;
        } else {
          const ref = doc(collection(db, p.leads));
          const scoreRes = calculateLeadScore({ companyName: compVal, dpdpConsentGranted: true, lastActivityAt: nowIso }, scoringRules, settings.hotLeadScoreThreshold);
          const rec: MarketingLeadRecord = {
            id: ref.id,
            companyId,
            fullName,
            companyName: compVal || undefined,
            email: email || undefined,
            normalizedEmail: email || undefined,
            phone: phone || undefined,
            normalizedPhone: normPhone || undefined,
            city: cityVal || undefined,
            source: sourceVal,
            stage: 'New',
            score: scoreRes.score,
            isHotLead: scoreRes.isHotLead,
            tags: ['Imported'],
            attribution: { utmCampaign: campaignVal || undefined, campaignName: campaignVal || undefined },
            dpdpConsentGranted: true,
            dpdpConsentAt: nowIso,
            doNotContact: false,
            slaDueAt: computeFirstResponseSlaDueIso(nowIso, settings.firstResponseSlaMinutes),
            lastActivityAt: nowIso,
            activities: [
              { id: `act_${ref.id}`, type: 'note', summary: `Imported from ${file.name}`, actorUid: currentUser.uid, actorName: currentUser.name, createdAt: nowIso },
            ],
            ownerId: currentUser.uid,
            ownerName: currentUser.name,
            teamId: currentUser.teamId,
            departmentId: currentUser.departmentId,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await setDoc(ref, rec);
          workingList.push(rec);
          created += 1;
        }
      }
      showNotice(`Import complete: ${created} new lead(s) added, ${merged} duplicate(s) merged.`);
    } catch {
      showNotice('Could not read the uploaded spreadsheet. Please use a valid CSV or Excel file.');
    }
    e.target.value = '';
  };

  const handleStageChange = async (lead: MarketingLeadRecord, stage: MarketingLeadStage) => {
    if (!canEditLead) return;
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, p.leadDoc(lead.id)), {
      stage,
      firstRespondedAt: lead.firstRespondedAt || (stage !== 'New' ? nowIso : undefined),
      convertedAt: stage === 'Converted' ? nowIso : lead.convertedAt,
      lastActivityAt: nowIso,
      activities: [
        { id: `act_${Date.now()}`, type: 'stage_change', summary: `Stage moved to ${stage}`, actorUid: currentUser.uid, actorName: currentUser.name, createdAt: nowIso },
        ...(lead.activities || []),
      ],
      updatedAt: nowIso,
    });
    if (selectedLead?.id === lead.id) setSelectedLead({ ...lead, stage, updatedAt: nowIso });
  };

  const handleToggleDnc = async (lead: MarketingLeadRecord) => {
    if (!canEditLead) return;
    const nowIso = new Date().toISOString();
    const nextDnc = !lead.doNotContact;
    await updateDoc(doc(db, p.leadDoc(lead.id)), {
      doNotContact: nextDnc,
      unsubscribedAt: nextDnc ? nowIso : null,
      activities: [
        {
          id: `act_${Date.now()}`,
          type: 'unsubscribe',
          summary: nextDnc ? 'Marked Do Not Contact / unsubscribed' : 'Removed Do Not Contact flag',
          actorUid: currentUser.uid,
          actorName: currentUser.name,
          createdAt: nowIso,
        },
        ...(lead.activities || []),
      ],
      updatedAt: nowIso,
    });
    if (nextDnc && lead.email) {
      await setDoc(doc(db, p.suppressionDoc(suppressionDocIdForEmail(lead.email))), {
        id: suppressionDocIdForEmail(lead.email),
        companyId,
        email: normalizeMarketingEmail(lead.email),
        reason: 'manual_dnc',
        leadId: lead.id,
        createdAt: nowIso,
      }, { merge: true });
    }
    showNotice(nextDnc ? 'Lead added to Do Not Contact & suppression list.' : 'Lead contact preference updated.');
  };

  const handleAddNote = async () => {
    if (!selectedLead || !noteText.trim() || !canEditLead) return;
    const nowIso = new Date().toISOString();
    const nextActs = [
      { id: `act_${Date.now()}`, type: 'note' as const, summary: noteText.trim(), actorUid: currentUser.uid, actorName: currentUser.name, createdAt: nowIso },
      ...(selectedLead.activities || []),
    ];
    await updateDoc(doc(db, p.leadDoc(selectedLead.id)), {
      activities: nextActs,
      firstRespondedAt: selectedLead.firstRespondedAt || nowIso,
      lastActivityAt: nowIso,
      updatedAt: nowIso,
    });
    setSelectedLead({ ...selectedLead, activities: nextActs });
    setNoteText('');
  };

  const handlePushToCrmOrBd = async (lead: MarketingLeadRecord, target: 'crm_lead' | 'crm_deal' | 'bd_lead') => {
    if (!canEditLead) return;
    const nowIso = new Date().toISOString();
    const historyNote = `From Digital Marketing (${lead.source}${lead.attribution?.utmCampaign ? ` · Campaign: ${lead.attribution.utmCampaign}` : ''} · Score: ${lead.score}).`;
    let createdId = '';

    if (target === 'crm_lead' && crmEnabled) {
      const ref = doc(collection(db, crmPaths(companyId).leads));
      await setDoc(ref, {
        id: ref.id,
        companyId,
        companyName: lead.companyName || lead.fullName,
        contactName: lead.fullName,
        email: lead.email,
        phone: lead.phone,
        source: lead.source,
        status: 'Qualified',
        score: lead.score,
        tags: [...(lead.tags || []), 'Marketing Qualified'],
        notes: historyNote,
        ownerId: lead.ownerId || currentUser.uid,
        ownerName: lead.ownerName || currentUser.name,
        teamId: lead.teamId,
        departmentId: lead.departmentId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      createdId = ref.id;
    } else if (target === 'crm_deal' && crmEnabled) {
      const ref = doc(collection(db, crmPaths(companyId).deals));
      await setDoc(ref, {
        id: ref.id,
        companyId,
        title: `${lead.companyName || lead.fullName} — Marketing Opportunity`,
        pipelineId: 'default',
        pipelineName: 'New Business',
        stage: 'Qualified',
        valueInr: 0,
        probabilityPct: 25,
        expectedCloseDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
        products: [],
        stageHistory: [{ stage: 'Qualified', at: nowIso, byUid: currentUser.uid }],
        notes: historyNote,
        lastActivityAt: nowIso,
        ownerId: lead.ownerId || currentUser.uid,
        ownerName: lead.ownerName || currentUser.name,
        teamId: lead.teamId,
        departmentId: lead.departmentId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      createdId = ref.id;
    } else if (target === 'bd_lead' && bdEnabled) {
      const ref = doc(collection(db, bdPaths(companyId).leads));
      await setDoc(ref, {
        id: ref.id,
        companyId,
        companyName: lead.companyName || lead.fullName,
        contactPersonName: lead.fullName,
        designation: lead.designation || '',
        mobileNumber: lead.phone || '',
        normalizedMobile: normalizeMarketingPhone(lead.phone),
        emailId: lead.email || '',
        city: lead.city || '',
        state: lead.state || '',
        leadSource: lead.source,
        hiringNeeds: lead.productInterest || '',
        remarks: historyNote,
        stage: 'New',
        callAttempts: 0,
        ownerId: lead.ownerId || currentUser.uid,
        assignedToName: lead.ownerName || currentUser.name,
        teamId: lead.teamId,
        departmentId: lead.departmentId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      createdId = ref.id;
    } else {
      showNotice('Target module is not enabled on your company plan.');
      return;
    }

    await updateDoc(doc(db, p.leadDoc(lead.id)), {
      stage: 'Converted',
      pushedTo: target,
      pushedRecordId: createdId,
      pushedAt: nowIso,
      convertedAt: nowIso,
      activities: [
        { id: `act_${Date.now()}`, type: 'handoff', summary: `Pushed to ${target === 'bd_lead' ? 'BD Module' : target === 'crm_deal' ? 'CRM Deal' : 'CRM Lead'}`, detail: historyNote, actorUid: currentUser.uid, actorName: currentUser.name, createdAt: nowIso },
        ...(lead.activities || []),
      ],
      updatedAt: nowIso,
    });
    showNotice(`Lead pushed to ${target === 'bd_lead' ? 'BD' : target === 'crm_deal' ? 'CRM Deals' : 'CRM Leads'} with full source history.`);
  };

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageForms || !newForm.name.trim()) return;
    const nowIso = new Date().toISOString();
    const ref = doc(collection(db, p.forms));
    const formRec: MarketingFormRecord = {
      id: ref.id,
      companyId,
      name: newForm.name.trim(),
      description: newForm.description.trim() || undefined,
      formKey: generateFormKey('vkf'),
      active: true,
      fields: [
        { key: 'fullName', label: 'Full Name', type: 'text', required: true },
        { key: 'companyName', label: 'Company Name', type: 'text', required: false },
        { key: 'email', label: 'Work Email', type: 'email', required: true },
        { key: 'phone', label: 'Mobile Number', type: 'phone', required: false },
        { key: 'city', label: 'City', type: 'text', required: false },
      ],
      dpdpConsentText: newForm.dpdpConsentText.trim(),
      requireDpdpConsent: newForm.requireDpdpConsent,
      thankYouMessage: newForm.thankYouMessage.trim(),
      defaultSource: newForm.defaultSource.trim() || 'Web Form',
      defaultCampaignId: newForm.defaultCampaignId || undefined,
      defaultProduct: newForm.defaultProduct.trim() || undefined,
      honeypotField: '_gotcha',
      submissionsCount: 0,
      spamBlockedCount: 0,
      ownerId: currentUser.uid,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await setDoc(ref, formRec);
    setFormModalOpen(false);
    setEmbedModalForm(formRec);
    setNewForm({ ...newForm, name: '', description: '', defaultProduct: '' });
    showNotice('Lead capture form created with a unique per-company key.');
  };

  const handleRotateFormKey = async (form: MarketingFormRecord) => {
    if (!canManageForms) return;
    const nextKey = generateFormKey('vkf');
    await updateDoc(doc(db, p.formDoc(form.id)), { formKey: nextKey, updatedAt: new Date().toISOString() });
    showNotice(`Form key rotated for "${form.name}". Update your embedded website form snippet.`);
  };

  const handleAddScoringRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCampaigns || !ruleForm.name.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.scoringRules), {
      companyId,
      ...ruleForm,
      points: Number(ruleForm.points),
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setRuleForm({ ...ruleForm, name: '', value: '' });
    showNotice('Lead scoring rule saved.');
  };

  const handleAddAssignmentRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCampaigns || !assignForm.name.trim() || assignForm.assigneeUids.length === 0) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, p.assignmentRules), {
      companyId,
      ...assignForm,
      priority: assignmentRules.length + 1,
      roundRobinCursor: 0,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setAssignForm({ name: '', mode: 'round_robin', matchValue: '', assigneeUids: [], maxLeadsPerRepPerDay: 20, respectWorkingHours: true });
    showNotice('Auto-assignment rule saved.');
  };

  const handleRecalcScores = async () => {
    if (!canEditLead) return;
    for (const l of leads) {
      const res = calculateLeadScore(l, scoringRules, settings.hotLeadScoreThreshold);
      if (res.score !== l.score || res.isHotLead !== l.isHotLead) {
        await updateDoc(doc(db, p.leadDoc(l.id)), { score: res.score, isHotLead: res.isHotLead, updatedAt: new Date().toISOString() });
      }
    }
    showNotice('Lead scores refreshed against active rules.');
  };

  if (mode === 'forms') {
    return (
      <div className="space-y-5">
        {notice && <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">{notice}</div>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Web Lead Capture Forms & Webhooks</h3>
            <p className="text-xs text-slate-500">Each form writes ONLY to {company.name}&apos;s workspace via a write-only endpoint with rate limiting, honeypot, spam checks & DPDP consent.</p>
          </div>
          {canManageForms && (
            <button onClick={() => setFormModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700">
              <Plus className="h-3.5 w-3.5" /> New Form
            </button>
          )}
        </div>

        {forms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
            <Code2 className="h-8 w-8 mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No capture forms yet</p>
            <p className="text-xs text-slate-500 mt-1">Create a hosted or embeddable form to capture website leads directly into {company.name}.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {forms.map((f) => (
              <div key={f.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{f.name}</h4>
                    <p className="text-xs text-slate-500">{f.defaultSource} · {f.active ? 'Active' : 'Paused'}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3 w-3" /> Write-only
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5">
                    <div className="text-slate-500">Captured</div>
                    <div className="font-semibold text-slate-900 dark:text-white">{f.submissionsCount || 0}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5">
                    <div className="text-slate-500">Spam blocked</div>
                    <div className="font-semibold text-amber-600">{f.spamBlockedCount || 0}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5">
                    <div className="text-slate-500">Honeypot</div>
                    <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">{f.honeypotField}</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800/50 rounded-lg p-2.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">DPDP Consent:</span> {f.dpdpConsentText}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setEmbedModalForm(f)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Code2 className="h-3.5 w-3.5" /> Embed / Webhook
                  </button>
                  {canManageForms && (
                    <button onClick={() => handleRotateFormKey(f)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                      <KeyRound className="h-3.5 w-3.5" /> Rotate Key
                    </button>
                  )}
                  {canManageForms && (
                    <button onClick={() => deleteDoc(doc(db, p.formDoc(f.id)))} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30">
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <Modal open={formModalOpen} onClose={() => setFormModalOpen(false)} title="Create Lead Capture Form">
          <form onSubmit={handleCreateForm} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium mb-1">Form Name *</label>
              <input required value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} placeholder="Website Demo Request" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Default Source</label>
                <input value={newForm.defaultSource} onChange={(e) => setNewForm({ ...newForm, defaultSource: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              </div>
              <div>
                <label className="block font-medium mb-1">Linked Campaign</label>
                <select value={newForm.defaultCampaignId} onChange={(e) => setNewForm({ ...newForm, defaultCampaignId: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                  <option value="">None</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">India DPDP Consent Checkbox Text *</label>
              <textarea required rows={2} value={newForm.dpdpConsentText} onChange={(e) => setNewForm({ ...newForm, dpdpConsentText: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium mb-1">Thank-you Message</label>
              <input value={newForm.thankYouMessage} onChange={(e) => setNewForm({ ...newForm, thankYouMessage: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFormModalOpen(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2">Cancel</button>
              <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white">Create Form</button>
            </div>
          </form>
        </Modal>

        <Modal open={Boolean(embedModalForm)} onClose={() => setEmbedModalForm(null)} title={embedModalForm ? `Embed & Webhook — ${embedModalForm.name}` : ''}>
          {embedModalForm && (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-3 space-y-1">
                <div className="text-slate-500">Per-form Key (bound strictly to this company)</div>
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] break-all">
                  <span>{embedModalForm.formKey}</span>
                  <button onClick={() => { void navigator.clipboard.writeText(embedModalForm.formKey); showNotice('Form key copied.'); }} className="shrink-0 text-indigo-600 hover:underline inline-flex items-center gap-1"><Copy className="h-3 w-3" /> Copy</button>
                </div>
              </div>
              <div>
                <div className="font-medium mb-1">HTML Embed Snippet (Write-only POST, Honeypot & DPDP Consent)</div>
                <pre className="rounded-lg bg-slate-900 text-slate-100 p-3 overflow-x-auto text-[11px] leading-relaxed">
                  {buildFormEmbedSnippet({ endpointUrl: '', companyId, form: embedModalForm })}
                </pre>
              </div>
              <p className="text-[11px] text-slate-500">
                Deploy the Cloud Function endpoint <code className="font-mono">submitMarketingLead</code> and replace the placeholder URL above. The endpoint accepts JSON or form-encoded POST requests only and never returns or exposes any company records.
              </p>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  if (mode === 'rules') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {notice && <div className="lg:col-span-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">{notice}</div>}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Lead Scoring Rules</h3>
              <p className="text-xs text-slate-500">Hot-lead alert threshold: {settings.hotLeadScoreThreshold} points</p>
            </div>
            {canEditLead && (
              <button onClick={handleRecalcScores} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                <RefreshCw className="h-3 w-3" /> Recalculate
              </button>
            )}
          </div>
          <div className="space-y-2">
            {scoringRules.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                <div>
                  <div className="font-medium text-slate-900 dark:text-white">{r.name}</div>
                  <div className="text-[11px] text-slate-500">{r.category.replace('_', ' ')} · {r.field} {r.operator} &ldquo;{r.value}&rdquo;</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${r.points >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{r.points >= 0 ? `+${r.points}` : r.points}</span>
                  {canManageCampaigns && (
                    <button onClick={() => deleteDoc(doc(db, p.scoringRuleDoc(r.id)))} className="text-slate-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {canManageCampaigns && (
            <form onSubmit={handleAddScoringRule} className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
              <div className="font-medium">Add Scoring Rule</div>
              <input required placeholder="Rule name (e.g. Director title)" value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <div className="grid grid-cols-3 gap-2">
                <select value={ruleForm.category} onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value as MarketingScoringRuleRecord['category'] })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="profile_fit">Profile fit</option>
                  <option value="engagement">Engagement</option>
                  <option value="inactivity">Inactivity</option>
                </select>
                <select value={ruleForm.field} onChange={(e) => setRuleForm({ ...ruleForm, field: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="designation">Designation</option>
                  <option value="companyName">Company</option>
                  <option value="city">City</option>
                  <option value="source">Source</option>
                  <option value="emailOpenedCount">Email opens</option>
                  <option value="emailClickedCount">Email clicks</option>
                  <option value="daysInactive">Days inactive</option>
                </select>
                <select value={ruleForm.operator} onChange={(e) => setRuleForm({ ...ruleForm, operator: e.target.value as MarketingScoringRuleRecord['operator'] })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="contains">Contains</option>
                  <option value="equals">Equals</option>
                  <option value="exists">Exists</option>
                  <option value="gte">&gt;=</option>
                  <option value="lte">&lt;=</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Value (e.g. director or 14)" value={ruleForm.value} onChange={(e) => setRuleForm({ ...ruleForm, value: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input type="number" placeholder="Points (+/-)" value={ruleForm.points} onChange={(e) => setRuleForm({ ...ruleForm, points: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              </div>
              <button type="submit" className="rounded-lg bg-indigo-600 px-3.5 py-2 font-medium text-white">Save Rule</button>
            </form>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Auto-Assignment Rules & SLA</h3>
            <p className="text-xs text-slate-500">First-response SLA: {settings.firstResponseSlaMinutes} mins · Working hours: {settings.workingHoursStart}–{settings.workingHoursEnd} IST</p>
          </div>
          <div className="space-y-2">
            {assignmentRules.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No assignment rules configured yet. New leads default to the form owner.</p>
            ) : (
              assignmentRules.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{r.name}</div>
                    <div className="text-[11px] text-slate-500">{r.mode.replace('_', ' ')}{r.matchValue ? ` · "${r.matchValue}"` : ''} · {r.assigneeUids.length} rep(s) · max {r.maxLeadsPerRepPerDay}/day</div>
                  </div>
                  {canManageCampaigns && (
                    <button onClick={() => deleteDoc(doc(db, p.assignmentRuleDoc(r.id)))} className="text-slate-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </div>
              ))
            )}
          </div>
          {canManageCampaigns && (
            <form onSubmit={handleAddAssignmentRule} className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
              <div className="font-medium">Add Assignment Rule</div>
              <input required placeholder="Rule name" value={assignForm.name} onChange={(e) => setAssignForm({ ...assignForm, name: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <div className="grid grid-cols-2 gap-2">
                <select value={assignForm.mode} onChange={(e) => setAssignForm({ ...assignForm, mode: e.target.value as MarketingAssignmentMode })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="round_robin">Round-robin</option>
                  <option value="by_source">By source</option>
                  <option value="by_location">By location</option>
                  <option value="by_product">By product</option>
                  <option value="by_campaign">By campaign</option>
                </select>
                <input placeholder="Match value (optional)" value={assignForm.matchValue} onChange={(e) => setAssignForm({ ...assignForm, matchValue: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={1} placeholder="Max leads/rep/day" value={assignForm.maxLeadsPerRepPerDay} onChange={(e) => setAssignForm({ ...assignForm, maxLeadsPerRepPerDay: Number(e.target.value) })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <label className="flex items-center gap-2 px-2"><input type="checkbox" checked={assignForm.respectWorkingHours} onChange={(e) => setAssignForm({ ...assignForm, respectWorkingHours: e.target.checked })} /> Respect IST hours</label>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 mb-1">Assign to team members:</div>
                <div className="flex flex-wrap gap-1.5">
                  {users.filter((u) => u.status === 'active' && !u.role.startsWith('vendor_')).map((u) => {
                    const checked = assignForm.assigneeUids.includes(u.uid);
                    return (
                      <button type="button" key={u.uid} onClick={() => setAssignForm({ ...assignForm, assigneeUids: checked ? assignForm.assigneeUids.filter((id) => id !== u.uid) : [...assignForm.assigneeUids, u.uid] })} className={`rounded-md border px-2 py-1 text-[11px] ${checked ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300' : 'border-slate-300 dark:border-slate-700'}`}>
                        {u.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button type="submit" className="rounded-lg bg-indigo-600 px-3.5 py-2 font-medium text-white">Save Rule</button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">{notice}</div>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search leads, campaigns, emails..." className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs w-60" />
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs">
            <option value="all">All stages</option>
            {MARKETING_LEAD_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {canCreateLead && (
          <div className="flex items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" /> Import CSV/Excel
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleImportLeadsFile} />
            </label>
            <button onClick={() => setLeadModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700">
              <UserPlus className="h-3.5 w-3.5" /> Add Lead
            </button>
          </div>
        )}
      </div>

      {filteredLeads.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
          <Sparkles className="h-8 w-8 mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No marketing leads yet</p>
          <p className="text-xs text-slate-500 mt-1">Add a lead manually, import Meta/Google ad exports, or connect a web capture form.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3.5 py-2.5 text-left font-medium">Lead</th>
                <th className="px-3.5 py-2.5 text-left font-medium">Source / Campaign</th>
                <th className="px-3.5 py-2.5 text-left font-medium">Stage</th>
                <th className="px-3.5 py-2.5 text-left font-medium">Score</th>
                <th className="px-3.5 py-2.5 text-left font-medium">SLA & Consent</th>
                <th className="px-3.5 py-2.5 text-left font-medium">Owner</th>
                <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLeads.map((lead) => {
                const breached = isSlaBreached(lead);
                return (
                  <tr key={lead.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3.5 py-2.5">
                      <button onClick={() => setSelectedLead(lead)} className="text-left font-medium text-slate-900 dark:text-white hover:text-indigo-600">
                        {lead.fullName}
                      </button>
                      <div className="text-[11px] text-slate-500">{lead.companyName || lead.email || lead.phone || '—'}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="text-slate-700 dark:text-slate-300">{lead.source}</div>
                      <div className="text-[11px] text-slate-500">{lead.attribution?.utmCampaign || lead.attribution?.campaignName || 'Direct'}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <select
                        disabled={!canEditLead}
                        value={lead.stage}
                        onChange={(e) => handleStageChange(lead, e.target.value as MarketingLeadStage)}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                      >
                        {MARKETING_LEAD_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className={`inline-flex items-center gap-1 font-semibold ${lead.isHotLead ? 'text-orange-600' : 'text-slate-700 dark:text-slate-300'}`}>
                        {lead.isHotLead && <Flame className="h-3.5 w-3.5" />} {lead.score}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 space-y-0.5">
                      {lead.doNotContact ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-rose-600"><Ban className="h-3 w-3" /> Do Not Contact</span>
                      ) : lead.dpdpConsentGranted ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600"><ShieldCheck className="h-3 w-3" /> DPDP Consent</span>
                      ) : (
                        <span className="text-[11px] text-slate-400">No consent</span>
                      )}
                      {breached && (
                        <div className="inline-flex items-center gap-1 text-[10px] text-amber-600"><Clock className="h-3 w-3" /> SLA breached</div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-400">{lead.ownerName || 'Assigned'}</td>
                    <td className="px-3.5 py-2.5 text-right space-x-1 whitespace-nowrap">
                      {canEditLead && crmEnabled && !lead.pushedTo && (
                        <button onClick={() => handlePushToCrmOrBd(lead, 'crm_lead')} title="Push to CRM" className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800 px-2 py-1 text-[11px] text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50">
                          <ArrowUpRight className="h-3 w-3" /> CRM
                        </button>
                      )}
                      {canEditLead && bdEnabled && !lead.pushedTo && (
                        <button onClick={() => handlePushToCrmOrBd(lead, 'bd_lead')} title="Push to BD" className="inline-flex items-center gap-1 rounded border border-teal-200 dark:border-teal-800 px-2 py-1 text-[11px] text-teal-700 dark:text-teal-300 hover:bg-teal-50">
                          <ArrowUpRight className="h-3 w-3" /> BD
                        </button>
                      )}
                      {lead.pushedTo && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600"><GitMerge className="h-3 w-3" /> {lead.pushedTo.replace('_', ' ')}</span>
                      )}
                      {canDeleteLead && (
                        <button onClick={() => deleteDoc(doc(db, p.leadDoc(lead.id)))} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={leadModalOpen} onClose={() => setLeadModalOpen(false)} title="Add Marketing Lead">
        <form onSubmit={handleCreateLead} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-medium mb-1">Full Name *</label><input required value={leadForm.fullName} onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">Company</label><input value={leadForm.companyName} onChange={(e) => setLeadForm({ ...leadForm, companyName: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">Email</label><input type="email" value={leadForm.email} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">Mobile</label><input value={leadForm.phone} onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">Designation</label><input value={leadForm.designation} onChange={(e) => setLeadForm({ ...leadForm, designation: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">Source</label><input value={leadForm.source} onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">City</label><input value={leadForm.city} onChange={(e) => setLeadForm({ ...leadForm, city: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
            <div><label className="block font-medium mb-1">UTM Campaign</label><input value={leadForm.utmCampaign} onChange={(e) => setLeadForm({ ...leadForm, utmCampaign: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" /></div>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={leadForm.dpdpConsentGranted} onChange={(e) => setLeadForm({ ...leadForm, dpdpConsentGranted: e.target.checked })} /> DPDP consent recorded</label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLeadModalOpen(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white">Save Lead</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(selectedLead)} onClose={() => setSelectedLead(null)} title={selectedLead ? selectedLead.fullName : ''}>
        {selectedLead && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
              <div><span className="text-slate-500">Email:</span> {selectedLead.email || '—'}</div>
              <div><span className="text-slate-500">Phone:</span> {selectedLead.phone || '—'}</div>
              <div><span className="text-slate-500">Source:</span> {selectedLead.source}</div>
              <div><span className="text-slate-500">Score:</span> {selectedLead.score} {selectedLead.isHotLead ? '(Hot)' : ''}</div>
              <div><span className="text-slate-500">UTM:</span> {[selectedLead.attribution?.utmSource, selectedLead.attribution?.utmMedium, selectedLead.attribution?.utmCampaign].filter(Boolean).join(' / ') || '—'}</div>
              <div><span className="text-slate-500">Added:</span> {formatDateIndia(selectedLead.createdAt)}</div>
            </div>
            {canEditLead && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => handleToggleDnc(selectedLead)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium">{selectedLead.doNotContact ? 'Remove DNC' : 'Mark Do Not Contact / Unsubscribe'}</button>
                {crmEnabled && !selectedLead.pushedTo && <button onClick={() => handlePushToCrmOrBd(selectedLead, 'crm_deal')} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-white font-medium">Push as CRM Deal</button>}
              </div>
            )}
            <div className="space-y-2">
              <div className="font-semibold">Activity Timeline</div>
              {canEditLead && (
                <div className="flex gap-2">
                  <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Log a call, email, or note..." className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5" />
                  <button onClick={handleAddNote} className="rounded-lg bg-slate-900 dark:bg-white dark:text-slate-900 text-white px-3 py-1.5 font-medium">Add</button>
                </div>
              )}
              <div className="max-h-48 overflow-y-auto space-y-1.5">
                {(selectedLead.activities || []).map((a) => (
                  <div key={a.id} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                    <div className="font-medium text-slate-800 dark:text-slate-200">{a.summary}</div>
                    <div className="text-[11px] text-slate-500">{a.actorName} · {formatDateIndia(a.createdAt)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

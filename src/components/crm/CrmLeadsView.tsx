import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowRightCircle, Download, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook, readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import {
  CRM_LEAD_SOURCES,
  INDIAN_STATES,
  assignCrmLead,
  normalizeCompanyName,
  normalizePhone10,
} from '../../lib/crmEngine';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmContactRecord,
  type CrmDealRecord,
  type CrmLeadRecord,
  type CrmLeadStatus,
  type CrmPipelineRecord,
  type CrmSettingsRecord,
} from '../../types/crm';
import type { CompanyUserRecord } from '../../types/vakya';

interface CrmLeadsViewProps {
  companyId: string;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
  leads: CrmLeadRecord[];
  pipelines: CrmPipelineRecord[];
  settings: CrmSettingsRecord;
  users: CompanyUserRecord[];
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmLeadsView: React.FC<CrmLeadsViewProps> = ({
  companyId,
  currentUser,
  readOnly,
  canCreate,
  canEdit,
  canDelete,
  canExport,
  leads,
  pipelines,
  settings,
  users,
  onAudit,
}) => {
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [assignMode, setAssignMode] = useState<'round_robin' | 'by_territory' | 'unassigned'>('round_robin');
  const [form, setForm] = useState<Partial<CrmLeadRecord>>({
    status: 'New',
    source: 'Website',
    score: 50,
    state: settings.supplierState,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (!q) return true;
      return [l.companyName, l.contactName, l.email, l.phone, l.source, l.territory].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [leads, search, statusFilter]);

  const handleSaveLead = async () => {
    if (!form.companyName?.trim() || !form.contactName?.trim()) {
      setNotice({ kind: 'err', text: 'Company Name and Contact Name are required.' });
      return;
    }
    const now = new Date().toISOString();
    const id = form.id || `lead_${Date.now()}`;
    const rec: CrmLeadRecord = {
      id,
      companyId,
      companyName: form.companyName.trim(),
      contactName: form.contactName.trim(),
      email: form.email?.trim() || undefined,
      normalizedEmail: form.email?.trim().toLowerCase() || undefined,
      phone: form.phone?.trim() || undefined,
      normalizedPhone: normalizePhone10(form.phone) || undefined,
      industry: form.industry?.trim() || undefined,
      city: form.city?.trim() || undefined,
      state: form.state || settings.supplierState,
      territory: form.territory || undefined,
      source: form.source || 'Website',
      status: (form.status as CrmLeadStatus) || 'New',
      score: Math.min(100, Math.max(0, Number(form.score) || 0)),
      lostReason: form.status === 'Unqualified' ? form.lostReason || settings.lostReasons[0] : undefined,
      notes: form.notes?.trim() || undefined,
      tags: [],
      ownerId: form.ownerId || currentUser.uid,
      ownerName: form.ownerName || currentUser.name,
      teamId: form.teamId || currentUser.teamId,
      departmentId: form.departmentId || currentUser.departmentId,
      createdAt: form.createdAt || now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.leadDoc(id)), rec);
    onAudit(form.id ? 'CRM_LEAD_UPDATED' : 'CRM_LEAD_CREATED', `${form.id ? 'Updated' : 'Created'} CRM lead ${rec.companyName}.`, id);
    setModalOpen(false);
    setForm({ status: 'New', source: 'Website', score: 50, state: settings.supplierState });
    setNotice({ kind: 'ok', text: `Saved lead ${rec.companyName}.` });
  };

  /** One-click conversion to Account + Contact + Deal preserving lead history */
  const handleConvert = async (lead: CrmLeadRecord) => {
    if (!canEdit || lead.convertedAt) return;
    const now = new Date().toISOString();
    const defaultPipeline = pipelines.find((p) => p.isDefault) || pipelines[0];
    const firstStage = defaultPipeline?.stages[0] || { name: 'Discovery', probabilityPct: 20 };
    const accId = `acc_${Date.now()}`;
    const conId = `con_${Date.now() + 1}`;
    const dealId = `deal_${Date.now() + 2}`;

    const historyNote = `Converted from CRM Lead (${lead.source}, Score ${lead.score}/100) on ${now.slice(0, 10)}.\nOriginal notes: ${lead.notes || 'None'}`;

    const acc: CrmAccountRecord = {
      id: accId,
      companyId,
      name: lead.companyName,
      normalizedName: normalizeCompanyName(lead.companyName),
      industry: lead.industry,
      phone: lead.phone,
      email: lead.email,
      city: lead.city,
      state: lead.state || settings.supplierState,
      territory: lead.territory,
      tags: ['Converted Lead'],
      sourceModule: 'crm',
      sourceLeadId: lead.id,
      convertedHistoryNote: historyNote,
      ownerId: lead.ownerId,
      ownerName: lead.ownerName,
      teamId: lead.teamId,
      departmentId: lead.departmentId,
      createdAt: now,
      updatedAt: now,
    };
    const con: CrmContactRecord = {
      id: conId,
      companyId,
      accountId: accId,
      accountName: acc.name,
      fullName: lead.contactName,
      email: lead.email,
      normalizedEmail: lead.normalizedEmail,
      phone: lead.phone,
      normalizedPhone: lead.normalizedPhone,
      city: lead.city,
      state: lead.state,
      tags: ['Converted Lead'],
      sourceLeadId: lead.id,
      ownerId: lead.ownerId,
      ownerName: lead.ownerName,
      teamId: lead.teamId,
      departmentId: lead.departmentId,
      createdAt: now,
      updatedAt: now,
    };
    const closeDate = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const deal: CrmDealRecord = {
      id: dealId,
      companyId,
      title: `${lead.companyName} — New Opportunity`,
      pipelineId: defaultPipeline?.id || 'default',
      pipelineName: defaultPipeline?.name || 'New Business',
      stage: firstStage.name,
      valueInr: 0,
      probabilityPct: firstStage.probabilityPct,
      expectedCloseDate: closeDate,
      accountId: accId,
      accountName: acc.name,
      contactId: conId,
      contactName: con.fullName,
      source: lead.source,
      sourceLeadId: lead.id,
      products: [],
      stageHistory: [{ toStage: firstStage.name, changedByUid: currentUser.uid, changedByName: currentUser.name, changedAt: now, note: 'Created on lead conversion' }],
      lastActivityAt: now,
      ownerId: lead.ownerId,
      ownerName: lead.ownerName,
      teamId: lead.teamId,
      departmentId: lead.departmentId,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(doc(db, paths.accountDoc(accId)), acc);
    await setDoc(doc(db, paths.contactDoc(conId)), con);
    await setDoc(doc(db, paths.dealDoc(dealId)), deal);
    await addDoc(collection(db, paths.activities), {
      companyId,
      entityType: 'account',
      entityId: accId,
      entityLabel: acc.name,
      kind: 'Note',
      subject: 'Lead converted with full history',
      details: historyNote,
      status: 'Done',
      completedAt: now,
      ownerId: lead.ownerId,
      ownerName: lead.ownerName,
      teamId: lead.teamId,
      departmentId: lead.departmentId,
      createdAt: now,
      updatedAt: now,
    });
    await updateDoc(doc(db, paths.leadDoc(lead.id)), {
      status: 'Qualified',
      convertedAt: now,
      convertedAccountId: accId,
      convertedContactId: conId,
      convertedDealId: dealId,
      updatedAt: now,
    });
    onAudit('CRM_LEAD_CONVERTED', `Converted lead ${lead.companyName} into Account, Contact, and Deal.`, lead.id);
    setNotice({ kind: 'ok', text: `Converted ${lead.companyName} into Account, Contact, and Deal with full history.` });
  };

  const handleImport = async (file: File) => {
    try {
      const sheet = await readSpreadsheetFile(file);
      const activeMembers = users.filter((u) => u.status === 'active').map((u) => ({ uid: u.uid, name: u.name, teamId: u.teamId, departmentId: u.departmentId }));
      const now = new Date().toISOString();
      let count = 0;
      for (const row of sheet.rows) {
        const companyName = String(row['Company Name'] || row.Company || '').trim();
        const contactName = String(row['Contact Name'] || row.Name || '').trim();
        if (!companyName || !contactName) continue;
        const territory = String(row.Territory || '').trim();
        const assigned = assignCrmLead({ index: count, mode: assignMode, territory, members: activeMembers });
        const id = `lead_${Date.now()}_${count}`;
        await setDoc(doc(db, paths.leadDoc(id)), {
          id,
          companyId,
          companyName,
          contactName,
          email: String(row.Email || '').trim() || undefined,
          normalizedEmail: String(row.Email || '').trim().toLowerCase() || undefined,
          phone: String(row.Phone || row.Mobile || '').trim() || undefined,
          normalizedPhone: normalizePhone10(String(row.Phone || row.Mobile || '')) || undefined,
          source: String(row.Source || 'Excel Import').trim(),
          status: 'New',
          score: Number(row.Score) || 50,
          territory: territory || undefined,
          city: String(row.City || '').trim() || undefined,
          state: String(row.State || settings.supplierState).trim(),
          notes: String(row.Notes || '').trim() || undefined,
          tags: [],
          ownerId: assigned.uid || currentUser.uid,
          ownerName: assigned.name || currentUser.name,
          teamId: assigned.teamId || currentUser.teamId,
          departmentId: assigned.departmentId || currentUser.departmentId,
          createdAt: now,
          updatedAt: now,
        } satisfies CrmLeadRecord);
        count += 1;
      }
      onAudit('CRM_LEADS_IMPORTED', `Imported ${count} CRM leads (${assignMode}).`);
      setNotice({ kind: 'ok', text: `Imported ${count} leads using ${assignMode.replace('_', ' ')} assignment.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not import spreadsheet.' });
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div className={`rounded-lg px-3.5 py-2 text-xs flex justify-between items-center ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search leads..." className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <option value="all">All Statuses</option>
            {(['New', 'Contacted', 'Qualified', 'Unqualified'] as CrmLeadStatus[]).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && canCreate && (
            <>
              <select value={assignMode} onChange={(e) => setAssignMode(e.target.value as 'round_robin' | 'by_territory' | 'unassigned')} className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" title="Import assignment mode">
                <option value="round_robin">Round-robin assign</option>
                <option value="by_territory">By territory</option>
                <option value="unassigned">Keep mine</option>
              </select>
              <label className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5 cursor-pointer">
                <Upload className="h-3.5 w-3.5" /> Import Excel
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) void handleImport(e.target.files[0]); e.target.value = ''; }} />
              </label>
            </>
          )}
          {canExport && (
            <button type="button" onClick={() => {
              downloadExcelWorkbook(
                'crm_leads.xlsx',
                'Leads',
                ['Company', 'Contact', 'Email', 'Phone', 'Source', 'Status', 'Score', 'Territory', 'Owner'],
                filtered.map((l) => [l.companyName, l.contactName, l.email || '', l.phone || '', l.source, l.status, l.score, l.territory || '', l.ownerName || ''])
              );
              onAudit('CRM_LEADS_EXPORTED', `Exported ${filtered.length} CRM leads.`);
            }} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" /> Export
            </button>
          )}
          {!readOnly && canCreate && (
            <button type="button" onClick={() => { setForm({ status: 'New', source: 'Website', score: 50, state: settings.supplierState }); setModalOpen(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Add Lead
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
            <tr>
              <th className="p-3">Company / Contact</th>
              <th className="p-3">Source</th>
              <th className="p-3">Status</th>
              <th className="p-3">Score</th>
              <th className="p-3">Territory</th>
              <th className="p-3">Owner</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-500">No CRM leads yet. Add a lead or import from Excel.</td></tr>
            ) : filtered.map((l) => (
              <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="p-3">
                  <div className="font-semibold">{l.companyName}</div>
                  <div className="text-[11px] text-slate-500">{l.contactName}{l.email ? ` · ${l.email}` : ''}</div>
                </td>
                <td className="p-3">{l.source}</td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">{l.status}</span>
                  {l.lostReason && <div className="text-[10px] text-red-500 mt-0.5">{l.lostReason}</div>}
                </td>
                <td className="p-3 font-semibold">{l.score}/100</td>
                <td className="p-3">{l.territory || '—'}</td>
                <td className="p-3">{l.ownerName || '—'}</td>
                <td className="p-3 text-right space-x-2 whitespace-nowrap">
                  {l.convertedAt ? (
                    <span className="text-emerald-600 font-semibold">Converted</span>
                  ) : !readOnly && canEdit ? (
                    <button type="button" onClick={() => void handleConvert(l)} className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-semibold">
                      <ArrowRightCircle className="h-3.5 w-3.5" /> Convert
                    </button>
                  ) : null}
                  {!readOnly && canEdit && <button type="button" onClick={() => { setForm(l); setModalOpen(true); }} className="text-slate-600 hover:underline">Edit</button>}
                  {!readOnly && canDelete && <button type="button" onClick={() => { if (confirm(`Delete lead ${l.companyName}?`)) void deleteDoc(doc(db, paths.leadDoc(l.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg p-5 space-y-3">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">{form.id ? 'Edit Lead' : 'Capture Lead'}</h3><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <input value={form.companyName || ''} onChange={(e) => setForm({ ...form, companyName: e.target.value })} placeholder="Company Name *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={form.contactName || ''} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Contact Name *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select value={form.source || 'Website'} onChange={(e) => setForm({ ...form, source: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {CRM_LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={form.status || 'New'} onChange={(e) => setForm({ ...form, status: e.target.value as CrmLeadStatus })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {(['New', 'Contacted', 'Qualified', 'Unqualified'] as CrmLeadStatus[]).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="number" min={0} max={100} value={form.score ?? 50} onChange={(e) => setForm({ ...form, score: Number(e.target.value) })} placeholder="Lead Score (0-100)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select value={form.territory || ''} onChange={(e) => setForm({ ...form, territory: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Territory (optional)</option>
                {settings.territories.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <select value={form.state || settings.supplierState} onChange={(e) => setForm({ ...form, state: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {form.status === 'Unqualified' && (
                <select value={form.lostReason || settings.lostReasons[0]} onChange={(e) => setForm({ ...form, lostReason: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                  {settings.lostReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              )}
              <textarea value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes / requirements..." rows={2} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 sm:col-span-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void handleSaveLead()} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white">Save Lead</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

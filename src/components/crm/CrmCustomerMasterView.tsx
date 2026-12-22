import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Building2,
  Download,
  GitMerge,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook, readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import {
  INDIAN_STATES,
  detectDuplicateAccounts,
  detectDuplicateContacts,
  mergeAccounts,
  normalizeCompanyName,
  normalizePhone10,
} from '../../lib/crmEngine';
import { formatDateIndia, formatDateTimeIST } from '../../lib/indiaFormat';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmActivityKind,
  type CrmActivityRecord,
  type CrmContactRecord,
  type CrmSettingsRecord,
} from '../../types/crm';
import type { CompanyUserRecord, CustomFieldRecord } from '../../types/vakya';

interface CrmCustomerMasterViewProps {
  companyId: string;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  isAdmin: boolean;
  canExport: boolean;
  canCreateAcc: boolean;
  canEditAcc: boolean;
  canDeleteAcc: boolean;
  canCreateCon: boolean;
  canEditCon: boolean;
  canDeleteCon: boolean;
  accounts: CrmAccountRecord[];
  contacts: CrmContactRecord[];
  activities: CrmActivityRecord[];
  customFields: CustomFieldRecord[];
  settings: CrmSettingsRecord;
  legacyConverted: { id: string; title: string; notes?: string; createdAt?: string }[];
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmCustomerMasterView: React.FC<CrmCustomerMasterViewProps> = ({
  companyId,
  currentUser,
  readOnly,
  canExport,
  canCreateAcc,
  canEditAcc,
  canDeleteAcc,
  canCreateCon,
  canEditCon,
  canDeleteCon,
  accounts,
  contacts,
  activities,
  customFields,
  settings,
  legacyConverted,
  onAudit,
}) => {
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [sub, setSub] = useState<'accounts' | 'contacts'>('accounts');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [accModal, setAccModal] = useState(false);
  const [accForm, setAccForm] = useState<Partial<CrmAccountRecord>>({ state: settings.supplierState, tags: [] });
  const [tagsInput, setTagsInput] = useState('');
  const [customInput, setCustomInput] = useState<Record<string, string>>({});

  const [conModal, setConModal] = useState(false);
  const [conForm, setConForm] = useState<Partial<CrmContactRecord>>({ state: settings.supplierState, tags: [] });

  const [timelineAcc, setTimelineAcc] = useState<CrmAccountRecord | null>(null);
  const [tlKind, setTlKind] = useState<CrmActivityKind>('Call');
  const [tlSubject, setTlSubject] = useState('');
  const [tlDetails, setTlDetails] = useState('');

  const [mergePrimaryId, setMergePrimaryId] = useState('');
  const [mergeSecondaryId, setMergeSecondaryId] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);

  const crmFields = customFields.filter((f) => f.moduleKey === 'crm' || f.moduleKey === 'shared');

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) =>
      [a.name, a.industry, a.city, a.state, a.gstNumber, ...(a.tags || [])].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [accounts, search]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      [c.fullName, c.accountName, c.email, c.phone, c.designation].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [contacts, search]);

  const accDuplicates = useMemo(
    () => (accForm.name ? detectDuplicateAccounts(accounts, { name: accForm.name, gstNumber: accForm.gstNumber, email: accForm.email, excludeId: accForm.id }) : []),
    [accounts, accForm]
  );

  const conDuplicates = useMemo(
    () => (conForm.email || conForm.phone ? detectDuplicateContacts(contacts, { email: conForm.email, phone: conForm.phone, excludeId: conForm.id }) : []),
    [contacts, conForm]
  );

  const handleSaveAccount = async () => {
    if (!accForm.name?.trim()) {
      setNotice({ kind: 'err', text: 'Account name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const tags = tagsInput.split(',').map((s) => s.trim()).filter(Boolean);
    const id = accForm.id || `acc_${Date.now()}`;
    const rec: CrmAccountRecord = {
      id,
      companyId,
      name: accForm.name.trim(),
      normalizedName: normalizeCompanyName(accForm.name),
      industry: accForm.industry?.trim() || undefined,
      companySize: accForm.companySize?.trim() || undefined,
      segment: accForm.segment?.trim() || undefined,
      website: accForm.website?.trim() || undefined,
      phone: accForm.phone?.trim() || undefined,
      email: accForm.email?.trim() || undefined,
      address: accForm.address?.trim() || undefined,
      city: accForm.city?.trim() || undefined,
      state: accForm.state || settings.supplierState,
      gstNumber: accForm.gstNumber?.trim().toUpperCase() || undefined,
      territory: accForm.territory || undefined,
      tags,
      customFields: Object.keys(customInput).length > 0 ? customInput : accForm.customFields,
      sourceModule: accForm.sourceModule || 'crm',
      ownerId: accForm.ownerId || currentUser.uid,
      ownerName: accForm.ownerName || currentUser.name,
      teamId: accForm.teamId || currentUser.teamId,
      departmentId: accForm.departmentId || currentUser.departmentId,
      createdAt: accForm.createdAt || now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.accountDoc(id)), rec);
    onAudit(accForm.id ? 'CRM_ACCOUNT_UPDATED' : 'CRM_ACCOUNT_CREATED', `${accForm.id ? 'Updated' : 'Created'} account ${rec.name}.`, id);
    setAccModal(false);
    setAccForm({ state: settings.supplierState, tags: [] });
    setTagsInput('');
    setCustomInput({});
    setNotice({ kind: 'ok', text: `Saved account ${rec.name}.` });
  };

  const handleSaveContact = async () => {
    if (!conForm.fullName?.trim()) {
      setNotice({ kind: 'err', text: 'Contact full name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const acc = accounts.find((a) => a.id === conForm.accountId);
    const id = conForm.id || `con_${Date.now()}`;
    const rec: CrmContactRecord = {
      id,
      companyId,
      accountId: acc?.id,
      accountName: acc?.name,
      fullName: conForm.fullName.trim(),
      designation: conForm.designation?.trim() || undefined,
      email: conForm.email?.trim() || undefined,
      normalizedEmail: conForm.email?.trim().toLowerCase() || undefined,
      phone: conForm.phone?.trim() || undefined,
      normalizedPhone: normalizePhone10(conForm.phone) || undefined,
      city: conForm.city?.trim() || undefined,
      state: conForm.state || settings.supplierState,
      tags: tagsInput.split(',').map((s) => s.trim()).filter(Boolean),
      customFields: Object.keys(customInput).length > 0 ? customInput : conForm.customFields,
      ownerId: conForm.ownerId || currentUser.uid,
      ownerName: conForm.ownerName || currentUser.name,
      teamId: conForm.teamId || currentUser.teamId,
      departmentId: conForm.departmentId || currentUser.departmentId,
      createdAt: conForm.createdAt || now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.contactDoc(id)), rec);
    onAudit(conForm.id ? 'CRM_CONTACT_UPDATED' : 'CRM_CONTACT_CREATED', `${conForm.id ? 'Updated' : 'Created'} contact ${rec.fullName}.`, id);
    setConModal(false);
    setConForm({ state: settings.supplierState, tags: [] });
    setTagsInput('');
    setCustomInput({});
    setNotice({ kind: 'ok', text: `Saved contact ${rec.fullName}.` });
  };

  const handleMergeAccounts = async () => {
    const primary = accounts.find((a) => a.id === mergePrimaryId);
    const secondary = accounts.find((a) => a.id === mergeSecondaryId);
    if (!primary || !secondary || primary.id === secondary.id) return;
    const merged = mergeAccounts(primary, secondary);
    await setDoc(doc(db, paths.accountDoc(primary.id)), merged);
    // Re-link contacts from secondary to primary
    const linked = contacts.filter((c) => c.accountId === secondary.id);
    for (const c of linked) {
      await updateDoc(doc(db, paths.contactDoc(c.id)), { accountId: primary.id, accountName: primary.name });
    }
    if (canDeleteAcc) {
      await deleteDoc(doc(db, paths.accountDoc(secondary.id)));
    }
    onAudit('CRM_ACCOUNT_MERGED', `Merged account "${secondary.name}" into "${primary.name}".`, primary.id);
    setMergeOpen(false);
    setMergePrimaryId('');
    setMergeSecondaryId('');
    setNotice({ kind: 'ok', text: `Merged "${secondary.name}" into "${primary.name}".` });
  };

  const handleAddTimelineEntry = async () => {
    if (!timelineAcc || !tlSubject.trim()) return;
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.activities), {
      companyId,
      entityType: 'account',
      entityId: timelineAcc.id,
      entityLabel: timelineAcc.name,
      kind: tlKind,
      subject: tlSubject.trim(),
      details: tlDetails.trim() || undefined,
      status: tlKind === 'Task' ? 'Open' : 'Done',
      completedAt: tlKind === 'Task' ? undefined : now,
      ownerId: currentUser.uid,
      ownerName: currentUser.name,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: now,
      updatedAt: now,
    });
    setTlSubject('');
    setTlDetails('');
  };

  const handleImport = async (file: File) => {
    try {
      const sheet = await readSpreadsheetFile(file);
      const now = new Date().toISOString();
      let added = 0;
      for (const row of sheet.rows) {
        if (sub === 'accounts') {
          const name = String(row['Account Name'] || row['Company Name'] || row.Name || '').trim();
          if (!name) continue;
          const id = `acc_${Date.now()}_${added}`;
          await setDoc(doc(db, paths.accountDoc(id)), {
            id,
            companyId,
            name,
            normalizedName: normalizeCompanyName(name),
            industry: String(row.Industry || '').trim() || undefined,
            companySize: String(row.Size || row['Company Size'] || '').trim() || undefined,
            city: String(row.City || '').trim() || undefined,
            state: String(row.State || settings.supplierState).trim(),
            gstNumber: String(row.GST || row.GSTIN || '').trim().toUpperCase() || undefined,
            email: String(row.Email || '').trim() || undefined,
            phone: String(row.Phone || '').trim() || undefined,
            tags: [],
            ownerId: currentUser.uid,
            ownerName: currentUser.name,
            teamId: currentUser.teamId,
            departmentId: currentUser.departmentId,
            createdAt: now,
            updatedAt: now,
          } satisfies CrmAccountRecord);
          added += 1;
        } else {
          const fullName = String(row['Full Name'] || row.Name || row['Contact Name'] || '').trim();
          if (!fullName) continue;
          const id = `con_${Date.now()}_${added}`;
          await setDoc(doc(db, paths.contactDoc(id)), {
            id,
            companyId,
            fullName,
            designation: String(row.Designation || '').trim() || undefined,
            email: String(row.Email || '').trim() || undefined,
            normalizedEmail: String(row.Email || '').trim().toLowerCase() || undefined,
            phone: String(row.Phone || '').trim() || undefined,
            normalizedPhone: normalizePhone10(String(row.Phone || '')) || undefined,
            tags: [],
            ownerId: currentUser.uid,
            ownerName: currentUser.name,
            teamId: currentUser.teamId,
            departmentId: currentUser.departmentId,
            createdAt: now,
            updatedAt: now,
          } satisfies CrmContactRecord);
          added += 1;
        }
      }
      onAudit('CRM_CUSTOMER_IMPORTED', `Imported ${added} ${sub} from ${file.name}.`);
      setNotice({ kind: 'ok', text: `Imported ${added} ${sub}.` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not import spreadsheet. Use .xlsx or .csv format.' });
    }
  };

  const handleExport = () => {
    if (!canExport) return;
    if (sub === 'accounts') {
      downloadExcelWorkbook(
        'crm_accounts.xlsx',
        'Accounts',
        ['Name', 'Industry', 'Size', 'Segment', 'GSTIN', 'City', 'State', 'Territory', 'Email', 'Phone', 'Source', 'Owner'],
        filteredAccounts.map((a) => [a.name, a.industry || '', a.companySize || '', a.segment || '', a.gstNumber || '', a.city || '', a.state || '', a.territory || '', a.email || '', a.phone || '', a.sourceModule || 'crm', a.ownerName || ''])
      );
    } else {
      downloadExcelWorkbook(
        'crm_contacts.xlsx',
        'Contacts',
        ['Full Name', 'Account', 'Designation', 'Email', 'Phone', 'City', 'State', 'Owner'],
        filteredContacts.map((c) => [c.fullName, c.accountName || '', c.designation || '', c.email || '', c.phone || '', c.city || '', c.state || '', c.ownerName || ''])
      );
    }
    onAudit('CRM_CUSTOMER_EXPORTED', `Exported ${sub} (${sub === 'accounts' ? filteredAccounts.length : filteredContacts.length} rows).`);
  };

  const timelineItems = timelineAcc
    ? activities.filter((a) => a.entityType === 'account' && a.entityId === timelineAcc.id)
    : [];

  return (
    <div className="space-y-4">
      {notice && (
        <div className={`rounded-lg px-3.5 py-2 text-xs flex justify-between items-center ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
          <button type="button" onClick={() => setSub('accounts')} className={`px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 ${sub === 'accounts' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : ''}`}>
            <Building2 className="h-3.5 w-3.5" /> Accounts ({accounts.length})
          </button>
          <button type="button" onClick={() => setSub('contacts')} className={`px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 ${sub === 'contacts' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : ''}`}>
            <Users className="h-3.5 w-3.5" /> Contacts ({contacts.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${sub}...`} className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          {sub === 'accounts' && canEditAcc && accounts.length >= 2 && !readOnly && (
            <button type="button" onClick={() => setMergeOpen(true)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5">
              <GitMerge className="h-3.5 w-3.5" /> Merge Duplicates
            </button>
          )}
          {!readOnly && ((sub === 'accounts' && canCreateAcc) || (sub === 'contacts' && canCreateCon)) && (
            <label className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5 cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Import Excel
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) void handleImport(e.target.files[0]); e.target.value = ''; }} />
            </label>
          )}
          {canExport && (
            <button type="button" onClick={handleExport} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" /> Export
            </button>
          )}
          {!readOnly && sub === 'accounts' && canCreateAcc && (
            <button type="button" onClick={() => { setAccForm({ state: settings.supplierState, tags: [] }); setTagsInput(''); setCustomInput({}); setAccModal(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Add Account
            </button>
          )}
          {!readOnly && sub === 'contacts' && canCreateCon && (
            <button type="button" onClick={() => { setConForm({ state: settings.supplierState, tags: [] }); setTagsInput(''); setCustomInput({}); setConModal(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Add Contact
            </button>
          )}
        </div>
      </div>

      {sub === 'accounts' && legacyConverted.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 p-3 text-xs">
          <div className="font-semibold text-amber-900 dark:text-amber-200 mb-1">Earlier BD Conversions ({legacyConverted.length})</div>
          <div className="flex flex-wrap gap-2">
            {legacyConverted.map((lc) => (
              <span key={lc.id} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-700">
                {lc.title} {lc.createdAt ? `· ${formatDateIndia(lc.createdAt)}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {sub === 'accounts' ? (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3">Account</th>
                <th className="p-3">Industry / Size</th>
                <th className="p-3">GSTIN</th>
                <th className="p-3">Location / Territory</th>
                <th className="p-3">Source</th>
                <th className="p-3">Owner</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAccounts.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-500">No accounts yet. Add an account or convert a BD/CRM lead.</td></tr>
              ) : filteredAccounts.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3">
                    <button type="button" onClick={() => setTimelineAcc(a)} className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline text-left">{a.name}</button>
                    {a.tags?.length > 0 && <div className="text-[10px] text-slate-500">{a.tags.join(', ')}</div>}
                  </td>
                  <td className="p-3">{a.industry || '—'}{a.companySize ? ` · ${a.companySize}` : ''}</td>
                  <td className="p-3 font-mono">{a.gstNumber || '—'}</td>
                  <td className="p-3">{[a.city, a.state].filter(Boolean).join(', ') || '—'}{a.territory ? ` (${a.territory})` : ''}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 uppercase">{a.sourceModule || 'crm'}</span>
                  </td>
                  <td className="p-3">{a.ownerName || '—'}</td>
                  <td className="p-3 text-right space-x-2">
                    <button type="button" onClick={() => setTimelineAcc(a)} className="text-indigo-600 hover:underline">Timeline</button>
                    {canEditAcc && !readOnly && <button type="button" onClick={() => { setAccForm(a); setTagsInput((a.tags || []).join(', ')); setCustomInput(a.customFields || {}); setAccModal(true); }} className="text-slate-600 hover:underline">Edit</button>}
                    {canDeleteAcc && !readOnly && <button type="button" onClick={() => { if (confirm(`Delete account ${a.name}?`)) void deleteDoc(doc(db, paths.accountDoc(a.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Account</th>
                <th className="p-3">Email</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Owner</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredContacts.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-slate-500">No contacts yet.</td></tr>
              ) : filteredContacts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3 font-semibold">{c.fullName}{c.designation ? <div className="text-[10px] font-normal text-slate-500">{c.designation}</div> : null}</td>
                  <td className="p-3">{c.accountName || '—'}</td>
                  <td className="p-3">{c.email || '—'}</td>
                  <td className="p-3">{c.phone || '—'}</td>
                  <td className="p-3">{c.ownerName || '—'}</td>
                  <td className="p-3 text-right space-x-2">
                    {canEditCon && !readOnly && <button type="button" onClick={() => { setConForm(c); setTagsInput((c.tags || []).join(', ')); setCustomInput(c.customFields || {}); setConModal(true); }} className="text-slate-600 hover:underline">Edit</button>}
                    {canDeleteCon && !readOnly && <button type="button" onClick={() => { if (confirm(`Delete contact ${c.fullName}?`)) void deleteDoc(doc(db, paths.contactDoc(c.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Account Modal */}
      {accModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">{accForm.id ? 'Edit Account' : 'New Account'}</h3><button type="button" onClick={() => setAccModal(false)}><X className="h-4 w-4" /></button></div>
            {accDuplicates.length > 0 && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 text-xs flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Possible duplicate: {accDuplicates.map((d) => d.name).join(', ')}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <input value={accForm.name || ''} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} placeholder="Company Name *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 sm:col-span-2" />
              <input value={accForm.industry || ''} onChange={(e) => setAccForm({ ...accForm, industry: e.target.value })} placeholder="Industry" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.companySize || ''} onChange={(e) => setAccForm({ ...accForm, companySize: e.target.value })} placeholder="Company Size (e.g. 50-200)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.gstNumber || ''} onChange={(e) => setAccForm({ ...accForm, gstNumber: e.target.value })} placeholder="GST Number (GSTIN)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.segment || ''} onChange={(e) => setAccForm({ ...accForm, segment: e.target.value })} placeholder="Customer Segment (e.g. Enterprise)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.email || ''} onChange={(e) => setAccForm({ ...accForm, email: e.target.value })} placeholder="Email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.phone || ''} onChange={(e) => setAccForm({ ...accForm, phone: e.target.value })} placeholder="Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.city || ''} onChange={(e) => setAccForm({ ...accForm, city: e.target.value })} placeholder="City" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select value={accForm.state || settings.supplierState} onChange={(e) => setAccForm({ ...accForm, state: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={accForm.territory || ''} onChange={(e) => setAccForm({ ...accForm, territory: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Territory (optional)</option>
                {settings.territories.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="Tags (comma separated)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={accForm.address || ''} onChange={(e) => setAccForm({ ...accForm, address: e.target.value })} placeholder="Full Address" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 sm:col-span-2" />
              {crmFields.map((cf) => (
                <input key={cf.id} value={customInput[cf.fieldKey] || ''} onChange={(e) => setCustomInput({ ...customInput, [cf.fieldKey]: e.target.value })} placeholder={cf.label} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAccModal(false)} className="px-3 py-1.5 text-xs rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void handleSaveAccount()} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white">Save Account</button>
            </div>
          </div>
        </div>
      )}

      {/* Contact Modal */}
      {conModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-5 space-y-3">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">{conForm.id ? 'Edit Contact' : 'New Contact'}</h3><button type="button" onClick={() => setConModal(false)}><X className="h-4 w-4" /></button></div>
            {conDuplicates.length > 0 && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 text-xs flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Possible duplicate: {conDuplicates.map((d) => d.fullName).join(', ')}
              </div>
            )}
            <div className="space-y-2.5 text-xs">
              <input value={conForm.fullName || ''} onChange={(e) => setConForm({ ...conForm, fullName: e.target.value })} placeholder="Full Name *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select value={conForm.accountId || ''} onChange={(e) => setConForm({ ...conForm, accountId: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Link to Account (optional)</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <input value={conForm.designation || ''} onChange={(e) => setConForm({ ...conForm, designation: e.target.value })} placeholder="Designation" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={conForm.email || ''} onChange={(e) => setConForm({ ...conForm, email: e.target.value })} placeholder="Email" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={conForm.phone || ''} onChange={(e) => setConForm({ ...conForm, phone: e.target.value })} placeholder="Phone" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="Tags (comma separated)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConModal(false)} className="px-3 py-1.5 text-xs rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void handleSaveContact()} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white">Save Contact</button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Modal */}
      {mergeOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">Merge Duplicate Accounts</h3><button type="button" onClick={() => setMergeOpen(false)}><X className="h-4 w-4" /></button></div>
            <p className="text-slate-500">Keeps the primary record, combines tags & missing fields, and re-links contacts from the duplicate account.</p>
            <select value={mergePrimaryId} onChange={(e) => setMergePrimaryId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
              <option value="">Select Primary Account (keep)</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <select value={mergeSecondaryId} onChange={(e) => setMergeSecondaryId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
              <option value="">Select Duplicate Account (merge & remove)</option>
              {accounts.filter((a) => a.id !== mergePrimaryId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMergeOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="button" disabled={!mergePrimaryId || !mergeSecondaryId} onClick={() => void handleMergeAccounts()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white disabled:opacity-50">Merge</button>
            </div>
          </div>
        </div>
      )}

      {/* Account Timeline Drawer */}
      {timelineAcc && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md h-full flex flex-col p-5 overflow-y-auto space-y-4">
            <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-base">{timelineAcc.name}</h3>
                <p className="text-xs text-slate-500">{timelineAcc.gstNumber || 'No GSTIN'} · {[timelineAcc.city, timelineAcc.state].filter(Boolean).join(', ')}</p>
              </div>
              <button type="button" onClick={() => setTimelineAcc(null)}><X className="h-5 w-5" /></button>
            </div>

            {timelineAcc.convertedHistoryNote && (
              <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-3 text-xs whitespace-pre-line">
                <div className="font-semibold text-indigo-800 dark:text-indigo-200 mb-1">Converted Lead History</div>
                {timelineAcc.convertedHistoryNote}
              </div>
            )}

            {!readOnly && (
              <div className="space-y-2 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs">
                <div className="font-semibold">Log Timeline Entry</div>
                <select value={tlKind} onChange={(e) => setTlKind(e.target.value as CrmActivityKind)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
                  {(['Call', 'Meeting', 'Email', 'Note', 'Task'] as CrmActivityKind[]).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <input value={tlSubject} onChange={(e) => setTlSubject(e.target.value)} placeholder="Subject *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
                <textarea value={tlDetails} onChange={(e) => setTlDetails(e.target.value)} placeholder="Notes / summary..." rows={2} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
                <button type="button" onClick={() => void handleAddTimelineEntry()} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">Add Entry</button>
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-600 dark:text-slate-300">Activity Timeline ({timelineItems.length})</div>
              {timelineItems.length === 0 ? (
                <p className="text-slate-500">No entries yet.</p>
              ) : timelineItems.map((it) => (
                <div key={it.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="flex justify-between font-semibold">
                    <span>{it.kind}: {it.subject}</span>
                    <span className="text-[10px] text-slate-400">{formatDateTimeIST(it.createdAt)}</span>
                  </div>
                  {it.details && <p className="text-slate-600 dark:text-slate-300 mt-1">{it.details}</p>}
                  <div className="text-[10px] text-slate-400 mt-1">By {it.ownerName || 'Team'}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

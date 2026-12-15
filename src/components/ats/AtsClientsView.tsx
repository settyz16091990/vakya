import React, { useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  generateNextClientCode,
  generateNextEndClientCode,
  normalizeClientName,
} from '../../lib/atsParser';
import {
  downloadClientImportTemplate,
  readSpreadsheetFile,
} from '../../lib/atsResumeExtractor';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsActiveStatus,
  type AtsClientRecord,
  type AtsClientType,
  type AtsEndClientRecord,
  type AtsRequirementRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsClientsViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  clients: AtsClientRecord[];
  endClientsByClient: Record<string, AtsEndClientRecord[]>;
  requirements: AtsRequirementRecord[];
}

export const AtsClientsView: React.FC<AtsClientsViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  clients,
  endClientsByClient,
  requirements,
}) => {
  const canManage = !readOnly && hasPermission(claims, 'ats.clients.manage');
  const paths = useMemo(() => atsPaths(companyId), [companyId]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AtsActiveStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | AtsClientType>('all');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

  // Create / Edit Client modal
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<AtsClientRecord | null>(null);
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState<AtsClientType>('direct');
  const [cStatus, setCStatus] = useState<AtsActiveStatus>('active');
  const [cContact, setCContact] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cLocation, setCLocation] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cProfileNotes, setCProfileNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [renamePrompt, setRenamePrompt] = useState<{
    clientId: string;
    newName: string;
    count: number;
  } | null>(null);

  // End Client modal
  const [endModalOpen, setEndModalOpen] = useState(false);
  const [ecName, setEcName] = useState('');
  const [ecLocation, setEcLocation] = useState('');
  const [ecNotes, setEcNotes] = useState('');
  const [ecStatus, setEcStatus] = useState<AtsActiveStatus>('active');

  // Excel import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const reqCountByClient = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of requirements) {
      map[r.clientId] = (map[r.clientId] || 0) + 1;
    }
    return map;
  }, [requirements]);

  const reqCountByEndClient = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of requirements) {
      if (r.endClientId) map[r.endClientId] = (map[r.endClientId] || 0) + 1;
    }
    return map;
  }, [requirements]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients
      .filter((c) => {
        if (statusFilter !== 'all' && c.status !== statusFilter) return false;
        if (typeFilter !== 'all' && c.clientType !== typeFilter) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.clientCode.toLowerCase().includes(q) ||
          (c.location || '').toLowerCase().includes(q) ||
          (c.contactPerson || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.clientCode.localeCompare(b.clientCode));
  }, [clients, search, statusFilter, typeFilter]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const selectedEndClients = selectedClient ? endClientsByClient[selectedClient.id] || [] : [];
  const selectedRequirements = useMemo(
    () => (selectedClient ? requirements.filter((r) => r.clientId === selectedClient.id) : []),
    [selectedClient, requirements]
  );

  const duplicateClientMatch = useMemo(() => {
    const norm = normalizeClientName(cName);
    if (!norm) return null;
    return clients.find((c) => c.normalizedName === norm && c.id !== editingClient?.id) || null;
  }, [cName, clients, editingClient]);

  const duplicateEndClientMatch = useMemo(() => {
    const norm = normalizeClientName(ecName);
    if (!norm || !selectedClient) return null;
    return (endClientsByClient[selectedClient.id] || []).find((e) => e.normalizedName === norm) || null;
  }, [ecName, selectedClient, endClientsByClient]);

  const openCreateModal = () => {
    setEditingClient(null);
    setCName('');
    setCType('direct');
    setCStatus('active');
    setCContact('');
    setCEmail('');
    setCPhone('');
    setCLocation('');
    setCNotes('');
    setCProfileNotes('');
    setClientModalOpen(true);
  };

  const openEditModal = (client: AtsClientRecord) => {
    setEditingClient(client);
    setCName(client.name);
    setCType(client.clientType);
    setCStatus(client.status);
    setCContact(client.contactPerson || '');
    setCEmail(client.email || '');
    setCPhone(client.phone || '');
    setCLocation(client.location || '');
    setCNotes(client.notes || '');
    setCProfileNotes(client.clientProfileNotes || '');
    setClientModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !cName.trim()) return;
    setSaving(true);
    setFeedback(null);
    const now = new Date().toISOString();

    try {
      if (editingClient) {
        const renamed = editingClient.name.trim() !== cName.trim();
        await updateDoc(doc(db, paths.clientDoc(editingClient.id)), {
          name: cName.trim(),
          normalizedName: normalizeClientName(cName),
          clientType: cType,
          status: cStatus,
          contactPerson: cContact.trim(),
          email: cEmail.trim().toLowerCase(),
          phone: cPhone.trim(),
          location: cLocation.trim(),
          notes: cNotes.trim(),
          clientProfileNotes: cProfileNotes.trim(),
          updatedAt: now,
        });
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.client.updated',
          resourceType: 'ats_client',
          resourceId: editingClient.id,
          summary: `Updated client ${editingClient.clientCode} (${cName.trim()})`,
        });

        const linkedReqs = reqCountByClient[editingClient.id] || 0;
        if (renamed && linkedReqs > 0) {
          setRenamePrompt({
            clientId: editingClient.id,
            newName: cName.trim(),
            count: linkedReqs,
          });
        }
        setFeedback(`Saved changes to ${editingClient.clientCode}.`);
      } else {
        const clientCode = generateNextClientCode(clients.map((c) => c.clientCode));
        const newRef = doc(collection(db, paths.clients));
        await setDoc(newRef, {
          companyId,
          clientCode,
          name: cName.trim(),
          normalizedName: normalizeClientName(cName),
          clientType: cType,
          status: cStatus,
          contactPerson: cContact.trim(),
          email: cEmail.trim().toLowerCase(),
          phone: cPhone.trim(),
          location: cLocation.trim(),
          notes: cNotes.trim(),
          clientProfileNotes: cProfileNotes.trim(),
          requirementsCount: 0,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
        });
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.client.created',
          resourceType: 'ats_client',
          resourceId: newRef.id,
          summary: `Created client ${clientCode} (${cName.trim()})`,
        });
        setSelectedClientId(newRef.id);
        setFeedback(`Client ${clientCode} created.`);
      }
      setClientModalOpen(false);
    } catch (err) {
      console.error('[Vakya ATS Client Save]', err);
      setFeedback('Could not save client right now. Please check your permissions and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handlePropagateClientRename = async () => {
    if (!renamePrompt) return;
    try {
      const linked = requirements.filter((r) => r.clientId === renamePrompt.clientId);
      const batch = writeBatch(db);
      const now = new Date().toISOString();
      linked.forEach((r) => {
        batch.update(doc(db, paths.requirementDoc(r.id)), {
          clientName: renamePrompt.newName,
          updatedAt: now,
        });
      });
      await batch.commit();
      setFeedback(`Updated client name on ${linked.length} linked requirement(s).`);
    } catch (err) {
      console.error('[Vakya ATS Rename Sync]', err);
      setFeedback('Could not update linked requirements.');
    } finally {
      setRenamePrompt(null);
    }
  };

  const handleDeleteOrDeactivateClient = async (client: AtsClientRecord) => {
    if (!canManage) return;
    const linkedCount = reqCountByClient[client.id] || 0;
    const now = new Date().toISOString();
    try {
      if (linkedCount > 0) {
        await updateDoc(doc(db, paths.clientDoc(client.id)), {
          status: 'inactive',
          updatedAt: now,
        });
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.client.deactivated',
          resourceType: 'ats_client',
          resourceId: client.id,
          summary: `Marked ${client.clientCode} (${client.name}) Inactive (${linkedCount} linked requirements)`,
        });
        setFeedback(
          `${client.name} has ${linkedCount} linked requirement(s) and cannot be deleted. It has been marked Inactive.`
        );
      } else {
        await deleteDoc(doc(db, paths.clientDoc(client.id)));
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.client.deleted',
          resourceType: 'ats_client',
          resourceId: client.id,
          summary: `Deleted unused client ${client.clientCode} (${client.name})`,
        });
        if (selectedClientId === client.id) setSelectedClientId(null);
        setFeedback(`Deleted ${client.clientCode} (${client.name}).`);
      }
    } catch (err) {
      console.error('[Vakya ATS Client Delete]', err);
      setFeedback('Could not update client status right now.');
    }
  };

  const handleAddEndClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedClient || !ecName.trim()) return;
    setSaving(true);
    const now = new Date().toISOString();
    try {
      const existingCodes = selectedEndClients.map((ec) => ec.endClientCode);
      const endClientCode = generateNextEndClientCode(selectedClient.clientCode, existingCodes);
      const ref = doc(collection(db, paths.endClients(selectedClient.id)));
      await setDoc(ref, {
        companyId,
        clientId: selectedClient.id,
        clientCode: selectedClient.clientCode,
        endClientCode,
        name: ecName.trim(),
        normalizedName: normalizeClientName(ecName),
        status: ecStatus,
        location: ecLocation.trim(),
        notes: ecNotes.trim(),
        requirementsCount: 0,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.end_client.created',
        resourceType: 'ats_end_client',
        resourceId: ref.id,
        summary: `Added end client ${endClientCode} (${ecName.trim()}) under ${selectedClient.clientCode}`,
      });
      setEndModalOpen(false);
      setEcName('');
      setEcLocation('');
      setEcNotes('');
      setFeedback(`Added end client ${endClientCode}.`);
    } catch (err) {
      console.error('[Vakya ATS End Client]', err);
      setFeedback('Could not add end client right now.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOrDeleteEndClient = async (ec: AtsEndClientRecord) => {
    if (!canManage || !selectedClient) return;
    const count = reqCountByEndClient[ec.id] || 0;
    const now = new Date().toISOString();
    try {
      if (count > 0) {
        await updateDoc(doc(db, paths.endClientDoc(selectedClient.id, ec.id)), {
          status: ec.status === 'active' ? 'inactive' : 'active',
          updatedAt: now,
        });
        setFeedback(
          `${ec.name} has linked requirements and cannot be deleted. Status updated.`
        );
      } else {
        await deleteDoc(doc(db, paths.endClientDoc(selectedClient.id, ec.id)));
        setFeedback(`Deleted end client ${ec.endClientCode}.`);
      }
    } catch (err) {
      console.error('[Vakya ATS End Client Toggle]', err);
    }
  };

  const handleClientExcelSelect = async (file: File) => {
    setImportSummary(null);
    try {
      const parsed = await readSpreadsheetFile(file);
      setImportRows(parsed.rows);
    } catch (err) {
      console.error('[Vakya Client Excel Read]', err);
      setImportSummary('Unable to read the selected spreadsheet. Please use the template.');
    }
  };

  const handleRunClientImport = async () => {
    if (!canManage || importRows.length === 0) return;
    setImporting(true);
    setImportSummary(null);
    const now = new Date().toISOString();
    let createdClients = 0;
    let createdEndClients = 0;

    try {
      const existingByNorm = new Map<string, AtsClientRecord>();
      clients.forEach((c) => existingByNorm.set(c.normalizedName, c));
      const usedCodes = clients.map((c) => c.clientCode);

      for (const row of importRows) {
        const rawName = String(row['Client Name'] ?? '').trim();
        if (!rawName || rawName.toLowerCase().includes('delete or replace')) continue;
        const norm = normalizeClientName(rawName);
        const endClientName = String(row['End Client Name'] ?? '').trim();
        const typeRaw = String(row['Client Type'] ?? '').toLowerCase();
        const clientType: AtsClientType =
          endClientName || typeRaw.includes('end') ? 'has_end_clients' : 'direct';

        let clientRecord = existingByNorm.get(norm);
        if (!clientRecord) {
          const explicitCode = String(row['Client Code'] ?? '').trim().toUpperCase();
          const code =
            explicitCode && !usedCodes.includes(explicitCode)
              ? explicitCode
              : generateNextClientCode(usedCodes);
          usedCodes.push(code);

          const cRef = doc(collection(db, paths.clients));
          const payload: AtsClientRecord = {
            id: cRef.id,
            companyId,
            clientCode: code,
            name: rawName,
            normalizedName: norm,
            clientType,
            status: 'active',
            contactPerson: String(row['Contact Person'] ?? '').trim(),
            email: String(row['Email'] ?? '').trim().toLowerCase(),
            phone: String(row['Phone'] ?? '').trim(),
            location: String(row['Location'] ?? '').trim(),
            notes: '',
            clientProfileNotes: '',
            requirementsCount: 0,
            createdBy: currentUser.uid,
            createdAt: now,
            updatedAt: now,
          };
          const { id: _ignore, ...docData } = payload;
          await setDoc(cRef, docData);
          clientRecord = payload;
          existingByNorm.set(norm, clientRecord);
          createdClients++;
        }

        if (endClientName) {
          const existingEcs = endClientsByClient[clientRecord.id] || [];
          const ecNorm = normalizeClientName(endClientName);
          if (!existingEcs.some((e) => e.normalizedName === ecNorm)) {
            const ecCode = generateNextEndClientCode(
              clientRecord.clientCode,
              existingEcs.map((e) => e.endClientCode)
            );
            const ecRef = doc(collection(db, paths.endClients(clientRecord.id)));
            await setDoc(ecRef, {
              companyId,
              clientId: clientRecord.id,
              clientCode: clientRecord.clientCode,
              endClientCode: ecCode,
              name: endClientName,
              normalizedName: ecNorm,
              status: 'active',
              location: String(row['Location'] ?? '').trim(),
              notes: '',
              requirementsCount: 0,
              createdBy: currentUser.uid,
              createdAt: now,
              updatedAt: now,
            });
            createdEndClients++;
          }
        }
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.clients.excel_import',
        resourceType: 'ats_client',
        resourceId: 'batch',
        summary: `Imported ${createdClients} client(s) and ${createdEndClients} end client(s) from Excel`,
      });

      setImportSummary(
        `Import complete: ${createdClients} client(s) and ${createdEndClients} end client(s) added.`
      );
      setImportRows([]);
    } catch (err) {
      console.error('[Vakya Client Import]', err);
      setImportSummary('Some rows could not be imported. Please review the spreadsheet and retry.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by client code, name, or location..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AtsActiveStatus)}
            aria-label="Filter clients by status"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | AtsClientType)}
            aria-label="Filter clients by type"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          >
            <option value="all">All types</option>
            <option value="direct">Direct Client</option>
            <option value="has_end_clients">Has End Clients</option>
          </select>
        </div>

        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setImportRows([]);
                setImportSummary(null);
                setImportModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Import Excel
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Client
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-200">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {renamePrompt && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <span>
            Client renamed to <strong>{renamePrompt.newName}</strong>. Update the client name copy on{' '}
            {renamePrompt.count} existing requirement(s)?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handlePropagateClientRename()}
              className="rounded-md bg-[#0F294A] px-3 py-1.5 text-xs font-semibold text-white"
            >
              Update requirements
            </button>
            <button
              type="button"
              onClick={() => setRenamePrompt(null)}
              className="rounded-md border border-amber-300 dark:border-amber-700 px-3 py-1.5 text-xs"
            >
              Keep old name
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Table + Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={`${selectedClient ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}>
          {filteredClients.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Building2 className="h-7 w-7 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No clients yet
              </p>
              <p className="text-xs text-slate-500">
                Add your first client or import a client spreadsheet to link job requirements.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <th className="py-2.5 px-3.5 font-semibold w-24">Code</th>
                    <th className="py-2.5 px-3.5 font-semibold">Client Name</th>
                    <th className="py-2.5 px-3.5 font-semibold w-32">Type</th>
                    <th className="py-2.5 px-3.5 font-semibold w-28">Location</th>
                    <th className="py-2.5 px-3.5 font-semibold w-20 text-right">Jobs</th>
                    <th className="py-2.5 px-3.5 font-semibold w-24">Status</th>
                    {canManage && <th className="py-2.5 px-3.5 font-semibold w-24 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredClients.map((client) => {
                    const isSelected = selectedClient?.id === client.id;
                    const jobsCount = reqCountByClient[client.id] || 0;
                    const ecCount = (endClientsByClient[client.id] || []).length;
                    return (
                      <tr
                        key={client.id}
                        onClick={() => setSelectedClientId(client.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-sky-50/70 dark:bg-sky-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-3.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {client.clientCode}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                            {client.name}
                          </div>
                          {client.contactPerson && (
                            <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                              {client.contactPerson}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-400">
                          {client.clientType === 'has_end_clients'
                            ? `End Clients (${ecCount})`
                            : 'Direct Client'}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-400 truncate max-w-[120px]">
                          {client.location || '—'}
                        </td>
                        <td className="py-2.5 px-3.5 text-right tabular-nums font-medium">
                          {jobsCount}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <span
                            className={`text-[11px] font-medium ${
                              client.status === 'active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {client.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        {canManage && (
                          <td
                            className="py-2.5 px-3.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(client)}
                                title="Edit client"
                                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteOrDeactivateClient(client)}
                                title={
                                  jobsCount > 0
                                    ? 'Mark Inactive (has linked requirements)'
                                    : 'Delete client'
                                }
                                className="p-1 text-slate-500 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side Panel: Details, End Clients, Linked Requirements */}
        {selectedClient && (
          <aside className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <p className="font-mono text-xs text-slate-500">{selectedClient.clientCode}</p>
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                  {selectedClient.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedClient.clientType === 'has_end_clients' ? 'Has End Clients' : 'Direct Client'} ·{' '}
                  {selectedClient.status === 'active' ? 'Active' : 'Inactive'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClientId(null)}
                aria-label="Close client details"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Contact Person</dt>
                <dd className="font-medium mt-0.5">{selectedClient.contactPerson || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Location</dt>
                <dd className="font-medium mt-0.5">{selectedClient.location || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="font-medium mt-0.5 break-all">{selectedClient.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Phone</dt>
                <dd className="font-medium mt-0.5 tabular-nums">{selectedClient.phone || '—'}</dd>
              </div>
            </dl>

            {selectedClient.notes && (
              <div className="text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Notes</p>
                <p className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{selectedClient.notes}</p>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 mb-1">
                <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                Client Profile (Culture &amp; Deal-Breakers — Internal Only)
              </div>
              <p className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                {selectedClient.clientProfileNotes || 'No culture or deal-breaker notes recorded yet.'}
              </p>
            </div>

            {/* End Clients */}
            {selectedClient.clientType === 'has_end_clients' && (
              <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    End Clients ({selectedEndClients.length})
                  </h4>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setEndModalOpen(true)}
                      className="text-xs font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                    >
                      + Add End Client
                    </button>
                  )}
                </div>

                {selectedEndClients.length === 0 ? (
                  <p className="text-xs text-slate-500">No end clients added yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                    {selectedEndClients.map((ec) => {
                      const ecJobs = reqCountByEndClient[ec.id] || 0;
                      return (
                        <div key={ec.id} className="p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium truncate">
                              <span className="font-mono text-[11px] text-slate-500 mr-1.5">
                                {ec.endClientCode}
                              </span>
                              {ec.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {ec.location || 'No location'} · {ec.status} · {ecJobs} job(s)
                            </p>
                          </div>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => void handleToggleOrDeleteEndClient(ec)}
                              className="text-[11px] text-slate-500 hover:text-red-600 shrink-0"
                            >
                              {ecJobs > 0
                                ? ec.status === 'active'
                                  ? 'Set Inactive'
                                  : 'Activate'
                                : 'Delete'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Linked Requirements */}
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Linked Requirements ({selectedRequirements.length})
              </h4>
              {selectedRequirements.length === 0 ? (
                <p className="text-xs text-slate-500">No job requirements linked yet.</p>
              ) : (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {selectedRequirements.slice(0, 8).map((r) => (
                    <li key={r.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="font-mono text-[11px] text-slate-500 mr-1.5">{r.jobId}</span>
                        {r.title}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {r.status} · {formatDateIndia(r.postedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Add / Edit Client Modal */}
      <Modal
        open={clientModalOpen}
        onClose={() => setClientModalOpen(false)}
        title={editingClient ? `Edit ${editingClient.clientCode}` : 'Add Client'}
      >
        <form onSubmit={handleSaveClient} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-medium mb-1">Client Name *</label>
            <input
              type="text"
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="e.g., Infosys BPM Ltd"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            {duplicateClientMatch && (
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                Warning: A similar client already exists ({duplicateClientMatch.clientCode} —{' '}
                {duplicateClientMatch.name}).
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Client Type</label>
              <select
                value={cType}
                onChange={(e) => setCType(e.target.value as AtsClientType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="direct">Direct Client</option>
                <option value="has_end_clients">Has End Clients</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Status</label>
              <select
                value={cStatus}
                onChange={(e) => setCStatus(e.target.value as AtsActiveStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Contact Person</label>
              <input
                type="text"
                value={cContact}
                onChange={(e) => setCContact(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Location</label>
              <input
                type="text"
                value={cLocation}
                onChange={(e) => setCLocation(e.target.value)}
                placeholder="Bengaluru"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Email</label>
              <input
                type="email"
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone</label>
              <input
                type="tel"
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">General Notes</label>
            <textarea
              rows={2}
              value={cNotes}
              onChange={(e) => setCNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">
              Client Profile Notes (Culture &amp; Deal-Breakers — Never shown to vendors)
            </label>
            <textarea
              rows={3}
              value={cProfileNotes}
              onChange={(e) => setCProfileNotes(e.target.value)}
              placeholder="Strict notice period limits, stability expectations, shift culture, deal-breakers..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClientModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingClient ? 'Save Client' : 'Create Client'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add End Client Modal */}
      <Modal
        open={endModalOpen}
        onClose={() => setEndModalOpen(false)}
        title={`Add End Client — ${selectedClient?.name || ''}`}
      >
        <form onSubmit={handleAddEndClient} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-medium mb-1">End Client Name *</label>
            <input
              type="text"
              required
              value={ecName}
              onChange={(e) => setEcName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            {duplicateEndClientMatch && (
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                Warning: Similar end client already exists ({duplicateEndClientMatch.endClientCode} —{' '}
                {duplicateEndClientMatch.name}).
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Location</label>
              <input
                type="text"
                value={ecLocation}
                onChange={(e) => setEcLocation(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Status</label>
              <select
                value={ecStatus}
                onChange={(e) => setEcStatus(e.target.value as AtsActiveStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Notes</label>
            <textarea
              rows={2}
              value={ecNotes}
              onChange={(e) => setEcNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEndModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white"
            >
              {saving ? 'Adding...' : 'Add End Client'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Excel Import for Clients Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Clients & End Clients from Excel"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-400">
            Upload an Excel (.xlsx, .xls) or CSV file with one row per end client. Expected columns:
            Client Code (optional), Client Name, Client Type, End Client Name, Location, Contact Person,
            Email, Phone.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={downloadClientImportTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Download Template (.xlsx)
            </button>
            <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 font-semibold text-white cursor-pointer">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Select Excel / CSV
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleClientExcelSelect(f);
                }}
              />
            </label>
          </div>

          {importRows.length > 0 && (
            <div className="space-y-2">
              <p className="font-medium text-slate-800 dark:text-slate-200">
                Preview: {importRows.length} row(s) ready to import
              </p>
              <div className="max-h-48 overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-950 sticky top-0">
                    <tr>
                      <th className="p-2">Client Name</th>
                      <th className="p-2">Type</th>
                      <th className="p-2">End Client</th>
                      <th className="p-2">Location</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {importRows.slice(0, 25).map((r, i) => (
                      <tr key={i}>
                        <td className="p-2">{String(r['Client Name'] ?? '')}</td>
                        <td className="p-2">{String(r['Client Type'] ?? '')}</td>
                        <td className="p-2">{String(r['End Client Name'] ?? '—')}</td>
                        <td className="p-2">{String(r['Location'] ?? '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleRunClientImport()}
                  className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
                >
                  {importing ? 'Importing...' : `Import ${importRows.length} Row(s)`}
                </button>
              </div>
            </div>
          )}

          {importSummary && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 p-3 text-emerald-800 dark:text-emerald-200">
              {importSummary}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

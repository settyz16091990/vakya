import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from 'lucide-react';
import { BRAND, PLATFORM_MODULES, type PlatformModuleKey } from '../../config/brand';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  formatDateIndia,
  formatIndianCompact,
  formatIndianNumber,
  renderMergeTemplate,
  validateGSTIN,
} from '../../lib/indiaFormat';
import { ATS_OUTCOME_STAGES, DEFAULT_ATS_PIPELINE_STAGES, getIndustryPackById } from '../../lib/industryPacks';
import { buildCsvString, parseCsvText, validateMappedImport, type ImportPreviewSummary } from '../../lib/csvEngine';
import { atsPaths, type AtsAiModelId, type AtsAiUsageRecord, type AtsSettingsRecord } from '../../types/ats';
import { AVAILABLE_AI_MODELS, DEFAULT_AI_MODEL, getCurrentMonthKey } from '../../lib/aiScreeningEngine';
import { DEFAULT_VENDOR_SHARED_STAGES, DEFAULT_VENDOR_TERMS_TEXT } from '../../lib/atsVendorEngine';
import type {
  ApprovalRecord,
  AuditLogRecord,
  AuthClaims,
  CompanyConfigRecord,
  CompanyRecord,
  CompanyUserRecord,
  CustomFieldRecord,
  CustomFieldType,
  EmailTemplateRecord,
  TaskRecord,
} from '../../types/vakya';

/* ============================================================================
 * 1. CUSTOM FIELDS ENGINE
 * ============================================================================ */
export const CustomFieldsView: React.FC<{
  companyId: string;
  readOnly: boolean;
  fields: CustomFieldRecord[];
}> = ({ companyId, readOnly, fields }) => {
  const [moduleKey, setModuleKey] = useState('shared');
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [required, setRequired] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || readOnly) return;
    const fieldKey = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const path = `companies/${companyId}/customFields`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        moduleKey,
        label: label.trim(),
        fieldKey: fieldKey || `field_${Date.now().toString(36)}`,
        fieldType,
        options: optionsText ? optionsText.split(',').map((s) => s.trim()).filter(Boolean) : [],
        required,
        visibleToRoles: ['company_admin', 'internal_user'],
        createdAt: serverTimestamp(),
      });
      setLabel('');
      setOptionsText('');
      setRequired(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDelete = async (id: string) => {
    if (readOnly) return;
    const path = `companies/${companyId}/customFields/${id}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Custom Fields Engine</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Add custom fields to shared records or future business modules without code changes.
        </p>
      </div>

      <form onSubmit={handleAdd} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select value={moduleKey} onChange={(e) => setModuleKey(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="shared">Shared Records</option>
            {PLATFORM_MODULES.map((m) => <option key={m.key} value={m.key}>{m.shortName}</option>)}
          </select>
          <input type="text" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Field label (e.g. Notice Period)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <select value={fieldType} onChange={(e) => setFieldType(e.target.value as CustomFieldType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="text">Text</option>
            <option value="number">Number</option>
            <option value="date">Date</option>
            <option value="dropdown">Dropdown</option>
            <option value="multi_select">Multi-select</option>
            <option value="checkbox">Checkbox</option>
            <option value="url">URL</option>
          </select>
          <button type="submit" disabled={readOnly} className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-3.5 w-3.5" /> Add Field
          </button>
        </div>
        {(fieldType === 'dropdown' || fieldType === 'multi_select') && (
          <input type="text" value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder="Comma-separated options (e.g., Bengaluru, Mumbai, Pune)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
        )}
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
          Mark field as required
        </label>
      </form>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
        {fields.length === 0 ? (
          <p className="p-10 text-center text-slate-500">No custom fields defined yet.</p>
        ) : (
          fields.map((f) => (
            <div key={f.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {f.label} <span className="font-mono text-slate-400">({f.fieldKey})</span>
                </p>
                <p className="text-slate-500">
                  Module: {f.moduleKey.toUpperCase()} · Type: {f.fieldType} · {f.required ? 'Required' : 'Optional'}
                </p>
              </div>
              <button type="button" onClick={() => void handleDelete(f.id)} aria-label={`Delete ${f.label}`} className="text-red-600 hover:text-red-800">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </section>
    </div>
  );
};

/* ============================================================================
 * 2. IMPORT & EXPORT ENGINE
 * ============================================================================ */
export const ImportExportView: React.FC<{
  company: CompanyRecord;
  claims: AuthClaims;
  tasks: TaskRecord[];
}> = ({ company, claims, tasks }) => {
  const canExport =
    claims.role === 'company_admin' ||
    Boolean(claims.sensitivePermissions?.includes('sensitive.export_data'));

  const [rawCsv, setRawCsv] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({ title: '', priority: '', dueDate: '' });
  const [preview, setPreview] = useState<ImportPreviewSummary | null>(null);

  const downloadTemplate = () => {
    const csv = buildCsvString(['Title', 'Priority', 'Due Date (YYYY-MM-DD)'], [['Follow up with client', 'high', '2026-12-20']]);
    triggerDownload(csv, `${company.name.toLowerCase().replace(/\s+/g, '_')}_tasks_template.csv`);
  };

  const handleLoadFile = async (file: File) => {
    const txt = await file.text();
    setRawCsv(txt);
    const parsed = parseCsvText(txt);
    setHeaders(parsed.headers);
    setMapping({
      title: parsed.headers[0] || '',
      priority: parsed.headers[1] || '',
      dueDate: parsed.headers[2] || '',
    });
    setPreview(null);
  };

  const handleValidate = () => {
    const parsed = parseCsvText(rawCsv);
    const existing = new Set(tasks.map((t) => t.title.toLowerCase()));
    const summary = validateMappedImport(
      parsed,
      mapping,
      [
        { key: 'title', label: 'Title', required: true },
        { key: 'priority', label: 'Priority', required: false },
        { key: 'dueDate', label: 'Due Date', required: false },
      ],
      existing,
      'title'
    );
    setPreview(summary);
  };

  const handleExportTasks = () => {
    if (!canExport) return;
    const csv = buildCsvString(
      ['Task ID', 'Title', 'Status', 'Priority', 'Due Date'],
      tasks.map((t) => [t.id, t.title, t.status, t.priority, formatDateIndia(t.dueDate)])
    );
    triggerDownload(csv, `${BRAND.PRODUCT_NAME.toLowerCase()}_${company.companyId}_tasks_export.csv`);
  };

  const handleDownloadErrors = () => {
    if (!preview) return;
    const bad = preview.rows.filter((r) => r.status !== 'valid');
    const csv = buildCsvString(
      ['Row', 'Status', 'Title', 'Errors'],
      bad.map((r) => [r.rowIndex, r.status, r.mapped.title || '', r.errors.join('; ')])
    );
    triggerDownload(csv, `${preview.batchId}_errors.csv`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Import &amp; Export Engine</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Upload CSV/TSV sheets with column mapping, duplicate detection, batch tracking, and permission-gated exports.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-semibold">CSV / Excel Import</h2>
            <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline">
              <Download className="h-3.5 w-3.5" /> Template CSV
            </button>
          </div>
          <input
            type="file"
            accept=".csv,.tsv,.txt"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleLoadFile(f);
            }}
            className="text-xs"
          />
          {headers.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
              <p className="font-medium">Column Mapping</p>
              {(['title', 'priority', 'dueDate'] as const).map((key) => (
                <div key={key} className="flex items-center justify-between gap-2">
                  <span className="capitalize">{key}</span>
                  <select
                    value={mapping[key] || ''}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                  >
                    <option value="">Ignore</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              ))}
              <button type="button" onClick={handleValidate} className="mt-2 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
                Validate &amp; Preview Batch
              </button>
            </div>
          )}
          {preview && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-xs space-y-2">
              <p className="font-mono font-semibold">Batch ID: {preview.batchId}</p>
              <p className="tabular-nums">
                Total: {preview.totalRows} · Valid: {preview.validCount} · Duplicates: {preview.duplicateCount} · Errors: {preview.errorCount}
              </p>
              {(preview.errorCount > 0 || preview.duplicateCount > 0) && (
                <button type="button" onClick={handleDownloadErrors} className="text-[#1D4ED8] dark:text-sky-400 underline">
                  Download error report CSV
                </button>
              )}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-base font-display font-semibold">Controlled Data Export</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Exports require the <span className="font-mono">sensitive.export_data</span> permission and are strictly restricted to your company&apos;s visible records.
          </p>
          {canExport ? (
            <button
              type="button"
              onClick={handleExportTasks}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6B]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Visible Tasks ({tasks.length})
            </button>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Your designation does not include the Export Data permission. Contact your Company Admin.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

function triggerDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ============================================================================
 * 3. APPROVAL WORKFLOW ENGINE
 * ============================================================================ */
export const ApprovalsView: React.FC<{
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  approvals: ApprovalRecord[];
}> = ({ companyId, claims, currentUser, readOnly, approvals }) => {
  const isAdmin = claims.role === 'company_admin';
  const [reqType, setReqType] = useState<ApprovalRecord['requestType']>('user_create');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || readOnly) return;
    const path = `companies/${companyId}/approvals`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        requestType: reqType,
        title: title.trim(),
        details: details.trim(),
        requesterUid: currentUser.uid,
        requesterName: currentUser.name,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setDetails('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDecision = async (id: string, status: 'approved' | 'rejected') => {
    if (!isAdmin || readOnly) return;
    const path = `companies/${companyId}/approvals/${id}`;
    try {
      await updateDoc(doc(db, path), {
        status,
        approverUid: currentUser.uid,
        decisionNote: status === 'approved' ? 'Approved by Company Admin' : 'Rejected by Company Admin',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Approvals Inbox</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Central workflow engine for user-change requests now, and leave, expense, and quotation approvals in upcoming modules.
        </p>
      </div>

      <form onSubmit={handleSubmitRequest} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <h2 className="text-sm font-display font-semibold">Submit Approval Request</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <select value={reqType} onChange={(e) => setReqType(e.target.value as ApprovalRecord['requestType'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="user_create">New User Request</option>
            <option value="user_remove">User Removal Request</option>
            <option value="vendor_approval">Vendor Onboarding</option>
          </select>
          <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Request summary" className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <textarea rows={2} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Additional context..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
        <button type="submit" disabled={readOnly} className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
          Send to Admin Inbox
        </button>
      </form>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
        {approvals.length === 0 ? (
          <p className="p-10 text-center text-slate-500">No approval requests in your inbox.</p>
        ) : (
          approvals.map((a) => (
            <div key={a.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">{a.title}</p>
                <p className="text-slate-500">
                  {a.requestType.replace('_', ' ')} · Requested by {a.requesterName || 'Member'} · Status:{' '}
                  <strong className="capitalize">{a.status}</strong>
                </p>
              </div>
              {isAdmin && a.status === 'pending' && (
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => void handleDecision(a.id, 'approved')} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white">
                    Approve
                  </button>
                  <button type="button" onClick={() => void handleDecision(a.id, 'rejected')} className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300">
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
};

/* ============================================================================
 * 4. REPORTS & DASHBOARD FRAMEWORK
 * ============================================================================ */
export const ReportsView: React.FC<{
  company: CompanyRecord;
  tasks: TaskRecord[];
  documentsCount: number;
  approvalsCount: number;
}> = ({ company, tasks, documentsCount, approvalsCount }) => {
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');

  const chartData = useMemo(() => {
    const counts = { todo: 0, in_progress: 0, review: 0, done: 0 };
    tasks.forEach((t) => {
      counts[t.status] = (counts[t.status] || 0) + 1;
    });
    return [
      { stage: 'To Do', count: counts.todo },
      { stage: 'In Progress', count: counts.in_progress },
      { stage: 'Review', count: counts.review },
      { stage: 'Done', count: counts.done },
    ];
  }, [tasks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">{company.name} Reports</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            India-formatted analytics ({BRAND.DEFAULT_LOCALE.CURRENCY} · {BRAND.DEFAULT_LOCALE.TIMEZONE_LABEL})
          </p>
        </div>
        <select
          value={range}
          onChange={(e) => setRange(e.target.value as typeof range)}
          aria-label="Report date range"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
        >
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Tracked Tasks</p>
          <p className="mt-1 text-2xl font-display font-bold tabular-nums">{formatIndianNumber(tasks.length)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Vault Documents</p>
          <p className="mt-1 text-2xl font-display font-bold tabular-nums">{formatIndianNumber(documentsCount)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Approvals Logged</p>
          <p className="mt-1 text-2xl font-display font-bold tabular-nums">
            {formatIndianNumber(approvalsCount)} · {formatIndianCompact(0)}
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-sm font-display font-semibold mb-4">Task Distribution by Stage</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="stage" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="count" fill="#0F294A" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
};

/* ============================================================================
 * 5. EMAIL TEMPLATES WITH MERGE FIELDS
 * ============================================================================ */
export const EmailTemplatesView: React.FC<{
  company: CompanyRecord;
  readOnly: boolean;
  templates: EmailTemplateRecord[];
}> = ({ company, readOnly, templates }) => {
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('Hello {{name}},\n\nWelcome to {{company_name}} on Vakya.\n\nRegards,\n{{company_name}}');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !subject.trim() || readOnly) return;
    const path = `companies/${company.companyId}/emailTemplates`;
    try {
      await addDoc(collection(db, path), {
        companyId: company.companyId,
        name: name.trim(),
        subject: subject.trim(),
        body,
        mergeFields: ['name', 'company_name', 'date'],
        updatedAt: serverTimestamp(),
      });
      setName('');
      setSubject('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Email Templates</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Company-private email templates supporting merge fields like {'{{name}}'} and {'{{company_name}}'}.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="text" required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject line" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono" />
          <button type="submit" disabled={readOnly} className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
            Save Template
          </button>
        </form>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <h2 className="text-sm font-display font-semibold">Live Merge Preview</h2>
          <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
            {renderMergeTemplate(body, {
              name: 'Team Member',
              company_name: company.name,
              date: formatDateIndia(new Date()),
            })}
          </pre>
          <p className="text-[11px] text-slate-500">
            Email footer automatically includes: {BRAND.PRODUCT_NAME} {BRAND.DEVELOPER_BYLINE}.
          </p>
        </section>
      </div>

      {templates.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {templates.map((t) => (
            <div key={t.id} className="px-6 py-3.5">
              <p className="font-semibold">{t.name}</p>
              <p className="text-slate-500">{t.subject}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};

/* ============================================================================
 * 6. IMMUTABLE AUDIT LOG (ADMIN ONLY)
 * ============================================================================ */
export const AuditLogView: React.FC<{ logs: AuditLogRecord[] }> = ({ logs }) => {
  const [search, setSearch] = useState('');
  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return l.summary.toLowerCase().includes(s) || l.action.toLowerCase().includes(s) || l.actorEmail.toLowerCase().includes(s);
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold">Immutable Audit Log</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Readable only by the Company Admin. Entries cannot be modified or deleted.
          </p>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter audit log..."
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
        />
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
        {filtered.length === 0 ? (
          <p className="p-10 text-center text-slate-500">No audit entries recorded yet.</p>
        ) : (
          filtered.map((l) => (
            <div key={l.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">{l.summary}</p>
                <p className="text-slate-500 font-mono text-[11px]">{l.action} · {l.actorEmail}</p>
              </div>
              <span className="tabular-nums text-slate-500 whitespace-nowrap">{formatDateIndia(l.createdAt)}</span>
            </div>
          ))
        )}
      </section>
    </div>
  );
};

/* ============================================================================
 * 7. MY PLAN (READ-ONLY CARD FOR COMPANY ADMIN)
 * ============================================================================ */
export const MyPlanView: React.FC<{ company: CompanyRecord }> = ({ company }) => {
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-display font-bold">My Plan</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Read-only summary of your {BRAND.PRODUCT_NAME} subscription entitlements and limits.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-display font-bold">{company.planName} Plan</h2>
            <p className="text-xs text-slate-500 capitalize">
              Status: <strong>{company.status.replace('_', ' ')}</strong> · Valid {formatDateIndia(company.planStartDate)} to {formatDateIndia(company.planEndDate)}
            </p>
          </div>
          <a
            href={`mailto:${BRAND.SUPPORT_EMAIL}?subject=${encodeURIComponent(`Plan inquiry for ${company.name}`)}`}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Contact {BRAND.DEVELOPER_NAME} to change your plan
          </a>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Users</p>
            <p className="mt-1 text-base font-display font-bold tabular-nums">
              {formatIndianNumber(company.counts?.users || 0)} / {formatIndianNumber(company.limits?.users || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Vendors</p>
            <p className="mt-1 text-base font-display font-bold tabular-nums">
              {formatIndianNumber(company.counts?.vendors || 0)} / {formatIndianNumber(company.limits?.vendors || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Storage (MB)</p>
            <p className="mt-1 text-base font-display font-bold tabular-nums">
              {formatIndianNumber(company.counts?.storageMb || 0)} / {formatIndianNumber(company.limits?.storageMb || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Records</p>
            <p className="mt-1 text-base font-display font-bold tabular-nums">
              {formatIndianNumber(company.counts?.records || 0)} / {formatIndianNumber(company.limits?.records || 0)}
            </p>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-xs font-semibold mb-2">Enabled Modules</p>
          {company.enabledModules?.length ? (
            <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
              {PLATFORM_MODULES.filter((m) => company.enabledModules.includes(m.key)).map((m) => (
                <li key={m.key}>• <strong>{m.name}</strong> ({m.phase})</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No modules enabled yet. Contact {BRAND.DEVELOPER_NAME} to activate modules.</p>
          )}
        </div>
      </section>
    </div>
  );
};

/* ============================================================================
 * 8. COMPANY SETTINGS (INDIA DEFAULTS, HOLIDAYS, INACTIVITY, DPDP TOOLS)
 * ============================================================================ */
export const CompanySettingsView: React.FC<{
  company: CompanyRecord;
  config: CompanyConfigRecord | null;
  readOnly: boolean;
  currentUser?: CompanyUserRecord;
}> = ({ company, config, readOnly, currentUser }) => {
  const [name, setName] = useState(company.name);
  const [website, setWebsite] = useState(company.website || '');
  const [gstNumber, setGstNumber] = useState(company.gstNumber || '');
  const [phone, setPhone] = useState(company.phone || '');
  const [timeoutMin, setTimeoutMin] = useState(config?.inactivityTimeoutMinutes || 30);
  const [maxDocMb, setMaxDocMb] = useState(config?.maxDocumentSizeMb || 5);
  const [dailyDigest, setDailyDigest] = useState(config?.dailyDigestEnabled ?? true);
  const [workingDays, setWorkingDays] = useState<string[]>(config?.workingDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [holidays, setHolidays] = useState(
    config?.holidays || [
      { date: '2026-01-26', name: 'Republic Day' },
      { date: '2026-08-15', name: 'Independence Day' },
      { date: '2026-10-02', name: 'Gandhi Jayanti' },
    ]
  );
  const [newHolDate, setNewHolDate] = useState('');
  const [newHolName, setNewHolName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Phase 2B: Per-company ATS Pipeline & Submission Settings (shown ONLY when 'ats' is enabled)
  const hasAtsEnabled = Boolean(company.enabledModules?.includes('ats'));
  const [atsStages, setAtsStages] = useState<string[]>([...DEFAULT_ATS_PIPELINE_STAGES]);
  const [newStageName, setNewStageName] = useState('');
  const [duplicateLockDays, setDuplicateLockDays] = useState(0);
  const [staleDays, setStaleDays] = useState(7);
  const [guaranteeReminderDays, setGuaranteeReminderDays] = useState(14);
  // Phase 2C: AI Screening & Vendor Portal settings
  const [aiScreeningEnabled, setAiScreeningEnabled] = useState(false);
  const [aiScreeningModel, setAiScreeningModel] = useState<AtsAiModelId>(DEFAULT_AI_MODEL);
  const [aiMonthlyQuota, setAiMonthlyQuota] = useState(200);
  const [vendorSharedStages, setVendorSharedStages] = useState<string[]>([...DEFAULT_VENDOR_SHARED_STAGES]);
  const [vendorTermsText, setVendorTermsText] = useState(DEFAULT_VENDOR_TERMS_TEXT);
  const [weeklySummaryEnabled, setWeeklySummaryEnabled] = useState(false);
  const [aiUsageCount, setAiUsageCount] = useState(0);
  const [savingAtsSettings, setSavingAtsSettings] = useState(false);

  useEffect(() => {
    if (!hasAtsEnabled) return;
    const settingsPath = atsPaths(company.companyId).settingsDoc;
    void getDoc(doc(db, settingsPath))
      .then((snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as AtsSettingsRecord;
        if (Array.isArray(data.pipelineStages) && data.pipelineStages.length > 0) {
          setAtsStages(data.pipelineStages);
        }
        if (typeof data.duplicateLockPeriodDays === 'number') {
          setDuplicateLockDays(data.duplicateLockPeriodDays);
        }
        if (typeof data.staleSubmissionDays === 'number') {
          setStaleDays(data.staleSubmissionDays);
        }
        if (typeof data.guaranteeReminderDays === 'number') {
          setGuaranteeReminderDays(data.guaranteeReminderDays);
        }
        if (typeof data.aiScreeningEnabled === 'boolean') setAiScreeningEnabled(data.aiScreeningEnabled);
        if (data.aiScreeningModel === 'claude-sonnet-5-5' || data.aiScreeningModel === 'claude-haiku-5-5') {
          setAiScreeningModel(data.aiScreeningModel);
        }
        if (typeof data.aiMonthlyQuota === 'number') setAiMonthlyQuota(data.aiMonthlyQuota);
        if (Array.isArray(data.vendorSharedStages) && data.vendorSharedStages.length > 0) {
          setVendorSharedStages(data.vendorSharedStages);
        }
        if (typeof data.vendorTermsText === 'string' && data.vendorTermsText.trim()) {
          setVendorTermsText(data.vendorTermsText);
        }
        if (typeof data.weeklySummaryEnabled === 'boolean') setWeeklySummaryEnabled(data.weeklySummaryEnabled);
      })
      .catch(() => {});

    const usagePath = atsPaths(company.companyId).aiUsageDoc(getCurrentMonthKey());
    void getDoc(doc(db, usagePath))
      .then((snap) => {
        if (snap.exists()) {
          const u = snap.data() as AtsAiUsageRecord;
          setAiUsageCount(u.screeningsCount || 0);
        }
      })
      .catch(() => {});
  }, [company.companyId, hasAtsEnabled]);

  const handleSaveAtsSettings = async () => {
    if (readOnly || !hasAtsEnabled) return;
    const cleanStages = atsStages.map((s) => s.trim()).filter(Boolean);
    if (cleanStages.length === 0) {
      setNotice('Please keep at least one ATS pipeline stage.');
      return;
    }
    setSavingAtsSettings(true);
    const settingsPath = atsPaths(company.companyId).settingsDoc;
    try {
      await setDoc(doc(db, settingsPath), {
        companyId: company.companyId,
        pipelineStages: cleanStages.slice(0, 30),
        outcomeStages: [...ATS_OUTCOME_STAGES],
        duplicateLockPeriodDays: Math.max(0, Math.min(3650, Math.round(Number(duplicateLockDays) || 0))),
        staleSubmissionDays: Math.max(1, Math.min(365, Math.round(Number(staleDays) || 7))),
        guaranteeReminderDays: Math.max(1, Math.min(180, Math.round(Number(guaranteeReminderDays) || 14))),
        aiScreeningEnabled,
        aiScreeningModel,
        aiMonthlyQuota: Math.max(0, Math.min(100000, Math.round(Number(aiMonthlyQuota) || 0))),
        vendorSharedStages: vendorSharedStages.filter(Boolean),
        vendorTermsText: vendorTermsText.trim() || DEFAULT_VENDOR_TERMS_TEXT,
        weeklySummaryEnabled,
        updatedBy: currentUser?.uid || '',
        updatedAt: new Date().toISOString(),
      });
      if (currentUser) {
        await writeAtsAuditLog({
          companyId: company.companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.settings.updated',
          resourceType: 'ats_settings',
          resourceId: `${company.companyId}_ats_config`,
          summary: `Updated ATS settings (${cleanStages.length} stages, AI: ${aiScreeningEnabled ? 'on' : 'off'}, quota: ${aiMonthlyQuota}/mo)`,
        });
      }
      setNotice('ATS pipeline, vendor portal, and AI screening settings saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, settingsPath);
    } finally {
      setSavingAtsSettings(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!validateGSTIN(gstNumber)) {
      setNotice('Please enter a valid 15-character Indian GSTIN or leave it blank.');
      return;
    }
    const path = `companies/${company.companyId}`;
    try {
      await updateDoc(doc(db, path), {
        name: name.trim(),
        website: website.trim(),
        gstNumber: gstNumber.trim().toUpperCase(),
        phone: phone.trim(),
        updatedAt: serverTimestamp(),
      });
      setNotice('Company profile updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleSaveConfig = async () => {
    if (readOnly) return;
    const configId = config?.id || `cfg_${company.companyId.slice(0, 12)}`;
    const path = `companies/${company.companyId}/companyConfigs/${configId}`;
    try {
      await setDoc(doc(db, path), {
        companyId: company.companyId,
        currency: 'INR',
        dateFormat: 'DD-MMM-YYYY',
        timezone: 'Asia/Kolkata',
        numberFormat: 'en-IN',
        inactivityTimeoutMinutes: Number(timeoutMin),
        workingDays,
        holidays,
        maxDocumentSizeMb: Number(maxDocMb),
        dailyDigestEnabled: dailyDigest,
        updatedAt: serverTimestamp(),
      });
      setNotice('Regional, holiday, and security preferences saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-display font-bold">Company Settings</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Profile, India regional standards (INR · IST · DD-MMM-YYYY · Lakh/Crore), holidays, and DPDP data tools.
        </p>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-display font-semibold">Company Profile &amp; Branding</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Company Name</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">GSTIN</label>
            <input type="text" maxLength={15} value={gstNumber} onChange={(e) => setGstNumber(e.target.value.toUpperCase())} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Website</label>
            <input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          </div>
        </div>
        <button type="submit" disabled={readOnly} className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
          Save Company Profile
        </button>
      </form>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <h2 className="text-base font-display font-semibold">Locale, Security &amp; India Holiday Calendar</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Currency &amp; Numbering</p>
            <p className="mt-1 font-semibold">INR (₹) · Lakh &amp; Crore</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Date Format</p>
            <p className="mt-1 font-semibold">DD-MMM-YYYY</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Time Zone</p>
            <p className="mt-1 font-semibold">IST (Asia/Kolkata)</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Inactivity Auto-Signout (Minutes)</label>
            <input type="number" min={5} max={480} value={timeoutMin} onChange={(e) => setTimeoutMin(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Document Upload Limit (MB)</label>
            <input type="number" min={1} max={25} value={maxDocMb} onChange={(e) => setMaxDocMb(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <p className="font-medium">Working Days</p>
          <div className="flex flex-wrap gap-3">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <label key={d} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={workingDays.includes(d)}
                  onChange={() =>
                    setWorkingDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))
                  }
                />
                {d}
              </label>
            ))}
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={dailyDigest} onChange={(e) => setDailyDigest(e.target.checked)} />
          Enable daily email notification digest
        </label>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
          <p className="text-xs font-medium">Holiday Calendar (Editable)</p>
          <div className="flex flex-wrap gap-2">
            <input type="date" value={newHolDate} onChange={(e) => setNewHolDate(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums" />
            <input type="text" value={newHolName} onChange={(e) => setNewHolName(e.target.value)} placeholder="Holiday name" className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
            <button
              type="button"
              onClick={() => {
                if (!newHolDate || !newHolName.trim()) return;
                setHolidays((prev) => [...prev, { date: newHolDate, name: newHolName.trim() }]);
                setNewHolDate('');
                setNewHolName('');
              }}
              className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              Add Holiday
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {holidays.map((h, i) => (
              <div key={`${h.date}-${i}`} className="py-2 flex items-center justify-between">
                <span>{h.name}</span>
                <span className="tabular-nums text-slate-500">{formatDateIndia(h.date)}</span>
              </div>
            ))}
          </div>
        </div>

        <button type="button" disabled={readOnly} onClick={() => void handleSaveConfig()} className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white">
          Save Workspace Settings
        </button>
      </section>

      {hasAtsEnabled && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="text-base font-display font-semibold">ATS Pipeline &amp; Submission Settings</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize your hiring pipeline stages, duplicate submission lock period, stale submission alerts, and placement guarantee reminders.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Duplicate Submission Lock Period (Days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={duplicateLockDays}
                onChange={(e) => setDuplicateLockDays(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500">0 = block duplicates permanently for the same requirement</p>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Stale Submission Alert (Days)</label>
              <input
                type="number"
                min={1}
                max={365}
                value={staleDays}
                onChange={(e) => setStaleDays(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500">Flag submissions with no stage update after N days</p>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Guarantee Expiry Reminder (Days)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={guaranteeReminderDays}
                onChange={(e) => setGuaranteeReminderDays(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500">Warn before a placement guarantee expires</p>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <p className="text-xs font-medium">Hiring Pipeline Stages (Reorder, Rename, Add or Remove)</p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                placeholder="Add new pipeline stage..."
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={readOnly || !newStageName.trim()}
                onClick={() => {
                  const trimmed = newStageName.trim();
                  if (!trimmed || atsStages.includes(trimmed)) return;
                  setAtsStages((prev) => [...prev, trimmed]);
                  setNewStageName('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Add Stage
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              {atsStages.map((stage, idx) => (
                <div key={`${stage}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-slate-400 w-5 tabular-nums">{idx + 1}.</span>
                    <span className="font-medium truncate">{stage}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || readOnly}
                      aria-label={`Move ${stage} up`}
                      onClick={() =>
                        setAtsStages((prev) => {
                          const next = [...prev];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          return next;
                        })
                      }
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === atsStages.length - 1 || readOnly}
                      aria-label={`Move ${stage} down`}
                      onClick={() =>
                        setAtsStages((prev) => {
                          const next = [...prev];
                          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                          return next;
                        })
                      }
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={atsStages.length <= 1 || readOnly}
                      aria-label={`Remove ${stage}`}
                      onClick={() => setAtsStages((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Outcome stages ({ATS_OUTCOME_STAGES.join(', ')}) are always available and require a reason when selected.
            </p>
          </div>

          {/* Phase 2C: Vendor Portal & AI Screening Controls */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
            <h3 className="text-sm font-display font-semibold">AI Resume Screening &amp; Reports</h3>
            <p className="text-[11px] text-slate-500">
              Personal identifiers (name, email, phone, address, PAN, Aadhaar) are stripped automatically before server-side screening. AI never rejects candidates or changes pipeline stages automatically.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={aiScreeningEnabled}
                  onChange={(e) => setAiScreeningEnabled(e.target.checked)}
                />
                <span className="font-medium">Enable AI Screening</span>
              </label>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Screening Model</label>
                <select
                  disabled={readOnly}
                  value={aiScreeningModel}
                  onChange={(e) => setAiScreeningModel(e.target.value as AtsAiModelId)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  {AVAILABLE_AI_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m === 'claude-sonnet-5-5' ? 'Claude Sonnet 5.5 (Default)' : 'Claude Haiku 5.5 (Faster)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Monthly Quota ({aiUsageCount} / {aiMonthlyQuota} used)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  disabled={readOnly}
                  value={aiMonthlyQuota}
                  onChange={(e) => setAiMonthlyQuota(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={weeklySummaryEnabled}
                onChange={(e) => setWeeklySummaryEnabled(e.target.checked)}
              />
              <span>Send weekly ATS summary email to Company Admin (Monday 09:00 IST)</span>
            </label>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3 text-xs">
            <h3 className="text-sm font-display font-semibold">Vendor Portal (VMS) Sharing Rules</h3>
            <div>
              <p className="text-[11px] text-slate-500 mb-1.5">Stages visible back to vendors (unselected stages show as &ldquo;In Review&rdquo;):</p>
              <div className="flex flex-wrap gap-2">
                {[...atsStages, ...ATS_OUTCOME_STAGES.filter((s) => !atsStages.includes(s))].map((st) => {
                  const checked = vendorSharedStages.includes(st);
                  return (
                    <label key={st} className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={checked}
                        onChange={(e) =>
                          setVendorSharedStages((prev) =>
                            e.target.checked ? [...prev, st] : prev.filter((x) => x !== st)
                          )
                        }
                      />
                      <span>{st}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Vendor Registration Terms</label>
              <textarea
                rows={3}
                disabled={readOnly}
                value={vendorTermsText}
                onChange={(e) => setVendorTermsText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={readOnly || savingAtsSettings}
            onClick={() => void handleSaveAtsSettings()}
            className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {savingAtsSettings ? 'Saving ATS Settings...' : 'Save ATS Settings'}
          </button>
        </section>
      )}
    </div>
  );
};

/* ============================================================================
 * 9. MODULE COMING SOON PLACEHOLDER (ONLY SHOWN WHEN ENABLED & PERMITTED)
 * ============================================================================ */
export const ModuleComingSoonView: React.FC<{
  company: CompanyRecord;
  moduleKey: PlatformModuleKey;
}> = ({ company, moduleKey }) => {
  const mod = PLATFORM_MODULES.find((m) => m.key === moduleKey);
  const pack = getIndustryPackById(company.industryPackId);
  const stages = pack.modulePipelines[moduleKey] || [];

  if (!mod) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 max-w-3xl space-y-5">
      <p className="text-xs font-medium text-slate-500">
        {mod.shortName} · Enabled on {company.name}&apos;s {company.planName} Plan · {mod.phase}
      </p>
      <h1 className="text-2xl font-display font-bold">{mod.name} — Coming Soon</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
        {mod.description} Your company&apos;s isolated data path (<span className="font-mono text-xs">companies/{company.companyId}/{moduleKey}/...</span>) and permission keys are already secured and ready for this module.
      </p>
      {stages.length > 0 && (
        <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-xs font-semibold mb-2">
            Pre-configured pipeline stages from your {pack.name} Industry Pack:
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {stages.join('  →  ')}
          </p>
        </div>
      )}
    </div>
  );
};

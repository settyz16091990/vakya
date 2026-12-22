import React, { useEffect, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { db, functions } from '../../lib/firebase';
import { buildAuditLogCsv, type AuditLogExportRow } from '../../lib/launchHardeningEngine';
import { DEFAULT_LEGAL_DOCUMENTS, DEFAULT_RETENTION_RULES } from '../../lib/legalDefaults';
import {
  COMPLIANCE_PATHS,
  type ConsentRecord,
  type DataSubjectRequestRecord,
  type DsrRequestType,
  type LegalDocumentId,
  type LegalDocumentRecord,
  type RetentionRuleRecord,
} from '../../types/legal';

interface Props {
  companyId: string;
  companyName: string;
  userEmail: string;
  userUid: string;
  canEditPolicies?: boolean;
}

type ComplianceTab = 'policies' | 'dsr' | 'consents' | 'retention' | 'audit_export';

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const LegalComplianceAndTrustView: React.FC<Props> = ({
  companyId,
  companyName,
  userEmail,
  userUid,
  canEditPolicies = true,
}) => {
  const [tab, setTab] = useState<ComplianceTab>('policies');
  const [docs, setDocs] = useState<LegalDocumentRecord[]>(DEFAULT_LEGAL_DOCUMENTS);
  const [selectedDocId, setSelectedDocId] = useState<LegalDocumentId>('terms_of_service');
  const [draftContent, setDraftContent] = useState(DEFAULT_LEGAL_DOCUMENTS[0].content);
  const [savingDoc, setSavingDoc] = useState(false);

  const [dsrList, setDsrList] = useState<DataSubjectRequestRecord[]>([]);
  const [dsrType, setDsrType] = useState<DsrRequestType>('access');
  const [dsrName, setDsrName] = useState('');
  const [dsrEmail, setDsrEmail] = useState('');
  const [dsrRole, setDsrRole] = useState<'candidate' | 'employee' | 'lead' | 'contact' | 'vendor' | 'other'>('candidate');
  const [dsrDetails, setDsrDetails] = useState('');

  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [retentionRules, setRetentionRules] = useState<RetentionRuleRecord[]>(
    DEFAULT_RETENTION_RULES.map((r) => ({ ...r, companyId, updatedAt: new Date().toISOString().slice(0, 10) }))
  );

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  useEffect(() => {
    const unsubOverrides = onSnapshot(
      collection(db, COMPLIANCE_PATHS.companyLegalOverridesCol(companyId)),
      (snap) => {
        const overrideMap = new Map<string, Partial<LegalDocumentRecord>>();
        snap.docs.forEach((d) => overrideMap.set(d.id, d.data() as Partial<LegalDocumentRecord>));
        const merged = DEFAULT_LEGAL_DOCUMENTS.map((base) => {
          const ov = overrideMap.get(base.id);
          return ov ? { ...base, ...ov, id: base.id } : base;
        });
        setDocs(merged);
      },
      () => {}
    );
    const unsubDsr = onSnapshot(
      query(collection(db, COMPLIANCE_PATHS.companyDsrCol(companyId)), orderBy('createdAt', 'desc')),
      (snap) => setDsrList(snap.docs.map((d) => d.data() as DataSubjectRequestRecord)),
      () => {}
    );
    const unsubConsents = onSnapshot(
      query(collection(db, COMPLIANCE_PATHS.companyConsentCol(companyId)), orderBy('capturedAt', 'desc')),
      (snap) => setConsents(snap.docs.map((d) => d.data() as ConsentRecord)),
      () => {}
    );
    const unsubRetention = onSnapshot(
      collection(db, COMPLIANCE_PATHS.companyRetentionCol(companyId)),
      (snap) => {
        if (snap.empty) return;
        const map = new Map<string, RetentionRuleRecord>();
        snap.docs.forEach((d) => map.set(d.id, d.data() as RetentionRuleRecord));
        setRetentionRules(
          DEFAULT_RETENTION_RULES.map((base) => map.get(base.id) || { ...base, companyId, updatedAt: new Date().toISOString().slice(0, 10) })
        );
      },
      () => {}
    );
    return () => {
      unsubOverrides();
      unsubDsr();
      unsubConsents();
      unsubRetention();
    };
  }, [companyId]);

  const activeDoc = docs.find((d) => d.id === selectedDocId) || docs[0];
  useEffect(() => {
    setDraftContent(activeDoc.content);
  }, [activeDoc.id, activeDoc.content]);

  const handleSavePolicy = async () => {
    setSavingDoc(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, COMPLIANCE_PATHS.companyLegalOverrideDoc(companyId, activeDoc.id)), {
        id: activeDoc.id,
        title: activeDoc.title,
        category: activeDoc.category,
        version: `${activeDoc.version.replace(/-edited$/, '')}-edited`,
        content: draftContent,
        requiresLawyerReview: true,
        updatedBy: userEmail,
        updatedAt: new Date().toISOString().slice(0, 10),
      });
      setFeedback({ type: 'ok', text: `Saved "${activeDoc.title}" override for ${companyName}.` });
    } catch {
      setFeedback({ type: 'err', text: 'Could not save policy changes right now. Please try again.' });
    } finally {
      setSavingDoc(false);
    }
  };

  const handleCreateDsr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!dsrName.trim() || !dsrEmail.includes('@')) {
      setFeedback({ type: 'err', text: 'Please enter the requester name and a valid email address.' });
      return;
    }
    const now = new Date();
    const id = `dsr_${Date.now()}`;
    const dueDateIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const rec: DataSubjectRequestRecord = {
      id,
      companyId,
      requestType: dsrType,
      dataPrincipalName: dsrName.trim(),
      dataPrincipalEmail: dsrEmail.trim().toLowerCase(),
      roleType: dsrRole,
      details: dsrDetails.trim(),
      status: 'open',
      dueDateIso,
      createdByUid: userUid,
      createdByEmail: userEmail,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    try {
      await setDoc(doc(db, COMPLIANCE_PATHS.companyDsrDoc(companyId, id)), rec);
      setDsrName('');
      setDsrEmail('');
      setDsrDetails('');
      setFeedback({ type: 'ok', text: 'Data Subject Request recorded with 30-day DPDP SLA tracking.' });
    } catch {
      setFeedback({ type: 'err', text: 'Could not record request right now.' });
    }
  };

  const handleUpdateDsrStatus = async (id: string, status: DataSubjectRequestRecord['status']) => {
    try {
      await setDoc(doc(db, COMPLIANCE_PATHS.companyDsrDoc(companyId, id)), { status, updatedAt: new Date().toISOString() }, { merge: true });
    } catch {
      setFeedback({ type: 'err', text: 'Could not update request status.' });
    }
  };

  const handleSaveRetention = async (rule: RetentionRuleRecord, days: number) => {
    const safeDays = Math.max(30, Math.min(3650, Math.round(days || rule.retentionDays)));
    try {
      await setDoc(doc(db, COMPLIANCE_PATHS.companyRetentionDoc(companyId, rule.id)), {
        ...rule,
        companyId,
        retentionDays: safeDays,
        updatedAt: new Date().toISOString().slice(0, 10),
      });
      setFeedback({ type: 'ok', text: `Retention updated for ${rule.dataCategory} (${safeDays} days).` });
    } catch {
      setFeedback({ type: 'err', text: 'Could not save retention rule.' });
    }
  };

  const handleExportAuditLogs = async (format: 'csv' | 'json') => {
    setExportBusy(true);
    setFeedback(null);
    try {
      let rows: AuditLogExportRow[] = [];
      try {
        const res = await httpsCallable<{ limit: number }, { rows: AuditLogExportRow[] }>(functions, 'exportCompanyAuditLogs')({ limit: 1000 });
        rows = res.data.rows || [];
      } catch {
        const snap = await getDocs(query(collection(db, `companies/${companyId}/auditLogs`), orderBy('createdAt', 'desc')));
        rows = snap.docs.map((d) => {
          const data = d.data() || {};
          const rawTs = data.createdAt;
          const ts = rawTs && typeof rawTs.toDate === 'function' ? rawTs.toDate().toISOString() : String(rawTs || '');
          return {
            id: d.id,
            companyId,
            actorEmail: String(data.actorEmail || ''),
            action: String(data.action || ''),
            resourceType: String(data.resourceType || ''),
            resourceId: String(data.resourceId || ''),
            summary: String(data.summary || ''),
            createdAt: ts,
          };
        });
      }
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        downloadTextFile(`vakya-audit-logs-${stamp}.csv`, buildAuditLogCsv(rows), 'text/csv;charset=utf-8;');
      } else {
        downloadTextFile(`vakya-audit-logs-${stamp}.json`, JSON.stringify({ companyId, companyName, exportedAt: new Date().toISOString(), rows }, null, 2), 'application/json');
      }
      setFeedback({ type: 'ok', text: `Exported ${rows.length} audit log record(s) as ${format.toUpperCase()}.` });
    } catch {
      setFeedback({ type: 'err', text: 'Could not export audit logs right now.' });
    } finally {
      setExportBusy(false);
    }
  };

  const tabs: { id: ComplianceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'policies', label: 'Legal Policies (11)', icon: Scale },
    { id: 'dsr', label: 'Data Requests (DSR)', icon: UserCheck },
    { id: 'consents', label: 'Consent Records', icon: ShieldCheck },
    { id: 'retention', label: 'Retention & Breach', icon: Clock },
    { id: 'audit_export', label: 'Audit-Log Export', icon: Download },
  ];

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">Compliance, Legal &amp; DPDP Trust Centre</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Editable policies, data subject requests, consent records, retention rules, breach response, and safe audit-log exports for {companyName}.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-3 py-1.5 text-[11px] font-medium text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Draft templates — review with legal counsel before launch
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors ${
                tab === t.id
                  ? 'bg-[#0F294A] border-[#0F294A] text-white dark:bg-sky-600 dark:border-sky-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {tab === 'policies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 space-y-1.5">
            {docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDocId(d.id)}
                className={`w-full text-left rounded-lg border px-3.5 py-2.5 text-xs transition-colors ${
                  selectedDocId === d.id
                    ? 'border-[#0F294A] bg-slate-100 dark:border-sky-500 dark:bg-slate-800 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{d.title}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 shrink-0">{d.version}</span>
                </div>
                <p className="mt-0.5 text-[11px] font-normal text-slate-500 truncate">{d.category}</p>
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold">{activeDoc.title}</h2>
                <p className="text-xs text-slate-500">{activeDoc.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => downloadTextFile(`${activeDoc.id}.txt`, draftContent, 'text/plain;charset=utf-8;')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Draft
              </button>
            </div>
            <label htmlFor="legal-doc-editor" className="sr-only">
              Edit {activeDoc.title}
            </label>
            <textarea
              id="legal-doc-editor"
              rows={18}
              value={draftContent}
              disabled={!canEditPolicies}
              onChange={(e) => setDraftContent(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs font-mono leading-relaxed"
            />
            {canEditPolicies && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500">
                  Last updated: {activeDoc.updatedAt}{activeDoc.updatedBy ? ` by ${activeDoc.updatedBy}` : ''}
                </p>
                <button
                  type="button"
                  disabled={savingDoc}
                  onClick={() => void handleSavePolicy()}
                  className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-60"
                >
                  {savingDoc ? 'Saving...' : 'Save Company Override'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'dsr' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleCreateDsr} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5 h-fit">
            <h2 className="text-sm font-display font-bold">Log Data Subject Request</h2>
            <p className="text-xs text-slate-500">Tracks Access, Correction, Deletion, and Export requests with a 30-day DPDP SLA.</p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium">Request Type</span>
                <select value={dsrType} onChange={(e) => setDsrType(e.target.value as DsrRequestType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                  <option value="access">Access</option>
                  <option value="correction">Correction</option>
                  <option value="deletion">Deletion (Erasure)</option>
                  <option value="export">Data Export</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">Person Role</span>
                <select value={dsrRole} onChange={(e) => setDsrRole(e.target.value as typeof dsrRole)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                  <option value="candidate">Candidate</option>
                  <option value="employee">Employee</option>
                  <option value="lead">Lead</option>
                  <option value="contact">Client / Contact</option>
                  <option value="vendor">Vendor</option>
                  <option value="other">Other</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-medium">Full Name</span>
              <input required value={dsrName} onChange={(e) => setDsrName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" placeholder="Requester full name" />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-medium">Verified Email ID</span>
              <input required type="email" value={dsrEmail} onChange={(e) => setDsrEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" placeholder="person@example.in" />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-medium">Request Details</span>
              <textarea rows={3} value={dsrDetails} onChange={(e) => setDsrDetails(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" placeholder="Scope of records, verification note, or correction details" />
            </label>
            <button type="submit" className="w-full rounded-lg bg-[#0F294A] dark:bg-sky-600 py-2 text-xs font-semibold text-white">
              Create Request
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-display font-bold">Open &amp; Completed Requests ({dsrList.length})</h2>
            {dsrList.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No data subject requests logged yet.</p>
            ) : (
              <div className="space-y-2.5">
                {dsrList.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold uppercase tracking-wide text-[10px] text-[#1D4ED8] dark:text-sky-400 mr-2">{r.requestType}</span>
                        <span className="font-semibold">{r.dataPrincipalName}</span> ({r.dataPrincipalEmail})
                      </div>
                      <select
                        aria-label={`Status for ${r.dataPrincipalName}`}
                        value={r.status}
                        onChange={(e) => void handleUpdateDsrStatus(r.id, e.target.value as DataSubjectRequestRecord['status'])}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                      >
                        <option value="open">Open</option>
                        <option value="in_review">In Review</option>
                        <option value="completed">Completed</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </div>
                    {r.details && <p className="text-slate-600 dark:text-slate-400">{r.details}</p>}
                    <p className="text-[11px] text-slate-500">Target SLA due: {r.dueDateIso.slice(0, 10)} · Role: {r.roleType}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'consents' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 overflow-x-auto">
          <h2 className="text-sm font-display font-bold">DPDP Consent Registry ({consents.length})</h2>
          <p className="text-xs text-slate-500">Shows affirmative consents captured from registrations, vendor onboarding, and web forms.</p>
          {consents.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No consent records stored yet for {companyName}.</p>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="py-2 pr-3">Person</th>
                  <th className="py-2 pr-3">Purpose</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Captured</th>
                </tr>
              </thead>
              <tbody>
                {consents.map((c) => (
                  <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2 pr-3">{c.subjectName} <span className="text-slate-500">({c.subjectEmail})</span></td>
                    <td className="py-2 pr-3">{c.purpose}</td>
                    <td className="py-2 pr-3">{c.source}</td>
                    <td className="py-2 pr-3">{c.granted && !c.withdrawnAt ? 'Granted' : 'Withdrawn'}</td>
                    <td className="py-2 tabular-nums">{c.capturedAt.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'retention' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 overflow-x-auto">
            <h2 className="text-sm font-display font-bold">Data Retention Schedule</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Retention (Days)</th>
                  <th className="py-2 pr-3">Expiry Action</th>
                  <th className="py-2">Basis</th>
                </tr>
              </thead>
              <tbody>
                {retentionRules.map((rule) => (
                  <tr key={rule.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2.5 pr-3 font-medium">{rule.dataCategory}</td>
                    <td className="py-2.5 pr-3">
                      <input
                        type="number"
                        min={30}
                        max={3650}
                        defaultValue={rule.retentionDays}
                        aria-label={`Retention days for ${rule.dataCategory}`}
                        onBlur={(e) => void handleSaveRetention(rule, Number(e.target.value))}
                        className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 tabular-nums"
                      />
                    </td>
                    <td className="py-2.5 pr-3 capitalize">{rule.actionOnExpiry.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 text-slate-500">{rule.legalBasis}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-xs">
            <h2 className="text-sm font-display font-bold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Breach-Response Quick Checklist
            </h2>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-400">
              <li>Confirm affected scope and open an incident ticket via Support ({BRAND.SUPPORT_EMAIL}).</li>
              <li>Immediately revoke compromised API keys, deactivate affected accounts, and disconnect external tokens.</li>
              <li>Assess CERT-In (6-hour) and India DPDP notification obligations with legal counsel (target 72-hour notice).</li>
              <li>Preserve immutable audit logs, rotate secrets, verify clean backups, and record post-mortem actions.</li>
            </ol>
          </div>
        </div>
      )}

      {tab === 'audit_export' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 max-w-2xl">
          <h2 className="text-sm font-display font-bold">Export Company Audit Logs</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Download your organization&apos;s audit trail safely for compliance reviews or security archives. CSV exports automatically guard against spreadsheet formula injection.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportAuditLogs('csv')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {exportBusy ? 'Preparing...' : 'Download CSV'}
            </button>
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportAuditLogs('json')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

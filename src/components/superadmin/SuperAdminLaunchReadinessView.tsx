import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, FileText, ShieldCheck } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { db } from '../../lib/firebase';
import { DEFAULT_GO_LIVE_CHECKLIST, DEFAULT_LEGAL_DOCUMENTS } from '../../lib/legalDefaults';
import { COMPLIANCE_PATHS, type LegalDocumentId, type LegalDocumentRecord } from '../../types/legal';

export const SuperAdminLaunchReadinessView: React.FC<{ actorEmail: string }> = ({ actorEmail }) => {
  const [subTab, setSubTab] = useState<'checklist' | 'legal'>('checklist');
  const [docs, setDocs] = useState<LegalDocumentRecord[]>(DEFAULT_LEGAL_DOCUMENTS);
  const [selectedId, setSelectedId] = useState<LegalDocumentId>('terms_of_service');
  const [draft, setDraft] = useState(DEFAULT_LEGAL_DOCUMENTS[0].content);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COMPLIANCE_PATHS.platformLegalCol),
      (snap) => {
        if (snap.empty) return;
        const map = new Map<string, Partial<LegalDocumentRecord>>();
        snap.docs.forEach((d) => map.set(d.id, d.data() as Partial<LegalDocumentRecord>));
        setDocs(DEFAULT_LEGAL_DOCUMENTS.map((b) => (map.get(b.id) ? { ...b, ...map.get(b.id), id: b.id } : b)));
      },
      () => {}
    );
    return unsub;
  }, []);

  const activeDoc = docs.find((d) => d.id === selectedId) || docs[0];
  useEffect(() => {
    setDraft(activeDoc.content);
  }, [activeDoc.id, activeDoc.content]);

  const doneCount = DEFAULT_GO_LIVE_CHECKLIST.filter((i) => i.status === 'done').length;
  const openCount = DEFAULT_GO_LIVE_CHECKLIST.length - doneCount;

  const savePlatformLegal = async () => {
    setNotice(null);
    try {
      await setDoc(doc(db, COMPLIANCE_PATHS.platformLegalDoc(activeDoc.id)), {
        ...activeDoc,
        content: draft,
        updatedBy: actorEmail,
        updatedAt: new Date().toISOString().slice(0, 10),
      });
      setNotice(`Saved platform template "${activeDoc.title}".`);
    } catch {
      setNotice('Could not save template right now.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">Launch Readiness &amp; Legal Templates</h1>
          <p className="text-xs text-slate-500">
            Track external go-live approvals and edit platform-wide policy drafts for {BRAND.PRODUCT_NAME}. No company business data is accessed here.
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('checklist')}
            className={`rounded-lg border px-3 py-1.5 font-medium ${subTab === 'checklist' ? 'bg-[#0F294A] border-[#0F294A] text-white' : 'border-slate-300 dark:border-slate-700'}`}
          >
            Go-Live Checklist ({doneCount}/{DEFAULT_GO_LIVE_CHECKLIST.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('legal')}
            className={`rounded-lg border px-3 py-1.5 font-medium ${subTab === 'legal' ? 'bg-[#0F294A] border-[#0F294A] text-white' : 'border-slate-300 dark:border-slate-700'}`}
          >
            Platform Legal Drafts (11)
          </button>
        </div>
      </div>

      {subTab === 'checklist' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Ready in Codebase</p>
              <p className="text-2xl font-display font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{doneCount}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">External / Legal Actions Open</p>
              <p className="text-2xl font-display font-bold tabular-nums text-amber-700 dark:text-amber-400">{openCount}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Cross-Company Data Access</p>
              <p className="text-2xl font-display font-bold text-[#0F294A] dark:text-sky-400">Zero</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {DEFAULT_GO_LIVE_CHECKLIST.map((item) => (
              <div key={item.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                <div className="flex items-start gap-2.5">
                  {item.status === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{item.label}</p>
                    <p className="text-[11px] text-slate-500">{item.section} · Owner: {item.owner}</p>
                  </div>
                </div>
                <span className={`text-[11px] font-semibold whitespace-nowrap ${item.status === 'done' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {item.status === 'done' ? 'Completed' : 'Action Needed'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'legal' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 space-y-1.5">
            {docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setSelectedId(d.id);
                  setNotice(null);
                }}
                className={`w-full text-left rounded-lg border px-3 py-2 text-xs ${
                  selectedId === d.id
                    ? 'border-[#0F294A] bg-slate-100 dark:border-sky-500 dark:bg-slate-800 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{d.title}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#0F294A] dark:text-sky-400" />
                {activeDoc.title}
              </h2>
              <span className="text-[11px] text-amber-700 dark:text-amber-400">Draft — Counsel review required</span>
            </div>
            <textarea
              rows={16}
              aria-label={`Edit platform ${activeDoc.title}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono leading-relaxed"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">{notice || `Updated: ${activeDoc.updatedAt}`}</span>
              <button
                type="button"
                onClick={() => void savePlatformLegal()}
                className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Publish Template Update
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

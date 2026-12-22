import React, { useMemo, useRef, useState } from 'react';
import { addDoc, arrayUnion, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { getBlob, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  CheckCircle2,
  Download,
  FileText,
  Megaphone,
  Paperclip,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db, storage } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsAnnouncementRecord,
  type HrmsAudienceType,
  type HrmsBranchRecord,
  type HrmsPolicyRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyUserRecord, DepartmentRecord } from '../../types/vakya';

interface HrmsAnnouncementsPoliciesViewProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  announcements: HrmsAnnouncementRecord[];
  policies: HrmsPolicyRecord[];
  departments: DepartmentRecord[];
  branches: HrmsBranchRecord[];
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const HrmsAnnouncementsPoliciesView: React.FC<HrmsAnnouncementsPoliciesViewProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  announcements,
  policies,
  departments,
  branches,
}) => {
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canManageAnn = !readOnly && (isAdmin || hasPermission(claims, 'hrms.announcements.manage'));
  const canManagePolicies = !readOnly && (isAdmin || hasPermission(claims, 'hrms.announcements.manage') || hasPermission(claims, 'hrms.documents.manage'));

  const [subTab, setSubTab] = useState<'announcements' | 'policies'>('announcements');
  const [notice, setNotice] = useState('');

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudience, setAnnAudience] = useState<HrmsAudienceType>('all');
  const [annTargetId, setAnnTargetId] = useState('');
  const [annFile, setAnnFile] = useState<File | null>(null);
  const annFileRef = useRef<HTMLInputElement | null>(null);

  // Policy form
  const [polTitle, setPolTitle] = useState('');
  const [polCategory, setPolCategory] = useState('HR & Conduct');
  const [polSummary, setPolSummary] = useState('');
  const [polContent, setPolContent] = useState('');
  const [polVersion, setPolVersion] = useState(1);
  const [polFile, setPolFile] = useState<File | null>(null);
  const polFileRef = useRef<HTMLInputElement | null>(null);

  const handlePublishAnnouncement = async () => {
    if (!canManageAnn || !annTitle.trim() || !annBody.trim()) return;
    try {
      const now = new Date().toISOString();
      const annId = `ann_${Date.now()}`;
      let attachmentName: string | undefined;
      let attachmentStoragePath: string | undefined;
      if (annFile) {
        if (annFile.size > 5 * 1024 * 1024) {
          setNotice('Attachment must be 5 MB or smaller.');
          return;
        }
        const safe = annFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        attachmentStoragePath = paths.storageAnnouncementFile(annId, safe);
        attachmentName = annFile.name;
        await uploadBytes(storageRef(storage, attachmentStoragePath), annFile);
      }

      const audienceLabel =
        annAudience === 'all'
          ? 'All Employees'
          : annAudience === 'department'
            ? departments.find((d) => d.id === annTargetId)?.name || 'Department'
            : branches.find((b) => b.id === annTargetId)?.name || 'Location';

      await setDoc(doc(db, paths.announcementDoc(annId)), {
        id: annId,
        companyId,
        title: annTitle.trim(),
        body: annBody.trim(),
        audienceType: annAudience,
        audienceIds: annAudience === 'all' || !annTargetId ? [] : [annTargetId],
        audienceLabel,
        ...(attachmentName ? { attachmentName, attachmentStoragePath } : {}),
        acknowledgedUids: [],
        publishedByUid: currentUser.uid,
        publishedByName: currentUser.name,
        createdAt: now,
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.announcement.published',
        resourceType: 'hrms_announcement',
        resourceId: annId,
        summary: `Published announcement "${annTitle.trim()}" to ${audienceLabel}.`,
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnFile(null);
      setNotice('Announcement published.');
    } catch {
      setNotice('Could not publish announcement.');
    }
  };

  const handleAckAnnouncement = async (ann: HrmsAnnouncementRecord) => {
    if (ann.acknowledgedUids.includes(currentUser.uid)) return;
    await updateDoc(doc(db, paths.announcementDoc(ann.id)), {
      acknowledgedUids: arrayUnion(currentUser.uid),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSavePolicy = async () => {
    if (!canManagePolicies || !polTitle.trim() || !polSummary.trim()) return;
    try {
      const now = new Date().toISOString();
      const policyId = `pol_${Date.now()}`;
      let fileName: string | undefined;
      let storagePath: string | undefined;
      if (polFile) {
        if (polFile.size > 5 * 1024 * 1024) {
          setNotice('Policy attachment must be 5 MB or smaller.');
          return;
        }
        const safe = polFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        storagePath = paths.storagePolicyFile(policyId, polVersion, safe);
        fileName = polFile.name;
        await uploadBytes(storageRef(storage, storagePath), polFile);
      }

      await addDoc(collection(db, paths.policies), {
        companyId,
        title: polTitle.trim(),
        category: polCategory.trim() || 'General',
        version: Math.max(1, Number(polVersion) || 1),
        effectiveDate: now.slice(0, 10),
        summary: polSummary.trim(),
        content: polContent.trim(),
        ...(fileName ? { fileName, storagePath } : {}),
        acknowledgements: [],
        isActive: true,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.name,
        createdAt: now,
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.policy.published',
        resourceType: 'hrms_policy',
        resourceId: policyId,
        summary: `Published policy "${polTitle.trim()}" v${polVersion}.`,
      });
      setPolTitle('');
      setPolSummary('');
      setPolContent('');
      setPolFile(null);
      setPolVersion(1);
      setNotice('Policy published to library.');
    } catch {
      setNotice('Could not publish policy.');
    }
  };

  const handleAckPolicy = async (pol: HrmsPolicyRecord) => {
    const already = pol.acknowledgements.some((a) => a.uid === currentUser.uid && a.version === pol.version);
    if (already) return;
    const now = new Date().toISOString();
    await updateDoc(doc(db, paths.policyDoc(pol.id)), {
      acknowledgements: [
        ...pol.acknowledgements,
        { uid: currentUser.uid, name: currentUser.name, version: pol.version, acknowledgedAt: now },
      ],
      updatedAt: now,
    });
  };

  const handleDownloadFile = async (path: string | undefined, name: string | undefined) => {
    if (!path || !name) return;
    try {
      const blob = await getBlob(storageRef(storage, path));
      triggerDownload(blob, name);
    } catch {
      setNotice('Could not download attachment.');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab('announcements')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
            subTab === 'announcements'
              ? 'bg-[#0F294A] text-white dark:bg-sky-600'
              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <Megaphone className="h-3.5 w-3.5" /> Announcements ({announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('policies')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
            subTab === 'policies'
              ? 'bg-[#0F294A] text-white dark:bg-sky-600'
              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" /> Policy Library ({policies.length})
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-slate-700 dark:text-slate-200">
          {notice}
        </div>
      )}

      {subTab === 'announcements' && (
        <div className="space-y-4">
          {canManageAnn && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="font-semibold text-sm">Publish Company Announcement</h3>
              <input placeholder="Announcement title *" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <textarea rows={3} placeholder="Message body *" value={annBody} onChange={(e) => setAnnBody(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <div className="flex flex-wrap items-center gap-2">
                <select value={annAudience} onChange={(e) => { setAnnAudience(e.target.value as HrmsAudienceType); setAnnTargetId(''); }} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
                  <option value="all">All Employees</option>
                  <option value="department">Specific Department</option>
                  <option value="location">Specific Location</option>
                </select>
                {annAudience === 'department' && (
                  <select value={annTargetId} onChange={(e) => setAnnTargetId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
                    <option value="">Choose department</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                )}
                {annAudience === 'location' && (
                  <select value={annTargetId} onChange={(e) => setAnnTargetId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
                    <option value="">Choose branch</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                )}
                <input ref={annFileRef} type="file" className="hidden" onChange={(e) => setAnnFile(e.target.files?.[0] || null)} />
                <button type="button" onClick={() => annFileRef.current?.click()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5">
                  <Paperclip className="h-3.5 w-3.5" /> {annFile ? annFile.name : 'Attach file'}
                </button>
                <button type="button" onClick={() => void handlePublishAnnouncement()} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-white font-medium">
                  <Plus className="h-3.5 w-3.5" /> Publish
                </button>
              </div>
            </div>
          )}

          {announcements.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-slate-500">
              No announcements posted yet.
            </p>
          ) : (
            announcements.map((a) => {
              const acked = a.acknowledgedUids.includes(currentUser.uid);
              return (
                <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{a.title}</h4>
                      <p className="text-[11px] text-slate-500">
                        {a.audienceLabel} · By {a.publishedByName} · {formatDateIndia(a.createdAt)}
                      </p>
                    </div>
                    {canManageAnn && (
                      <button type="button" onClick={() => void deleteDoc(doc(db, paths.announcementDoc(a.id)))} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">{a.body}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {a.acknowledgedUids.length} read acknowledgement{a.acknowledgedUids.length === 1 ? '' : 's'}
                      </span>
                      {a.attachmentStoragePath && (
                        <button type="button" onClick={() => void handleDownloadFile(a.attachmentStoragePath, a.attachmentName)} className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 hover:underline">
                          <Download className="h-3 w-3" /> {a.attachmentName}
                        </button>
                      )}
                    </div>
                    {acked ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Read & Acknowledged
                      </span>
                    ) : (
                      <button type="button" onClick={() => void handleAckAnnouncement(a)} className="rounded-lg border border-[#0F294A] dark:border-sky-500 px-3 py-1 font-medium text-[#0F294A] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800">
                        Mark Read & Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'policies' && (
        <div className="space-y-4">
          {canManagePolicies && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="font-semibold text-sm">Add Policy Document</h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input placeholder="Policy title *" value={polTitle} onChange={(e) => setPolTitle(e.target.value)} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input placeholder="Category" value={polCategory} onChange={(e) => setPolCategory(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input type="number" min={1} value={polVersion} onChange={(e) => setPolVersion(Number(e.target.value))} placeholder="Version" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums" />
              </div>
              <input placeholder="Short summary *" value={polSummary} onChange={(e) => setPolSummary(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <textarea rows={2} placeholder="Policy text (optional if attaching PDF)" value={polContent} onChange={(e) => setPolContent(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <div className="flex flex-wrap items-center gap-2">
                <input ref={polFileRef} type="file" accept=".pdf,.doc,.docx" className="hidden" onChange={(e) => setPolFile(e.target.files?.[0] || null)} />
                <button type="button" onClick={() => polFileRef.current?.click()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5">
                  <Paperclip className="h-3.5 w-3.5" /> {polFile ? polFile.name : 'Attach PDF / Doc'}
                </button>
                <button type="button" onClick={() => void handleSavePolicy()} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-white font-medium">
                  <Plus className="h-3.5 w-3.5" /> Publish Policy
                </button>
              </div>
            </div>
          )}

          {policies.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-slate-500">
              No company policies uploaded yet.
            </p>
          ) : (
            policies.map((p) => {
              const acked = p.acknowledgements.some((a) => a.uid === currentUser.uid && a.version === p.version);
              return (
                <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <FileText className="h-4 w-4 text-[#0F294A] dark:text-sky-400 mt-0.5 shrink-0" />
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {p.title} <span className="font-mono text-[11px] text-slate-400">v{p.version}</span>
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          {p.category} · Effective {formatDateIndia(p.effectiveDate)}
                        </p>
                      </div>
                    </div>
                    {canManagePolicies && (
                      <button type="button" onClick={() => void deleteDoc(doc(db, paths.policyDoc(p.id)))} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{p.summary}</p>
                  {p.content && <p className="whitespace-pre-wrap text-slate-500 bg-slate-50 dark:bg-slate-950 rounded-lg p-3">{p.content}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {p.acknowledgements.filter((a) => a.version === p.version).length} acknowledged v{p.version}
                      </span>
                      {p.storagePath && (
                        <button type="button" onClick={() => void handleDownloadFile(p.storagePath, p.fileName)} className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 hover:underline">
                          <Download className="h-3 w-3" /> {p.fileName}
                        </button>
                      )}
                    </div>
                    {acked ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" /> I acknowledged v{p.version}
                      </span>
                    ) : (
                      <button type="button" onClick={() => void handleAckPolicy(p)} className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-white font-medium hover:opacity-90">
                        I acknowledge
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

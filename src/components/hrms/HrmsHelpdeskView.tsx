import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertCircle,
  BookOpen,
  Clock,
  ExternalLink,
  HelpCircle,
  MessageSquare,
  Plus,
  Search,
  ShoppingBag,
  Upload,
} from 'lucide-react';
import { db, storage } from '../../lib/firebase';
import {
  computeTicketSlaDueIso,
  DEFAULT_SLA_HOURS_BY_PRIORITY,
  isTicketSlaBreached,
} from '../../lib/hrmsPhase3cEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsCatalogueItemRecord,
  type HrmsEmployeeRecord,
  type HrmsHelpdeskTicketRecord,
  type HrmsKbArticleRecord,
  type HrmsTicketCategory,
  type HrmsTicketPriority,
  type HrmsTicketStatus,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsHelpdeskViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  tickets: HrmsHelpdeskTicketRecord[];
  kbArticles: HrmsKbArticleRecord[];
  catalogueItems: HrmsCatalogueItemRecord[];
}

type HdSubTab = 'tickets' | 'kb' | 'catalogue';

const uidGen = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsHelpdeskView: React.FC<HrmsHelpdeskViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  tickets,
  kbArticles,
  catalogueItems,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isAgent = isAdmin || hasPermission(claims, 'hrms.helpdesk.manage');
  const myEmp = useMemo(() => employees.find((e) => e.linkedUid === currentUser.uid) || null, [employees, currentUser.uid]);

  const [subTab, setSubTab] = useState<HdSubTab>('tickets');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showTicketForm, setShowTicketForm] = useState(false);

  // Ticket form
  const [category, setCategory] = useState<HrmsTicketCategory>('HR');
  const [priority, setPriority] = useState<HrmsTicketPriority>('medium');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [commentMap, setCommentMap] = useState<Record<string, string>>({});
  const [catFilter, setCatFilter] = useState<'ALL' | HrmsTicketCategory>('ALL');

  // KB state
  const [kbQuery, setKbQuery] = useState('');
  const [kbTitle, setKbTitle] = useState('');
  const [kbCat, setKbCat] = useState<HrmsTicketCategory>('HR');
  const [kbBody, setKbBody] = useState('');

  // Catalogue state
  const [itemTitle, setItemTitle] = useState('');
  const [itemCat, setItemCat] = useState<HrmsTicketCategory>('Admin');
  const [itemDesc, setItemDesc] = useState('');
  const [itemSla, setItemSla] = useState('24');
  const [itemReqApproval, setItemReqApproval] = useState(false);

  const flash = (msg: string, isErr = false) => {
    if (isErr) { setError(msg); setNotice(''); } else { setNotice(msg); setError(''); }
    setTimeout(() => { setNotice(''); setError(''); }, 4500);
  };

  const createTicket = async (opts: {
    cat: HrmsTicketCategory;
    prio: HrmsTicketPriority;
    subj: string;
    desc: string;
    slaHours?: number;
    catalogueItemId?: string;
    requiresApproval?: boolean;
    attachment?: File | null;
  }) => {
    const id = uidGen('tkt');
    const now = new Date().toISOString();
    const slaHours = opts.slaHours ?? DEFAULT_SLA_HOURS_BY_PRIORITY[opts.prio];
    let attachmentName: string | undefined;
    let attachmentStoragePath: string | undefined;
    if (opts.attachment) {
      if (opts.attachment.size > 5 * 1024 * 1024) {
        flash('Attachment must be 5 MB or smaller.', true);
        return;
      }
      const safe = opts.attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      attachmentStoragePath = paths.storageHelpdeskAttachment(id, safe);
      attachmentName = opts.attachment.name;
      await uploadBytes(ref(storage, attachmentStoragePath), opts.attachment, {
        customMetadata: { ownerId: currentUser.uid, assigneeUid: '' },
      });
    }
    const ticket: HrmsHelpdeskTicketRecord = {
      id,
      companyId,
      ticketNumber: `HD-${String(tickets.length + 1).padStart(4, '0')}`,
      category: opts.cat,
      priority: opts.prio,
      subject: opts.subj,
      description: opts.desc,
      employeeId: myEmp?.id || currentUser.uid,
      employeeName: myEmp?.fullName || currentUser.name,
      departmentId: myEmp?.departmentId || 'general',
      requesterUid: currentUser.uid,
      reportingManagerUid: myEmp?.reportingManagerUid,
      ownerId: currentUser.uid,
      catalogueItemId: opts.catalogueItemId,
      requiresApproval: opts.requiresApproval,
      approvalStatus: opts.requiresApproval ? 'pending' : 'not_required',
      slaHours,
      slaDueAt: computeTicketSlaDueIso(now, slaHours),
      status: 'open',
      attachmentName,
      attachmentStoragePath,
      comments: [],
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.helpdeskTicketDoc(id)), ticket);
    if (opts.requiresApproval) {
      await setDoc(doc(db, `companies/${companyId}/approvals`, `apr_${id}`), {
        companyId,
        requestType: 'helpdesk_request',
        title: `Helpdesk Request: ${opts.subj}`,
        details: `${opts.cat} request (${ticket.ticketNumber}) by ${ticket.employeeName}`,
        requesterUid: currentUser.uid,
        requesterName: ticket.employeeName,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });
    }
    flash(`Ticket ${ticket.ticketNumber} created (SLA: ${slaHours}h).`);
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !subject.trim()) return;
    try {
      await createTicket({ cat: category, prio: priority, subj: subject.trim(), desc: description.trim(), attachment: file });
      setSubject(''); setDescription(''); setFile(null); setShowTicketForm(false);
    } catch {
      flash('Could not raise ticket.', true);
    }
  };

  const handleStatusChange = async (t: HrmsHelpdeskTicketRecord, status: HrmsTicketStatus) => {
    if (readOnly) return;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, paths.helpdeskTicketDoc(t.id)), {
        status,
        resolvedAt: status === 'resolved' || status === 'closed' ? t.resolvedAt || now : t.resolvedAt,
        updatedAt: now,
      });
      flash(`Ticket ${t.ticketNumber} marked ${status.replace('_', ' ')}.`);
    } catch {
      flash('Could not update ticket status.', true);
    }
  };

  const handleAssignSelf = async (t: HrmsHelpdeskTicketRecord) => {
    if (!isAgent || readOnly) return;
    try {
      await updateDoc(doc(db, paths.helpdeskTicketDoc(t.id)), {
        assigneeUid: currentUser.uid,
        assigneeName: currentUser.name,
        status: t.status === 'open' ? 'in_progress' : t.status,
        updatedAt: new Date().toISOString(),
      });
      flash(`Assigned ${t.ticketNumber} to you.`);
    } catch {
      flash('Could not assign ticket.', true);
    }
  };

  const handleAddComment = async (t: HrmsHelpdeskTicketRecord) => {
    const body = (commentMap[t.id] || '').trim();
    if (!body || readOnly) return;
    const next = [...t.comments, { id: uidGen('cm'), authorUid: currentUser.uid, authorName: currentUser.name, body, createdAt: new Date().toISOString() }];
    try {
      await updateDoc(doc(db, paths.helpdeskTicketDoc(t.id)), { comments: next, updatedAt: new Date().toISOString() });
      setCommentMap((p) => ({ ...p, [t.id]: '' }));
    } catch {
      flash('Could not post comment.', true);
    }
  };

  const handleAddKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAgent || readOnly || !kbTitle.trim() || !kbBody.trim()) return;
    const id = uidGen('kb');
    const now = new Date().toISOString();
    try {
      await setDoc(doc(db, paths.kbArticleDoc(id)), {
        id,
        companyId,
        category: kbCat,
        title: kbTitle.trim(),
        body: kbBody.trim(),
        tags: [],
        updatedByName: currentUser.name,
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsKbArticleRecord);
      setKbTitle(''); setKbBody('');
      flash('FAQ article published.');
    } catch {
      flash('Could not publish article.', true);
    }
  };

  const handleAddCatalogue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAgent || readOnly || !itemTitle.trim()) return;
    const id = uidGen('cat');
    try {
      await setDoc(doc(db, paths.catalogueItemDoc(id)), {
        id,
        companyId,
        category: itemCat,
        title: itemTitle.trim(),
        description: itemDesc.trim(),
        slaHours: Number(itemSla) || 24,
        requiresApproval: itemReqApproval,
        isActive: true,
        createdAt: new Date().toISOString(),
      } satisfies HrmsCatalogueItemRecord);
      setItemTitle(''); setItemDesc(''); setItemReqApproval(false);
      flash('Catalogue item added.');
    } catch {
      flash('Could not add catalogue item.', true);
    }
  };

  const handleOpenAttachment = async (path: string) => {
    try {
      const url = await getDownloadURL(ref(storage, path));
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
    } catch {
      flash('Permission denied for this attachment.', true);
    }
  };

  const filteredTickets = tickets.filter((t) => catFilter === 'ALL' || t.category === catFilter);
  const filteredKb = kbArticles.filter((a) => {
    if (catFilter !== 'ALL' && a.category !== catFilter) return false;
    const q = kbQuery.trim().toLowerCase();
    return !q || a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Employee Helpdesk</h2>
          <p className="text-xs text-slate-500">HR, IT, Admin &amp; Finance tickets with SLA tracking, FAQ knowledge base, and request catalogue.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'tickets', label: `Tickets (${tickets.length})`, icon: HelpCircle },
            { id: 'kb', label: 'FAQ Knowledge Base', icon: BookOpen },
            { id: 'catalogue', label: 'Request Catalogue', icon: ShoppingBag },
          ] as const).map((st) => {
            const Icon = st.icon;
            return (
              <button key={st.id} type="button" onClick={() => setSubTab(st.id)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${subTab === st.id ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
                <Icon className="h-3.5 w-3.5" /> {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {(['ALL', 'HR', 'IT', 'Admin', 'Finance'] as const).map((c) => (
            <button key={c} type="button" onClick={() => setCatFilter(c)} className={`px-2.5 py-1 rounded-md text-xs ${catFilter === c ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {c}
            </button>
          ))}
        </div>
        {subTab === 'tickets' && !readOnly && (
          <button type="button" onClick={() => setShowTicketForm((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs text-white">
            <Plus className="h-3.5 w-3.5" /> Raise Ticket
          </button>
        )}
      </div>

      {/* TICKETS */}
      {subTab === 'tickets' && (
        <div className="space-y-3">
          {showTicketForm && (
            <form onSubmit={handleSubmitTicket} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
              <select value={category} onChange={(e) => setCategory(e.target.value as HrmsTicketCategory)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="HR">HR</option><option value="IT">IT</option><option value="Admin">Admin</option><option value="Finance">Finance</option>
              </select>
              <select value={priority} onChange={(e) => setPriority(e.target.value as HrmsTicketPriority)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="low">Low (72h SLA)</option><option value="medium">Medium (24h SLA)</option><option value="high">High (12h SLA)</option><option value="urgent">Urgent (4h SLA)</option>
              </select>
              <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs cursor-pointer">
                <Upload className="h-3.5 w-3.5" /><span className="truncate">{file ? file.name : 'Attachment (optional)'}</span>
                <input type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </label>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="md:col-span-3 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <textarea required value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Describe your request..." className="md:col-span-3 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowTicketForm(false)} className="px-3 py-1.5 rounded-lg text-xs border border-slate-300">Cancel</button>
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Submit Ticket</button>
              </div>
            </form>
          )}
          {filteredTickets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No helpdesk tickets found.</div>
          ) : filteredTickets.map((t) => {
            const breached = isTicketSlaBreached(t);
            return (
              <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{t.ticketNumber}</span>
                      <span>•</span><span>{t.category}</span>
                      <span>•</span><span className="uppercase">{t.priority}</span>
                      {t.requiresApproval && <><span>•</span><span className="text-amber-600">Approval: {t.approvalStatus}</span></>}
                    </div>
                    <h3 className="text-sm font-semibold mt-0.5">{t.subject}</h3>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">{t.description}</p>
                    <p className="text-[11px] text-slate-400 mt-1">By {t.employeeName} • {formatDateIndia(t.createdAt)} {t.assigneeName ? `• Assigned to ${t.assigneeName}` : ''}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${breached ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                      {breached ? <AlertCircle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                      {breached ? 'SLA Breached' : `Due ${formatDateIndia(t.slaDueAt)}`}
                    </span>
                    <div className="flex gap-1.5">
                      {t.attachmentStoragePath && (
                        <button type="button" onClick={() => handleOpenAttachment(t.attachmentStoragePath!)} className="inline-flex items-center gap-1 text-[#0F294A] hover:underline"><ExternalLink className="h-3 w-3" /> File</button>
                      )}
                      {isAgent && !t.assigneeUid && !readOnly && (
                        <button type="button" onClick={() => handleAssignSelf(t)} className="px-2 py-0.5 rounded border border-slate-300 hover:bg-slate-50">Claim</button>
                      )}
                      {!readOnly && (isAgent || t.assigneeUid === currentUser.uid || t.requesterUid === currentUser.uid) && (
                        <select value={t.status} onChange={(e) => handleStatusChange(t, e.target.value as HrmsTicketStatus)} className="rounded border border-slate-300 bg-transparent px-2 py-0.5 text-[11px]">
                          <option value="open">Open</option><option value="in_progress">In Progress</option><option value="waiting_employee">Waiting</option><option value="resolved">Resolved</option><option value="closed">Closed</option>
                        </select>
                      )}
                    </div>
                  </div>
                </div>
                {t.comments.length > 0 && (
                  <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                    {t.comments.map((cm) => (
                      <div key={cm.id} className="text-[11px] bg-slate-50 dark:bg-slate-800/50 rounded px-2 py-1">
                        <strong>{cm.authorName}:</strong> {cm.body}
                      </div>
                    ))}
                  </div>
                )}
                {!readOnly && (
                  <div className="flex gap-2 pt-1">
                    <input value={commentMap[t.id] || ''} onChange={(e) => setCommentMap((p) => ({ ...p, [t.id]: e.target.value }))} placeholder="Add a reply..." className="flex-1 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                    <button type="button" onClick={() => handleAddComment(t)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F294A] text-white text-xs"><MessageSquare className="h-3 w-3" /> Send</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* FAQ KNOWLEDGE BASE */}
      {subTab === 'kb' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input value={kbQuery} onChange={(e) => setKbQuery(e.target.value)} placeholder="Search FAQ articles..." className="w-full rounded-lg border border-slate-300 bg-transparent pl-8 pr-3 py-2 text-xs" />
          </div>
          {isAgent && !readOnly && (
            <form onSubmit={handleAddKb} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input required value={kbTitle} onChange={(e) => setKbTitle(e.target.value)} placeholder="FAQ question / title" className="md:col-span-2 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <select value={kbCat} onChange={(e) => setKbCat(e.target.value as HrmsTicketCategory)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="HR">HR</option><option value="IT">IT</option><option value="Admin">Admin</option><option value="Finance">Finance</option>
                </select>
              </div>
              <textarea required value={kbBody} onChange={(e) => setKbBody(e.target.value)} rows={2} placeholder="Answer / instructions..." className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Publish Article</button>
            </form>
          )}
          {filteredKb.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No FAQ articles yet.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredKb.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">{a.category}</div>
                  <h3 className="text-sm font-semibold">{a.title}</h3>
                  <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{a.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REQUEST CATALOGUE */}
      {subTab === 'catalogue' && (
        <div className="space-y-3">
          {isAgent && !readOnly && (
            <form onSubmit={handleAddCatalogue} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-4 gap-2 items-center">
              <input required value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} placeholder="Request item name" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <select value={itemCat} onChange={(e) => setItemCat(e.target.value as HrmsTicketCategory)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="Admin">Admin</option><option value="HR">HR</option><option value="IT">IT</option><option value="Finance">Finance</option>
              </select>
              <input value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} placeholder="Short description" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="flex items-center gap-2">
                <input type="number" value={itemSla} onChange={(e) => setItemSla(e.target.value)} placeholder="SLA h" className="w-16 rounded border border-slate-300 bg-transparent px-2 py-1.5 text-xs" />
                <label className="text-[11px] inline-flex items-center gap-1"><input type="checkbox" checked={itemReqApproval} onChange={(e) => setItemReqApproval(e.target.checked)} /> Approval</label>
                <button type="submit" className="px-2.5 py-1.5 rounded bg-[#0F294A] text-white text-xs">Add</button>
              </div>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {catalogueItems.map((it) => (
              <div key={it.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">{it.category} • SLA {it.slaHours}h{it.requiresApproval ? ' • Needs approval' : ''}</div>
                  <h3 className="text-sm font-semibold mt-0.5">{it.title}</h3>
                  <p className="text-slate-600 dark:text-slate-300 mt-1">{it.description}</p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => createTicket({ cat: it.category, prio: 'medium', subj: it.title, desc: it.description, slaHours: it.slaHours, catalogueItemId: it.id, requiresApproval: it.requiresApproval }).catch(() => flash('Could not submit request.', true))}
                    className="w-full py-1.5 rounded-lg bg-[#0F294A] text-white font-medium hover:bg-[#173a66]"
                  >
                    Request Now
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

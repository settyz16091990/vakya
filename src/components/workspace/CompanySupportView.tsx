import React, { useEffect, useState } from 'react';
import { addDoc, collection, onSnapshot, query, where } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { Lock, MessageSquare, Paperclip, Send } from 'lucide-react';
import { db, functions, storage } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import {
  BILLING_PATHS,
  SUPPORT_ALLOWED_MIME_TYPES,
  SUPPORT_MAX_ATTACHMENTS_PER_MSG,
  SUPPORT_MAX_ATTACHMENT_BYTES,
  type SupportAttachmentMeta,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketRecord,
  type SupportTicketReplyRecord,
} from '../../types/billing';
import type { CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface CompanySupportViewProps {
  company: CompanyRecord;
  currentUser: CompanyUserRecord;
}

export const CompanySupportView: React.FC<CompanySupportViewProps> = ({ company, currentUser }) => {
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [replies, setReplies] = useState<SupportTicketReplyRecord[]>([]);

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportTicketCategory>('general');
  const [priority, setPriority] = useState<SupportTicketPriority>('medium');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const q = query(collection(db, BILLING_PATHS.ticketsCol), where('companyId', '==', company.companyId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as SupportTicketRecord), id: d.id }));
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        setTickets(list);
      },
      () => {}
    );
    return unsub;
  }, [company.companyId]);

  useEffect(() => {
    if (!activeTicketId) {
      setReplies([]);
      return;
    }
    const q = query(
      collection(db, BILLING_PATHS.ticketRepliesCol),
      where('companyId', '==', company.companyId)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as SupportTicketReplyRecord), id: d.id }))
          .filter((r) => r.ticketId === activeTicketId);
        list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
        setReplies(list);
      },
      () => {}
    );
    return unsub;
  }, [activeTicketId, company.companyId]);

  const activeTicket = tickets.find((t) => t.id === activeTicketId) || null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []).slice(0, SUPPORT_MAX_ATTACHMENTS_PER_MSG);
    for (const f of picked) {
      if (f.size > SUPPORT_MAX_ATTACHMENT_BYTES) {
        setFeedback({ type: 'err', text: `${f.name} exceeds the 5 MB limit.` });
        return;
      }
      if (!SUPPORT_ALLOWED_MIME_TYPES.includes(f.type as (typeof SUPPORT_ALLOWED_MIME_TYPES)[number])) {
        setFeedback({ type: 'err', text: `${f.name} file type is not allowed. Use PDF, PNG, JPG, DOCX, CSV, or TXT.` });
        return;
      }
    }
    setFeedback(null);
    setFiles(picked);
  };

  const uploadAttachments = async (ticketKey: string): Promise<SupportAttachmentMeta[]> => {
    const uploaded: SupportAttachmentMeta[] = [];
    for (const file of files) {
      const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const storagePath = BILLING_PATHS.supportStoragePath(company.companyId, ticketKey, safeName);
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file, { contentType: file.type });
      uploaded.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storagePath,
        uploadedAt: new Date().toISOString(),
      });
    }
    return uploaded;
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || message.trim().length < 10) {
      setFeedback({ type: 'err', text: 'Enter a subject and at least 10 characters explaining your request.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const tempKey = `t_${Date.now()}`;
      const attachments = files.length > 0 ? await uploadAttachments(tempKey) : [];
      try {
        const fn = httpsCallable(functions, 'createSupportTicket');
        await fn({
          subject: subject.trim(),
          category,
          priority,
          message: message.trim(),
          attachments,
        });
      } catch {
        // Fallback direct write permitted by Firestore rules for Company Admin's own open ticket
        const nowIso = new Date().toISOString();
        await addDoc(collection(db, BILLING_PATHS.ticketsCol), {
          ticketNumber: `SUP-${Math.floor(1000 + Math.random() * 9000)}`,
          companyId: company.companyId,
          companyName: company.name,
          createdByUid: currentUser.uid,
          createdByName: currentUser.name,
          createdByEmail: currentUser.email,
          subject: subject.trim(),
          category,
          priority,
          message: message.trim(),
          status: 'open',
          attachments,
          replyCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      setSubject('');
      setMessage('');
      setFiles([]);
      setFeedback({ type: 'ok', text: 'Support ticket submitted. Our team will respond shortly.' });
    } catch {
      setFeedback({ type: 'err', text: 'Unable to submit ticket right now. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async () => {
    if (!activeTicket || !replyText.trim()) return;
    setBusy(true);
    try {
      try {
        const fn = httpsCallable(functions, 'replySupportTicket');
        await fn({ ticketId: activeTicket.id, message: replyText.trim() });
      } catch {
        await addDoc(collection(db, BILLING_PATHS.ticketRepliesCol), {
          ticketId: activeTicket.id,
          companyId: company.companyId,
          authorUid: currentUser.uid,
          authorName: currentUser.name,
          authorRole: 'company_admin',
          message: replyText.trim(),
          attachments: [],
          createdAt: new Date().toISOString(),
        });
      }
      setReplyText('');
    } finally {
      setBusy(false);
    }
  };

  const openAttachment = async (storagePath: string) => {
    try {
      const url = await getDownloadURL(ref(storage, storagePath));
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      setFeedback({ type: 'err', text: 'Could not download attachment.' });
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-display font-bold">Contact Support</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Submit questions about billing, modules, or workspace access and track replies here.
        </p>
      </div>

      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
        <Lock className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
        <p>
          <strong>Strict Privacy Guarantee:</strong> Support staff see <strong>only</strong> what you write and attach in a ticket — they have zero access to your company&apos;s users, candidates, employees, leads, or documents. Never share passwords or sensitive ID numbers in ticket text.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form
          onSubmit={(e) => void handleCreateTicket(e)}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs"
        >
          <h2 className="text-sm font-display font-semibold">New Support Ticket</h2>
          <div>
            <label htmlFor="sup-subject" className="block font-medium mb-1">Subject</label>
            <input
              id="sup-subject"
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of your issue"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-cat" className="block font-medium mb-1">Category</label>
              <select
                id="sup-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
              >
                <option value="general">General</option>
                <option value="billing">Billing &amp; Invoices</option>
                <option value="account_access">Account &amp; Access</option>
                <option value="module_setup">Module Setup</option>
                <option value="bug_report">Bug Report</option>
                <option value="feature_request">Feature Request</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-pri" className="block font-medium mb-1">Priority</label>
              <select
                id="sup-pri"
                value={priority}
                onChange={(e) => setPriority(e.target.value as SupportTicketPriority)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="sup-msg" className="block font-medium mb-1">Description</label>
            <textarea
              id="sup-msg"
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Explain what happened or how we can help..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">
              Attachments (optional, max {SUPPORT_MAX_ATTACHMENTS_PER_MSG} files · 5 MB each)
            </label>
            <input
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.docx,.csv,.txt"
              onChange={handleFileChange}
              className="text-[11px] w-full"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busy ? 'Submitting...' : 'Submit Ticket'}
          </button>
        </form>

        <section className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-slate-500" /> My Company Tickets ({tickets.length})
            </h2>
          </div>

          {tickets.length === 0 ? (
            <p className="p-8 text-xs text-slate-500 text-center">No support tickets submitted yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTicketId(t.id)}
                  className={`w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                    activeTicketId === t.id ? 'bg-slate-50 dark:bg-slate-800/60' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{t.ticketNumber} · {t.subject}</span>
                    <span className="capitalize text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {t.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 capitalize">
                    {t.category.replace('_', ' ')} · {t.priority} · {formatDateIndia(t.updatedAt)}
                  </p>
                </button>
              ))}
            </div>
          )}

          {activeTicket && (
            <div className="border-t border-slate-200 dark:border-slate-800 p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/50 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{activeTicket.subject}</p>
                  <p className="text-slate-500">{formatDateIndia(activeTicket.createdAt)}</p>
                </div>
                <span className="capitalize font-medium">{activeTicket.status.replace('_', ' ')}</span>
              </div>
              <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                {activeTicket.message}
              </p>
              {activeTicket.attachments?.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {activeTicket.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => void openAttachment(att.storagePath)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] hover:bg-white dark:hover:bg-slate-800"
                    >
                      <Paperclip className="h-3 w-3" /> {att.fileName}
                    </button>
                  ))}
                </div>
              )}
              {replies.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-lg border p-3 ${
                    r.authorRole === 'super_admin'
                      ? 'border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <p className="text-[11px] font-semibold">
                    {r.authorRole === 'super_admin' ? 'Vakya Support' : r.authorName} · {formatDateIndia(r.createdAt)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{r.message}</p>
                </div>
              ))}
              {activeTicket.status !== 'closed' && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply..."
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !replyText.trim()}
                    onClick={() => void handleReply()}
                    className="rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Reply
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, FileDown, IndianRupee, Plus, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  calculateInvoicePaymentStatus,
  computeReceivablesAgeing,
  formatSeriesNumber,
} from '../../lib/crmEngine';
import { downloadInvoicePdf } from '../../lib/crmPdf';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import {
  crmPaths,
  type CrmActivityKind,
  type CrmActivityRecord,
  type CrmInvoiceRecord,
  type CrmOrderRecord,
  type CrmPaymentEntry,
  type CrmSettingsRecord,
} from '../../types/crm';
import type { CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface CrmInvoicesAndActivitiesViewProps {
  mode: 'invoices' | 'activities';
  company: CompanyRecord;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  canCreateInvoice: boolean;
  canEditInvoice: boolean;
  canDeleteInvoice: boolean;
  orders: CrmOrderRecord[];
  invoices: CrmInvoiceRecord[];
  activities: CrmActivityRecord[];
  settings: CrmSettingsRecord;
  onUpdateSettings: (patch: Partial<CrmSettingsRecord>) => Promise<void>;
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmInvoicesAndActivitiesView: React.FC<CrmInvoicesAndActivitiesViewProps> = ({
  mode,
  company,
  currentUser,
  readOnly,
  canCreateInvoice,
  canEditInvoice,
  canDeleteInvoice,
  orders,
  invoices,
  activities,
  settings,
  onUpdateSettings,
  onAudit,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [payInv, setPayInv] = useState<CrmInvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<CrmPaymentEntry['mode']>('Bank Transfer');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));

  const [actModal, setActModal] = useState(false);
  const [actForm, setActForm] = useState<{ kind: CrmActivityKind; subject: string; details: string; entityLabel: string; dueAt: string }>({
    kind: 'Task',
    subject: '',
    details: '',
    entityLabel: '',
    dueAt: new Date().toISOString().slice(0, 16),
  });
  const [actFilter, setActFilter] = useState<'all' | 'overdue' | 'open' | 'done'>('all');

  const todayYmd = new Date().toISOString().slice(0, 10);
  const ageing = useMemo(() => computeReceivablesAgeing(invoices, todayYmd), [invoices, todayYmd]);
  const uninvoicedOrders = orders.filter((o) => !o.invoiceId && o.status !== 'Cancelled');

  const handleCreateInvoiceFromOrder = async (order: CrmOrderRecord) => {
    const now = new Date().toISOString();
    const seq = settings.invoiceNextSeq || 1;
    const invoiceNumber = formatSeriesNumber(settings.invoicePrefix || 'INV', seq);
    const id = `inv_${Date.now()}`;
    const dueDate = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);

    const inv: CrmInvoiceRecord = {
      id,
      companyId,
      invoiceNumber,
      orderId: order.id,
      orderNumber: order.orderNumber,
      accountId: order.accountId,
      accountName: order.accountName,
      supplierState: order.supplierState,
      placeOfSupplyState: order.placeOfSupplyState,
      isInterState: order.isInterState,
      lineItems: order.lineItems,
      subtotalInr: order.subtotalInr,
      discountTotalInr: order.discountTotalInr,
      taxableTotalInr: order.taxableTotalInr,
      cgstTotalInr: order.cgstTotalInr,
      sgstTotalInr: order.sgstTotalInr,
      igstTotalInr: order.igstTotalInr,
      grandTotalInr: order.grandTotalInr,
      paidAmountInr: 0,
      balanceDueInr: order.grandTotalInr,
      paymentStatus: 'Unpaid',
      invoiceDate: todayYmd,
      dueDate,
      payments: [],
      ownerId: order.ownerId,
      ownerName: order.ownerName,
      teamId: order.teamId,
      departmentId: order.departmentId,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(doc(db, paths.invoiceDoc(id)), inv);
    await updateDoc(doc(db, paths.orderDoc(order.id)), { invoiceId: id, status: 'Invoiced', updatedAt: now });
    await onUpdateSettings({ invoiceNextSeq: seq + 1 });
    onAudit('CRM_INVOICE_CREATED', `Created invoice ${invoiceNumber} from order ${order.orderNumber}.`, id);
    setNotice({ kind: 'ok', text: `Created invoice ${invoiceNumber}.` });
  };

  const handleRecordPayment = async () => {
    if (!payInv) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const now = new Date().toISOString();
    const entry: CrmPaymentEntry = {
      id: `pay_${Date.now()}`,
      amountInr: amt,
      paidDate: payDate,
      mode: payMode,
      reference: payRef.trim() || undefined,
      recordedByUid: currentUser.uid,
      recordedByName: currentUser.name,
      recordedAt: now,
    };
    const nextPayments = [...(payInv.payments || []), entry];
    const calc = calculateInvoicePaymentStatus(payInv.grandTotalInr, nextPayments);
    await updateDoc(doc(db, paths.invoiceDoc(payInv.id)), {
      payments: nextPayments,
      paidAmountInr: calc.paidAmountInr,
      balanceDueInr: calc.balanceDueInr,
      paymentStatus: calc.paymentStatus,
      updatedAt: now,
    });
    onAudit('CRM_PAYMENT_RECORDED', `Recorded payment of ${formatINR(amt)} on ${payInv.invoiceNumber}.`, payInv.id);
    setPayInv(null);
    setPayAmount('');
    setPayRef('');
    setNotice({ kind: 'ok', text: `Payment recorded. Status is now ${calc.paymentStatus}.` });
  };

  const handleSaveActivity = async () => {
    if (!actForm.subject.trim()) return;
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.activities), {
      companyId,
      entityType: 'account',
      entityId: 'general',
      entityLabel: actForm.entityLabel.trim() || 'General',
      kind: actForm.kind,
      subject: actForm.subject.trim(),
      details: actForm.details.trim() || undefined,
      dueAt: actForm.dueAt ? new Date(actForm.dueAt).toISOString() : undefined,
      status: 'Open',
      ownerId: currentUser.uid,
      ownerName: currentUser.name,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: now,
      updatedAt: now,
    });
    setActModal(false);
    setActForm({ kind: 'Task', subject: '', details: '', entityLabel: '', dueAt: new Date().toISOString().slice(0, 16) });
  };

  if (mode === 'invoices') {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Basic Invoicing Notice:</strong> Statutory e-invoicing (IRN / QR code) and e-way bill filing are <strong>not included</strong> in this module. Invoices here track GST breakdowns, manual payments, and receivables ageing only.
          </div>
        </div>

        {notice && (
          <div className={`rounded-lg px-3.5 py-2 text-xs flex justify-between items-center ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {/* Receivables Ageing Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          {[
            ['Total Due', ageing.totalOutstanding],
            ['Current', ageing.current],
            ['1–30 Days', ageing.days1to30],
            ['31–60 Days', ageing.days31to60],
            ['61+ Days', ageing.days61to90 + ageing.days90plus],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
              <div className="text-[11px] text-slate-500">{label}</div>
              <div className="text-sm font-bold mt-0.5">{formatINR(Number(val))}</div>
            </div>
          ))}
        </div>

        {!readOnly && canCreateInvoice && uninvoicedOrders.length > 0 && (
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 p-3 text-xs space-y-2">
            <div className="font-semibold text-indigo-800 dark:text-indigo-200">Ready to Invoice ({uninvoicedOrders.length} orders)</div>
            <div className="flex flex-wrap gap-2">
              {uninvoicedOrders.map((o) => (
                <button key={o.id} type="button" onClick={() => void handleCreateInvoiceFromOrder(o)} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">
                  Generate Invoice: {o.orderNumber} ({formatINR(o.grandTotalInr)})
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3">Invoice #</th>
                <th className="p-3">Account</th>
                <th className="p-3">Due Date</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Balance</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-500">No invoices yet. Convert an accepted Sales Order to generate an invoice.</td></tr>
              ) : invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="p-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                  <td className="p-3">{inv.accountName || '—'}</td>
                  <td className="p-3">{formatDateIndia(inv.dueDate)}</td>
                  <td className="p-3 text-right font-semibold">{formatINR(inv.grandTotalInr)}</td>
                  <td className="p-3 text-right">{formatINR(inv.balanceDueInr)}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${inv.paymentStatus === 'Paid' ? 'bg-emerald-100 text-emerald-800' : inv.paymentStatus === 'Partly paid' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'}`}>{inv.paymentStatus}</span>
                  </td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button type="button" onClick={() => downloadInvoicePdf(company, inv)} title="Download PDF" className="text-slate-600 hover:text-indigo-600"><FileDown className="h-3.5 w-3.5 inline" /></button>
                    {!readOnly && canEditInvoice && inv.paymentStatus !== 'Paid' && (
                      <button type="button" onClick={() => { setPayInv(inv); setPayAmount(String(inv.balanceDueInr)); }} className="text-indigo-600 font-semibold hover:underline inline-flex items-center gap-0.5"><IndianRupee className="h-3 w-3" /> Record Payment</button>
                    )}
                    {!readOnly && canDeleteInvoice && inv.paymentStatus === 'Unpaid' && (
                      <button type="button" onClick={() => { if (confirm(`Delete invoice ${inv.invoiceNumber}?`)) void deleteDoc(doc(db, paths.invoiceDoc(inv.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {payInv && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm p-5 space-y-3 text-xs">
              <div className="flex justify-between items-center"><h3 className="font-bold text-sm">Record Manual Payment</h3><button type="button" onClick={() => setPayInv(null)}><X className="h-4 w-4" /></button></div>
              <p className="text-slate-500">{payInv.invoiceNumber} · Balance due: <strong>{formatINR(payInv.balanceDueInr)}</strong></p>
              <input type="number" min={1} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Amount (INR)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select value={payMode} onChange={(e) => setPayMode(e.target.value as CrmPaymentEntry['mode'])} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {(['Bank Transfer', 'UPI', 'Cheque', 'Cash', 'Card', 'Other'] as CrmPaymentEntry['mode'][]).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UTR / Reference # (optional)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setPayInv(null)} className="px-3 py-1.5 rounded-lg border">Cancel</button><button type="button" onClick={() => void handleRecordPayment()} className="px-4 py-1.5 font-semibold rounded-lg bg-emerald-600 text-white">Save Payment</button></div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Activities View
  const filteredActs = activities.filter((a) => {
    const overdue = a.status === 'Open' && a.dueAt && a.dueAt.slice(0, 10) < todayYmd;
    if (actFilter === 'overdue') return overdue;
    if (actFilter === 'open') return a.status === 'Open';
    if (actFilter === 'done') return a.status === 'Done';
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900 text-xs">
          {([['all', 'All'], ['overdue', 'At-Risk & Overdue'], ['open', 'Open'], ['done', 'Completed']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setActFilter(id)} className={`px-3 py-1.5 font-semibold ${actFilter === id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : ''}`}>{label}</button>
          ))}
        </div>
        {!readOnly && (
          <button type="button" onClick={() => setActModal(true)} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Log Activity
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
        {filteredActs.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No activities match this filter.</div>
        ) : filteredActs.map((a) => {
          const isOverdue = a.status === 'Open' && a.dueAt && a.dueAt.slice(0, 10) < todayYmd;
          return (
            <div key={a.id} className="p-3.5 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">{a.kind}</span>
                  <span className="font-semibold">{a.subject}</span>
                  {isOverdue && <span className="text-[10px] font-bold text-red-600">OVERDUE</span>}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{a.entityLabel} · {a.dueAt ? `Due ${formatDateIndia(a.dueAt)}` : formatDateIndia(a.createdAt)} · {a.ownerName || 'Team'}</div>
                {a.details && <p className="text-slate-600 dark:text-slate-300 mt-1">{a.details}</p>}
              </div>
              {!readOnly && a.status === 'Open' && (
                <button type="button" onClick={() => void updateDoc(doc(db, paths.activityDoc(a.id)), { status: 'Done', completedAt: new Date().toISOString() })} className="text-emerald-600 hover:underline font-semibold inline-flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Done
                </button>
              )}
            </div>
          );
        })}
      </div>

      {actModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">New Activity / Task</h3><button type="button" onClick={() => setActModal(false)}><X className="h-4 w-4" /></button></div>
            <select value={actForm.kind} onChange={(e) => setActForm({ ...actForm, kind: e.target.value as CrmActivityKind })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
              {(['Call', 'Meeting', 'Email', 'Note', 'Task'] as CrmActivityKind[]).map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <input value={actForm.subject} onChange={(e) => setActForm({ ...actForm, subject: e.target.value })} placeholder="Subject *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <input value={actForm.entityLabel} onChange={(e) => setActForm({ ...actForm, entityLabel: e.target.value })} placeholder="Related Account / Deal name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <input type="datetime-local" value={actForm.dueAt} onChange={(e) => setActForm({ ...actForm, dueAt: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <textarea value={actForm.details} onChange={(e) => setActForm({ ...actForm, details: e.target.value })} rows={2} placeholder="Details..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setActModal(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button><button type="button" onClick={() => void handleSaveActivity()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">Save</button></div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Copy, FileDown, Mail, Package, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  INDIAN_STATES,
  calculateLineAndGstTotals,
  evaluateDiscountApproval,
  formatSeriesNumber,
  resolvePriceForSegment,
  type RawQuoteLineInput,
} from '../../lib/crmEngine';
import { downloadQuotePdf } from '../../lib/crmPdf';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmDealRecord,
  type CrmOrderRecord,
  type CrmPriceListRecord,
  type CrmProductRecord,
  type CrmQuoteRecord,
  type CrmSettingsRecord,
} from '../../types/crm';
import type { CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface CrmCatalogAndQuotesViewProps {
  mode: 'catalog' | 'quotes';
  company: CompanyRecord;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  isAdmin: boolean;
  canManageProducts: boolean;
  canCreateQuote: boolean;
  canEditQuote: boolean;
  canDeleteQuote: boolean;
  canApproveDiscount: boolean;
  products: CrmProductRecord[];
  priceLists: CrmPriceListRecord[];
  quotes: CrmQuoteRecord[];
  orders: CrmOrderRecord[];
  accounts: CrmAccountRecord[];
  deals: CrmDealRecord[];
  settings: CrmSettingsRecord;
  onUpdateSettings: (patch: Partial<CrmSettingsRecord>) => Promise<void>;
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmCatalogAndQuotesView: React.FC<CrmCatalogAndQuotesViewProps> = ({
  mode,
  company,
  currentUser,
  readOnly,
  isAdmin,
  canManageProducts,
  canCreateQuote,
  canEditQuote,
  canDeleteQuote,
  canApproveDiscount,
  products,
  priceLists,
  quotes,
  orders,
  accounts,
  deals,
  settings,
  onUpdateSettings,
  onAudit,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Products / Price Lists state
  const [prodModal, setProdModal] = useState(false);
  const [prodForm, setProdForm] = useState<Partial<CrmProductRecord>>({ unit: 'Nos', gstRatePct: 18, maxDiscountPct: 10, active: true });
  const [plModal, setPlModal] = useState(false);
  const [plForm, setPlForm] = useState<Partial<CrmPriceListRecord>>({ overrides: [], active: true });

  // Quote builder state
  const [quoteModal, setQuoteModal] = useState(false);
  const [quoteAccountId, setQuoteAccountId] = useState('');
  const [quoteDealId, setQuoteDealId] = useState('');
  const [quotePriceListId, setQuotePriceListId] = useState('');
  const [quotePosState, setQuotePosState] = useState(settings.supplierState);
  const [quoteValidUntil, setQuoteValidUntil] = useState(new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10));
  const [quoteTerms, setQuoteTerms] = useState('50% advance, balance within 15 days of invoice. GST extra as applicable.');
  const [quoteLines, setQuoteLines] = useState<RawQuoteLineInput[]>([]);
  const [rejectReason, setRejectReason] = useState('');

  const selectedPriceList = priceLists.find((p) => p.id === quotePriceListId) || null;
  const productLimits = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) {
      map[p.id] = resolvePriceForSegment(p, selectedPriceList).maxDiscountPct;
    }
    return map;
  }, [products, selectedPriceList]);

  const liveGst = useMemo(
    () => calculateLineAndGstTotals({ lines: quoteLines, supplierState: settings.supplierState, placeOfSupplyState: quotePosState }),
    [quoteLines, settings.supplierState, quotePosState]
  );

  const liveApproval = useMemo(
    () => evaluateDiscountApproval({ lines: quoteLines, defaultMaxDiscountPct: settings.defaultMaxDiscountPct, productLimits }),
    [quoteLines, settings.defaultMaxDiscountPct, productLimits]
  );

  const handleSaveProduct = async () => {
    if (!prodForm.name?.trim() || !prodForm.sku?.trim()) {
      setNotice({ kind: 'err', text: 'SKU and Product Name are required.' });
      return;
    }
    const now = new Date().toISOString();
    const id = prodForm.id || `prod_${Date.now()}`;
    await setDoc(doc(db, paths.productDoc(id)), {
      id,
      companyId,
      sku: prodForm.sku.trim().toUpperCase(),
      name: prodForm.name.trim(),
      description: prodForm.description?.trim() || undefined,
      hsnSac: prodForm.hsnSac?.trim() || undefined,
      unit: prodForm.unit?.trim() || 'Nos',
      basePriceInr: Math.max(0, Number(prodForm.basePriceInr) || 0),
      gstRatePct: Math.min(100, Math.max(0, Number(prodForm.gstRatePct) || 0)),
      maxDiscountPct: Math.min(100, Math.max(0, Number(prodForm.maxDiscountPct) || 0)),
      active: prodForm.active ?? true,
      createdAt: prodForm.createdAt || now,
      updatedAt: now,
    } satisfies CrmProductRecord);
    onAudit('CRM_PRODUCT_SAVED', `Saved product ${prodForm.name} (${prodForm.sku}).`, id);
    setProdModal(false);
    setProdForm({ unit: 'Nos', gstRatePct: 18, maxDiscountPct: 10, active: true });
  };

  const handleSavePriceList = async () => {
    if (!plForm.name?.trim() || !plForm.segment?.trim()) return;
    const now = new Date().toISOString();
    const id = plForm.id || `pl_${Date.now()}`;
    await setDoc(doc(db, paths.priceListDoc(id)), {
      id,
      companyId,
      name: plForm.name.trim(),
      segment: plForm.segment.trim(),
      overrides: plForm.overrides || [],
      active: true,
      createdAt: plForm.createdAt || now,
      updatedAt: now,
    } satisfies CrmPriceListRecord);
    setPlModal(false);
    setPlForm({ overrides: [], active: true });
  };

  const handleCreateQuote = async (parentQuote?: CrmQuoteRecord) => {
    if (quoteLines.length === 0) {
      setNotice({ kind: 'err', text: 'Add at least one product line to create a quotation.' });
      return;
    }
    const now = new Date().toISOString();
    const acc = accounts.find((a) => a.id === quoteAccountId);
    const deal = deals.find((d) => d.id === quoteDealId);
    const seq = settings.quoteNextSeq || 1;
    const quoteNumber = parentQuote ? parentQuote.quoteNumber : formatSeriesNumber(settings.quotePrefix || 'QT', seq);
    const version = parentQuote ? parentQuote.version + 1 : 1;
    const id = `qt_${Date.now()}`;

    const needsApproval = liveApproval.requiresApproval;
    const rec: CrmQuoteRecord = {
      id,
      companyId,
      quoteNumber,
      version,
      parentQuoteId: parentQuote?.id,
      dealId: deal?.id,
      dealTitle: deal?.title,
      accountId: acc?.id,
      accountName: acc?.name,
      priceListId: quotePriceListId || undefined,
      supplierState: settings.supplierState,
      placeOfSupplyState: quotePosState,
      isInterState: liveGst.isInterState,
      lineItems: liveGst.lineItems,
      subtotalInr: liveGst.subtotalInr,
      discountTotalInr: liveGst.discountTotalInr,
      taxableTotalInr: liveGst.taxableTotalInr,
      cgstTotalInr: liveGst.cgstTotalInr,
      sgstTotalInr: liveGst.sgstTotalInr,
      igstTotalInr: liveGst.igstTotalInr,
      grandTotalInr: liveGst.grandTotalInr,
      maxLineDiscountPct: liveGst.maxLineDiscountPct,
      requiresDiscountApproval: needsApproval,
      discountApprovalStatus: needsApproval ? 'pending' : 'not_required',
      discountApprovalLimitPct: liveApproval.maxAllowedPct,
      terms: quoteTerms.trim() || undefined,
      validUntil: quoteValidUntil,
      status: needsApproval ? 'Pending Approval' : 'Draft',
      ownerId: currentUser.uid,
      ownerName: currentUser.name,
      teamId: currentUser.teamId,
      departmentId: currentUser.departmentId,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(doc(db, paths.quoteDoc(id)), rec);
    if (!parentQuote) {
      await onUpdateSettings({ quoteNextSeq: seq + 1 });
    }
    onAudit('CRM_QUOTE_CREATED', `Created quote ${quoteNumber} v${version}${needsApproval ? ' (Pending discount approval)' : ''}.`, id);
    setQuoteModal(false);
    setQuoteLines([]);
    setNotice({
      kind: 'ok',
      text: needsApproval
        ? `Quote ${quoteNumber} v${version} saved as Pending Approval because discount exceeds allowed limit.`
        : `Quote ${quoteNumber} v${version} created.`,
    });
  };

  const handleApproveDiscount = async (q: CrmQuoteRecord, approve: boolean) => {
    if (!canApproveDiscount) return;
    if (!isAdmin && q.ownerId === currentUser.uid) {
      setNotice({ kind: 'err', text: 'You cannot self-approve a discount on your own quotation.' });
      return;
    }
    const now = new Date().toISOString();
    await updateDoc(doc(db, paths.quoteDoc(q.id)), {
      discountApprovalStatus: approve ? 'approved' : 'rejected',
      status: approve ? 'Approved' : 'Rejected',
      discountApprovedByUid: currentUser.uid,
      discountApprovedByName: currentUser.name,
      discountApprovedAt: now,
      discountRejectionReason: approve ? null : rejectReason.trim() || 'Discount exceeds policy',
      updatedAt: now,
    });
    onAudit(approve ? 'CRM_DISCOUNT_APPROVED' : 'CRM_DISCOUNT_REJECTED', `${approve ? 'Approved' : 'Rejected'} discount on quote ${q.quoteNumber} v${q.version}.`, q.id);
    setRejectReason('');
  };

  const handleConvertToOrder = async (q: CrmQuoteRecord) => {
    if (q.requiresDiscountApproval && q.discountApprovalStatus !== 'approved') {
      setNotice({ kind: 'err', text: 'Discount approval is required before converting this quote to an order.' });
      return;
    }
    const now = new Date().toISOString();
    const seq = settings.orderNextSeq || 1;
    const orderNumber = formatSeriesNumber(settings.orderPrefix || 'SO', seq);
    const id = `so_${Date.now()}`;
    const order: CrmOrderRecord = {
      id,
      companyId,
      orderNumber,
      quoteId: q.id,
      quoteNumber: `${q.quoteNumber} v${q.version}`,
      dealId: q.dealId,
      accountId: q.accountId,
      accountName: q.accountName,
      supplierState: q.supplierState,
      placeOfSupplyState: q.placeOfSupplyState,
      isInterState: q.isInterState,
      lineItems: q.lineItems,
      subtotalInr: q.subtotalInr,
      discountTotalInr: q.discountTotalInr,
      taxableTotalInr: q.taxableTotalInr,
      cgstTotalInr: q.cgstTotalInr,
      sgstTotalInr: q.sgstTotalInr,
      igstTotalInr: q.igstTotalInr,
      grandTotalInr: q.grandTotalInr,
      status: 'Confirmed',
      ownerId: q.ownerId,
      ownerName: q.ownerName,
      teamId: q.teamId,
      departmentId: q.departmentId,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.orderDoc(id)), order);
    await updateDoc(doc(db, paths.quoteDoc(q.id)), { status: 'Accepted', convertedOrderId: id, updatedAt: now });
    await onUpdateSettings({ orderNextSeq: seq + 1 });
    onAudit('CRM_QUOTE_TO_ORDER', `Converted ${q.quoteNumber} v${q.version} into Sales Order ${orderNumber}.`, id);
    setNotice({ kind: 'ok', text: `Created Sales Order ${orderNumber}.` });
  };

  if (mode === 'catalog') {
    return (
      <div className="space-y-5">
        {notice && (
          <div className={`rounded-lg px-3.5 py-2 text-xs flex justify-between items-center ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-2"><Package className="h-4 w-4 text-indigo-600" /> Products & Services ({products.length})</h3>
            {!readOnly && canManageProducts && (
              <button type="button" onClick={() => { setProdForm({ unit: 'Nos', gstRatePct: 18, maxDiscountPct: settings.defaultMaxDiscountPct, active: true }); setProdModal(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5" /> Add Product
              </button>
            )}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Name / Description</th>
                  <th className="p-3">Unit</th>
                  <th className="p-3 text-right">Base Price</th>
                  <th className="p-3 text-right">GST %</th>
                  <th className="p-3 text-right">Max Disc %</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.length === 0 ? (
                  <tr><td colSpan={7} className="p-8 text-center text-slate-500">No products or services yet.</td></tr>
                ) : products.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-mono font-semibold">{p.sku}</td>
                    <td className="p-3 font-medium">{p.name}{p.description ? <div className="text-[10px] text-slate-500">{p.description}</div> : null}</td>
                    <td className="p-3">{p.unit}</td>
                    <td className="p-3 text-right font-semibold">{formatINR(p.basePriceInr)}</td>
                    <td className="p-3 text-right">{p.gstRatePct}%</td>
                    <td className="p-3 text-right">{p.maxDiscountPct}%</td>
                    <td className="p-3 text-right space-x-2">
                      {!readOnly && canManageProducts && (
                        <>
                          <button type="button" onClick={() => { setProdForm(p); setProdModal(true); }} className="text-indigo-600 hover:underline">Edit</button>
                          <button type="button" onClick={() => { if (confirm(`Delete ${p.name}?`)) void deleteDoc(doc(db, paths.productDoc(p.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">Segment Price Lists ({priceLists.length})</h3>
            {!readOnly && canManageProducts && (
              <button type="button" onClick={() => { setPlForm({ overrides: [], active: true }); setPlModal(true); }} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">+ Add Price List</button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {priceLists.length === 0 ? (
              <p className="text-slate-500 sm:col-span-2">No segment price lists configured yet.</p>
            ) : priceLists.map((pl) => (
              <div key={pl.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
                <div className="font-bold">{pl.name}</div>
                <div className="text-slate-500">Segment: {pl.segment} · {pl.overrides.length} product price overrides</div>
              </div>
            ))}
          </div>
        </div>

        {prodModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs">
              <div className="flex justify-between items-center"><h3 className="font-bold text-sm">{prodForm.id ? 'Edit Product' : 'Add Product / Service'}</h3><button type="button" onClick={() => setProdModal(false)}><X className="h-4 w-4" /></button></div>
              <div className="grid grid-cols-2 gap-2.5">
                <input value={prodForm.sku || ''} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} placeholder="SKU *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input value={prodForm.hsnSac || ''} onChange={(e) => setProdForm({ ...prodForm, hsnSac: e.target.value })} placeholder="HSN/SAC" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input value={prodForm.name || ''} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} placeholder="Product / Service Name *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 col-span-2" />
                <input value={prodForm.unit || 'Nos'} onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })} placeholder="Unit (Nos, Hr, Month)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input type="number" min={0} value={prodForm.basePriceInr ?? ''} onChange={(e) => setProdForm({ ...prodForm, basePriceInr: Number(e.target.value) })} placeholder="Price (INR) *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input type="number" min={0} max={100} value={prodForm.gstRatePct ?? 18} onChange={(e) => setProdForm({ ...prodForm, gstRatePct: Number(e.target.value) })} placeholder="GST Rate %" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input type="number" min={0} max={100} value={prodForm.maxDiscountPct ?? 10} onChange={(e) => setProdForm({ ...prodForm, maxDiscountPct: Number(e.target.value) })} placeholder="Max Discount %" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <textarea value={prodForm.description || ''} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} placeholder="Description" rows={2} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 col-span-2" />
              </div>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setProdModal(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button><button type="button" onClick={() => void handleSaveProduct()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">Save</button></div>
            </div>
          </div>
        )}

        {plModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs">
              <div className="flex justify-between items-center"><h3 className="font-bold text-sm">New Price List</h3><button type="button" onClick={() => setPlModal(false)}><X className="h-4 w-4" /></button></div>
              <input value={plForm.name || ''} onChange={(e) => setPlForm({ ...plForm, name: e.target.value })} placeholder="List Name (e.g. Enterprise 2026)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={plForm.segment || ''} onChange={(e) => setPlForm({ ...plForm, segment: e.target.value })} placeholder="Customer Segment (e.g. Enterprise, SMB)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {products.map((p) => {
                  const ov = (plForm.overrides || []).find((x) => x.productId === p.id);
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{p.name} (Base {formatINR(p.basePriceInr)})</span>
                      <input type="number" min={0} placeholder="Override ₹" value={ov?.priceInr ?? ''} onChange={(e) => {
                        const val = Number(e.target.value);
                        const rest = (plForm.overrides || []).filter((x) => x.productId !== p.id);
                        setPlForm({ ...plForm, overrides: e.target.value ? [...rest, { productId: p.id, priceInr: val }] : rest });
                      }} className="w-28 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1" />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setPlModal(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button><button type="button" onClick={() => void handleSavePriceList()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">Save List</button></div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {notice && (
        <div className={`rounded-lg px-3.5 py-2 text-xs flex justify-between items-center ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Quotations ({quotes.length})</h3>
        {!readOnly && canCreateQuote && (
          <button type="button" onClick={() => { setQuotePosState(settings.supplierState); setQuoteLines([]); setQuoteModal(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> New Quotation
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
            <tr>
              <th className="p-3">Quote #</th>
              <th className="p-3">Account</th>
              <th className="p-3">GST Type</th>
              <th className="p-3 text-right">Grand Total</th>
              <th className="p-3">Status / Approval</th>
              <th className="p-3">Valid Until</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {quotes.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-500">No quotations yet.</td></tr>
            ) : quotes.map((q) => (
              <tr key={q.id}>
                <td className="p-3 font-mono font-semibold">{q.quoteNumber} <span className="text-slate-400">v{q.version}</span></td>
                <td className="p-3">{q.accountName || '—'}</td>
                <td className="p-3">{q.isInterState ? `IGST (${formatINR(q.igstTotalInr)})` : `CGST+SGST (${formatINR(q.cgstTotalInr + q.sgstTotalInr)})`}</td>
                <td className="p-3 text-right font-bold">{formatINR(q.grandTotalInr)}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${q.status === 'Pending Approval' ? 'bg-amber-100 text-amber-800' : q.status === 'Accepted' || q.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 dark:bg-slate-800'}`}>{q.status}</span>
                  {q.requiresDiscountApproval && <div className="text-[10px] text-amber-700 mt-0.5">Disc {q.maxLineDiscountPct}% (limit {q.discountApprovalLimitPct}%)</div>}
                </td>
                <td className="p-3">{formatDateIndia(q.validUntil)}</td>
                <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                  <button type="button" onClick={() => downloadQuotePdf(company, q)} title="Download PDF" className="text-slate-600 hover:text-indigo-600"><FileDown className="h-3.5 w-3.5 inline" /></button>
                  <button type="button" onClick={() => { void navigator.clipboard?.writeText(`${q.quoteNumber} v${q.version} — ${formatINR(q.grandTotalInr)} (Valid until ${formatDateIndia(q.validUntil)})`); setNotice({ kind: 'ok', text: 'Copied quote summary to clipboard.' }); }} title="Copy share summary" className="text-slate-600 hover:text-indigo-600"><Copy className="h-3.5 w-3.5 inline" /></button>
                  <a href={`mailto:?subject=${encodeURIComponent(`Quotation ${q.quoteNumber} from ${company.name}`)}&body=${encodeURIComponent(`Please find quote ${q.quoteNumber} v${q.version} totaling ${formatINR(q.grandTotalInr)}, valid until ${formatDateIndia(q.validUntil)}.`)}`} title="Share via Email" className="text-slate-600 hover:text-indigo-600"><Mail className="h-3.5 w-3.5 inline" /></a>
                  {q.discountApprovalStatus === 'pending' && canApproveDiscount && !readOnly && (isAdmin || q.ownerId !== currentUser.uid) && (
                    <button type="button" onClick={() => void handleApproveDiscount(q, true)} className="text-emerald-600 font-semibold hover:underline">Approve</button>
                  )}
                  {q.discountApprovalStatus === 'pending' && canApproveDiscount && !readOnly && (isAdmin || q.ownerId !== currentUser.uid) && (
                    <button type="button" onClick={() => void handleApproveDiscount(q, false)} className="text-red-600 hover:underline">Reject</button>
                  )}
                  {!readOnly && canEditQuote && !q.convertedOrderId && (!q.requiresDiscountApproval || q.discountApprovalStatus === 'approved') && (
                    <button type="button" onClick={() => void handleConvertToOrder(q)} className="text-indigo-600 font-semibold hover:underline inline-flex items-center gap-0.5"><CheckCircle2 className="h-3 w-3" /> Accept → Order</button>
                  )}
                  {!readOnly && canDeleteQuote && q.status === 'Draft' && (
                    <button type="button" onClick={() => void deleteDoc(doc(db, paths.quoteDoc(q.id)))} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Sales Orders */}
      <div className="space-y-2">
        <h3 className="text-sm font-bold">Sales Orders ({orders.length})</h3>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3">Order #</th>
                <th className="p-3">Quote</th>
                <th className="p-3">Account</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-slate-500">Accepted quotes convert to Sales Orders here.</td></tr>
              ) : orders.map((o) => (
                <tr key={o.id}>
                  <td className="p-3 font-mono font-semibold">{o.orderNumber}</td>
                  <td className="p-3">{o.quoteNumber || '—'}</td>
                  <td className="p-3">{o.accountName || '—'}</td>
                  <td className="p-3 text-right font-bold">{formatINR(o.grandTotalInr)}</td>
                  <td className="p-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">{o.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quote Builder Modal */}
      {quoteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl p-5 space-y-3 text-xs max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">Build Quotation (GST Auto-Calculated)</h3><button type="button" onClick={() => setQuoteModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select value={quoteAccountId} onChange={(e) => {
                const a = accounts.find((x) => x.id === e.target.value);
                setQuoteAccountId(e.target.value);
                if (a?.state) setQuotePosState(a.state);
              }} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Select Account</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.state || settings.supplierState})</option>)}
              </select>
              <select value={quoteDealId} onChange={(e) => setQuoteDealId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Link Deal (optional)</option>
                {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
              </select>
              <select value={quotePosState} onChange={(e) => setQuotePosState(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {INDIAN_STATES.map((s) => <option key={s} value={s}>Place of Supply: {s}</option>)}
              </select>
              <select value={quotePriceListId} onChange={(e) => setQuotePriceListId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Standard Price List</option>
                {priceLists.map((pl) => <option key={pl.id} value={pl.id}>{pl.name} ({pl.segment})</option>)}
              </select>
              <input type="date" value={quoteValidUntil} onChange={(e) => setQuoteValidUntil(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <select onChange={(e) => {
                const p = products.find((x) => x.id === e.target.value);
                if (!p) return;
                const resolved = resolvePriceForSegment(p, selectedPriceList);
                setQuoteLines([...quoteLines, { productId: p.id, sku: p.sku, name: p.name, hsnSac: p.hsnSac, unit: p.unit, qty: 1, unitPriceInr: resolved.priceInr, discountPct: 0, gstRatePct: p.gstRatePct }]);
                e.target.value = '';
              }} className="rounded-lg border border-indigo-400 bg-white dark:bg-slate-900 px-3 py-2 font-semibold">
                <option value="">+ Add Product / Service</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatINR(resolvePriceForSegment(p, selectedPriceList).priceInr)}</option>)}
              </select>
            </div>

            {quoteLines.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr><th className="p-2 text-left">Item</th><th className="p-2">Qty</th><th className="p-2">Rate</th><th className="p-2">Disc%</th><th className="p-2">GST%</th><th className="p-2"></th></tr>
                  </thead>
                  <tbody>
                    {quoteLines.map((l, idx) => (
                      <tr key={idx} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="p-2 font-medium">{l.name}</td>
                        <td className="p-2"><input type="number" min={1} value={l.qty} onChange={(e) => setQuoteLines(quoteLines.map((x, i) => i === idx ? { ...x, qty: Number(e.target.value) } : x))} className="w-14 rounded border px-1.5 py-1 bg-transparent" /></td>
                        <td className="p-2"><input type="number" min={0} value={l.unitPriceInr} onChange={(e) => setQuoteLines(quoteLines.map((x, i) => i === idx ? { ...x, unitPriceInr: Number(e.target.value) } : x))} className="w-20 rounded border px-1.5 py-1 bg-transparent" /></td>
                        <td className="p-2"><input type="number" min={0} max={100} value={l.discountPct} onChange={(e) => setQuoteLines(quoteLines.map((x, i) => i === idx ? { ...x, discountPct: Number(e.target.value) } : x))} className="w-14 rounded border px-1.5 py-1 bg-transparent" /></td>
                        <td className="p-2 text-center">{l.gstRatePct}%</td>
                        <td className="p-2"><button type="button" onClick={() => setQuoteLines(quoteLines.filter((_, i) => i !== idx))} className="text-red-600"><Trash2 className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {liveApproval.requiresApproval && (
              <div className="rounded-lg bg-amber-50 border border-amber-300 text-amber-900 p-2.5 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <div><strong>Approval Required:</strong> {liveApproval.exceedingLines.join(', ')}. Saving sends this quote to <em>Pending Approval</em> until approved by a manager with discount approval permission.</div>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1 text-right">
              <div>Subtotal: <strong>{formatINR(liveGst.subtotalInr)}</strong> · Discount: <strong>-{formatINR(liveGst.discountTotalInr)}</strong></div>
              <div>{liveGst.isInterState ? `Inter-state IGST: ${formatINR(liveGst.igstTotalInr)}` : `Intra-state CGST: ${formatINR(liveGst.cgstTotalInr)} + SGST: ${formatINR(liveGst.sgstTotalInr)}`}</div>
              <div className="text-sm font-bold text-indigo-600 dark:text-indigo-400">Grand Total: {formatINR(liveGst.grandTotalInr)}</div>
            </div>

            <textarea value={quoteTerms} onChange={(e) => setQuoteTerms(e.target.value)} rows={2} placeholder="Terms & conditions..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setQuoteModal(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void handleCreateQuote()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">
                {liveApproval.requiresApproval ? 'Submit for Approval' : 'Save Quotation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { AlertTriangle, KanbanSquare, List, Plus, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { isStalledDeal } from '../../lib/crmEngine';
import { formatDateIndia, formatDateTimeIST, formatINR } from '../../lib/indiaFormat';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmDealRecord,
  type CrmPipelineRecord,
  type CrmProductRecord,
  type CrmSettingsRecord,
} from '../../types/crm';
import type { CompanyUserRecord } from '../../types/vakya';

interface CrmDealsViewProps {
  companyId: string;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  deals: CrmDealRecord[];
  pipelines: CrmPipelineRecord[];
  accounts: CrmAccountRecord[];
  products: CrmProductRecord[];
  settings: CrmSettingsRecord;
  onAudit: (action: string, summary: string, resourceId?: string) => void;
}

export const CrmDealsView: React.FC<CrmDealsViewProps> = ({
  companyId,
  currentUser,
  readOnly,
  canCreate,
  canEdit,
  canDelete,
  deals,
  pipelines,
  accounts,
  products,
  settings,
  onAudit,
}) => {
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>(pipelines.find((p) => p.isDefault)?.id || pipelines[0]?.id || '');
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [modalOpen, setModalOpen] = useState(false);
  const [historyDeal, setHistoryDeal] = useState<CrmDealRecord | null>(null);
  const [closeReasonDeal, setCloseReasonDeal] = useState<{ deal: CrmDealRecord; nextStage: string; isWon: boolean } | null>(null);
  const [winLossReason, setWinLossReason] = useState('');
  const [newPipelineName, setNewPipelineName] = useState('');
  const [form, setForm] = useState<Partial<CrmDealRecord>>({
    expectedCloseDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
    valueInr: 0,
    products: [],
  });

  const activePipeline = pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0];
  const pipelineDeals = useMemo(
    () => deals.filter((d) => !activePipeline || d.pipelineId === activePipeline.id),
    [deals, activePipeline]
  );

  const handleSaveDeal = async () => {
    if (!form.title?.trim() || !activePipeline) return;
    const now = new Date().toISOString();
    const id = form.id || `deal_${Date.now()}`;
    const acc = accounts.find((a) => a.id === form.accountId);
    const stageObj = activePipeline.stages.find((s) => s.name === (form.stage || activePipeline.stages[0]?.name)) || activePipeline.stages[0];
    const rec: CrmDealRecord = {
      id,
      companyId,
      title: form.title.trim(),
      pipelineId: activePipeline.id,
      pipelineName: activePipeline.name,
      stage: stageObj.name,
      valueInr: Math.max(0, Number(form.valueInr) || 0),
      probabilityPct: stageObj.probabilityPct,
      expectedCloseDate: form.expectedCloseDate || new Date().toISOString().slice(0, 10),
      accountId: acc?.id,
      accountName: acc?.name,
      nextStep: form.nextStep?.trim() || undefined,
      products: form.products || [],
      stageHistory: form.stageHistory || [{ toStage: stageObj.name, changedByUid: currentUser.uid, changedByName: currentUser.name, changedAt: now }],
      lastActivityAt: now,
      ownerId: form.ownerId || currentUser.uid,
      ownerName: form.ownerName || currentUser.name,
      teamId: form.teamId || currentUser.teamId,
      departmentId: form.departmentId || currentUser.departmentId,
      createdAt: form.createdAt || now,
      updatedAt: now,
    };
    await setDoc(doc(db, paths.dealDoc(id)), rec);
    onAudit(form.id ? 'CRM_DEAL_UPDATED' : 'CRM_DEAL_CREATED', `${form.id ? 'Updated' : 'Created'} deal ${rec.title}.`, id);
    setModalOpen(false);
    setForm({ expectedCloseDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10), valueInr: 0, products: [] });
  };

  const applyStageChange = async (deal: CrmDealRecord, nextStageName: string, reason?: string) => {
    const pipeline = pipelines.find((p) => p.id === deal.pipelineId) || activePipeline;
    const stageObj = pipeline?.stages.find((s) => s.name === nextStageName);
    if (!stageObj) return;
    if ((stageObj.isWon || stageObj.isLost) && reason === undefined) {
      setWinLossReason(stageObj.isLost ? settings.lostReasons[0] || '' : 'Strong fit & competitive pricing');
      setCloseReasonDeal({ deal, nextStage: nextStageName, isWon: Boolean(stageObj.isWon) });
      return;
    }
    const now = new Date().toISOString();
    const newHist = [
      ...(deal.stageHistory || []),
      { fromStage: deal.stage, toStage: nextStageName, changedByUid: currentUser.uid, changedByName: currentUser.name, changedAt: now, note: reason },
    ];
    await updateDoc(doc(db, paths.dealDoc(deal.id)), {
      stage: nextStageName,
      probabilityPct: stageObj.probabilityPct,
      stageHistory: newHist,
      winLossReason: reason || deal.winLossReason || null,
      wonAt: stageObj.isWon ? now : null,
      lostAt: stageObj.isLost ? now : null,
      lastActivityAt: now,
      updatedAt: now,
    });
    setCloseReasonDeal(null);
    onAudit('CRM_DEAL_STAGE_MOVED', `Moved deal "${deal.title}" to ${nextStageName}.`, deal.id);
  };

  const handleAddPipeline = async () => {
    if (!newPipelineName.trim()) return;
    const now = new Date().toISOString();
    const id = `pipe_${Date.now()}`;
    await setDoc(doc(db, paths.pipelineDoc(id)), {
      id,
      companyId,
      name: newPipelineName.trim(),
      isDefault: false,
      stages: [
        { name: 'Qualified', probabilityPct: 25 },
        { name: 'Proposal', probabilityPct: 60 },
        { name: 'Negotiation', probabilityPct: 80 },
        { name: 'Closed Won', probabilityPct: 100, isWon: true },
        { name: 'Closed Lost', probabilityPct: 0, isLost: true },
      ],
      createdAt: now,
      updatedAt: now,
    } satisfies CrmPipelineRecord);
    setSelectedPipelineId(id);
    setNewPipelineName('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select value={activePipeline?.id || ''} onChange={(e) => setSelectedPipelineId(e.target.value)} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {!readOnly && canEdit && (
            <div className="flex items-center gap-1">
              <input value={newPipelineName} onChange={(e) => setNewPipelineName(e.target.value)} placeholder="New pipeline..." className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-36" />
              <button type="button" onClick={() => void handleAddPipeline()} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">+ Add</button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
            <button type="button" onClick={() => setViewMode('kanban')} className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${viewMode === 'kanban' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : ''}`}><KanbanSquare className="h-3.5 w-3.5" /> Kanban</button>
            <button type="button" onClick={() => setViewMode('table')} className={`px-2.5 py-1.5 text-xs flex items-center gap-1 ${viewMode === 'table' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : ''}`}><List className="h-3.5 w-3.5" /> Table</button>
          </div>
          {!readOnly && canCreate && (
            <button type="button" onClick={() => { setForm({ expectedCloseDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10), valueInr: 0, products: [], stage: activePipeline?.stages[0]?.name }); setModalOpen(true); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> New Deal
            </button>
          )}
        </div>
      </div>

      {viewMode === 'kanban' && activePipeline ? (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {activePipeline.stages.map((st) => {
            const stageDeals = pipelineDeals.filter((d) => d.stage === st.name);
            const sum = stageDeals.reduce((s, d) => s + (d.valueInr || 0), 0);
            return (
              <div key={st.name} className="min-w-[260px] w-[260px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold">{st.name} <span className="text-slate-400">({st.probabilityPct}%)</span></span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">{stageDeals.length}</span>
                </div>
                <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">{formatINR(sum)}</div>
                <div className="space-y-2 mt-1">
                  {stageDeals.map((d) => {
                    const stalled = isStalledDeal(d, settings.stalledDealDays);
                    return (
                      <div key={d.id} className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2 shadow-xs">
                        <div className="flex justify-between items-start gap-1">
                          <button type="button" onClick={() => setHistoryDeal(d)} className="text-xs font-semibold text-left hover:text-indigo-600">{d.title}</button>
                          {stalled && <span title={`Stalled > ${settings.stalledDealDays} days`} className="text-amber-500 shrink-0"><AlertTriangle className="h-3.5 w-3.5" /></span>}
                        </div>
                        <div className="text-[11px] text-slate-500">{d.accountName || 'No account'} · Close {formatDateIndia(d.expectedCloseDate)}</div>
                        <div className="text-xs font-bold">{formatINR(d.valueInr)}</div>
                        {d.nextStep && <div className="text-[10px] text-slate-500 truncate">Next: {d.nextStep}</div>}
                        {!readOnly && canEdit && (
                          <select value={d.stage} onChange={(e) => void applyStageChange(d, e.target.value)} className="w-full text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1">
                            {activePipeline.stages.map((opt) => <option key={opt.name} value={opt.name}>{opt.name}</option>)}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3">Deal</th>
                <th className="p-3">Stage</th>
                <th className="p-3">Value</th>
                <th className="p-3">Weighted</th>
                <th className="p-3">Close Date</th>
                <th className="p-3">Owner</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pipelineDeals.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-500">No deals in this pipeline yet.</td></tr>
              ) : pipelineDeals.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3 font-semibold">
                    {d.title} {isStalledDeal(d, settings.stalledDealDays) && <span className="ml-1 text-amber-600 text-[10px]">(Stalled)</span>}
                    <div className="text-[10px] font-normal text-slate-500">{d.accountName || '—'}</div>
                  </td>
                  <td className="p-3">{d.stage} ({d.probabilityPct}%)</td>
                  <td className="p-3 font-semibold">{formatINR(d.valueInr)}</td>
                  <td className="p-3">{formatINR((d.valueInr * d.probabilityPct) / 100)}</td>
                  <td className="p-3">{formatDateIndia(d.expectedCloseDate)}</td>
                  <td className="p-3">{d.ownerName || '—'}</td>
                  <td className="p-3 text-right space-x-2">
                    <button type="button" onClick={() => setHistoryDeal(d)} className="text-indigo-600 hover:underline">History</button>
                    {!readOnly && canEdit && <button type="button" onClick={() => { setForm(d); setModalOpen(true); }} className="text-slate-600 hover:underline">Edit</button>}
                    {!readOnly && canDelete && <button type="button" onClick={() => { if (confirm(`Delete deal ${d.title}?`)) void deleteDoc(doc(db, paths.dealDoc(d.id))); }} className="text-red-600"><Trash2 className="h-3.5 w-3.5 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* New / Edit Deal Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center"><h3 className="font-bold text-sm">{form.id ? 'Edit Deal' : 'New Deal'}</h3><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Deal Title *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 sm:col-span-2" />
              <select value={form.accountId || ''} onChange={(e) => setForm({ ...form, accountId: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <option value="">Link Account</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <select value={form.stage || activePipeline?.stages[0]?.name || ''} onChange={(e) => setForm({ ...form, stage: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {activePipeline?.stages.map((s) => <option key={s.name} value={s.name}>{s.name} ({s.probabilityPct}%)</option>)}
              </select>
              <input type="number" min={0} value={form.valueInr ?? 0} onChange={(e) => setForm({ ...form, valueInr: Number(e.target.value) })} placeholder="Deal Value (INR)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input type="date" value={form.expectedCloseDate || ''} onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              <input value={form.nextStep || ''} onChange={(e) => setForm({ ...form, nextStep: e.target.value })} placeholder="Next step" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 sm:col-span-2" />
              {products.length > 0 && (
                <div className="sm:col-span-2">
                  <div className="text-[11px] font-semibold mb-1">Attach Product</div>
                  <select onChange={(e) => {
                    const p = products.find((x) => x.id === e.target.value);
                    if (!p) return;
                    const nextProds = [...(form.products || []), { productId: p.id, sku: p.sku, name: p.name, qty: 1, unitPriceInr: p.basePriceInr, discountPct: 0, gstRatePct: p.gstRatePct }];
                    const val = nextProds.reduce((s, x) => s + x.qty * x.unitPriceInr, 0);
                    setForm({ ...form, products: nextProds, valueInr: form.valueInr || val });
                    e.target.value = '';
                  }} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                    <option value="">+ Add product to deal</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatINR(p.basePriceInr)})</option>)}
                  </select>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void handleSaveDeal()} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">Save Deal</button>
            </div>
          </div>
        </div>
      )}

      {/* Win/Loss Reason Modal */}
      {closeReasonDeal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm p-5 space-y-3 text-xs">
            <h3 className="font-bold text-sm">{closeReasonDeal.isWon ? 'Mark Deal Won' : 'Mark Deal Lost'}</h3>
            <p className="text-slate-500">{closeReasonDeal.deal.title} → {closeReasonDeal.nextStage}</p>
            {!closeReasonDeal.isWon ? (
              <select value={winLossReason} onChange={(e) => setWinLossReason(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {settings.lostReasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            ) : (
              <input value={winLossReason} onChange={(e) => setWinLossReason(e.target.value)} placeholder="Win reason" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCloseReasonDeal(null)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="button" onClick={() => void applyStageChange(closeReasonDeal.deal, closeReasonDeal.nextStage, winLossReason)} className="px-4 py-1.5 font-semibold rounded-lg bg-indigo-600 text-white">Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* Stage History Drawer */}
      {historyDeal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md h-full p-5 overflow-y-auto space-y-3 text-xs">
            <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-sm">{historyDeal.title}</h3>
                <p className="text-slate-500">{historyDeal.pipelineName} · {formatINR(historyDeal.valueInr)}</p>
              </div>
              <button type="button" onClick={() => setHistoryDeal(null)}><X className="h-5 w-5" /></button>
            </div>
            {historyDeal.winLossReason && <div className="rounded-lg bg-slate-100 dark:bg-slate-800 p-2.5"><strong>Reason:</strong> {historyDeal.winLossReason}</div>}
            <div className="font-semibold text-slate-600 dark:text-slate-300">Stage History</div>
            <div className="space-y-2">
              {(historyDeal.stageHistory || []).map((h, i) => (
                <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="font-semibold">{h.fromStage ? `${h.fromStage} → ` : ''}{h.toStage}</div>
                  <div className="text-[10px] text-slate-400">{h.changedByName} · {formatDateTimeIST(h.changedAt)}</div>
                  {h.note && <div className="mt-1 text-slate-600 dark:text-slate-300">{h.note}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

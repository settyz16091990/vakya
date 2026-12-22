import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  History,
  Laptop,
  Plus,
  RotateCcw,
  UserPlus,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsAssetCondition,
  type HrmsAssetRecord,
  type HrmsEmployeeRecord,
  type HrmsOffboardingRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsAssetsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  assets: HrmsAssetRecord[];
  offboardings: HrmsOffboardingRecord[];
}

const uidGen = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsAssetsView: React.FC<HrmsAssetsViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  assets,
  offboardings,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isMgr = isAdmin || hasPermission(claims, 'hrms.assets.manage');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [historyAsset, setHistoryAsset] = useState<HrmsAssetRecord | null>(null);
  const [issueMap, setIssueMap] = useState<Record<string, string>>({});

  // Add asset form
  const [assetType, setAssetType] = useState('Laptop');
  const [brandModel, setBrandModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [warrantyEnd, setWarrantyEnd] = useState('');
  const [condition, setCondition] = useState<HrmsAssetCondition>('New');

  const flash = (msg: string, isErr = false) => {
    if (isErr) { setError(msg); setNotice(''); } else { setNotice(msg); setError(''); }
    setTimeout(() => { setNotice(''); setError(''); }, 4500);
  };

  /**
   * Automatically appends an asset return task to an employee's offboarding clearance checklist
   * whenever an offboarding record exists for that employee.
   */
  const syncAssetReturnToOffboarding = async (asset: HrmsAssetRecord, empId: string) => {
    const ob = offboardings.find((o) => o.employeeId === empId || o.id === empId);
    if (!ob) return;
    const marker = `Return asset ${asset.assetCode}`;
    if (ob.clearanceChecklist.some((c) => c.title.includes(asset.assetCode))) return;
    const nextChecklist = [
      ...ob.clearanceChecklist,
      {
        id: `ast_ret_${asset.id}`,
        title: `${marker} (${asset.assetType} — ${asset.brandModel}, S/N: ${asset.serialNumber})`,
        ownerRole: 'IT' as const,
        status: 'pending' as const,
      },
    ];
    await updateDoc(doc(db, paths.offboardingDoc(ob.id)), {
      clearanceChecklist: nextChecklist,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr || readOnly || !brandModel.trim() || !serialNumber.trim()) return;
    const id = uidGen('ast');
    const now = new Date().toISOString();
    const record: HrmsAssetRecord = {
      id,
      companyId,
      assetCode: `AST-${String(assets.length + 1).padStart(4, '0')}`,
      assetType,
      brandModel: brandModel.trim(),
      serialNumber: serialNumber.trim(),
      purchaseDate,
      warrantyEndDate: warrantyEnd || undefined,
      condition,
      status: 'available',
      history: [{ id: uidGen('ev'), action: 'added', actorName: currentUser.name, at: now }],
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, paths.assetDoc(id)), record);
      setBrandModel(''); setSerialNumber(''); setWarrantyEnd(''); setShowAdd(false);
      flash(`Asset ${record.assetCode} added.`);
    } catch {
      flash('Could not add asset.', true);
    }
  };

  const handleIssue = async (asset: HrmsAssetRecord) => {
    const empId = issueMap[asset.id];
    const emp = employees.find((e) => e.id === empId);
    if (!isMgr || readOnly || !emp) return;
    const now = new Date().toISOString();
    const nextHistory = [
      ...asset.history,
      { id: uidGen('ev'), action: 'issued' as const, employeeId: emp.id, employeeName: emp.fullName, actorName: currentUser.name, at: now },
    ];
    try {
      await updateDoc(doc(db, paths.assetDoc(asset.id)), {
        status: 'assigned',
        assignedEmployeeId: emp.id,
        assignedEmployeeName: emp.fullName,
        assignedEmployeeUid: emp.linkedUid || '',
        assignedAt: now,
        acknowledgedAt: '',
        history: nextHistory,
        updatedAt: now,
      });
      await syncAssetReturnToOffboarding(asset, emp.id);
      flash(`Issued ${asset.assetCode} to ${emp.fullName}.`);
    } catch {
      flash('Could not issue asset.', true);
    }
  };

  const handleAcknowledge = async (asset: HrmsAssetRecord) => {
    if (readOnly) return;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, paths.assetDoc(asset.id)), {
        acknowledgedAt: now,
        history: [...asset.history, { id: uidGen('ev'), action: 'acknowledged', employeeId: asset.assignedEmployeeId, employeeName: asset.assignedEmployeeName, actorName: currentUser.name, at: now }],
        updatedAt: now,
      });
      flash(`Receipt acknowledged for ${asset.assetCode}.`);
    } catch {
      flash('Could not acknowledge asset.', true);
    }
  };

  const handleReturn = async (asset: HrmsAssetRecord) => {
    if (!isMgr || readOnly) return;
    const now = new Date().toISOString();
    const prevEmpId = asset.assignedEmployeeId;
    const nextHistory = [
      ...asset.history,
      { id: uidGen('ev'), action: 'returned' as const, employeeId: prevEmpId, employeeName: asset.assignedEmployeeName, actorName: currentUser.name, at: now },
    ];
    try {
      await updateDoc(doc(db, paths.assetDoc(asset.id)), {
        status: 'available',
        assignedEmployeeId: '',
        assignedEmployeeName: '',
        assignedEmployeeUid: '',
        acknowledgedAt: '',
        history: nextHistory,
        updatedAt: now,
      });
      if (prevEmpId) {
        const ob = offboardings.find((o) => o.employeeId === prevEmpId || o.id === prevEmpId);
        if (ob) {
          const nextChecklist = ob.clearanceChecklist.map((item) =>
            item.id === `ast_ret_${asset.id}` || item.title.includes(asset.assetCode)
              ? { ...item, status: 'done' as const, completedAt: now }
              : item
          );
          await updateDoc(doc(db, paths.offboardingDoc(ob.id)), { clearanceChecklist: nextChecklist, updatedAt: now }).catch(() => {});
        }
      }
      flash(`${asset.assetCode} marked returned.`);
    } catch {
      flash('Could not return asset.', true);
    }
  };

  const handleSyncAllOffboarding = async () => {
    if (!isMgr || readOnly) return;
    let count = 0;
    for (const a of assets.filter((x) => x.status === 'assigned' && x.assignedEmployeeId)) {
      const ob = offboardings.find((o) => o.employeeId === a.assignedEmployeeId || o.id === a.assignedEmployeeId);
      if (ob && !ob.clearanceChecklist.some((c) => c.title.includes(a.assetCode))) {
        await syncAssetReturnToOffboarding(a, a.assignedEmployeeId!);
        count++;
      }
    }
    flash(count ? `Added ${count} asset return task${count === 1 ? '' : 's'} to active offboarding checklists.` : 'All offboarding checklists are already in sync.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Asset Register</h2>
          <p className="text-xs text-slate-500">Issue &amp; return tracking, employee acknowledgement, assignment history, and automatic offboarding return tasks.</p>
        </div>
        {isMgr && !readOnly && (
          <div className="flex gap-2">
            <button type="button" onClick={handleSyncAllOffboarding} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-50">
              <RotateCcw className="h-3.5 w-3.5" /> Sync Offboarding Tasks
            </button>
            <button type="button" onClick={() => setShowAdd((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs text-white">
              <Plus className="h-3.5 w-3.5" /> Add Asset
            </button>
          </div>
        )}
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      {showAdd && (
        <form onSubmit={handleAddAsset} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
            <option>Laptop</option><option>Monitor</option><option>Phone</option><option>Access Card</option><option>Keyboard/Mouse</option><option>Other</option>
          </select>
          <input required value={brandModel} onChange={(e) => setBrandModel(e.target.value)} placeholder="Brand & Model" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
          <input required value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="Serial Number" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
          <div><label className="block text-[10px] text-slate-500">Purchase Date</label><input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" /></div>
          <div><label className="block text-[10px] text-slate-500">Warranty End</label><input type="date" value={warrantyEnd} onChange={(e) => setWarrantyEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" /></div>
          <div><label className="block text-[10px] text-slate-500">Condition</label><select value={condition} onChange={(e) => setCondition(e.target.value as HrmsAssetCondition)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs"><option>New</option><option>Good</option><option>Fair</option><option>Damaged</option></select></div>
          <div className="md:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 rounded-lg text-xs border border-slate-300">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Save Asset</button>
          </div>
        </form>
      )}

      {assets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <Laptop className="h-6 w-6 text-slate-400" />
          No assets registered yet.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <th className="p-3">Asset</th><th className="p-3">Serial #</th><th className="p-3">Condition</th><th className="p-3">Status</th><th className="p-3">Assigned To</th><th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="p-3"><div className="font-medium">{a.assetCode} — {a.assetType}</div><div className="text-[11px] text-slate-400">{a.brandModel}{a.warrantyEndDate ? ` • Warranty: ${formatDateIndia(a.warrantyEndDate)}` : ''}</div></td>
                  <td className="p-3 font-mono text-[11px]">{a.serialNumber}</td>
                  <td className="p-3">{a.condition}</td>
                  <td className="p-3 capitalize">{a.status.replace('_', ' ')}</td>
                  <td className="p-3">
                    {a.assignedEmployeeName ? (
                      <div>
                        <div>{a.assignedEmployeeName}</div>
                        <div className="text-[11px] text-slate-400">{a.acknowledgedAt ? `Acknowledged ${formatDateIndia(a.acknowledgedAt)}` : 'Pending acknowledgement'}</div>
                      </div>
                    ) : '—'}
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button type="button" onClick={() => setHistoryAsset(a)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300"><History className="h-3 w-3" /> History</button>
                      {a.assignedEmployeeUid === currentUser.uid && !a.acknowledgedAt && !readOnly && (
                        <button type="button" onClick={() => handleAcknowledge(a)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white"><CheckCircle2 className="h-3 w-3" /> Acknowledge</button>
                      )}
                      {isMgr && a.status === 'available' && !readOnly && (
                        <>
                          <select value={issueMap[a.id] || ''} onChange={(e) => setIssueMap((p) => ({ ...p, [a.id]: e.target.value }))} className="rounded border border-slate-300 bg-transparent px-1.5 py-1 text-[11px]">
                            <option value="">Employee...</option>
                            {employees.filter((e) => e.status !== 'Exited').map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
                          </select>
                          <button type="button" onClick={() => handleIssue(a)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F294A] text-white"><UserPlus className="h-3 w-3" /> Issue</button>
                        </>
                      )}
                      {isMgr && a.status === 'assigned' && !readOnly && (
                        <button type="button" onClick={() => handleReturn(a)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600 text-white"><RotateCcw className="h-3 w-3" /> Return</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {historyAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold">{historyAsset.assetCode} Assignment History</h3>
              <button type="button" onClick={() => setHistoryAsset(null)} className="text-xs text-slate-500">Close</button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {historyAsset.history.map((ev) => (
                <div key={ev.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5">
                  <div className="flex justify-between font-medium capitalize"><span>{ev.action}</span><span className="text-slate-400">{formatDateIndia(ev.at)}</span></div>
                  <div className="text-slate-500">{ev.employeeName ? `Employee: ${ev.employeeName} • ` : ''}By {ev.actorName}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

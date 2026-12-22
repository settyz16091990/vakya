import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  Receipt,
  ShieldAlert,
  Upload,
  Wallet,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import { db, storage } from '../../lib/firebase';
import {
  calculateExpenseAmount,
  canTransitionExpenseClaim,
  evaluateExpensePolicy,
  HRMS_EXPENSE_CATEGORIES,
} from '../../lib/hrmsPhase3cEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsExpenseAdvanceRecord,
  type HrmsExpenseCategory,
  type HrmsExpenseClaimRecord,
  type HrmsExpensePolicyRecord,
  type HrmsExpenseStatus,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsExpensesViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  policies: HrmsExpensePolicyRecord[];
  expenseClaims: HrmsExpenseClaimRecord[];
  advances: HrmsExpenseAdvanceRecord[];
}

type ExpSubTab = 'claims' | 'approvals' | 'advances' | 'policies';

const uidGen = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsExpensesView: React.FC<HrmsExpensesViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  policies,
  expenseClaims,
  advances,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isFinance = isAdmin || hasPermission(claims, 'hrms.expenses.approve_finance');
  const isMgrPerm = isAdmin || hasPermission(claims, 'hrms.expenses.approve_manager');
  const canExport = isAdmin || hasPermission(claims, 'hrms.export');

  const myEmp = useMemo(() => employees.find((e) => e.linkedUid === currentUser.uid) || null, [employees, currentUser.uid]);

  const [subTab, setSubTab] = useState<ExpSubTab>('claims');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showClaimForm, setShowClaimForm] = useState(false);

  // Claim form fields
  const [category, setCategory] = useState<HrmsExpenseCategory>('Travel');
  const [claimMode, setClaimMode] = useState<'standard' | 'per_diem' | 'mileage'>('standard');
  const [rawAmount, setRawAmount] = useState('');
  const [daysCount, setDaysCount] = useState('1');
  const [distanceKm, setDistanceKm] = useState('10');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Advance form
  const [advAmount, setAdvAmount] = useState('');
  const [advPurpose, setAdvPurpose] = useState('');

  // Payout reference map
  const [payoutRefMap, setPayoutRefMap] = useState<Record<string, string>>({});

  // Policy edit state
  const [polCat, setPolCat] = useState<HrmsExpenseCategory>('Travel');
  const [polDesig, setPolDesig] = useState('*');
  const [polMax, setPolMax] = useState('10000');
  const [polFinThreshold, setPolFinThreshold] = useState('3000');
  const [polReceiptAbove, setPolReceiptAbove] = useState('500');

  const flash = (msg: string, isErr = false) => {
    if (isErr) {
      setError(msg);
      setNotice('');
    } else {
      setNotice(msg);
      setError('');
    }
    setTimeout(() => {
      setNotice('');
      setError('');
    }, 4500);
  };

  const matchedRatePolicy = useMemo(
    () => policies.find((p) => p.isActive && p.category === (claimMode === 'per_diem' ? 'Per Diem' : claimMode === 'mileage' ? 'Mileage' : category)),
    [policies, category, claimMode]
  );

  const computedAmount = useMemo(
    () =>
      calculateExpenseAmount({
        claimMode,
        rawAmountInr: Number(rawAmount) || 0,
        daysCount: Number(daysCount) || 0,
        perDiemRateInr: matchedRatePolicy?.perDiemRateInr ?? 1200,
        distanceKm: Number(distanceKm) || 0,
        mileageRatePerKmInr: matchedRatePolicy?.mileageRatePerKmInr ?? 12,
      }),
    [claimMode, rawAmount, daysCount, distanceKm, matchedRatePolicy]
  );

  const policyCheck = useMemo(
    () =>
      evaluateExpensePolicy({
        category,
        designationName: myEmp?.designationName,
        amountInr: computedAmount,
        hasReceipt: Boolean(receiptFile),
        policies,
      }),
    [category, myEmp?.designationName, computedAmount, receiptFile, policies]
  );

  const handleSubmitClaim = async (asDraft: boolean) => {
    if (readOnly || computedAmount <= 0 || !merchant.trim()) {
      flash('Enter a valid amount and merchant name.', true);
      return;
    }
    if (!asDraft && policyCheck.receiptMissing) {
      flash('A receipt upload is required above the policy threshold.', true);
      return;
    }
    if (receiptFile && receiptFile.size > 5 * 1024 * 1024) {
      flash('Receipt must be 5 MB or smaller.', true);
      return;
    }
    setSubmitting(true);
    try {
      const id = uidGen('exp');
      const now = new Date().toISOString();
      let receiptStoragePath: string | undefined;
      let receiptFileName: string | undefined;

      if (receiptFile) {
        const safeName = receiptFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        receiptStoragePath = paths.storageExpenseReceipt(id, safeName);
        receiptFileName = receiptFile.name;
        await uploadBytes(ref(storage, receiptStoragePath), receiptFile, {
          contentType: receiptFile.type || 'application/octet-stream',
          customMetadata: {
            ownerId: currentUser.uid,
            reportingManagerUid: myEmp?.reportingManagerUid || '',
          },
        });
      }

      const claim: HrmsExpenseClaimRecord = {
        id,
        companyId,
        claimNumber: `EXP-${String(expenseClaims.length + 1).padStart(4, '0')}`,
        employeeId: myEmp?.id || currentUser.uid,
        employeeCode: myEmp?.employeeCode || 'EMP',
        employeeName: myEmp?.fullName || currentUser.name,
        departmentId: myEmp?.departmentId || 'general',
        departmentName: myEmp?.departmentName || 'General',
        designationName: myEmp?.designationName,
        requesterUid: currentUser.uid,
        reportingManagerUid: myEmp?.reportingManagerUid,
        ownerId: currentUser.uid,
        category,
        claimMode,
        amountInr: computedAmount,
        distanceKm: claimMode === 'mileage' ? Number(distanceKm) : undefined,
        daysCount: claimMode === 'per_diem' ? Number(daysCount) : undefined,
        expenseDate,
        merchant: merchant.trim(),
        notes: notes.trim() || undefined,
        policyLimitInr: policyCheck.policyLimitInr,
        overPolicyLimit: policyCheck.overPolicyLimit,
        requiresFinanceApproval: policyCheck.requiresFinanceApproval,
        receiptFileName,
        receiptStoragePath,
        status: asDraft ? 'draft' : 'pending_manager',
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, paths.expenseClaimDoc(id)), claim);

      if (!asDraft) {
        await setDoc(doc(db, `companies/${companyId}/approvals`, `apr_${id}`), {
          companyId,
          requestType: 'expense',
          title: `Expense Claim ${claim.claimNumber} (${formatINR(claim.amountInr)})`,
          details: `${claim.category} at ${claim.merchant} by ${claim.employeeName}`,
          requesterUid: currentUser.uid,
          requesterName: claim.employeeName,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        });
      }

      setShowClaimForm(false);
      setRawAmount('');
      setMerchant('');
      setNotes('');
      setReceiptFile(null);
      flash(asDraft ? 'Draft saved.' : 'Expense claim submitted for manager approval.');
    } catch {
      flash('Could not submit expense claim. Check your file and permissions.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (claim: HrmsExpenseClaimRecord, nextStatus: HrmsExpenseStatus, comment?: string) => {
    if (readOnly) return;
    const check = canTransitionExpenseClaim({
      claim,
      nextStatus,
      actorUid: currentUser.uid,
      isAdmin,
      isFinanceApprover: isFinance,
      isManagerApprover: isMgrPerm,
    });
    if (!check.allowed) {
      flash(check.reason || 'Action not allowed.', true);
      return;
    }
    const payoutRef = (payoutRefMap[claim.id] || '').trim();
    if (nextStatus === 'paid' && !payoutRef) {
      flash('Enter a payout reference number (e.g., UTR / NEFT ref) before marking as paid.', true);
      return;
    }
    const now = new Date().toISOString();
    const patch: Partial<HrmsExpenseClaimRecord> = { status: nextStatus, updatedAt: now };
    if (claim.status === 'pending_manager' && nextStatus !== 'cancelled') {
      patch.managerUid = currentUser.uid;
      patch.managerComment = comment;
      patch.managerDecidedAt = now;
    }
    if (claim.status === 'pending_finance') {
      patch.financeUid = currentUser.uid;
      patch.financeComment = comment;
      patch.financeDecidedAt = now;
    }
    if (nextStatus === 'paid') {
      patch.payoutReference = payoutRef;
      patch.paidAt = now;
    }
    try {
      await updateDoc(doc(db, paths.expenseClaimDoc(claim.id)), patch);
      if (nextStatus === 'approved' || nextStatus === 'rejected') {
        await updateDoc(doc(db, `companies/${companyId}/approvals`, `apr_${claim.id}`), {
          status: nextStatus,
          approverUid: currentUser.uid,
          decisionNote: comment || '',
          updatedAt: now,
        }).catch(() => {});
      }
      flash(`Claim ${claim.claimNumber} updated to ${nextStatus.replace('_', ' ')}.`);
    } catch {
      flash('Transition rejected by security rules.', true);
    }
  };

  const handleDownloadReceipt = async (path: string) => {
    try {
      const url = await getDownloadURL(ref(storage, path));
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      flash('You do not have permission to open this receipt.', true);
    }
  };

  const handleRequestAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || Number(advAmount) <= 0 || !advPurpose.trim()) return;
    const id = uidGen('adv');
    const now = new Date().toISOString();
    try {
      await setDoc(doc(db, paths.expenseAdvanceDoc(id)), {
        id,
        companyId,
        employeeId: myEmp?.id || currentUser.uid,
        employeeName: myEmp?.fullName || currentUser.name,
        departmentId: myEmp?.departmentId || 'general',
        requesterUid: currentUser.uid,
        reportingManagerUid: myEmp?.reportingManagerUid,
        ownerId: currentUser.uid,
        amountInr: Number(advAmount),
        purpose: advPurpose.trim(),
        status: 'pending_manager',
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsExpenseAdvanceRecord);
      setAdvAmount('');
      setAdvPurpose('');
      flash('Advance request submitted.');
    } catch {
      flash('Could not submit advance request.', true);
    }
  };

  const handleAdvanceStep = async (adv: HrmsExpenseAdvanceRecord, status: HrmsExpenseAdvanceRecord['status']) => {
    if (readOnly || adv.requesterUid === currentUser.uid) {
      flash('Self-approval is not allowed.', true);
      return;
    }
    try {
      await updateDoc(doc(db, paths.expenseAdvanceDoc(adv.id)), { status, updatedAt: new Date().toISOString() });
      flash(`Advance updated to ${status.replace('_', ' ')}.`);
    } catch {
      flash('Action rejected by security rules.', true);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFinance || readOnly) return;
    const id = `ep_${polCat.toLowerCase().replace(/\s+/g, '_')}_${polDesig === '*' ? 'all' : polDesig.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const now = new Date().toISOString();
    try {
      await setDoc(
        doc(db, paths.expensePolicyDoc(id)),
        {
          id,
          companyId,
          category: polCat,
          designationName: polDesig.trim() || '*',
          maxAmountInr: Number(polMax) || 5000,
          financeApprovalThresholdInr: Number(polFinThreshold) || 2500,
          receiptRequiredAboveInr: Number(polReceiptAbove) || 500,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        } satisfies HrmsExpensePolicyRecord,
        { merge: true }
      );
      flash('Expense policy saved.');
    } catch {
      flash('Could not save policy.', true);
    }
  };

  const handleExport = async () => {
    if (!canExport) return;
    downloadExcelWorkbook(
      `Vakya_HRMS_Expenses_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Expense Claims',
      ['Claim #', 'Date', 'Employee', 'Department', 'Category', 'Merchant', 'Amount (INR)', 'Status', 'Payout Ref'],
      expenseClaims.map((c) => [c.claimNumber, c.expenseDate, c.employeeName, c.departmentName || '', c.category, c.merchant, c.amountInr, c.status, c.payoutReference || ''])
    );
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.expenses.exported',
      resourceType: 'expense_claims',
      resourceId: companyId,
      summary: `Exported ${expenseClaims.length} expense claims to Excel.`,
    });
    flash('Expenses exported to Excel.');
  };

  const pendingApprovals = expenseClaims.filter((c) => ['pending_manager', 'pending_finance', 'approved'].includes(c.status));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Expenses &amp; Reimbursements</h2>
          <p className="text-xs text-slate-500">Multi-level approval (Manager → Finance), per diem, mileage, untouched receipts, and payout tracking.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'claims', label: 'Claims', icon: Receipt },
            { id: 'approvals', label: `Approvals (${pendingApprovals.length})`, icon: CheckCircle2 },
            { id: 'advances', label: 'Advances', icon: Wallet },
            { id: 'policies', label: 'Policies', icon: ShieldAlert },
          ] as const).map((st) => {
            const Icon = st.icon;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSubTab(st.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                  subTab === st.id ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      {/* CLAIMS */}
      {subTab === 'claims' && (
        <div className="space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-xs text-slate-500">{expenseClaims.length} claim{expenseClaims.length === 1 ? '' : 's'}</span>
            <div className="flex gap-2">
              {canExport && expenseClaims.length > 0 && (
                <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-slate-300 hover:bg-slate-50">
                  <Download className="h-3.5 w-3.5" /> Export Excel
                </button>
              )}
              {!readOnly && (
                <button type="button" onClick={() => setShowClaimForm((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">
                  <Plus className="h-3.5 w-3.5" /> New Expense Claim
                </button>
              )}
            </div>
          </div>

          {showClaimForm && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as HrmsExpenseCategory)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                    {HRMS_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Calculation Mode</label>
                  <select value={claimMode} onChange={(e) => setClaimMode(e.target.value as 'standard' | 'per_diem' | 'mileage')} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                    <option value="standard">Standard Receipt</option>
                    <option value="per_diem">Per Diem (Days × Rate)</option>
                    <option value="mileage">Mileage (km × Rate)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Expense Date</label>
                  <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                </div>
                {claimMode === 'standard' && (
                  <input type="number" step="0.01" value={rawAmount} onChange={(e) => setRawAmount(e.target.value)} placeholder="Amount in INR" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                )}
                {claimMode === 'per_diem' && (
                  <input type="number" value={daysCount} onChange={(e) => setDaysCount(e.target.value)} placeholder="Days" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                )}
                {claimMode === 'mileage' && (
                  <input type="number" value={distanceKm} onChange={(e) => setDistanceKm(e.target.value)} placeholder="Distance (km)" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                )}
                <input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Merchant / Vendor / Route" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs md:col-span-2" />
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes / business purpose" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs md:col-span-2" />
                <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5 text-slate-500" />
                  <span className="truncate">{receiptFile ? receiptFile.name : 'Upload receipt (≤5 MB)'}</span>
                  <input type="file" className="hidden" onChange={(e) => setReceiptFile(e.target.files?.[0] || null)} />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="space-y-0.5">
                  <div>Calculated total: <strong>{formatINR(computedAmount, true)}</strong> <span className="text-slate-400">(Limit: {formatINR(policyCheck.policyLimitInr)})</span></div>
                  {policyCheck.overPolicyLimit && <div className="text-amber-600 inline-flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Exceeds policy limit — Finance approval required</div>}
                  {policyCheck.requiresFinanceApproval && !policyCheck.overPolicyLimit && <div className="text-slate-500">Requires Manager → Finance two-step approval</div>}
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={submitting} onClick={() => handleSubmitClaim(true)} className="px-3 py-1.5 rounded-lg border border-slate-300">Save Draft</button>
                  <button type="button" disabled={submitting} onClick={() => handleSubmitClaim(false)} className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white">Submit Claim</button>
                </div>
              </div>
            </div>
          )}

          {expenseClaims.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">No expense claims submitted yet.</div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                    <th className="p-3">Claim</th>
                    <th className="p-3">Employee</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Receipt</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {expenseClaims.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="p-3"><div className="font-medium">{c.claimNumber}</div><div className="text-[11px] text-slate-400">{formatDateIndia(c.expenseDate)} • {c.merchant}</div></td>
                      <td className="p-3">{c.employeeName}</td>
                      <td className="p-3">{c.category}</td>
                      <td className="p-3 font-semibold">{formatINR(c.amountInr, true)}</td>
                      <td className="p-3 capitalize">{c.status.replace('_', ' ')}{c.payoutReference ? <div className="text-[11px] text-emerald-600">Ref: {c.payoutReference}</div> : null}</td>
                      <td className="p-3">
                        {c.receiptStoragePath ? (
                          <button type="button" onClick={() => handleDownloadReceipt(c.receiptStoragePath!)} className="inline-flex items-center gap-1 text-[#0F294A] dark:text-sky-400 hover:underline">
                            <ExternalLink className="h-3 w-3" /> Open
                          </button>
                        ) : '—'}
                      </td>
                      <td className="p-3 text-right space-x-2">
                        {c.requesterUid === currentUser.uid && c.status === 'draft' && (
                          <button type="button" onClick={() => handleTransition(c, 'pending_manager')} className="text-[#0F294A] font-medium hover:underline">Submit</button>
                        )}
                        {c.requesterUid === currentUser.uid && ['draft', 'pending_manager'].includes(c.status) && (
                          <button type="button" onClick={() => handleTransition(c, 'cancelled')} className="text-rose-600 hover:underline">Cancel</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* APPROVAL QUEUE */}
      {subTab === 'approvals' && (
        <div className="space-y-2.5">
          {pendingApprovals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">All expense claims are cleared.</div>
          ) : pendingApprovals.map((c) => {
            const isSelf = c.requesterUid === currentUser.uid;
            return (
              <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold">{c.claimNumber} — {c.employeeName} ({formatINR(c.amountInr, true)})</div>
                  <div className="text-slate-500">{c.category} • {c.merchant} • Step: <strong className="capitalize">{c.status.replace('_', ' ')}</strong></div>
                  {isSelf && <div className="text-[11px] text-amber-600 mt-0.5">Self-approval is strictly disabled (even for Admin).</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.status === 'pending_manager' && !isSelf && (
                    <>
                      {c.requiresFinanceApproval ? (
                        <button type="button" onClick={() => handleTransition(c, 'pending_finance', 'Manager approved')} className="px-2.5 py-1.5 rounded-lg bg-[#0F294A] text-white">Approve → Finance</button>
                      ) : (
                        <button type="button" onClick={() => handleTransition(c, 'approved', 'Manager approved')} className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white">Approve</button>
                      )}
                      <button type="button" onClick={() => handleTransition(c, 'rejected', 'Rejected by manager')} className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white">Reject</button>
                    </>
                  )}
                  {c.status === 'pending_finance' && !isSelf && isFinance && (
                    <>
                      <button type="button" onClick={() => handleTransition(c, 'approved', 'Finance approved')} className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white">Finance Approve</button>
                      <button type="button" onClick={() => handleTransition(c, 'rejected', 'Rejected by finance')} className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white">Reject</button>
                    </>
                  )}
                  {c.status === 'approved' && !isSelf && isFinance && (
                    <>
                      <input value={payoutRefMap[c.id] || ''} onChange={(e) => setPayoutRefMap((p) => ({ ...p, [c.id]: e.target.value }))} placeholder="UTR / Ref #" className="rounded border border-slate-300 bg-transparent px-2 py-1 text-xs w-32" />
                      <button type="button" onClick={() => handleTransition(c, 'paid')} className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white">Mark Paid</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADVANCES */}
      {subTab === 'advances' && (
        <div className="space-y-3">
          {!readOnly && (
            <form onSubmit={handleRequestAdvance} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-2">
              <input type="number" required value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} placeholder="Advance amount (INR)" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs w-44" />
              <input required value={advPurpose} onChange={(e) => setAdvPurpose(e.target.value)} placeholder="Travel / project purpose" className="flex-1 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Request Advance</button>
            </form>
          )}
          <div className="space-y-2">
            {advances.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">No expense advances requested.</div>
            ) : advances.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div><strong>{a.employeeName}</strong> — {formatINR(a.amountInr)} • {a.purpose} <span className="text-slate-400">({a.status.replace('_', ' ')})</span></div>
                {a.requesterUid !== currentUser.uid && !readOnly && (
                  <div className="flex gap-1.5">
                    {a.status === 'pending_manager' && <button type="button" onClick={() => handleAdvanceStep(a, 'pending_finance')} className="px-2 py-1 rounded bg-[#0F294A] text-white">Approve → Finance</button>}
                    {a.status === 'pending_finance' && isFinance && <button type="button" onClick={() => handleAdvanceStep(a, 'disbursed')} className="px-2 py-1 rounded bg-emerald-600 text-white">Disburse</button>}
                    {a.status === 'disbursed' && isFinance && <button type="button" onClick={() => handleAdvanceStep(a, 'settled')} className="px-2 py-1 rounded bg-slate-700 text-white">Mark Settled</button>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* POLICIES */}
      {subTab === 'policies' && (
        <div className="space-y-3">
          {isFinance && !readOnly && (
            <form onSubmit={handleSavePolicy} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
              <div><label className="block text-[10px] text-slate-500">Category</label><select value={polCat} onChange={(e) => setPolCat(e.target.value as HrmsExpenseCategory)} className="w-full rounded border border-slate-300 bg-transparent px-2 py-1 text-xs">{HRMS_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="block text-[10px] text-slate-500">Designation (* = All)</label><input value={polDesig} onChange={(e) => setPolDesig(e.target.value)} className="w-full rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" /></div>
              <div><label className="block text-[10px] text-slate-500">Limit (INR)</label><input type="number" value={polMax} onChange={(e) => setPolMax(e.target.value)} className="w-full rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" /></div>
              <div><label className="block text-[10px] text-slate-500">Finance Above</label><input type="number" value={polFinThreshold} onChange={(e) => setPolFinThreshold(e.target.value)} className="w-full rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" /></div>
              <div><label className="block text-[10px] text-slate-500">Receipt Above</label><input type="number" value={polReceiptAbove} onChange={(e) => setPolReceiptAbove(e.target.value)} className="w-full rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" /></div>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Save Policy</button>
            </form>
          )}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  <th className="p-3">Category</th><th className="p-3">Designation</th><th className="p-3">Max Limit</th><th className="p-3">Finance Step Above</th><th className="p-3">Receipt Required Above</th>
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="p-3 font-medium">{p.category}</td>
                    <td className="p-3">{p.designationName === '*' ? 'All Designations' : p.designationName}</td>
                    <td className="p-3">{formatINR(p.maxAmountInr)}</td>
                    <td className="p-3">{formatINR(p.financeApprovalThresholdInr)}</td>
                    <td className="p-3">{formatINR(p.receiptRequiredAboveInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

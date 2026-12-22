import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { Lock, Paperclip, Plus, Trash2 } from 'lucide-react';
import { PLATFORM_MODULES, type PlatformModuleKey } from '../../config/brand';
import {
  DEFAULT_HELP_ARTICLES,
  DEFAULT_SUBSCRIPTION_PLANS,
  DEFAULT_SUPPLIER_SETTINGS,
  computePlatformRevenueMetrics,
} from '../../lib/billingEngine';
import { db, functions, storage } from '../../lib/firebase';
import { formatDateIndia, formatINR, formatIndianNumber } from '../../lib/indiaFormat';
import {
  BILLING_PATHS,
  type BillingSupplierSettings,
  type CouponCodeRecord,
  type HelpArticleRecord,
  type PaymentRecord,
  type PlanAddOnRecord,
  type SubscriptionPlanRecord,
  type SubscriptionRecord,
  type SupportTicketRecord,
  type SupportTicketReplyRecord,
  type SupportTicketStatus,
} from '../../types/billing';
import type { CompanyRecord } from '../../types/vakya';

interface SuperAdminBillingProps {
  companies: CompanyRecord[];
  view: 'revenue' | 'plans' | 'support' | 'help';
}

export const SuperAdminBillingAndSupport: React.FC<SuperAdminBillingProps> = ({ companies, view }) => {
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [addOns, setAddOns] = useState<PlanAddOnRecord[]>([]);
  const [coupons, setCoupons] = useState<CouponCodeRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [replies, setReplies] = useState<SupportTicketReplyRecord[]>([]);
  const [articles, setArticles] = useState<HelpArticleRecord[]>([]);
  const [supplier, setSupplier] = useState<BillingSupplierSettings>(DEFAULT_SUPPLIER_SETTINGS);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Plan form
  const [pName, setPName] = useState('');
  const [pMonthly, setPMonthly] = useState(4999);
  const [pYearly, setPYearly] = useState(49990);
  const [pTrial, setPTrial] = useState(14);
  const [pUsers, setPUsers] = useState(25);
  const [pVendors, setPVendors] = useState(10);
  const [pStorageMb, setPStorageMb] = useState(5120);
  const [pRecords, setPRecords] = useState(50000);
  const [pAi, setPAi] = useState(300);
  const [pEmails, setPEmails] = useState(10000);
  const [pModules, setPModules] = useState<PlatformModuleKey[]>(['ats']);

  // Coupon form
  const [cCode, setCCode] = useState('');
  const [cType, setCType] = useState<'percent' | 'flat_inr'>('percent');
  const [cValue, setCValue] = useState(10);
  const [cMaxUses, setCMaxUses] = useState(100);
  const [cValidUntil, setCValidUntil] = useState('2027-03-31');

  // Ticket inbox
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  // Help article form
  const [hTitle, setHTitle] = useState('');
  const [hCategory, setHCategory] = useState('Getting Started');
  const [hSummary, setHSummary] = useState('');
  const [hBody, setHBody] = useState('');
  const [hVideoUrl, setHVideoUrl] = useState('');

  useEffect(() => {
    const subs = [
      onSnapshot(collection(db, BILLING_PATHS.plansCol), (s) => setPlans(s.docs.map((d) => ({ ...(d.data() as SubscriptionPlanRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.addOnsCol), (s) => setAddOns(s.docs.map((d) => ({ ...(d.data() as PlanAddOnRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.couponsCol), (s) => setCoupons(s.docs.map((d) => ({ ...(d.data() as CouponCodeRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.subscriptionsCol), (s) => setSubscriptions(s.docs.map((d) => ({ ...(d.data() as SubscriptionRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.paymentsCol), (s) => setPayments(s.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.ticketsCol), (s) => {
        const list = s.docs.map((d) => ({ ...(d.data() as SupportTicketRecord), id: d.id }));
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        setTickets(list);
      }, () => {}),
      onSnapshot(collection(db, BILLING_PATHS.ticketRepliesCol), (s) => setReplies(s.docs.map((d) => ({ ...(d.data() as SupportTicketReplyRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, BILLING_PATHS.helpArticlesCol), (s) => setArticles(s.docs.map((d) => ({ ...(d.data() as HelpArticleRecord), id: d.id }))), () => {}),
      onSnapshot(doc(db, BILLING_PATHS.settingsDoc), (s) => {
        if (s.exists()) setSupplier({ ...DEFAULT_SUPPLIER_SETTINGS, ...(s.data() as Partial<BillingSupplierSettings>) });
      }, () => {}),
    ];
    return () => subs.forEach((u) => u());
  }, []);

  const metrics = useMemo(
    () =>
      computePlatformRevenueMetrics({
        companies,
        subscriptions,
        payments,
        nowIso: new Date().toISOString(),
      }),
    [companies, subscriptions, payments]
  );

  const activeTicket = tickets.find((t) => t.id === activeTicketId) || null;
  const ticketReplies = replies
    .filter((r) => r.ticketId === activeTicketId)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  const seedDefaultPlans = async () => {
    for (const p of DEFAULT_SUBSCRIPTION_PLANS) {
      await setDoc(doc(db, BILLING_PATHS.planDoc(p.id)), p);
    }
    setFeedback('Default Starter, Growth, and Enterprise Suite plans synced.');
  };

  const seedDefaultArticles = async () => {
    for (const a of DEFAULT_HELP_ARTICLES) {
      await setDoc(doc(db, BILLING_PATHS.helpArticleDoc(a.id)), a);
    }
    setFeedback('Default Help Centre articles synced.');
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, BILLING_PATHS.plansCol), {
      name: pName.trim(),
      description: `${pModules.map((m) => m.toUpperCase()).join(', ')} workspace plan`,
      monthlyPriceInr: Number(pMonthly),
      yearlyPriceInr: Number(pYearly),
      includedModules: pModules,
      limits: {
        users: Number(pUsers),
        vendors: Number(pVendors),
        storageMb: Number(pStorageMb),
        records: Number(pRecords),
        monthlyAiScreenings: Number(pAi),
        emailSends: Number(pEmails),
      },
      freeTrialDays: Number(pTrial),
      isActive: true,
      sortOrder: plans.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setPName('');
    setFeedback('Subscription plan created.');
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cCode.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, BILLING_PATHS.couponsCol), {
      code: cCode.trim().toUpperCase(),
      description: `${cType === 'percent' ? `${cValue}% off` : `INR ${cValue} off`}`,
      discountType: cType,
      discountValue: Number(cValue),
      minAmountInr: 0,
      maxUses: Number(cMaxUses),
      usedCount: 0,
      validFrom: nowIso.slice(0, 10),
      validUntil: cValidUntil,
      applicableCycles: ['monthly', 'yearly'],
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setCCode('');
    setFeedback('Coupon code created.');
  };

  const saveSupplierSettings = async () => {
    await setDoc(doc(db, BILLING_PATHS.settingsDoc), { ...supplier, updatedAt: new Date().toISOString() }, { merge: true });
    setFeedback('Supplier GST & invoice settings saved.');
  };

  const handleTicketStatus = async (ticketId: string, status: SupportTicketStatus) => {
    try {
      const fn = httpsCallable(functions, 'updateSupportTicketStatus');
      await fn({ ticketId, status });
    } catch {
      await updateDoc(doc(db, BILLING_PATHS.ticketDoc(ticketId)), { status, updatedAt: new Date().toISOString() });
    }
    setFeedback(`Ticket status updated to ${status.replace('_', ' ')}.`);
  };

  const handleReplyTicket = async () => {
    if (!activeTicket || !replyText.trim()) return;
    try {
      const fn = httpsCallable(functions, 'replySupportTicket');
      await fn({ ticketId: activeTicket.id, message: replyText.trim(), nextStatus: 'waiting_customer' });
    } catch {
      await addDoc(collection(db, BILLING_PATHS.ticketRepliesCol), {
        ticketId: activeTicket.id,
        companyId: activeTicket.companyId,
        authorUid: 'super_admin',
        authorName: 'Vakya Support',
        authorRole: 'super_admin',
        message: replyText.trim(),
        attachments: [],
        createdAt: new Date().toISOString(),
      });
    }
    setReplyText('');
    setFeedback('Reply sent to company admin.');
  };

  const handleAddHelpArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hTitle.trim() || !hBody.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, BILLING_PATHS.helpArticlesCol), {
      title: hTitle.trim(),
      category: hCategory.trim() || 'General',
      summary: hSummary.trim() || hBody.trim().slice(0, 120),
      body: hBody.trim(),
      videoUrl: hVideoUrl.trim() || undefined,
      isPublished: true,
      sortOrder: articles.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setHTitle('');
    setHSummary('');
    setHBody('');
    setHVideoUrl('');
    setFeedback('Help article published.');
  };

  if (view === 'revenue') {
    return (
      <section className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-display font-semibold">Revenue &amp; Subscription Metrics</h1>
            <p className="text-xs text-slate-500">Aggregate subscription metrics only — zero access to any company&apos;s business data.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
            <Lock className="h-3.5 w-3.5" /> Zero tenant data
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">MRR</p>
            <p className="mt-1 text-xl font-display font-bold tabular-nums">{formatINR(metrics.mrrInr)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">ARR</p>
            <p className="mt-1 text-xl font-display font-bold tabular-nums">{formatINR(metrics.arrInr)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">New / Churn (30d)</p>
            <p className="mt-1 text-xl font-display font-bold tabular-nums">{metrics.newSubscriptions30d} / {metrics.churned30d}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Trials Ending (7d)</p>
            <p className="mt-1 text-xl font-display font-bold tabular-nums">{metrics.trialsEndingSoonCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Captured Revenue</p>
            <p className="mt-1 text-lg font-display font-bold tabular-nums">{formatINR(metrics.totalRevenueCapturedInr)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Refunds Issued</p>
            <p className="mt-1 text-lg font-display font-bold tabular-nums">{formatINR(metrics.totalRefundedInr)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Failed Payments</p>
            <p className="mt-1 text-lg font-display font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {metrics.failedPaymentsCount} ({formatINR(metrics.failedPaymentsAmountInr)})
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">In 7-Day Grace Period</p>
            <p className="mt-1 text-lg font-display font-bold tabular-nums">{metrics.gracePeriodCount}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h2 className="font-display font-semibold text-sm">Companies by Plan</h2>
            {Object.entries(metrics.companiesByPlan).map(([plan, cnt]) => (
              <div key={plan} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>{plan}</span>
                <span className="font-semibold tabular-nums">{cnt}</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h2 className="font-display font-semibold text-sm">Companies by Status</h2>
            {Object.entries(metrics.companiesByStatus).map(([st, cnt]) => (
              <div key={st} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0 capitalize">
                <span>{st.replace('_', ' ')}</span>
                <span className="font-semibold tabular-nums">{cnt}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (view === 'plans') {
    return (
      <section className="space-y-6 text-xs">
        {feedback && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-emerald-800">{feedback}</p>}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-display font-semibold">Plans, Add-ons, Coupons &amp; GST Settings</h1>
            <p className="text-slate-500">Define pricing in INR, included modules, resource limits, and invoice tax details.</p>
          </div>
          <button
            type="button"
            onClick={() => void seedDefaultPlans()}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Sync Starter/Growth/Enterprise Defaults
          </button>
        </div>

        {/* Existing Plans */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5">Monthly / Yearly</th>
                <th className="px-4 py-2.5">Modules</th>
                <th className="px-4 py-2.5">Limits</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {plans.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold">{p.name}</td>
                  <td className="px-4 py-3 tabular-nums">{formatINR(p.monthlyPriceInr)} / {formatINR(p.yearlyPriceInr)}</td>
                  <td className="px-4 py-3">{p.includedModules.map((m) => m.toUpperCase()).join(', ')}</td>
                  <td className="px-4 py-3 tabular-nums">{formatIndianNumber(p.limits.users)}u · {formatIndianNumber(p.limits.vendors)}v · {formatIndianNumber(p.limits.monthlyAiScreenings)} AI · {formatIndianNumber(p.limits.emailSends)} email</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => void deleteDoc(doc(db, BILLING_PATHS.planDoc(p.id)))} className="text-red-600 hover:underline inline-flex items-center gap-1">
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
              {plans.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No plans saved yet. Click &quot;Sync Defaults&quot; or create one below.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Create Plan & Coupon Forms */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={(e) => void handleCreatePlan(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-display font-semibold">Add Plan</h2>
            <input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Plan Name" required className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5" />
            <div className="grid grid-cols-3 gap-2">
              <label>Monthly ₹<input type="number" value={pMonthly} onChange={(e) => setPMonthly(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Yearly ₹<input type="number" value={pYearly} onChange={(e) => setPYearly(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Trial Days<input type="number" value={pTrial} onChange={(e) => setPTrial(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Users<input type="number" value={pUsers} onChange={(e) => setPUsers(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Vendors<input type="number" value={pVendors} onChange={(e) => setPVendors(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Storage MB<input type="number" value={pStorageMb} onChange={(e) => setPStorageMb(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Records<input type="number" value={pRecords} onChange={(e) => setPRecords(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>AI/mo<input type="number" value={pAi} onChange={(e) => setPAi(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
              <label>Emails/mo<input type="number" value={pEmails} onChange={(e) => setPEmails(Number(e.target.value))} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 mt-0.5 tabular-nums" /></label>
            </div>
            <div className="flex flex-wrap gap-3">
              {PLATFORM_MODULES.map((m) => (
                <label key={m.key} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={pModules.includes(m.key)} onChange={() => setPModules((prev) => prev.includes(m.key) ? prev.filter((x) => x !== m.key) : [...prev, m.key])} />
                  {m.shortName}
                </label>
              ))}
            </div>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">
              <Plus className="h-3.5 w-3.5" /> Create Plan
            </button>
          </form>

          <div className="space-y-5">
            <form onSubmit={(e) => void handleCreateCoupon(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold">Coupons ({coupons.length})</h2>
              <div className="grid grid-cols-2 gap-2">
                <input value={cCode} onChange={(e) => setCCode(e.target.value.toUpperCase())} placeholder="CODE (e.g. LAUNCH20)" required className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 uppercase" />
                <select value={cType} onChange={(e) => setCType(e.target.value as 'percent' | 'flat_inr')} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5">
                  <option value="percent">Percent (%)</option>
                  <option value="flat_inr">Flat (INR)</option>
                </select>
                <input type="number" value={cValue} onChange={(e) => setCValue(Number(e.target.value))} placeholder="Discount Value" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 tabular-nums" />
                <input type="number" value={cMaxUses} onChange={(e) => setCMaxUses(Number(e.target.value))} placeholder="Max Uses" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 tabular-nums" />
              </div>
              <input type="date" value={cValidUntil} onChange={(e) => setCValidUntil(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">Add Coupon</button>
              {coupons.length > 0 && (
                <div className="pt-2 divide-y divide-slate-100 dark:divide-slate-800">
                  {coupons.map((c) => (
                    <div key={c.id} className="py-1.5 flex justify-between">
                      <span><strong>{c.code}</strong> · {c.description} ({c.usedCount}/{c.maxUses || '∞'})</span>
                      <button type="button" onClick={() => void deleteDoc(doc(db, BILLING_PATHS.couponDoc(c.id)))} className="text-red-600">Remove</button>
                    </div>
                  ))}
                </div>
              )}
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
              <h2 className="text-sm font-display font-semibold">Supplier GST &amp; Invoice Settings ({addOns.length} add-ons)</h2>
              <div className="grid grid-cols-2 gap-2">
                <input value={supplier.legalName} onChange={(e) => setSupplier({ ...supplier, legalName: e.target.value })} placeholder="Legal Name" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
                <input value={supplier.state} onChange={(e) => setSupplier({ ...supplier, state: e.target.value })} placeholder="Supplier State (e.g. Telangana)" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5" />
                <input value={supplier.gstNumber} onChange={(e) => setSupplier({ ...supplier, gstNumber: e.target.value.toUpperCase() })} placeholder="Supplier GSTIN" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 uppercase" />
                <input value={supplier.invoicePrefix} onChange={(e) => setSupplier({ ...supplier, invoicePrefix: e.target.value.toUpperCase() })} placeholder="Invoice Prefix" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 uppercase" />
              </div>
              <button type="button" onClick={() => void saveSupplierSettings()} className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">Save GST Settings</button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (view === 'support') {
    return (
      <section className="space-y-4 text-xs">
        {feedback && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-emerald-800">{feedback}</p>}
        <div>
          <h1 className="text-lg font-display font-semibold">Platform Support Inbox ({tickets.length})</h1>
          <p className="text-slate-500">Shows ONLY what each company explicitly submits in their ticket — never any company business data.</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
            {tickets.length === 0 ? (
              <p className="p-8 text-center text-slate-500">Inbox is empty.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTicketId(t.id)}
                  className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${activeTicketId === t.id ? 'bg-slate-50 dark:bg-slate-800/60' : ''}`}
                >
                  <div className="flex justify-between gap-2 font-semibold">
                    <span>{t.ticketNumber} · {t.companyName}</span>
                    <span className="capitalize font-normal text-slate-500">{t.status.replace('_', ' ')}</span>
                  </div>
                  <p className="mt-0.5 text-slate-700 dark:text-slate-300 truncate">{t.subject}</p>
                </button>
              ))
            )}
          </div>
          <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            {!activeTicket ? (
              <p className="py-10 text-center text-slate-500">Select a ticket to view the submitted message and reply.</p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="text-sm font-display font-bold">{activeTicket.subject}</h2>
                    <p className="text-slate-500">{activeTicket.companyName} ({activeTicket.createdByEmail}) · {formatDateIndia(activeTicket.createdAt)}</p>
                  </div>
                  <select
                    value={activeTicket.status}
                    onChange={(e) => void handleTicketStatus(activeTicket.id, e.target.value as SupportTicketStatus)}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="waiting_customer">Waiting Customer</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <p className="whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  {activeTicket.message}
                </p>
                {activeTicket.attachments?.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeTicket.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => void getDownloadURL(ref(storage, att.storagePath)).then((u) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click(); })}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1"
                      >
                        <Paperclip className="h-3 w-3" /> {att.fileName}
                      </button>
                    ))}
                  </div>
                )}
                {ticketReplies.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <p className="font-semibold text-[11px]">{r.authorRole === 'super_admin' ? 'Vakya Support' : r.authorName} · {formatDateIndia(r.createdAt)}</p>
                    <p className="mt-1 whitespace-pre-wrap">{r.message}</p>
                  </div>
                ))}
                <div className="flex gap-2">
                  <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Type reply to customer..." className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                  <button type="button" onClick={() => void handleReplyTicket()} className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">Send Reply</button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5 text-xs">
      {feedback && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-emerald-800">{feedback}</p>}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-display font-semibold">Help Centre Manager ({articles.length})</h1>
          <p className="text-slate-500">Publish self-serve guides and short onboarding videos.</p>
        </div>
        <button type="button" onClick={() => void seedDefaultArticles()} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium">
          Sync Default Guides
        </button>
      </div>
      <form onSubmit={(e) => void handleAddHelpArticle(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input value={hTitle} onChange={(e) => setHTitle(e.target.value)} placeholder="Article title" required className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          <input value={hCategory} onChange={(e) => setHCategory(e.target.value)} placeholder="Category" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
        </div>
        <input value={hSummary} onChange={(e) => setHSummary(e.target.value)} placeholder="Short summary" className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
        <textarea value={hBody} onChange={(e) => setHBody(e.target.value)} rows={4} placeholder="Full plain-language guide..." required className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent p-3" />
        <input value={hVideoUrl} onChange={(e) => setHVideoUrl(e.target.value)} placeholder="Onboarding video URL (optional)" className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
        <button type="submit" className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">Publish Article</button>
      </form>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
        {articles.map((a) => (
          <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">{a.title}</p>
              <p className="text-slate-500">{a.category}</p>
            </div>
            <button type="button" onClick={() => void deleteDoc(doc(db, BILLING_PATHS.helpArticleDoc(a.id)))} className="text-red-600 hover:underline">Delete</button>
          </div>
        ))}
      </div>
    </section>
  );
};

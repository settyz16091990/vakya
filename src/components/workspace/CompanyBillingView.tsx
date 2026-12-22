import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { AlertTriangle, Check, CreditCard, Download, Receipt, ShieldCheck } from 'lucide-react';
import { BRAND, PLATFORM_MODULES } from '../../config/brand';
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  DEFAULT_SUPPLIER_SETTINGS,
  calculatePlanCheckoutAmount,
  evaluateGracePeriodState,
} from '../../lib/billingEngine';
import { downloadCreditNotePdf, downloadGstInvoicePdf } from '../../lib/billingPdf';
import { db, functions } from '../../lib/firebase';
import { formatDateIndia, formatINR, formatIndianNumber } from '../../lib/indiaFormat';
import {
  BILLING_PATHS,
  type BillingCycle,
  type BillingSupplierSettings,
  type CreditNoteRecord,
  type GstInvoiceRecord,
  type PaymentRecord,
  type PlanAddOnRecord,
  type SubscriptionPlanRecord,
} from '../../types/billing';
import type { CompanyRecord } from '../../types/vakya';

interface CompanyBillingViewProps {
  company: CompanyRecord;
  onOpenSupport: () => void;
}

export const CompanyBillingView: React.FC<CompanyBillingViewProps> = ({ company, onOpenSupport }) => {
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>(DEFAULT_SUBSCRIPTION_PLANS);
  const [addOns, setAddOns] = useState<PlanAddOnRecord[]>([]);
  const [settings, setSettings] = useState<BillingSupplierSettings>(DEFAULT_SUPPLIER_SETTINGS);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<GstInvoiceRecord[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteRecord[]>([]);

  const [cycle, setCycle] = useState<BillingCycle>(company.billingCycle || 'yearly');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(company.planId || DEFAULT_SUBSCRIPTION_PLANS[1].id);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [couponCode, setCouponCode] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const u1 = onSnapshot(
      collection(db, BILLING_PATHS.plansCol),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...(d.data() as SubscriptionPlanRecord), id: d.id }))
          .filter((p) => p.isActive)
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
        if (rows.length > 0) setPlans(rows);
      },
      () => {}
    );
    const u2 = onSnapshot(
      collection(db, BILLING_PATHS.addOnsCol),
      (snap) => {
        setAddOns(
          snap.docs
            .map((d) => ({ ...(d.data() as PlanAddOnRecord), id: d.id }))
            .filter((a) => a.isActive)
        );
      },
      () => {}
    );
    const u3 = onSnapshot(
      doc(db, BILLING_PATHS.settingsDoc),
      (snap) => {
        if (snap.exists()) {
          setSettings({ ...DEFAULT_SUPPLIER_SETTINGS, ...(snap.data() as Partial<BillingSupplierSettings>) });
        }
      },
      () => {}
    );
    const u4 = onSnapshot(
      query(collection(db, BILLING_PATHS.paymentsCol), where('companyId', '==', company.companyId)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setPayments(list);
      },
      () => {}
    );
    const u5 = onSnapshot(
      query(collection(db, BILLING_PATHS.invoicesCol), where('companyId', '==', company.companyId)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as GstInvoiceRecord), id: d.id }));
        list.sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || ''));
        setInvoices(list);
      },
      () => {}
    );
    const u6 = onSnapshot(
      query(collection(db, BILLING_PATHS.creditNotesCol), where('companyId', '==', company.companyId)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as CreditNoteRecord), id: d.id }));
        list.sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || ''));
        setCreditNotes(list);
      },
      () => {}
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, [company.companyId]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[0],
    [plans, selectedPlanId]
  );

  const chosenAddOns = useMemo(
    () => addOns.filter((a) => selectedAddOnIds.includes(a.id)),
    [addOns, selectedAddOnIds]
  );

  const checkoutPreview = useMemo(() => {
    if (!selectedPlan) return null;
    return calculatePlanCheckoutAmount({
      plan: selectedPlan,
      addOns: chosenAddOns,
      cycle,
      coupon: null, // Coupons are validated exclusively server-side for security
      supplierState: settings.state,
      customerState: company.state || '',
      gstRatePct: settings.gstRatePct,
      todayYmd: new Date().toISOString().slice(0, 10),
    });
  }, [selectedPlan, chosenAddOns, cycle, settings.state, settings.gstRatePct, company.state]);

  const graceInfo = useMemo(() => {
    if (!company.gracePeriodStartedAt) return null;
    return evaluateGracePeriodState({
      failedAtIso: company.gracePeriodStartedAt,
      nowIso: new Date().toISOString(),
      alreadySentDays: company.graceRemindersSent || [],
      graceDays: settings.graceDays,
    });
  }, [company.gracePeriodStartedAt, company.graceRemindersSent, settings.graceDays]);

  const toggleAddOn = (id: string) => {
    setSelectedAddOnIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCheckout = async () => {
    if (!selectedPlan) return;
    setCheckoutBusy(true);
    setNotice(null);
    try {
      const fn = httpsCallable<
        { planId: string; billingCycle: BillingCycle; addOnIds: string[]; couponCode: string },
        {
          ok: boolean;
          orderId: string;
          amountPaise: number;
          currency: string;
          keyId: string;
          totalAmountInr: number;
          companyName: string;
          adminEmail: string;
        }
      >(functions, 'createRazorpayOrder');
      const res = await fn({
        planId: selectedPlan.id,
        billingCycle: cycle,
        addOnIds: selectedAddOnIds,
        couponCode: couponCode.trim().toUpperCase(),
      });
      const order = res.data;

      // Dynamically load Razorpay Checkout script if not yet loaded
      const w = window as unknown as {
        Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
      };
      if (!w.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Could not load payment gateway script.'));
          document.body.appendChild(script);
        });
      }
      if (!w.Razorpay) {
        setNotice({ type: 'err', text: 'Payment checkout could not be initialized. Please try again.' });
        return;
      }

      const rzp = new w.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: BRAND.PRODUCT_NAME,
        description: `${selectedPlan.name} Plan (${cycle === 'yearly' ? 'Annual' : 'Monthly'})`,
        order_id: order.orderId,
        prefill: {
          name: company.contactName,
          email: order.adminEmail,
          contact: company.phone || '',
        },
        theme: { color: '#0F294A' },
        handler: () => {
          setNotice({
            type: 'ok',
            text: 'Payment submitted! Your plan, module limits, and GST tax invoice will update automatically once confirmed.',
          });
        },
      });
      rzp.open();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setNotice({
        type: 'info',
        text: msg.includes('RAZORPAY')
          ? msg
          : 'Online Razorpay checkout requires deploying Cloud Functions and setting your Razorpay secrets. You can also contact Support for manual plan updates.',
      });
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">Billing &amp; Subscription</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage your {BRAND.PRODUCT_NAME} plan, add-ons, GST tax invoices, credit notes, and payment history.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSupport}
          className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          Billing Help / Contact Support
        </button>
      </div>

      {/* 7-Day Grace Period Banner */}
      {graceInfo && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-100"
        >
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              {graceInfo.state === 'suspend_now'
                ? 'Payment grace period ended — workspace pending suspension'
                : `Payment Failed — ${graceInfo.daysRemaining} day(s) remaining in your 7-day grace period`}
            </p>
            <p>
              Complete your renewal before <strong>{formatDateIndia(graceInfo.graceEndsAtIso)}</strong> to prevent automatic suspension. Once paid, full access is restored automatically.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
              : notice.type === 'err'
              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200'
              : 'border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Current Subscription Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs text-slate-500">Current Plan</p>
            <h2 className="text-lg font-display font-bold">{company.planName}</h2>
            <p className="text-xs text-slate-500 capitalize mt-0.5">
              Status: <strong>{company.status.replace('_', ' ')}</strong>
              {company.billingCycle ? ` · ${company.billingCycle}` : ''}
              {company.planEndDate ? ` · Valid till ${formatDateIndia(company.planEndDate)}` : ''}
            </p>
          </div>
          <div className="text-xs text-slate-500">
            <p>Billing State: <strong className="text-slate-800 dark:text-slate-200">{company.state || 'Not set (IGST applies)'}</strong></p>
            <p>GSTIN: <strong className="text-slate-800 dark:text-slate-200">{company.gstNumber || 'Not provided'}</strong></p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Users</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.counts?.users || 0)} / {formatIndianNumber(company.limits?.users || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Vendors</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.counts?.vendors || 0)} / {formatIndianNumber(company.limits?.vendors || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Storage (MB)</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.counts?.storageMb || 0)} / {formatIndianNumber(company.limits?.storageMb || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Records</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.counts?.records || 0)} / {formatIndianNumber(company.limits?.records || 0)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">AI Screenings</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.limits?.monthlyAiScreenings || 0)}/mo
            </p>
          </div>
          <div>
            <p className="text-slate-500">Email Sends</p>
            <p className="mt-1 font-display font-bold text-sm tabular-nums">
              {formatIndianNumber(company.limits?.emailSends || 0)}/mo
            </p>
          </div>
        </div>
      </section>

      {/* Plans & Add-ons Checkout */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold">Upgrade, Downgrade or Renew</h2>
            <p className="text-xs text-slate-500">Switch billing cycle, pick add-ons, and pay securely via UPI, cards, or net banking.</p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 text-xs">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`rounded-md px-3 py-1.5 font-medium ${cycle === 'monthly' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setCycle('yearly')}
              className={`rounded-md px-3 py-1.5 font-medium ${cycle === 'yearly' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Yearly (Save ~17%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((p) => {
            const active = p.id === selectedPlan?.id;
            const price = cycle === 'yearly' ? p.yearlyPriceInr : p.monthlyPriceInr;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPlanId(p.id)}
                className={`text-left rounded-xl border p-4 space-y-3 transition-colors ${
                  active
                    ? 'border-[#0F294A] dark:border-sky-500 bg-slate-50 dark:bg-slate-800/50 ring-1 ring-[#0F294A] dark:ring-sky-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-display font-bold">{p.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{p.description}</p>
                  </div>
                  {active && <Check className="h-4 w-4 text-[#0F294A] dark:text-sky-400 shrink-0" />}
                </div>
                <p className="text-xl font-display font-bold tabular-nums">
                  {formatINR(price)}
                  <span className="text-xs font-normal text-slate-500">/{cycle === 'yearly' ? 'yr' : 'mo'}</span>
                </p>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <p>
                    Modules:{' '}
                    <strong>
                      {p.includedModules
                        .map((mk) => PLATFORM_MODULES.find((m) => m.key === mk)?.shortName || mk.toUpperCase())
                        .join(', ')}
                    </strong>
                  </p>
                  <p className="tabular-nums">
                    {formatIndianNumber(p.limits.users)} users · {formatIndianNumber(p.limits.vendors)} vendors · {formatIndianNumber(p.limits.storageMb)} MB
                  </p>
                  <p className="tabular-nums">
                    {formatIndianNumber(p.limits.monthlyAiScreenings)} AI screenings · {formatIndianNumber(p.limits.emailSends)} emails/mo
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {addOns.length > 0 && (
          <div className="space-y-2 pt-2">
            <p className="text-xs font-semibold">Optional Add-ons</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {addOns.map((a) => {
                const checked = selectedAddOnIds.includes(a.id);
                const price = cycle === 'yearly' ? a.yearlyPriceInr : a.monthlyPriceInr;
                return (
                  <label
                    key={a.id}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs cursor-pointer ${
                      checked ? 'border-[#0F294A] dark:border-sky-500 bg-slate-50 dark:bg-slate-800/40' : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input type="checkbox" checked={checked} onChange={() => toggleAddOn(a.id)} />
                      <span>
                        <strong>{a.name}</strong> — {a.description}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums whitespace-nowrap">{formatINR(price)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {checkoutPreview && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="space-y-2">
              <label htmlFor="billing-coupon" className="block font-medium">
                Coupon Code (Optional)
              </label>
              <input
                id="billing-coupon"
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="e.g. LAUNCH20"
                className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs uppercase"
              />
              <p className="text-[11px] text-slate-500">
                Coupons are verified securely on the server at checkout.
              </p>
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5 pt-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                GST place of supply: {company.state || 'Inter-state'} vs {settings.state} (
                {checkoutPreview.gst.isIntraState ? 'CGST + SGST' : 'IGST'}).
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Taxable Subtotal</span>
                <span className="tabular-nums font-medium">{formatINR(checkoutPreview.taxableAmountInr)}</span>
              </div>
              {checkoutPreview.gst.isIntraState ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">CGST ({checkoutPreview.gst.cgstRatePct}%)</span>
                    <span className="tabular-nums">{formatINR(checkoutPreview.gst.cgstInr)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">SGST ({checkoutPreview.gst.sgstRatePct}%)</span>
                    <span className="tabular-nums">{formatINR(checkoutPreview.gst.sgstInr)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">IGST ({checkoutPreview.gst.igstRatePct}%)</span>
                  <span className="tabular-nums">{formatINR(checkoutPreview.gst.igstInr)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2 text-sm font-display font-bold">
                <span>Total (est. before coupon)</span>
                <span className="tabular-nums">{formatINR(checkoutPreview.totalAmountInr)}</span>
              </div>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={() => void handleCheckout()}
                className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                {checkoutBusy ? 'Preparing secure checkout...' : 'Pay via UPI, Card or Net Banking'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Invoices & Credit Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-display font-semibold">GST Tax Invoices</h2>
          </div>
          {invoices.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No tax invoices issued yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {invoices.map((inv) => (
                <div key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{inv.invoiceNumber}</p>
                    <p className="text-slate-500">
                      {inv.planName} ({inv.billingCycle}) · {formatDateIndia(inv.issuedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">{formatINR(inv.totalAmountInr)}</span>
                    <button
                      type="button"
                      onClick={() => downloadGstInvoicePdf(inv)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3 w-3" /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
            <h2 className="text-sm font-display font-semibold">Payment History &amp; Credit Notes</h2>
          </div>
          {payments.length === 0 && creditNotes.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No payments or refunds recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {payments.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">
                      {p.planName} · <span className="capitalize">{p.status.replace('_', ' ')}</span>
                    </p>
                    <p className="text-slate-500">
                      {formatDateIndia(p.paidAt || p.failedAt || p.createdAt)} {p.method ? `· ${p.method.toUpperCase()}` : ''}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatINR(p.totalAmountInr)}</span>
                </div>
              ))}
              {creditNotes.map((cn) => (
                <div key={cn.id} className="px-5 py-3 flex items-center justify-between gap-3 bg-red-50/40 dark:bg-red-950/20">
                  <div>
                    <p className="font-medium text-red-800 dark:text-red-300">Credit Note {cn.creditNoteNumber}</p>
                    <p className="text-slate-500">Ref: {cn.invoiceNumber} · {formatDateIndia(cn.issuedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-red-700 dark:text-red-300">-{formatINR(cn.totalRefundInr)}</span>
                    <button
                      type="button"
                      onClick={() => downloadCreditNotePdf(cn)}
                      className="inline-flex items-center gap-1 rounded border border-red-300 dark:border-red-800 px-2 py-1 text-[11px]"
                    >
                      <Download className="h-3 w-3" /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

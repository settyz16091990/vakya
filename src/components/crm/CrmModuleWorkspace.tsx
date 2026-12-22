import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, doc, limit, onSnapshot, query, setDoc } from 'firebase/firestore';
import {
  BarChart3,
  Building2,
  CalendarClock,
  FileText,
  KanbanSquare,
  Package,
  ReceiptIndianRupee,
  Settings2,
  Target,
  UserPlus,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { INDIAN_STATES } from '../../lib/crmEngine';
import { getCrmDefaultsForIndustryPack } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  crmPaths,
  type CrmAccountRecord,
  type CrmActivityRecord,
  type CrmContactRecord,
  type CrmDealRecord,
  type CrmInvoiceRecord,
  type CrmLeadRecord,
  type CrmOrderRecord,
  type CrmPipelineRecord,
  type CrmPriceListRecord,
  type CrmProductRecord,
  type CrmQuoteRecord,
  type CrmSettingsRecord,
  type CrmTargetRecord,
} from '../../types/crm';
import type { AuthClaims, CompanyRecord, CompanyUserRecord, CustomFieldRecord } from '../../types/vakya';
import { CrmCustomerMasterView } from './CrmCustomerMasterView';
import { CrmLeadsView } from './CrmLeadsView';
import { CrmDealsView } from './CrmDealsView';
import { CrmCatalogAndQuotesView } from './CrmCatalogAndQuotesView';
import { CrmInvoicesAndActivitiesView } from './CrmInvoicesAndActivitiesView';
import { CrmDashboardAndTargetsView } from './CrmDashboardAndTargetsView';

type CrmTabId =
  | 'dashboard'
  | 'leads'
  | 'customers'
  | 'deals'
  | 'catalog'
  | 'quotes'
  | 'invoices'
  | 'activities'
  | 'targets'
  | 'settings';

interface CrmModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  users: CompanyUserRecord[];
  customFields: CustomFieldRecord[];
}

const DEFAULT_SETTINGS = (companyId: string): CrmSettingsRecord => ({
  id: 'config',
  companyId,
  supplierState: 'Karnataka',
  defaultMaxDiscountPct: 10,
  quotePrefix: 'QT',
  quoteNextSeq: 1,
  orderPrefix: 'SO',
  orderNextSeq: 1,
  invoicePrefix: 'INV',
  invoiceNextSeq: 1,
  lostReasons: ['Price / Budget too high', 'Chose competitor', 'Requirement postponed', 'No decision', 'Other'],
  territories: ['North India', 'South India', 'West India', 'East India'],
  stalledDealDays: 14,
  showLeaderboard: true,
  updatedAt: new Date().toISOString(),
});

export const CrmModuleWorkspace: React.FC<CrmModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  users,
  customFields,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => crmPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const seededRef = useRef(false);

  const [tab, setTab] = useState<CrmTabId>('dashboard');
  const [settings, setSettings] = useState<CrmSettingsRecord>(() => DEFAULT_SETTINGS(companyId));
  const [pipelines, setPipelines] = useState<CrmPipelineRecord[]>([]);
  const [accounts, setAccounts] = useState<CrmAccountRecord[]>([]);
  const [contacts, setContacts] = useState<CrmContactRecord[]>([]);
  const [leads, setLeads] = useState<CrmLeadRecord[]>([]);
  const [deals, setDeals] = useState<CrmDealRecord[]>([]);
  const [products, setProducts] = useState<CrmProductRecord[]>([]);
  const [priceLists, setPriceLists] = useState<CrmPriceListRecord[]>([]);
  const [quotes, setQuotes] = useState<CrmQuoteRecord[]>([]);
  const [orders, setOrders] = useState<CrmOrderRecord[]>([]);
  const [invoices, setInvoices] = useState<CrmInvoiceRecord[]>([]);
  const [activities, setActivities] = useState<CrmActivityRecord[]>([]);
  const [targets, setTargets] = useState<CrmTargetRecord[]>([]);
  const [legacyConverted, setLegacyConverted] = useState<{ id: string; title: string; notes?: string; createdAt?: string }[]>([]);

  const can = (k: string) => isAdmin || hasPermission(claims, k);

  // Seed editable CRM config & pipelines from industry pack (Admin only, zero demo customers/deals)
  useEffect(() => {
    if (!isAdmin || readOnly || seededRef.current) return;
    seededRef.current = true;
    const defaults = getCrmDefaultsForIndustryPack(company.industryPackId || 'other');
    const now = new Date().toISOString();
    const unsubCfg = onSnapshot(doc(db, paths.configDoc), (snap) => {
      if (!snap.exists()) {
        void setDoc(doc(db, paths.configDoc), {
          ...DEFAULT_SETTINGS(companyId),
          defaultMaxDiscountPct: defaults.defaultMaxDiscountPct,
          lostReasons: defaults.lostReasons,
          territories: defaults.territories,
          updatedAt: now,
        });
      }
      unsubCfg();
    }, () => {});
    const unsubPipes = onSnapshot(query(collection(db, paths.pipelines), limit(1)), (snap) => {
      if (snap.empty) {
        defaults.pipelines.forEach((p, idx) => {
          const id = idx === 0 ? 'pipe_new_business' : 'pipe_renewals';
          void setDoc(doc(db, paths.pipelineDoc(id)), {
            id,
            companyId,
            name: p.name,
            isDefault: p.isDefault,
            stages: p.stages,
            createdAt: now,
            updatedAt: now,
          } satisfies CrmPipelineRecord);
        });
      }
      unsubPipes();
    }, () => {});
  }, [company.industryPackId, companyId, isAdmin, paths, readOnly]);

  // Tenant-isolated live listeners
  useEffect(() => {
    const unsubs = [
      onSnapshot(doc(db, paths.configDoc), (s) => { if (s.exists()) setSettings(s.data() as CrmSettingsRecord); }, () => {}),
      onSnapshot(query(collection(db, paths.pipelines), limit(25)), (s) => setPipelines(s.docs.map((d) => ({ ...(d.data() as CrmPipelineRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.accounts), limit(300)), (s) => setAccounts(s.docs.map((d) => ({ ...(d.data() as CrmAccountRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.contacts), limit(400)), (s) => setContacts(s.docs.map((d) => ({ ...(d.data() as CrmContactRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.leads), limit(400)), (s) => setLeads(s.docs.map((d) => ({ ...(d.data() as CrmLeadRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.deals), limit(300)), (s) => setDeals(s.docs.map((d) => ({ ...(d.data() as CrmDealRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.products), limit(200)), (s) => setProducts(s.docs.map((d) => ({ ...(d.data() as CrmProductRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.priceLists), limit(50)), (s) => setPriceLists(s.docs.map((d) => ({ ...(d.data() as CrmPriceListRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.quotes), limit(200)), (s) => setQuotes(s.docs.map((d) => ({ ...(d.data() as CrmQuoteRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.orders), limit(200)), (s) => setOrders(s.docs.map((d) => ({ ...(d.data() as CrmOrderRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.invoices), limit(200)), (s) => setInvoices(s.docs.map((d) => ({ ...(d.data() as CrmInvoiceRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.activities), limit(400)), (s) => setActivities(s.docs.map((d) => ({ ...(d.data() as CrmActivityRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, paths.targets), limit(200)), (s) => setTargets(s.docs.map((d) => ({ ...(d.data() as CrmTargetRecord), id: d.id }))), () => {}),
      onSnapshot(query(collection(db, `companies/${companyId}/crm`), limit(50)), (s) => {
        setLegacyConverted(
          s.docs
            .filter((d) => d.id !== `${companyId}_crm`)
            .map((d) => ({ id: d.id, title: String(d.data().title || d.id), notes: d.data().notes, createdAt: d.data().createdAt }))
        );
      }, () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [companyId, paths]);

  const handleUpdateSettings = async (patch: Partial<CrmSettingsRecord>) => {
    const next = { ...settings, ...patch, companyId, id: 'config' as const, updatedAt: new Date().toISOString() };
    setSettings(next);
    await setDoc(doc(db, paths.configDoc), next);
  };

  const handleAudit = (action: string, summary: string, resourceId?: string) => {
    void addDoc(collection(db, paths.audit), {
      companyId,
      action,
      resourceId,
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      summary,
      createdAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const navItems: { id: CrmTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'leads', label: 'Leads', icon: UserPlus },
    { id: 'customers', label: 'Accounts & Contacts', icon: Building2 },
    { id: 'deals', label: 'Deals & Pipeline', icon: KanbanSquare },
    { id: 'catalog', label: 'Products & Prices', icon: Package },
    { id: 'quotes', label: 'Quotes & Orders', icon: FileText },
    { id: 'invoices', label: 'Invoices', icon: ReceiptIndianRupee },
    { id: 'activities', label: 'Activities', icon: CalendarClock },
    { id: 'targets', label: 'Targets & Forecast', icon: Target },
    ...(isAdmin || can('crm.products.manage') ? [{ id: 'settings' as const, label: 'Settings', icon: Settings2 }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Sales & Marketing CRM</h1>
          <p className="text-xs text-slate-500">Customer master, leads, pipelines, GST quotes & orders, basic invoicing, and sales forecasting.</p>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800">
        {navItems.map((it) => {
          const Icon = it.icon;
          const active = tab === it.id;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => setTab(it.id)}
              className={`px-3 py-2 rounded-t-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap border-b-2 transition-colors ${active ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/30' : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`}
            >
              <Icon className="h-3.5 w-3.5" />
              {it.label}
            </button>
          );
        })}
      </div>

      {tab === 'dashboard' && (
        <CrmDashboardAndTargetsView
          mode="dashboard"
          companyId={companyId}
          currentUser={currentUser}
          readOnly={readOnly}
          canExport={can('crm.export')}
          canManageTargets={can('crm.targets.manage')}
          accounts={accounts}
          contacts={contacts}
          leads={leads}
          deals={deals}
          quotes={quotes}
          invoices={invoices}
          activities={activities}
          targets={targets}
          users={users}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onAudit={handleAudit}
        />
      )}

      {tab === 'targets' && (
        <CrmDashboardAndTargetsView
          mode="targets"
          companyId={companyId}
          currentUser={currentUser}
          readOnly={readOnly}
          canExport={can('crm.export')}
          canManageTargets={can('crm.targets.manage')}
          accounts={accounts}
          contacts={contacts}
          leads={leads}
          deals={deals}
          quotes={quotes}
          invoices={invoices}
          activities={activities}
          targets={targets}
          users={users}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onAudit={handleAudit}
        />
      )}

      {tab === 'leads' && (
        <CrmLeadsView
          companyId={companyId}
          currentUser={currentUser}
          readOnly={readOnly}
          canCreate={can('crm.leads.create')}
          canEdit={can('crm.leads.edit')}
          canDelete={can('crm.leads.delete')}
          canExport={can('crm.export')}
          leads={leads}
          pipelines={pipelines}
          settings={settings}
          users={users}
          onAudit={handleAudit}
        />
      )}

      {tab === 'customers' && (
        <CrmCustomerMasterView
          companyId={companyId}
          currentUser={currentUser}
          readOnly={readOnly}
          isAdmin={isAdmin}
          canExport={can('crm.export')}
          canCreateAcc={can('crm.accounts.create')}
          canEditAcc={can('crm.accounts.edit')}
          canDeleteAcc={can('crm.accounts.delete')}
          canCreateCon={can('crm.contacts.create')}
          canEditCon={can('crm.contacts.edit')}
          canDeleteCon={can('crm.contacts.delete')}
          accounts={accounts}
          contacts={contacts}
          activities={activities}
          customFields={customFields}
          settings={settings}
          legacyConverted={legacyConverted}
          onAudit={handleAudit}
        />
      )}

      {tab === 'deals' && (
        <CrmDealsView
          companyId={companyId}
          currentUser={currentUser}
          readOnly={readOnly}
          canCreate={can('crm.deals.create') || can('crm.deals.manage')}
          canEdit={can('crm.deals.edit') || can('crm.deals.manage')}
          canDelete={can('crm.deals.delete')}
          deals={deals}
          pipelines={pipelines}
          accounts={accounts}
          products={products}
          settings={settings}
          onAudit={handleAudit}
        />
      )}

      {(tab === 'catalog' || tab === 'quotes') && (
        <CrmCatalogAndQuotesView
          mode={tab}
          company={company}
          currentUser={currentUser}
          readOnly={readOnly}
          isAdmin={isAdmin}
          canManageProducts={can('crm.products.manage')}
          canCreateQuote={can('crm.quotes.create')}
          canEditQuote={can('crm.quotes.edit')}
          canDeleteQuote={can('crm.quotes.delete')}
          canApproveDiscount={can('crm.discount.approve') || can('crm.quotations.approve')}
          products={products}
          priceLists={priceLists}
          quotes={quotes}
          orders={orders}
          accounts={accounts}
          deals={deals}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onAudit={handleAudit}
        />
      )}

      {(tab === 'invoices' || tab === 'activities') && (
        <CrmInvoicesAndActivitiesView
          mode={tab}
          company={company}
          currentUser={currentUser}
          readOnly={readOnly}
          canCreateInvoice={can('crm.invoices.create')}
          canEditInvoice={can('crm.invoices.edit')}
          canDeleteInvoice={can('crm.invoices.delete')}
          orders={orders}
          invoices={invoices}
          activities={activities}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onAudit={handleAudit}
        />
      )}

      {tab === 'settings' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 max-w-xl space-y-4 text-xs">
          <h3 className="text-sm font-bold">CRM Settings & Numbering Series</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold">Supplier GST State</span>
              <select value={settings.supplierState} onChange={(e) => void handleUpdateSettings({ supplierState: e.target.value })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Discount Approval Limit (%)</span>
              <input type="number" min={0} max={100} value={settings.defaultMaxDiscountPct} onChange={(e) => void handleUpdateSettings({ defaultMaxDiscountPct: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Quote Prefix</span>
              <input value={settings.quotePrefix} onChange={(e) => void handleUpdateSettings({ quotePrefix: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Order Prefix</span>
              <input value={settings.orderPrefix} onChange={(e) => void handleUpdateSettings({ orderPrefix: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Invoice Prefix</span>
              <input value={settings.invoicePrefix} onChange={(e) => void handleUpdateSettings({ invoicePrefix: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Stalled Deal Alert (Days)</span>
              <input type="number" min={1} value={settings.stalledDealDays} onChange={(e) => void handleUpdateSettings({ stalledDealDays: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
            </label>
          </div>
          <label className="space-y-1 block">
            <span className="font-semibold">Territories (comma separated)</span>
            <input value={(settings.territories || []).join(', ')} onChange={(e) => void handleUpdateSettings({ territories: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          </label>
          <label className="space-y-1 block">
            <span className="font-semibold">Lost Reasons (comma separated)</span>
            <input value={(settings.lostReasons || []).join(', ')} onChange={(e) => void handleUpdateSettings({ lostReasons: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          </label>
        </div>
      )}
    </div>
  );
};

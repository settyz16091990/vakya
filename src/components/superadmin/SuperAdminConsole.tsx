import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  doc,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  HelpCircle,
  Layers,
  LifeBuoy,
  LogOut,
  Moon,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { BRAND, PLATFORM_MODULES, type PlatformModuleKey } from '../../config/brand';
import { useAuth } from '../../context/AuthContext';
import { db, functions, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatDateIndia, formatIndianNumber, normalizeEmail } from '../../lib/indiaFormat';
import { INDUSTRY_PACKS } from '../../lib/industryPacks';
import type { CompanyRecord, CompanyStatus, PlatformAuditRecord } from '../../types/vakya';
import { PWAInstallButton, VakyaLogo } from '../BrandPrimitives';
import { Modal } from '../Modal';
import { LegalAndAboutModal, type LegalDocType } from '../auth/LegalAndAboutModal';
import { SuperAdminBillingAndSupport } from './SuperAdminBillingAndSupport';
import { SuperAdminLaunchReadinessView } from './SuperAdminLaunchReadinessView';

type SuperAdminTab = 'requests' | 'companies' | 'add' | 'revenue' | 'plans' | 'support' | 'help' | 'packs' | 'readiness' | 'audit';

interface SuperAdminConsoleProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

/**
 * Super Admin Console (Jashwantech ONLY).
 * Header shows ONLY "Vakya".
 * Reads ONLY root company summary metadata (status, plan, modules, limits, counts)
 * and `/platform` audit logs. Has ZERO access to any company's subcollections or data.
 */
export const SuperAdminConsole: React.FC<SuperAdminConsoleProps> = ({
  theme,
  onToggleTheme,
}) => {
  const { logout, firebaseUser } = useAuth();
  const [tab, setTab] = useState<SuperAdminTab>('requests');
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [platformLogs, setPlatformLogs] = useState<PlatformAuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CompanyStatus>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);

  // Real-time popup for newly arrived pending registrations (even when on another tab)
  const seenPendingIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);
  const [incomingPopup, setIncomingPopup] = useState<CompanyRecord | null>(null);

  // Modals: Approve, Reject, Edit Plan, Delete
  const [approveTarget, setApproveTarget] = useState<CompanyRecord | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CompanyRecord | null>(null);
  const [planTarget, setPlanTarget] = useState<CompanyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CompanyRecord | null>(null);

  // Approve / Plan form state
  const [planName, setPlanName] = useState('Growth');
  const [planStatus, setPlanStatus] = useState<'trial' | 'active' | 'expired' | 'suspended' | 'cancelled'>('active');
  const [planStartDate, setPlanStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [planEndDate, setPlanEndDate] = useState(
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [selectedModules, setSelectedModules] = useState<PlatformModuleKey[]>(['ats']);
  const [limitUsers, setLimitUsers] = useState(25);
  const [limitVendors, setLimitVendors] = useState(10);
  const [limitStorageMb, setLimitStorageMb] = useState(5120);
  const [limitRecords, setLimitRecords] = useState(50000);

  // Reject / Delete confirmation state
  const [reasonText, setReasonText] = useState('');
  const [confirmCompanyName, setConfirmCompanyName] = useState('');
  const [deleteImmediately, setDeleteImmediately] = useState(false);

  // Direct Add Company state
  const [newName, setNewName] = useState('');
  const [newIndustry, setNewIndustry] = useState(INDUSTRY_PACKS[0].packId);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newIsTest, setNewIsTest] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'companies'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as CompanyRecord), companyId: d.id }));
        setCompanies(list);
        setLoading(false);

        const pending = list.filter((c) => c.status === 'pending_approval');
        if (!initialLoadedRef.current) {
          pending.forEach((c) => seenPendingIdsRef.current.add(c.companyId));
          initialLoadedRef.current = true;
        } else {
          for (const p of pending) {
            if (!seenPendingIdsRef.current.has(p.companyId)) {
              seenPendingIdsRef.current.add(p.companyId);
              setIncomingPopup(p);
            }
          }
        }
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'companies');
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'platform'), orderBy('createdAt', 'desc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPlatformLogs(snap.docs.map((d) => ({ ...(d.data() as PlatformAuditRecord), id: d.id })));
      },
      () => {
        // Ignore if index not yet built or collection empty
      }
    );
    return unsub;
  }, []);

  const pendingCompanies = useMemo(
    () => companies.filter((c) => c.status === 'pending_approval'),
    [companies]
  );

  const filteredCompanies = useMemo(() => {
    return companies.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        return (
          c.name.toLowerCase().includes(s) ||
          c.adminEmail.toLowerCase().includes(s) ||
          c.planName.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [companies, search, statusFilter]);

  const toggleModule = (key: PlatformModuleKey) => {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const runApprove = async () => {
    if (!approveTarget) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const fn = httpsCallable(functions, 'approveCompany');
      await fn({
        companyId: approveTarget.companyId,
        planName,
        status: planStatus === 'trial' ? 'trial' : 'active',
        planStartDate,
        planEndDate,
        enabledModules: selectedModules,
        limits: {
          users: limitUsers,
          vendors: limitVendors,
          storageMb: limitStorageMb,
          records: limitRecords,
        },
      });
      setFeedback({ type: 'ok', text: `Approved ${approveTarget.name} and initialized its isolated workspace.` });
      setApproveTarget(null);
    } catch {
      setFeedback({
        type: 'err',
        text: 'Approval requires the deployed Vakya Cloud Functions backend on your Firebase Blaze project.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const runLifecycle = async (companyId: string, action: string, payload: Record<string, unknown> = {}) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const fn = httpsCallable(functions, 'updateCompanyLifecycle');
      await fn({ companyId, action, ...payload });
      setFeedback({ type: 'ok', text: 'Company lifecycle updated successfully.' });
      setRejectTarget(null);
      setPlanTarget(null);
      setDeleteTarget(null);
      setReasonText('');
      setConfirmCompanyName('');
    } catch {
      setFeedback({
        type: 'err',
        text: 'This privileged action runs exclusively in Vakya Cloud Functions. Deploy `/functions` to execute it live.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const syncIndustryPacksToFirestore = async () => {
    setActionBusy(true);
    setFeedback(null);
    try {
      for (const pack of INDUSTRY_PACKS) {
        await setDoc(doc(db, 'industryPacks', pack.packId), pack);
      }
      setFeedback({ type: 'ok', text: `Synced all ${INDUSTRY_PACKS.length} read-only Industry Packs to the database.` });
    } catch {
      setFeedback({ type: 'err', text: 'Could not sync Industry Packs. Verify Super Admin permissions.' });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Super Admin Header: shows ONLY Vakya (never any company branding) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <VakyaLogo size="md" />
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
              · Platform Governance
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('about')}
              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1.5"
            >
              About
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Sidebar */}
        <aside className="w-full lg:w-64 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shrink-0">
          <nav className="space-y-1" aria-label="Platform navigation">
            {[
              { id: 'requests' as const, label: 'Company Requests', icon: ShieldAlert, count: pendingCompanies.length },
              { id: 'companies' as const, label: 'Companies', icon: Building2, count: companies.length },
              { id: 'add' as const, label: 'Add Company Directly', icon: Plus },
              { id: 'revenue' as const, label: 'Revenue & Metrics', icon: TrendingUp },
              { id: 'plans' as const, label: 'Plans & Pricing', icon: CreditCard },
              { id: 'support' as const, label: 'Support Inbox', icon: LifeBuoy },
              { id: 'help' as const, label: 'Help Centre', icon: HelpCircle },
              { id: 'packs' as const, label: 'Industry Packs', icon: Layers },
              { id: 'readiness' as const, label: 'Launch Readiness', icon: ShieldCheck },
              { id: 'audit' as const, label: 'Platform Audit Log', icon: ClipboardList },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </span>
                  {item.count !== undefined && (
                    <span className="text-xs tabular-nums opacity-80">{item.count}</span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <p className="font-medium text-slate-700 dark:text-slate-300">Zero-Access Isolation</p>
            <p className="leading-relaxed">
              Platform administration is strictly limited to company status, plans, modules, and counts. No tenant records or files can be accessed.
            </p>
            <p className="pt-2">{firebaseUser?.email}</p>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full space-y-6">
          {feedback && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-3 text-sm ${
                feedback.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                  : 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pending Approvals</p>
              <p className="mt-1 text-2xl font-display font-bold tabular-nums">{pendingCompanies.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active &amp; Trial</p>
              <p className="mt-1 text-2xl font-display font-bold tabular-nums">
                {companies.filter((c) => c.status === 'active' || c.status === 'trial').length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Suspended / Expired</p>
              <p className="mt-1 text-2xl font-display font-bold tabular-nums">
                {companies.filter((c) => c.status === 'suspended' || c.status === 'expired').length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Companies</p>
              <p className="mt-1 text-2xl font-display font-bold tabular-nums">{companies.length}</p>
            </div>
          </div>

          {tab === 'requests' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4">
                <h1 className="text-lg font-display font-semibold">Pending Company Requests</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Review verified company registrations before provisioning isolated workspaces.
                </p>
              </div>
              {loading ? (
                <div className="p-6 space-y-3">
                  <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                </div>
              ) : pendingCompanies.length === 0 ? (
                <div className="p-12 text-center">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    No pending company requests
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    New self-registered organizations appear here in real time with an instant notification.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {pendingCompanies.map((c) => (
                    <div key={c.companyId} className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-display font-semibold">{c.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {c.companyType || 'Company'} · {c.companySize || 'Size unset'} · Industry: {c.industryPackId} · {c.city || 'India'}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Admin: {c.contactName} ({c.adminEmail}) {c.gstNumber ? `· GSTIN: ${c.gstNumber}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setApproveTarget(c);
                            setSelectedModules(['ats']);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#173B6B]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectTarget(c);
                            setReasonText('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === 'companies' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h1 className="text-lg font-display font-semibold">Registered Companies</h1>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search company or admin..."
                      aria-label="Search companies"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | CompanyStatus)}
                    aria-label="Filter companies by status"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                    <option value="soft_deleted">Soft-Deleted</option>
                  </select>
                </div>
              </div>

              {filteredCompanies.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No companies match the current filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-6 py-3 font-medium">Company</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Plan &amp; End Date</th>
                        <th className="px-4 py-3 font-medium">Modules</th>
                        <th className="px-4 py-3 font-medium text-right">Users / Vendors</th>
                        <th className="px-6 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredCompanies.map((c) => (
                        <tr key={c.companyId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-6 py-3.5">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{c.name}</p>
                            <p className="text-slate-500 dark:text-slate-400">{c.adminEmail}</p>
                          </td>
                          <td className="px-4 py-3.5 font-medium capitalize text-slate-700 dark:text-slate-300">
                            {c.status.replace('_', ' ')}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-medium">{c.planName}</p>
                            <p className="text-slate-500 tabular-nums">{formatDateIndia(c.planEndDate)}</p>
                          </td>
                          <td className="px-4 py-3.5 text-slate-600 dark:text-slate-400">
                            {c.enabledModules?.length ? c.enabledModules.map((m) => m.toUpperCase()).join(' · ') : 'None'}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums">
                            {formatIndianNumber(c.counts?.users || 0)}/{formatIndianNumber(c.limits?.users || 0)} ·{' '}
                            {formatIndianNumber(c.counts?.vendors || 0)}/{formatIndianNumber(c.limits?.vendors || 0)}
                          </td>
                          <td className="px-6 py-3.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setPlanTarget(c);
                                setPlanName(c.planName || 'Standard');
                                setPlanStatus(
                                  (['trial', 'active', 'expired', 'suspended', 'cancelled'].includes(c.status)
                                    ? c.status
                                    : 'active') as typeof planStatus
                                );
                                setSelectedModules(c.enabledModules || []);
                                setLimitUsers(c.limits?.users || 25);
                                setLimitVendors(c.limits?.vendors || 10);
                                setLimitStorageMb(c.limits?.storageMb || 5120);
                                setLimitRecords(c.limits?.records || 50000);
                              }}
                              className="text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
                            >
                              Plan &amp; Modules
                            </button>
                            {c.status === 'suspended' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void runLifecycle(c.companyId, 'reactivate')}
                                  className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
                                >
                                  Reactivate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(c);
                                    setConfirmCompanyName('');
                                    setReasonText('');
                                    setDeleteImmediately(false);
                                  }}
                                  className="text-red-700 dark:text-red-400 font-medium hover:underline"
                                >
                                  Delete
                                </button>
                              </>
                            ) : c.status === 'active' || c.status === 'trial' ? (
                              <button
                                type="button"
                                onClick={() => void runLifecycle(c.companyId, 'suspend')}
                                className="text-amber-700 dark:text-amber-400 font-medium hover:underline"
                              >
                                Suspend
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'add' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-w-2xl space-y-5">
              <div>
                <h1 className="text-lg font-display font-semibold">Add Company Directly</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Provision an Active isolated workspace directly and send the Company Admin invitation email.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="sa-comp-name" className="block text-xs font-medium mb-1">Company Name</label>
                  <input
                    id="sa-comp-name"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Company legal name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sa-industry" className="block text-xs font-medium mb-1">Industry Pack</label>
                  <select
                    id="sa-industry"
                    value={newIndustry}
                    onChange={(e) => setNewIndustry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {INDUSTRY_PACKS.map((p) => (
                      <option key={p.packId} value={p.packId}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="sa-city" className="block text-xs font-medium mb-1">City</label>
                  <input
                    id="sa-city"
                    type="text"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    placeholder="Hyderabad"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sa-admin-name" className="block text-xs font-medium mb-1">Company Admin Name</label>
                  <input
                    id="sa-admin-name"
                    type="text"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder="Primary administrator"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sa-admin-email" className="block text-xs font-medium mb-1">Company Admin Email</label>
                  <input
                    id="sa-admin-email"
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="admin@company.in"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <p className="text-xs font-medium mb-2">Enabled Modules</p>
                <div className="flex flex-wrap gap-3">
                  {PLATFORM_MODULES.map((m) => (
                    <label key={m.key} className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedModules.includes(m.key)}
                        onChange={() => toggleModule(m.key)}
                      />
                      {m.shortName} ({m.name})
                    </label>
                  ))}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={newIsTest}
                  onChange={(e) => setNewIsTest(e.target.checked)}
                />
                Mark as test company (allows immediate deletion when suspended)
              </label>
              <div>
                <button
                  type="button"
                  disabled={actionBusy || !newName.trim() || !newAdminEmail.trim()}
                  onClick={() =>
                    void runLifecycle('direct_create', 'direct_create', {
                      name: newName.trim(),
                      industryPackId: newIndustry,
                      city: newCity.trim(),
                      adminName: newAdminName.trim(),
                      adminEmail: normalizeEmail(newAdminEmail),
                      enabledModules: selectedModules,
                      isTestCompany: newIsTest,
                    })
                  }
                  className="rounded-lg bg-[#0F294A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#173B6B] disabled:opacity-50"
                >
                  Create Active Company
                </button>
              </div>
            </section>
          )}

          {tab === 'packs' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-lg font-display font-semibold">Industry Packs ({INDUSTRY_PACKS.length})</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Read-only configuration templates copied into each new company&apos;s isolated subtree on approval.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void syncIndustryPacksToFirestore()}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Sync packs to Firestore
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {INDUSTRY_PACKS.map((pack) => (
                  <div key={pack.packId} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{pack.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{pack.description}</p>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {pack.departments.length} departments · {pack.designations.length} designations ·{' '}
                      {pack.suggestedCustomFields.length} fields
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {tab === 'audit' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4">
                <h1 className="text-lg font-display font-semibold">Platform Audit Log</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Immutable log of platform-level governance events.
                </p>
              </div>
              {platformLogs.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No platform audit entries recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {platformLogs.map((entry) => (
                    <div key={entry.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">{entry.summary}</p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {entry.action} · {entry.actorEmail}
                        </p>
                      </div>
                      <span className="text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateIndia(entry.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
          {tab === 'revenue' && <SuperAdminBillingAndSupport companies={companies} view="revenue" />}
          {tab === 'plans' && <SuperAdminBillingAndSupport companies={companies} view="plans" />}
          {tab === 'support' && <SuperAdminBillingAndSupport companies={companies} view="support" />}
          {tab === 'help' && <SuperAdminBillingAndSupport companies={companies} view="help" />}
          {tab === 'readiness' && <SuperAdminLaunchReadinessView actorEmail={firebaseUser?.email || ''} />}
        </main>
      </div>

      {/* Real-time Incoming Registration Popup */}
      <Modal
        open={Boolean(incomingPopup)}
        onClose={() => setIncomingPopup(null)}
        title="New Company Registration Received"
        subtitle="Immediate real-time approval alert"
      >
        {incomingPopup && (
          <div className="space-y-4 text-sm">
            <p>
              <strong>{incomingPopup.name}</strong> ({incomingPopup.industryPackId}) registered by{' '}
              <strong>{incomingPopup.contactName}</strong> ({incomingPopup.adminEmail}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIncomingPopup(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => {
                  setApproveTarget(incomingPopup);
                  setIncomingPopup(null);
                  setTab('requests');
                }}
                className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-medium text-white"
              >
                Review &amp; Approve
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Approve / Plan Modal */}
      <Modal
        open={Boolean(approveTarget || planTarget)}
        onClose={() => {
          setApproveTarget(null);
          setPlanTarget(null);
        }}
        title={approveTarget ? `Approve ${approveTarget.name}` : `Edit Plan — ${planTarget?.name || ''}`}
        subtitle="Assign manual subscription status, enabled modules, dates, and resource limits"
        maxWidth="lg"
      >
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Plan Name</label>
              <input
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Plan Status</label>
              <select
                value={planStatus}
                onChange={(e) => setPlanStatus(e.target.value as typeof planStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="trial">Trial</option>
                <option value="active">Active</option>
                {planTarget && <option value="expired">Expired (Read-only)</option>}
                {planTarget && <option value="suspended">Suspended</option>}
                {planTarget && <option value="cancelled">Cancelled</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Start Date</label>
              <input
                type="date"
                value={planStartDate}
                onChange={(e) => setPlanStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Date</label>
              <input
                type="date"
                value={planEndDate}
                onChange={(e) => setPlanEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium mb-2">Enabled Modules</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PLATFORM_MODULES.map((m) => (
                <label
                  key={m.key}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedModules.includes(m.key)}
                    onChange={() => toggleModule(m.key)}
                  />
                  <span>
                    <strong>{m.shortName}</strong> — {m.name}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Max Users</label>
              <input type="number" min={1} value={limitUsers} onChange={(e) => setLimitUsers(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Max Vendors</label>
              <input type="number" min={0} value={limitVendors} onChange={(e) => setLimitVendors(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Storage (MB)</label>
              <input type="number" min={100} value={limitStorageMb} onChange={(e) => setLimitStorageMb(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Max Records</label>
              <input type="number" min={100} value={limitRecords} onChange={(e) => setLimitRecords(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm tabular-nums" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setApproveTarget(null);
                setPlanTarget(null);
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                if (approveTarget) void runApprove();
                else if (planTarget) {
                  void runLifecycle(planTarget.companyId, 'update_plan', {
                    plan: {
                      planName,
                      status: planStatus,
                      planStartDate,
                      planEndDate,
                      enabledModules: selectedModules,
                      limits: {
                        users: limitUsers,
                        vendors: limitVendors,
                        storageMb: limitStorageMb,
                        records: limitRecords,
                      },
                    },
                  });
                }
              }}
              className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              {approveTarget ? 'Approve & Provision Workspace' : 'Save Plan Changes'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.name || ''}`}
        subtitle="A plain-language reason is required and will be logged"
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder="Reason for rejection..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">
              Cancel
            </button>
            <button
              type="button"
              disabled={actionBusy || reasonText.trim().length < 5}
              onClick={() => rejectTarget && void runLifecycle(rejectTarget.companyId, 'reject', { reason: reasonText.trim() })}
              className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              Confirm Rejection
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete Suspended Company Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Remove ${deleteTarget?.name || ''}`}
        subtitle="Only suspended companies can be removed. Soft-deleted companies remain restorable for 30 days."
      >
        {deleteTarget && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Type <strong>{deleteTarget.name}</strong> to confirm removal. The Company Admin will be emailed a data export link before permanent erasure.
            </p>
            <input
              type="text"
              value={confirmCompanyName}
              onChange={(e) => setConfirmCompanyName(e.target.value)}
              placeholder={`Type "${deleteTarget.name}"`}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="Reason for deletion (required)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            {deleteTarget.isTestCompany && (
              <label className="flex items-center gap-2 text-xs text-red-700 dark:text-red-400">
                <input
                  type="checkbox"
                  checked={deleteImmediately}
                  onChange={(e) => setDeleteImmediately(e.target.checked)}
                />
                Delete immediately (test company permanent erasure — cannot be undone)
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy || confirmCompanyName !== deleteTarget.name || reasonText.trim().length < 3}
                onClick={() =>
                  void runLifecycle(
                    deleteTarget.companyId,
                    deleteImmediately && deleteTarget.isTestCompany ? 'delete_immediately' : 'soft_delete',
                    { confirmName: confirmCompanyName, reason: reasonText.trim() }
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleteImmediately ? 'Erase Immediately' : 'Soft-Delete (30 Days)'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <LegalAndAboutModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
};

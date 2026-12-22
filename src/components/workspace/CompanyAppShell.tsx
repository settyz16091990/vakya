import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import {
  BarChart3,
  Bell,
  Briefcase,
  CheckSquare,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  History,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  Menu,
  Moon,
  Plug,
  Plus,
  Scale,
  Search,
  Settings,
  Sliders,
  Store,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { BRAND, PLATFORM_MODULES, type PlatformModuleKey } from '../../config/brand';
import { useAuth } from '../../context/AuthContext';
import { AtsUploadProvider } from '../../context/AtsUploadContext';
import { useInactivityTimeout } from '../../hooks/useInactivityTimeout';
import { useOfflineIndicator } from '../../hooks/useOfflineIndicator';
import { db } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { canAccessModule, getDaysRemaining, hasPermission, isCompanyReadOnly } from '../../lib/permissions';
import type {
  ApprovalRecord,
  AuditLogRecord,
  CommentRecord,
  CompanyConfigRecord,
  CompanyUserRecord,
  CustomFieldRecord,
  DepartmentRecord,
  DesignationRecord,
  DocumentRecord,
  EmailTemplateRecord,
  NotificationRecord,
  SavedViewRecord,
  TaskRecord,
  TeamRecord,
  UserInviteRecord,
  VendorInviteRecord,
  VendorRecord,
} from '../../types/vakya';
import { CompanyBadge, PWAInstallButton, VakyaLogo } from '../BrandPrimitives';
import { Modal } from '../Modal';
import { LegalAndAboutModal, type LegalDocType } from '../auth/LegalAndAboutModal';
import { DashboardView } from './DashboardView';
import { UsersRolesView } from './UsersRolesView';
import { VendorsView } from './VendorsView';
import { TasksCalendarView } from './TasksCalendarView';
import { DocumentsView } from './DocumentsView';
import {
  ApprovalsView,
  AuditLogView,
  CompanySettingsView,
  CustomFieldsView,
  EmailTemplatesView,
  ImportExportView,
  ModuleComingSoonView,
  ReportsView,
} from './SharedServicesViews';
import { AtsModuleWorkspace, type AtsTabId } from '../ats/AtsModuleWorkspace';
import { HrmsModuleWorkspace } from '../hrms/HrmsModuleWorkspace';
import { BdModuleWorkspace } from '../bd/BdModuleWorkspace';
import { CrmModuleWorkspace } from '../crm/CrmModuleWorkspace';
import { MarketingModuleWorkspace } from '../marketing/MarketingModuleWorkspace';
import { VendorPortalShell } from '../vendor/VendorPortalShell';
import { CompanyBillingView } from './CompanyBillingView';
import { CompanySupportView } from './CompanySupportView';
import { HelpCentreView } from './HelpCentreView';
import { IntegrationsAndApiView } from './IntegrationsAndApiView';
import { LegalComplianceAndTrustView } from './LegalComplianceAndTrustView';
import { buildHireFromCandidatePrefill } from '../../lib/hrmsEngine';
import type { HrmsHireCandidatePrefill } from '../../types/hrms';

interface CompanyAppShellProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const CompanyAppShell: React.FC<CompanyAppShellProps> = ({
  theme,
  onToggleTheme,
}) => {
  const { claims, company, companyUser, logout } = useAuth();

  const [section, setSection] = useState<string>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);

  // Tenant-isolated live collections (ALL strictly under companies/{claims.companyId}/...)
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [designations, setDesignations] = useState<DesignationRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [users, setUsers] = useState<CompanyUserRecord[]>([]);
  const [userInvites, setUserInvites] = useState<UserInviteRecord[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [vendorInvites, setVendorInvites] = useState<VendorInviteRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplateRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [savedViews, setSavedViews] = useState<SavedViewRecord[]>([]);
  const [companyConfig, setCompanyConfig] = useState<CompanyConfigRecord | null>(null);

  const companyId = claims?.companyId || '';
  const isAdmin = claims?.role === 'company_admin';
  const isVendor = claims?.role === 'vendor_admin' || claims?.role === 'vendor_user';
  const readOnly = company ? isCompanyReadOnly(company.status) : true;
  const showOfflineDot = useOfflineIndicator(30_000);
  const [atsInitialTab, setAtsInitialTab] = useState<AtsTabId | undefined>(undefined);
  const [atsQuickSubmit, setAtsQuickSubmit] = useState(false);
  const [hrmsHirePrefill, setHrmsHirePrefill] = useState<HrmsHireCandidatePrefill | null>(null);

  // Enforce configurable inactivity timeout (default 30 mins)
  useInactivityTimeout(
    Boolean(companyId),
    companyConfig?.inactivityTimeoutMinutes || BRAND.SECURITY.DEFAULT_INACTIVITY_TIMEOUT_MINUTES,
    () => {
      void logout();
    }
  );

  // Global search keyboard shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Subscribe ONLY to paths under companies/{claims.companyId}/...
  useEffect(() => {
    if (!companyId || !companyUser) return;
    const unsubs: (() => void)[] = [];

    const listen = <T,>(path: string, setter: (items: T[]) => void, extraFilter?: ReturnType<typeof where>) => {
      const base = collection(db, path);
      const q = extraFilter ? query(base, extraFilter, limit(100)) : query(base, limit(100));
      unsubs.push(
        onSnapshot(
          q,
          (snap) => setter(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
          () => {
            // Silently ignore denied collections for lower-scope roles; rules enforce access
          }
        )
      );
    };

    listen<TaskRecord>(`companies/${companyId}/tasks`, setTasks);
    listen<DocumentRecord>(`companies/${companyId}/documents`, setDocuments);
    listen<NotificationRecord>(
      `companies/${companyId}/notifications`,
      setNotifications,
      where('recipientUid', '==', companyUser.uid)
    );
    listen<SavedViewRecord>(
      `companies/${companyId}/savedViews`,
      setSavedViews,
      where('ownerId', '==', companyUser.uid)
    );

    // Company configs
    unsubs.push(
      onSnapshot(
        query(collection(db, `companies/${companyId}/companyConfigs`), limit(1)),
        (snap) => {
          if (!snap.empty) {
            const d = snap.docs[0];
            setCompanyConfig({ ...(d.data() as CompanyConfigRecord), id: d.id });
          }
        },
        () => {}
      )
    );

    if (!isVendor) {
      listen<DepartmentRecord>(`companies/${companyId}/departments`, setDepartments);
      listen<DesignationRecord>(`companies/${companyId}/designations`, setDesignations);
      listen<TeamRecord>(`companies/${companyId}/teams`, setTeams);
      listen<CustomFieldRecord>(`companies/${companyId}/customFields`, setCustomFields);
      listen<ApprovalRecord>(`companies/${companyId}/approvals`, setApprovals);
      listen<CommentRecord>(`companies/${companyId}/comments`, setComments);
      listen<EmailTemplateRecord>(`companies/${companyId}/emailTemplates`, setEmailTemplates);
    }

    if (isAdmin) {
      listen<CompanyUserRecord>(`companies/${companyId}/users`, setUsers);
      listen<UserInviteRecord>(`companies/${companyId}/userInvites`, setUserInvites);
      listen<VendorRecord>(`companies/${companyId}/vendors`, setVendors);
      listen<VendorInviteRecord>(`companies/${companyId}/vendorInvites`, setVendorInvites);
      listen<AuditLogRecord>(`companies/${companyId}/auditLogs`, setAuditLogs);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [companyId, companyUser, isAdmin, isVendor]);

  const unreadNotifs = useMemo(() => notifications.filter((n) => !n.isRead), [notifications]);

  const visibleModules = useMemo(() => {
    if (!company || !claims || !companyUser) return [];
    return PLATFORM_MODULES.filter((mod) =>
      canAccessModule(
        company.enabledModules || [],
        {
          uid: companyUser.uid,
          role: claims.role || 'internal_user',
          companyId: claims.companyId,
          status: claims.status || 'active',
          permissions: claims.permissions || [],
        },
        mod.key
      )
    );
  }, [company, claims, companyUser]);

  const designationName = useMemo(() => {
    if (isAdmin) return 'Company Admin';
    if (isVendor) return claims?.role === 'vendor_admin' ? 'Vendor Admin' : 'Vendor User';
    const found = designations.find((d) => d.id === claims?.designationId);
    return found?.name || 'Internal Member';
  }, [isAdmin, isVendor, claims, designations]);

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const hits: { type: string; title: string; target: string }[] = [];
    tasks.forEach((t) => {
      if (t.title.toLowerCase().includes(q)) hits.push({ type: 'Task', title: t.title, target: 'tasks' });
    });
    documents.forEach((d) => {
      if (d.title.toLowerCase().includes(q)) hits.push({ type: 'Document', title: d.title, target: 'documents' });
    });
    users.forEach((u) => {
      if (u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) {
        hits.push({ type: 'User', title: `${u.name} (${u.email})`, target: 'users' });
      }
    });
    return hits.slice(0, 12);
  }, [globalSearch, tasks, documents, users]);

  if (!company || !companyUser || !claims) return null;

  const daysLeft = getDaysRemaining(company.planEndDate);
  const showExpiryWarning = daysLeft !== null && daysLeft > 0 && daysLeft <= 7;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { id: 'users', label: 'Users & Roles', icon: Users, show: isAdmin },
    { id: 'vendors', label: 'Vendors', icon: Store, show: isAdmin || isVendor },
    { id: 'tasks', label: 'Tasks & Calendar', icon: CheckSquare, show: true },
    { id: 'documents', label: 'Documents', icon: FileText, show: true },
    { id: 'approvals', label: 'Approvals', icon: ClipboardCheck, show: !isVendor },
    { id: 'custom_fields', label: 'Custom Fields', icon: Sliders, show: isAdmin },
    { id: 'import_export', label: 'Import & Export', icon: FileSpreadsheet, show: !isVendor },
    { id: 'reports', label: 'Reports', icon: BarChart3, show: !isVendor },
    { id: 'email_templates', label: 'Email Templates', icon: Mail, show: isAdmin },
    { id: 'audit_log', label: 'Audit Log', icon: History, show: isAdmin },
    { id: 'plan', label: 'Billing & Plan', icon: CreditCard, show: isAdmin },
    { id: 'integrations', label: 'API & Integrations', icon: Plug, show: isAdmin },
    { id: 'compliance', label: 'Legal & Compliance', icon: Scale, show: isAdmin },
    { id: 'support', label: 'Support', icon: LifeBuoy, show: isAdmin },
    { id: 'help_centre', label: 'Help Centre', icon: HelpCircle, show: !isVendor },
    { id: 'settings', label: 'Settings', icon: Settings, show: isAdmin },
  ].filter((i) => i.show);

  const handleMarkNotifRead = async (id: string) => {
    try {
      await updateDoc(doc(db, `companies/${companyId}/notifications/${id}`), { isRead: true });
    } catch {
      // Ignore
    }
  };

  const hasAtsAccess = visibleModules.some((m) => m.key === 'ats');
  const hasHrmsAccess = visibleModules.some((m) => m.key === 'hrms');
  const hasBdAccess = visibleModules.some((m) => m.key === 'bd');
  const hasCrmAccess = visibleModules.some((m) => m.key === 'crm');
  const hasMarketingAccess = visibleModules.some((m) => m.key === 'marketing');

  if (isVendor && company.enabledModules?.includes('ats')) {
    return (
      <VendorPortalShell
        company={company}
        claims={claims}
        currentUser={companyUser}
        readOnly={readOnly}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onLogout={() => void logout()}
      />
    );
  }

  return (
    <AtsUploadProvider
      companyId={companyId}
      claims={claims}
      currentUser={companyUser}
      readOnly={readOnly}
    >
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Header: Vakya logo & name | thin divider | Logged-in Company logo/initials & name */}
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle workspace navigation"
              className="lg:hidden rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <VakyaLogo size="sm" />
            <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 shrink-0" aria-hidden="true" />
            <CompanyBadge name={company.name} logoUrl={company.logoUrl} size="sm" />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showOfflineDot && (
              <span
                title="Offline — changes will resume when connection returns"
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/60 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
              >
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Global search (Ctrl+K)"
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search...</span>
              <kbd className="font-mono text-[10px] text-slate-400">Ctrl+K</kbd>
            </button>

            {!isVendor && !readOnly && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setQuickAddOpen((v) => !v)}
                  aria-label="Quick add menu"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Quick Add</span>
                </button>
                {quickAddOpen && (
                  <div className="absolute right-0 mt-2 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 text-xs shadow-lg z-40">
                    {hasAtsAccess && hasPermission(claims, 'ats.requirements.create') && (
                      <button
                        type="button"
                        onClick={() => {
                          setAtsInitialTab('requirements');
                          setSection('module:ats');
                          setQuickAddOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        New Requirement
                      </button>
                    )}
                    {hasAtsAccess && hasPermission(claims, 'ats.submissions.create') && (
                      <button
                        type="button"
                        onClick={() => {
                          setAtsInitialTab('submissions');
                          setAtsQuickSubmit(true);
                          setSection('module:ats');
                          setQuickAddOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Submit Candidate
                      </button>
                    )}
                    {hasAtsAccess && hasPermission(claims, 'ats.candidates.upload') && (
                      <button
                        type="button"
                        onClick={() => {
                          setAtsInitialTab('candidates');
                          setSection('module:ats');
                          setQuickAddOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Upload Resumes
                      </button>
                    )}
                    <button type="button" onClick={() => { setSection('tasks'); setQuickAddOpen(false); }} className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                      New Task
                    </button>
                    <button type="button" onClick={() => { setSection('documents'); setQuickAddOpen(false); }} className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                      Upload Document
                    </button>
                    {isAdmin && (
                      <button type="button" onClick={() => { setSection('users'); setQuickAddOpen(false); }} className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                        Invite User
                      </button>
                    )}
                    {isAdmin && (
                      <button type="button" onClick={() => { setSection('vendors'); setQuickAddOpen(false); }} className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                        Invite Vendor
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              className="relative rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifs.length > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-[#0F294A] dark:bg-sky-500 px-1.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadNotifs.length}
                </span>
              )}
            </button>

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
              onClick={() => void logout()}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Plan Expired or Approaching Expiry Notice */}
        {readOnly && (
          <div className="bg-red-50 dark:bg-red-950/60 border-t border-red-200 dark:border-red-900 px-6 py-2 text-xs text-red-800 dark:text-red-200">
            Your {company.planName} plan expired on {formatDateIndia(company.planEndDate)}. Workspace is currently in read-only mode. Contact {BRAND.DEVELOPER_NAME} to renew.
          </div>
        )}
        {!readOnly && showExpiryWarning && (
          <div className="bg-amber-50 dark:bg-amber-950/60 border-t border-amber-200 dark:border-amber-900 px-6 py-2 text-xs text-amber-900 dark:text-amber-200">
            Plan renewal reminder: {company.planName} expires in {daysLeft} day(s) ({formatDateIndia(company.planEndDate)}). Contact {BRAND.DEVELOPER_NAME} to extend.
          </div>
        )}
      </header>

      <div className="flex-1 flex">
        {/* Left Navigation + Module Switcher */}
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-0 left-0 z-40 block pt-16' : 'hidden'
          } lg:static lg:block lg:pt-0 w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shrink-0 overflow-y-auto`}
        >
          <nav className="space-y-1" aria-label="Workspace navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Module Switcher: ONLY enabled AND permitted modules appear here */}
          {visibleModules.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400">
                Enabled Modules
              </p>
              {visibleModules.map((mod) => {
                const modSection = `module:${mod.key}`;
                const active = section === modSection;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => {
                      setSection(modSection);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Briefcase className="h-3.5 w-3.5 shrink-0" />
                      {mod.shortName}
                    </span>
                    {mod.key !== 'ats' && mod.key !== 'hrms' && <span className="text-[10px] opacity-75">Soon</span>}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-2">
            <button
              type="button"
              onClick={() => setLegalDoc('about')}
              className="block hover:text-slate-900 dark:hover:text-slate-100"
            >
              About {BRAND.PRODUCT_NAME}
            </button>
            <p className="text-[11px]">{BRAND.COPYRIGHT}</p>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full min-w-0">
          {section === 'dashboard' && (
            <DashboardView
              company={company}
              companyUser={companyUser}
              claims={claims}
              designationName={designationName}
              stats={{
                usersCount: users.length || company.counts?.users || 1,
                departmentsCount: departments.length,
                designationsCount: designations.length,
                vendorsCount: vendors.length,
                tasksCount: tasks.length,
                documentsCount: documents.length,
                pendingApprovalsCount: approvals.filter((a) => a.status === 'pending').length,
              }}
              onNavigate={setSection}
            />
          )}

          {section === 'users' && isAdmin && (
            <UsersRolesView
              company={company}
              currentUid={companyUser.uid}
              readOnly={readOnly}
              users={users}
              invites={userInvites}
              departments={departments}
              designations={designations}
              teams={teams}
            />
          )}

          {section === 'vendors' && (isAdmin || isVendor) && (
            <VendorsView
              company={company}
              claims={claims}
              readOnly={readOnly}
              vendors={vendors}
              vendorInvites={vendorInvites}
            />
          )}

          {section === 'tasks' && (
            <TasksCalendarView
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              tasks={tasks}
              comments={comments}
              users={users}
              vendors={vendors}
              savedViews={savedViews}
            />
          )}

          {section === 'documents' && (
            <DocumentsView
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              maxSizeMb={companyConfig?.maxDocumentSizeMb || BRAND.SECURITY.DEFAULT_DOC_SIZE_MB}
              documents={documents}
              vendors={vendors}
            />
          )}

          {section === 'approvals' && !isVendor && (
            <ApprovalsView
              companyId={companyId}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              approvals={approvals}
            />
          )}

          {section === 'custom_fields' && isAdmin && (
            <CustomFieldsView companyId={companyId} readOnly={readOnly} fields={customFields} />
          )}

          {section === 'import_export' && !isVendor && (
            <ImportExportView company={company} claims={claims} tasks={tasks} />
          )}

          {section === 'reports' && !isVendor && (
            <ReportsView
              company={company}
              tasks={tasks}
              documentsCount={documents.length}
              approvalsCount={approvals.length}
            />
          )}

          {section === 'email_templates' && isAdmin && (
            <EmailTemplatesView company={company} readOnly={readOnly} templates={emailTemplates} />
          )}

          {section === 'audit_log' && isAdmin && <AuditLogView logs={auditLogs} />}

          {section === 'plan' && isAdmin && (
            <CompanyBillingView company={company} onOpenSupport={() => setSection('support')} />
          )}

          {section === 'integrations' && isAdmin && (
            <IntegrationsAndApiView company={company} readOnly={readOnly} />
          )}

          {section === 'compliance' && isAdmin && (
            <LegalComplianceAndTrustView
              companyId={companyId}
              companyName={company?.name || ''}
              userEmail={companyUser?.email || ''}
              userUid={companyUser?.uid || ''}
              canEditPolicies={!readOnly}
            />
          )}

          {section === 'support' && isAdmin && (
            <CompanySupportView company={company} currentUser={companyUser} />
          )}

          {section === 'help_centre' && !isVendor && <HelpCentreView />}

          {section === 'settings' && isAdmin && (
            <CompanySettingsView
              company={company}
              config={companyConfig}
              readOnly={readOnly}
              currentUser={companyUser}
            />
          )}

          {section === 'module:ats' && hasAtsAccess && (
            <AtsModuleWorkspace
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              users={users}
              teams={teams}
              vendors={vendors}
              initialTab={atsInitialTab}
              openSubmitOnMount={atsQuickSubmit}
              onConsumeQuickSubmit={() => setAtsQuickSubmit(false)}
              onHireAsEmployee={
                company.enabledModules?.includes('hrms') &&
                (isAdmin || hasPermission(claims, 'hrms.employees.create'))
                  ? (cand) => {
                      setHrmsHirePrefill(buildHireFromCandidatePrefill(cand));
                      setSection('module:hrms');
                    }
                  : undefined
              }
            />
          )}

          {section === 'module:hrms' && hasHrmsAccess && (
            <HrmsModuleWorkspace
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              departments={departments}
              designations={designations}
              companyUsers={users}
              customFields={customFields}
              hirePrefill={hrmsHirePrefill}
              onConsumeHirePrefill={() => setHrmsHirePrefill(null)}
            />
          )}

          {section === 'module:bd' && hasBdAccess && (
            <BdModuleWorkspace
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              users={users}
              designations={designations}
            />
          )}

          {section === 'module:crm' && hasCrmAccess && (
            <CrmModuleWorkspace
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              users={users}
              customFields={customFields}
            />
          )}

          {section === 'module:marketing' && hasMarketingAccess && (
            <MarketingModuleWorkspace
              company={company}
              claims={claims}
              currentUser={companyUser}
              readOnly={readOnly}
              users={users}
            />
          )}

          {section.startsWith('module:') &&
            section !== 'module:ats' &&
            section !== 'module:hrms' &&
            section !== 'module:bd' &&
            section !== 'module:crm' &&
            section !== 'module:marketing' && (
              <ModuleComingSoonView
                company={company}
                moduleKey={section.replace('module:', '') as PlatformModuleKey}
              />
            )}
        </main>
      </div>

      {/* Global Search Modal (Ctrl+K) */}
      <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title={`Search ${company.name}`}>
        <div className="space-y-4">
          <input
            type="search"
            autoFocus
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search your visible tasks, documents, and directory..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
          />
          {globalSearch.trim() ? (
            searchResults.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">No matching records in your scope.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {searchResults.map((hit, idx) => (
                  <button
                    key={`${hit.title}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSection(hit.target);
                      setSearchOpen(false);
                    }}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800 px-2 rounded"
                  >
                    <span className="font-medium">{hit.title}</span>
                    <span className="text-slate-500">{hit.type}</span>
                  </button>
                ))}
              </div>
            )
          ) : (
            <p className="text-xs text-slate-500">
              Search runs strictly inside {company.name}&apos;s isolated workspace.
            </p>
          )}
        </div>
      </Modal>

      {/* Notification Centre Modal */}
      <Modal open={notifOpen} onClose={() => setNotifOpen(false)} title="Notification Centre">
        <div className="space-y-3 text-xs">
          {notifications.length === 0 ? (
            <p className="py-6 text-center text-slate-500">You are all caught up. No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-3.5 ${
                  n.isRead
                    ? 'border-slate-200 dark:border-slate-800 opacity-75'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900 dark:text-slate-100">{n.title}</strong>
                  {!n.isRead && (
                    <button type="button" onClick={() => void handleMarkNotifRead(n.id)} className="text-[#1D4ED8] dark:text-sky-400 hover:underline">
                      Mark read
                    </button>
                  )}
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-400">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </Modal>

      <LegalAndAboutModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
      </div>
    </AtsUploadProvider>
  );
};

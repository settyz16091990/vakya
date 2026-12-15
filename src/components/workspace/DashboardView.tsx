import React from 'react';
import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { PLATFORM_MODULES, type PlatformModuleKey } from '../../config/brand';
import { formatDateIndia, formatIndianNumber } from '../../lib/indiaFormat';
import { canAccessModule } from '../../lib/permissions';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface DashboardViewProps {
  company: CompanyRecord;
  companyUser: CompanyUserRecord;
  claims: AuthClaims;
  designationName: string;
  stats: {
    usersCount: number;
    departmentsCount: number;
    designationsCount: number;
    vendorsCount: number;
    tasksCount: number;
    documentsCount: number;
    pendingApprovalsCount: number;
  };
  onNavigate: (section: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  company,
  companyUser,
  claims,
  designationName,
  stats,
  onNavigate,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const isVendor = claims.role === 'vendor_admin' || claims.role === 'vendor_user';

  const checklistItems = [
    {
      id: 'logo',
      label: 'Add your company logo and GST details',
      done: Boolean(company.logoUrl),
      action: () => onNavigate('settings'),
      cta: 'Company Settings',
    },
    {
      id: 'designations',
      label: 'Review departments, designations, and visibility scopes',
      done: stats.designationsCount > 0,
      action: () => onNavigate('users'),
      cta: 'Configure Roles',
    },
    {
      id: 'users',
      label: 'Invite your first team member',
      done: stats.usersCount > 1,
      action: () => onNavigate('users'),
      cta: 'Invite Users',
    },
    {
      id: 'vendors',
      label: 'Invite an external vendor via VMS link',
      done: stats.vendorsCount > 0,
      action: () => onNavigate('vendors'),
      cta: 'Manage Vendors',
    },
    {
      id: 'modules',
      label: 'Confirm enabled subscription modules',
      done: (company.enabledModules?.length || 0) > 0,
      action: () => onNavigate('plan'),
      cta: 'View My Plan',
    },
  ];

  const completedSteps = checklistItems.filter((i) => i.done).length;
  const progressPct = Math.round((completedSteps / checklistItems.length) * 100);

  const visibleModules = PLATFORM_MODULES.filter((mod) =>
    canAccessModule(
      company.enabledModules || [],
      {
        uid: companyUser.uid,
        role: claims.role || 'internal_user',
        companyId: claims.companyId,
        status: claims.status || 'active',
        permissions: claims.permissions || [],
      },
      mod.key as PlatformModuleKey
    )
  );

  return (
    <div className="space-y-8">
      {/* Required Banner: [Company Name] Dashboard with user's name and designation */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {company.name} Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {companyUser.name} · {designationName} · Scope:{' '}
            <span className="capitalize font-medium text-slate-800 dark:text-slate-200">
              {(claims.visibilityScope || 'own').replace('_', ' ')}
            </span>
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 md:text-right space-y-0.5">
          <p>
            Plan: <strong className="text-slate-800 dark:text-slate-200">{company.planName}</strong> ({company.status})
          </p>
          <p className="tabular-nums">
            Valid until: {formatDateIndia(company.planEndDate)}
          </p>
        </div>
      </section>

      {/* Guided Onboarding Checklist (Company Admin Only) */}
      {isAdmin && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                Workspace Onboarding Checklist
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your company starts completely clean. Complete these steps to prepare {company.name} for daily operations.
              </p>
            </div>
            <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {completedSteps} of {checklistItems.length} complete ({progressPct}%)
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div
              className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {checklistItems.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="h-4 w-4 text-slate-300 dark:text-slate-600 shrink-0" />
                  )}
                  <span
                    className={`text-sm ${
                      item.done
                        ? 'text-slate-500 dark:text-slate-400 line-through'
                        : 'text-slate-800 dark:text-slate-200 font-medium'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={item.action}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                >
                  {item.cta}
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Workspace Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {!isVendor && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Active Users</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums">
              {formatIndianNumber(stats.usersCount)}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {' '}/ {formatIndianNumber(company.limits?.users || 0)}
              </span>
            </p>
          </div>
        )}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Visible Tasks</p>
          <p className="mt-1 text-2xl font-display font-bold tabular-nums">{formatIndianNumber(stats.tasksCount)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Documents</p>
          <p className="mt-1 text-2xl font-display font-bold tabular-nums">{formatIndianNumber(stats.documentsCount)}</p>
        </div>
        {!isVendor && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending Approvals</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums">
              {formatIndianNumber(stats.pendingApprovalsCount)}
            </p>
          </div>
        )}
      </section>

      {/* Enabled Modules (Coming Soon Placeholders Controlled by Plan + Permissions) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Subscribed Business Modules
          </h2>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('plan')}
              className="text-xs font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
            >
              View plan entitlements
            </button>
          )}
        </div>

        {visibleModules.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No business modules are currently assigned to your role
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isAdmin
                ? 'Contact Jashwantech to enable ATS, HRMS, BD, CRM, or Digital Marketing on your plan.'
                : 'Your Company Admin controls which enabled modules are visible to your designation.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleModules.map((mod) => (
              <button
                key={mod.key}
                type="button"
                onClick={() => onNavigate(`module:${mod.key}`)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                    {mod.name}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Coming soon
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {mod.description}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

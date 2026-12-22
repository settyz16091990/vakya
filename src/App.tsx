import React, { useMemo, useState } from 'react';
import { MailCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import { BRAND } from './config/brand';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useTheme } from './hooks/useTheme';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, VakyaLogo } from './components/BrandPrimitives';
import { CookieNoticeBanner, PWAInstallBanner } from './components/CookieNoticeBanner';
import { LoginView } from './components/auth/LoginView';
import { RegisterCompanyView } from './components/auth/RegisterCompanyView';
import { InviteJoinView } from './components/auth/InviteJoinView';
import { SuperAdminConsole } from './components/superadmin/SuperAdminConsole';
import { CompanyAppShell } from './components/workspace/CompanyAppShell';

function parseInviteParams() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const inviteToken = params.get('invite');
  const vmsToken = params.get('vms');
  const company = params.get('company') || 'Your Organization';
  const email = params.get('email') || '';
  const expired = params.get('expired') === '1';

  if (inviteToken) {
    return { mode: 'user_invite' as const, token: inviteToken, companyName: company, invitedEmail: email, expired };
  }
  if (vmsToken) {
    return { mode: 'vendor_vms' as const, token: vmsToken, companyName: company, invitedEmail: email, expired };
  }
  return null;
}

const VakyaRouter: React.FC = () => {
  const { gate, firebaseUser, blockReason, logout, refreshClaims, resendVerification } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [publicScreen, setPublicScreen] = useState<'login' | 'register'>('login');
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  const inviteContext = useMemo(() => parseInviteParams(), []);

  // Invited users and vendors go directly to their company's join/VMS screen and NEVER see "Register your company"
  if (inviteContext && !inviteDismissed && gate === 'unauthenticated') {
    return (
      <InviteJoinView
        mode={inviteContext.mode}
        token={inviteContext.token}
        companyName={inviteContext.companyName}
        invitedEmail={inviteContext.invitedEmail}
        expired={inviteContext.expired}
        onGoToLogin={() => {
          setInviteDismissed(true);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (gate === 'loading') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <VakyaLogo size="lg" showByline={true} />
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Verifying workspace session...
        </p>
      </div>
    );
  }

  if (gate === 'unauthenticated') {
    return publicScreen === 'register' ? (
      <RegisterCompanyView
        onBackToLogin={() => setPublicScreen('login')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    ) : (
      <LoginView
        onOpenRegister={() => setPublicScreen('register')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (gate === 'email_unverified') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
            <MailCheck className="h-6 w-6 text-amber-700 dark:text-amber-400" />
          </div>
          <h1 className="text-xl font-display font-bold">Verify your email address</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            We sent a verification link to <strong>{firebaseUser?.email}</strong>. You must verify your email before accessing {BRAND.PRODUCT_NAME}.
          </p>
          {verifyFeedback && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{verifyFeedback}</p>
          )}
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              onClick={() => void refreshClaims()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294A] py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B]"
            >
              <RefreshCw className="h-4 w-4" />
              I have verified my email
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await resendVerification();
                setVerifyFeedback(res.message);
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Resend verification email
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="text-xs text-slate-500 hover:underline pt-1"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gate === 'pending_approval' || gate === 'missing_claims' || gate === 'account_blocked') {
    const heading =
      gate === 'pending_approval'
        ? 'Company Approval Pending'
        : gate === 'missing_claims'
          ? 'Please sign in again'
          : 'Workspace Access Unavailable';

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
            <ShieldAlert className="h-6 w-6 text-slate-700 dark:text-slate-300" />
          </div>
          <h1 className="text-xl font-display font-bold">{heading}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {blockReason || 'Your session cannot be verified for a company workspace. Please sign in again.'}
          </p>
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              onClick={() => void refreshClaims()}
              className="rounded-lg bg-[#0F294A] py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B]"
            >
              Refresh status
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Sign out
            </button>
          </div>
          <p className="text-[11px] text-slate-400 pt-2">
            {BRAND.PRODUCT_NAME} {BRAND.DEVELOPER_BYLINE} · {BRAND.COPYRIGHT}
          </p>
        </div>
      </div>
    );
  }

  if (gate === 'super_admin') {
    return <SuperAdminConsole theme={theme} onToggleTheme={toggleTheme} />;
  }

  return <CompanyAppShell theme={theme} onToggleTheme={toggleTheme} />;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <VakyaRouter />
        <OfflineIndicator />
        <PWAInstallBanner />
        <CookieNoticeBanner />
      </AuthProvider>
    </ErrorBoundary>
  );
}

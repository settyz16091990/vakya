import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { useAuth } from '../../context/AuthContext';
import { isValidEmail, normalizeEmail } from '../../lib/indiaFormat';
import {
  checkLoginLocked,
  evaluateLoginAttempt,
  type AuthRateLimitState,
} from '../../lib/launchHardeningEngine';
import { PWAInstallButton, VakyaLogo } from '../BrandPrimitives';
import { LegalAndAboutModal, type LegalDocType } from './LegalAndAboutModal';

const LOGIN_RL_KEY = 'vakya_login_guard';
function readLoginGuard(): AuthRateLimitState | null {
  try {
    const raw = window.sessionStorage.getItem(LOGIN_RL_KEY);
    return raw ? (JSON.parse(raw) as AuthRateLimitState) : null;
  } catch {
    return null;
  }
}
function saveLoginGuard(state: AuthRateLimitState | null) {
  try {
    if (!state) window.sessionStorage.removeItem(LOGIN_RL_KEY);
    else window.sessionStorage.setItem(LOGIN_RL_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

interface LoginViewProps {
  onOpenRegister: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onOpenRegister,
  theme,
  onToggleTheme,
}) => {
  const { signIn, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    const lockCheck = checkLoginLocked(readLoginGuard(), Date.now());
    if (lockCheck.locked) {
      const mins = Math.max(1, Math.ceil(lockCheck.retryAfterSeconds / 60));
      setError(`Too many sign-in attempts. Please wait about ${mins} minute(s) before trying again.`);
      return;
    }

    setLoading(true);
    const res = await signIn(normalized, password);
    setLoading(false);
    const evalRes = evaluateLoginAttempt(readLoginGuard(), Date.now(), !res.ok);
    saveLoginGuard(evalRes.nextState);
    if (!res.ok) {
      if (!evalRes.allowed) {
        const mins = Math.max(1, Math.ceil(evalRes.retryAfterSeconds / 60));
        setError(`Too many failed attempts. Sign-in is paused for ${mins} minute(s) to protect your account.`);
      } else if (res.error) {
        setError(res.error);
      }
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      setError('Please enter the email address linked to your account.');
      return;
    }

    setLoading(true);
    const res = await requestPasswordReset(normalized);
    setLoading(false);
    if (res.ok) setNotice(res.message);
    else setError(res.message);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: Brand — Utility Actions */}
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sm:gap-6">
          <VakyaLogo size="md" showByline={true} />
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenRegister}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 sm:px-4 py-2 text-xs font-medium text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              Register your company
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 sm:py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left editorial column (below sign-in card on mobile so login is above the fold) */}
        <section className="order-2 lg:order-1 lg:col-span-6 space-y-6">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {BRAND.PRODUCT_NAME} · {BRAND.DEVELOPER_BYLINE} · Built for Indian Enterprises
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-display font-bold tracking-tight leading-[1.15] text-slate-900 dark:text-slate-50">
            One private workspace for every department, role, and partner.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
            Run recruitment, people operations, business development, sales, and vendor collaboration on a strictly isolated multi-tenant platform tailored for India.
          </p>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <dt className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Strict company isolation
              </dt>
              <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Every company starts completely empty with its own isolated database subtree, files, and server-verified claims.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Granular roles &amp; scopes
              </dt>
              <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Enforce Own, Team, Department, or All-company visibility scopes and sensitive field permissions at the database layer.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                India-ready defaults
              </dt>
              <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                INR lakh and crore formatting, IST timestamps, DD-MMM-YYYY dates, GST fields, and DPDP consent readiness.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Modular SaaS suite
              </dt>
              <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Activate ATS, HRMS, Business Development, CRM, or Digital Marketing modules as your company grows.
              </dd>
            </div>
          </dl>
        </section>

        {/* Right flat login panel */}
        <section className="order-1 lg:order-2 lg:col-span-6 lg:pl-8">
          <div className="w-full max-w-md mx-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                {mode === 'login' ? `Sign in to ${BRAND.PRODUCT_NAME}` : 'Reset your password'}
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {mode === 'login'
                  ? 'Use your verified work email ID and password.'
                  : 'Enter your work email ID to receive a secure password reset link.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-800 dark:text-red-200"
              >
                {error}
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="mb-5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
              >
                {notice}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Work Email ID
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.in"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1D4ED8] dark:focus:border-sky-400"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1D4ED8] dark:focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#0F294A] dark:bg-sky-600 py-2.5 px-4 text-sm font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-60 transition-colors"
                >
                  {loading ? 'Signing in...' : 'Sign in'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleReset} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Work Email ID
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.in"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#0F294A] dark:bg-sky-600 py-2.5 px-4 text-sm font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-60 transition-colors"
                >
                  {loading ? 'Sending reset link...' : 'Send password reset link'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('login');
                  }}
                  className="w-full text-center text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  Back to sign in
                </button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  Email ID and password authentication only. Email verification is required before accessing any workspace.
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Setting up a new organization?{' '}
                <button
                  type="button"
                  onClick={onOpenRegister}
                  className="font-semibold text-[#1D4ED8] dark:text-sky-400 hover:underline"
                >
                  Register your company
                </button>
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {BRAND.PRODUCT_NAME} {BRAND.DEVELOPER_BYLINE} · {BRAND.COPYRIGHT}
          </span>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setLegalDoc('terms')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Terms of Service
            </button>
            <button type="button" onClick={() => setLegalDoc('privacy')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Privacy Policy (DPDP)
            </button>
            <button type="button" onClick={() => setLegalDoc('about')} className="hover:text-slate-900 dark:hover:text-slate-100">
              About {BRAND.PRODUCT_NAME}
            </button>
          </div>
        </div>
      </footer>

      <LegalAndAboutModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
};

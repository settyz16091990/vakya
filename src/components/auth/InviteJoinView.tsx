import React, { useState } from 'react';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { Check, Clock } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { auth } from '../../lib/firebase';
import {
  isValidEmail,
  normalizeEmail,
  validateGSTIN,
  validateStrongPassword,
} from '../../lib/indiaFormat';
import { getFriendlyAuthError } from '../../lib/permissions';
import { CompanyBadge, VakyaLogo } from '../BrandPrimitives';

interface InviteJoinViewProps {
  mode: 'user_invite' | 'vendor_vms';
  token: string;
  companyName: string;
  companyLogo?: string;
  invitedEmail?: string;
  expired?: boolean;
  onGoToLogin: () => void;
}

/**
 * Dedicated Join / Vendor VMS landing flow.
 * STRICT RULE: Invited users and vendors NEVER see "Register your company".
 */
export const InviteJoinView: React.FC<InviteJoinViewProps> = ({
  mode,
  token,
  companyName,
  companyLogo,
  invitedEmail = '',
  expired = false,
  onGoToLogin,
}) => {
  const [name, setName] = useState('');
  const [vendorOrgName, setVendorOrgName] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [newInviteRequested, setNewInviteRequested] = useState(false);

  const pwCheck = validateStrongPassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normEmail = normalizeEmail(email);

    if (mode === 'vendor_vms' && vendorOrgName.trim().length < 2) {
      setError('Please enter your vendor organization name.');
      return;
    }
    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!isValidEmail(normEmail)) {
      setError('Please enter the invited email address.');
      return;
    }
    if (mode === 'vendor_vms' && !validateGSTIN(gstNumber)) {
      setError('Please enter a valid 15-character GSTIN or leave it blank.');
      return;
    }
    if (!pwCheck.valid) {
      setError(pwCheck.errors[0]);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, normEmail, password);
      await sendEmailVerification(cred.user);
      setCompleted(true);
    } catch (err: unknown) {
      setError(getFriendlyAuthError((err as { code?: string })?.code || ''));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-4xl px-6 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <VakyaLogo size="md" />
            <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
            <CompanyBadge name={companyName} logoUrl={companyLogo} />
          </div>
          <button
            type="button"
            onClick={onGoToLogin}
            className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
          >
            Sign in
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
          {expired ? (
            <div className="text-center space-y-4">
              <div className="mx-auto h-11 w-11 rounded-full bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
                <Clock className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              </div>
              <h1 className="text-lg font-display font-bold">Invitation link expired</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Single-use invitation links for <strong>{companyName}</strong> expire after {BRAND.SECURITY.INVITE_EXPIRY_DAYS} days for security.
              </p>
              {newInviteRequested ? (
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  Request noted. Please notify your administrator at {companyName} to resend a fresh invitation link.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setNewInviteRequested(true)}
                  className="w-full rounded-lg bg-[#0F294A] py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B]"
                >
                  Request a new invitation
                </button>
              )}
            </div>
          ) : completed ? (
            <div className="text-center space-y-4">
              <div className="mx-auto h-11 w-11 rounded-full bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
                <Check className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
              </div>
              <h1 className="text-lg font-display font-bold">
                {mode === 'vendor_vms' ? 'Vendor registration submitted' : `Welcome to ${companyName}`}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {mode === 'vendor_vms'
                  ? `Please verify your email address. Once verified, the ${companyName} Company Admin will review and approve your vendor account.`
                  : `Please verify your email address using the link we sent to ${normalizeEmail(email)}, then sign in to go straight to the ${companyName} dashboard.`}
              </p>
              <button
                type="button"
                onClick={onGoToLogin}
                className="w-full rounded-lg bg-[#0F294A] py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B]"
              >
                Continue to sign in
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="mb-4">
                <h1 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                  {mode === 'vendor_vms'
                    ? `Vendor Registration — ${companyName}`
                    : `Join ${companyName}`}
                </h1>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'vendor_vms'
                    ? 'Complete your vendor profile. Your account will be scoped exclusively to what this company shares with you.'
                    : 'Set your password to activate your account and enter your workspace.'}
                </p>
              </div>

              {error && (
                <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200">
                  {error}
                </div>
              )}

              {mode === 'vendor_vms' && (
                <div>
                  <label htmlFor="vms-org" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vendor Organization Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="vms-org"
                    type="text"
                    required
                    value={vendorOrgName}
                    onChange={(e) => setVendorOrgName(e.target.value)}
                    placeholder="Your staffing or partner firm name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label htmlFor="inv-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Your Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="inv-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="inv-email" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Invited Email ID <span className="text-red-600">*</span>
                </label>
                <input
                  id="inv-email"
                  type="email"
                  required
                  readOnly={Boolean(invitedEmail)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.in"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm read-only:bg-slate-100 dark:read-only:bg-slate-800"
                />
              </div>

              {mode === 'vendor_vms' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="vms-phone" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Phone
                    </label>
                    <input
                      id="vms-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="vms-gst" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      GSTIN (optional)
                    </label>
                    <input
                      id="vms-gst"
                      type="text"
                      maxLength={15}
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                      placeholder="29ABCDE..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="inv-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Create Password <span className="text-red-600">*</span>
                </label>
                <input
                  id="inv-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 10 characters"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="inv-confirm" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Password <span className="text-red-600">*</span>
                </label>
                <input
                  id="inv-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {token ? `Single-use invitation linked exclusively to ${companyName}.` : ''}
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#0F294A] dark:bg-sky-600 py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-60"
              >
                {submitting
                  ? 'Creating account...'
                  : mode === 'vendor_vms'
                    ? 'Submit vendor registration'
                    : `Join ${companyName}`}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-3.5 text-center text-xs text-slate-500 dark:text-slate-400">
        {BRAND.PRODUCT_NAME} {BRAND.DEVELOPER_BYLINE} · {BRAND.COPYRIGHT}
      </footer>
    </div>
  );
};

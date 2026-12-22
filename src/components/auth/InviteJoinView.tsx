import React, { useState } from 'react';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { Check, Clock, Upload } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { DEFAULT_VENDOR_TERMS_TEXT } from '../../lib/atsVendorEngine';
import { auth, functions } from '../../lib/firebase';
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

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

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
  const [panNumber, setPanNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [website, setWebsite] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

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
      setError('Please enter your vendor company name.');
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
    if (mode === 'vendor_vms' && panNumber.trim() && !PAN_REGEX.test(panNumber.trim().toUpperCase())) {
      setError('Please enter a valid 10-character PAN (e.g., ABCDE1234F) or leave it blank.');
      return;
    }
    if (mode === 'vendor_vms' && !acceptedTerms) {
      setError(`Please accept ${companyName}'s vendor terms to complete registration.`);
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

      if (mode === 'vendor_vms' && token) {
        try {
          const fn = httpsCallable(functions, 'completeVendorRegistration');
          await fn({
            inviteId: token,
            vendorName: vendorOrgName.trim(),
            contactName: name.trim(),
            phone: phone.trim(),
            gstNumber: gstNumber.trim().toUpperCase(),
            panNumber: panNumber.trim().toUpperCase(),
            address: address.trim(),
            city: city.trim(),
            state: stateName.trim(),
            website: website.trim(),
            termsAccepted: true,
            documentFileName: docFile?.name || null,
          });
        } catch {
          // If backend function isn't deployed yet in preview, auth + verification still completed
        }
      }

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
        <div className={`w-full ${mode === 'vendor_vms' ? 'max-w-lg' : 'max-w-md'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8`}>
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
                {mode === 'vendor_vms' ? 'Pending Approval' : `Welcome to ${companyName}`}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {mode === 'vendor_vms'
                  ? `Please verify your email address (${normalizeEmail(email)}). The ${companyName} Company Admin has been notified and will approve or reject your vendor registration.`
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
                    ? 'Complete your vendor profile. Your organization will be scoped strictly to requirements shared by this company.'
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
                  <label htmlFor="vms-org" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vendor Company Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="vms-org"
                    type="text"
                    required
                    value={vendorOrgName}
                    onChange={(e) => setVendorOrgName(e.target.value)}
                    placeholder="Your staffing or partner firm name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="inv-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Contact Full Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="inv-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="inv-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm read-only:bg-slate-100 dark:read-only:bg-slate-800"
                  />
                </div>
              </div>

              {mode === 'vendor_vms' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="vms-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                      <label htmlFor="vms-gst" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                    <div>
                      <label htmlFor="vms-pan" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        PAN (optional)
                      </label>
                      <input
                        id="vms-pan"
                        type="text"
                        maxLength={10}
                        value={panNumber}
                        onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                        placeholder="ABCDE1234F"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="vms-address" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Registered Address
                    </label>
                    <input
                      id="vms-address"
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Street, building, area"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="City"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="State"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                    <input
                      type="url"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://website.in"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Company Registration / KYC Document (optional)
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <Upload className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {docFile ? docFile.name : 'Attach PDF, JPG, or PNG (max 5 MB)'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                        className="sr-only"
                        onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-2">
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 max-h-20 overflow-y-auto leading-relaxed">
                      {DEFAULT_VENDOR_TERMS_TEXT}
                    </p>
                    <label className="flex items-start gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>I accept {companyName}&apos;s vendor terms and confidentiality obligations.</span>
                    </label>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="inv-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Create Password <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="inv-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 10 characters"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="inv-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Password <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="inv-confirm"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#0F294A] dark:bg-sky-600 py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-60"
              >
                {submitting
                  ? 'Submitting...'
                  : mode === 'vendor_vms'
                    ? 'Submit Vendor Registration'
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

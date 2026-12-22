import React, { useEffect, useRef, useState } from 'react';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs } from 'firebase/firestore';
import { ArrowLeft, Check, Moon, Sun, Upload, ZoomIn } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { auth, db, functions } from '../../lib/firebase';
import { INDUSTRY_PACKS } from '../../lib/industryPacks';
import {
  isValidEmail,
  normalizeEmail,
  validateGSTIN,
  validateStrongPassword,
} from '../../lib/indiaFormat';
import { getFriendlyAuthError } from '../../lib/permissions';
import { evaluateRegistrationBotGuard } from '../../lib/launchHardeningEngine';
import type { IndustryPackTemplate } from '../../types/vakya';
import { VakyaLogo } from '../BrandPrimitives';
import { LegalAndAboutModal, type LegalDocType } from './LegalAndAboutModal';

const COMPANY_TYPES = [
  'Private Limited',
  'Public Limited',
  'LLP',
  'Partnership Firm',
  'Sole Proprietorship',
  'Startup (DPIIT)',
  'NGO / Trust',
];

const COMPANY_SIZES = ['1–10 employees', '11–50 employees', '51–200 employees', '201–500 employees', '500+ employees'];

const INDIAN_STATES = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Delhi NCR', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan', 'Tamil Nadu',
  'Telangana', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Other',
];

interface RegisterCompanyViewProps {
  onBackToLogin: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const RegisterCompanyView: React.FC<RegisterCompanyViewProps> = ({
  onBackToLogin,
  theme,
  onToggleTheme,
}) => {
  const [packs, setPacks] = useState<IndustryPackTemplate[]>([...INDUSTRY_PACKS]);
  const [companyName, setCompanyName] = useState('');
  const [companyType, setCompanyType] = useState(COMPANY_TYPES[0]);
  const [companySize, setCompanySize] = useState(COMPANY_SIZES[1]);
  const [industryPackId, setIndustryPackId] = useState(INDUSTRY_PACKS[0].packId);
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('Karnataka');
  const [country, setCountry] = useState('India');
  const [phone, setPhone] = useState('');
  const [gstNumber, setGstNumber] = useState('');

  // Logo upload + square crop preview (PNG, JPG, SVG up to 1 MB)
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoZoom, setLogoZoom] = useState(1);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin contact & credentials
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);
  const [botTrap, setBotTrap] = useState('');
  const formOpenedAtRef = useRef<number>(Date.now());

  // Load any custom industry packs stored in Firestore `/industryPacks` without code changes
  useEffect(() => {
    let active = true;
    getDocs(collection(db, 'industryPacks'))
      .then((snap) => {
        if (!active || snap.empty) return;
        const remote = snap.docs.map((d) => d.data() as IndustryPackTemplate);
        if (remote.length > 0) setPacks(remote);
      })
      .catch(() => {
        // Use bundled read-only catalog if Firestore industryPacks is not yet populated
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedPack = packs.find((p) => p.packId === industryPackId) || packs[0];
  const pwCheck = validateStrongPassword(password);

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/svg+xml'];
    if (!allowedTypes.includes(file.type)) {
      setLogoError('Please upload a PNG, JPG, or SVG image file.');
      return;
    }
    if (file.size > BRAND.SECURITY.MAX_LOGO_SIZE_BYTES) {
      setLogoError('Logo file size must be 1 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoPreview(reader.result);
        setLogoZoom(1);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (companyName.trim().length < 2) {
      setError('Please enter your company name.');
      return;
    }
    if (!city.trim() || !address.trim()) {
      setError('Please enter your company address and city.');
      return;
    }
    if (phone.trim().length < 8) {
      setError('Please enter a valid company phone number.');
      return;
    }
    if (!validateGSTIN(gstNumber)) {
      setError('Please enter a valid 15-character Indian GSTIN or leave it blank.');
      return;
    }
    if (contactName.trim().length < 2) {
      setError('Please enter the primary administrator full name.');
      return;
    }
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      setError('Please enter a valid work email address.');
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
    if (!dpdpConsent) {
      setError('Please review and accept the India DPDP data processing consent notice to continue.');
      return;
    }

    const botCheck = evaluateRegistrationBotGuard({
      honeypotValue: botTrap,
      formOpenedAtMs: formOpenedAtRef.current,
      submittedAtMs: Date.now(),
      companyName: companyName.trim(),
      address: address.trim(),
    });
    if (!botCheck.allowed) {
      setError('Please wait a moment, review your details, and submit again.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      await sendEmailVerification(cred.user);

      // Submit company registration via Cloud Function (sets pending_approval status & claims)
      try {
        const submitReg = httpsCallable(functions, 'submitCompanyRegistration');
        await submitReg({
          name: companyName.trim(),
          companyType,
          companySize,
          industryPackId,
          website: website.trim(),
          address: address.trim(),
          city: city.trim(),
          state: stateName,
          country: country.trim() || 'India',
          phone: phone.trim(),
          gstNumber: gstNumber.trim().toUpperCase(),
          contactName: contactName.trim(),
          dpdpConsentAccepted: true,
          botTrap,
        });
      } catch {
        // Cloud Functions may not yet be deployed on Starter Tier projects; email verification still completed
      }

      setSubmittedEmail(normalizedEmail);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      setError(getFriendlyAuthError(code));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-5xl px-6 py-3.5 flex items-center justify-between gap-4">
          <VakyaLogo size="md" showByline={true} />
          <div className="flex items-center gap-3">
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
              onClick={onBackToLogin}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to sign in
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-6 py-10">
        {submittedEmail ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 max-w-xl mx-auto text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-full bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
              <Check className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
            </div>
            <h1 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
              Registration submitted — verify your email
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              We sent a verification link to <strong>{submittedEmail}</strong>. Once verified, your company status is{' '}
              <strong>Pending Approval</strong>. Your workspace will open as soon as {BRAND.DEVELOPER_NAME} approves your account and assigns your modules.
            </p>
            <button
              type="button"
              onClick={onBackToLogin}
              className="mt-2 inline-flex items-center justify-center rounded-lg bg-[#0F294A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#173B6B]"
            >
              Return to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-8" noValidate>
            <div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-slate-100">
                Register your company on {BRAND.PRODUCT_NAME}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Your organization will start with a completely clean, isolated workspace tailored to your industry after email verification and approval by {BRAND.DEVELOPER_NAME}.
              </p>
            </div>

            {/* Invisible bot-trap field for automated spam prevention */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="reg-company-code-trap">Leave this field blank</label>
              <input
                id="reg-company-code-trap"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={botTrap}
                onChange={(e) => setBotTrap(e.target.value)}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-800 dark:text-red-200"
              >
                {error}
              </div>
            )}

            {/* Section 1: Company Profile */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                01. Company Profile &amp; Industry Pack
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label htmlFor="reg-company-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-company-name"
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g., Kaveri Talent Services Pvt Ltd"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-company-type" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company Type
                  </label>
                  <select
                    id="reg-company-type"
                    value={companyType}
                    onChange={(e) => setCompanyType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  >
                    {COMPANY_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-company-size" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company Size
                  </label>
                  <select
                    id="reg-company-size"
                    value={companySize}
                    onChange={(e) => setCompanySize(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  >
                    {COMPANY_SIZES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="reg-industry" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Industry Pack <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="reg-industry"
                    value={industryPackId}
                    onChange={(e) => setIndustryPackId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  >
                    {packs.map((pack) => (
                      <option key={pack.packId} value={pack.packId}>
                        {pack.name}
                      </option>
                    ))}
                  </select>
                  {selectedPack && (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {selectedPack.description} Pre-fills {selectedPack.departments.length} departments and{' '}
                      {selectedPack.designations.length} editable designations into your private workspace.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-website" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Website (optional)
                  </label>
                  <input
                    id="reg-website"
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://company.in"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-gst" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    GSTIN (optional)
                  </label>
                  <input
                    id="reg-gst"
                    type="text"
                    maxLength={15}
                    value={gstNumber}
                    onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                    placeholder="29ABCDE1234F1Z5"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                  />
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="reg-address" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Registered Address <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-address"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street address, building, area"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-city" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    City <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bengaluru"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-state" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    State
                  </label>
                  <select
                    id="reg-state"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-country" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Country
                  </label>
                  <input
                    id="reg-country"
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-phone" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Logo Upload with Preview & Crop Zoom */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Company Logo (PNG, JPG, or SVG · Max 1 MB)
                </p>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                  <div className="h-20 w-20 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden flex items-center justify-center shrink-0">
                    {logoPreview ? (
                      <img
                        src={logoPreview}
                        alt="Company logo preview"
                        style={{ transform: `scale(${logoZoom})` }}
                        className="h-full w-full object-cover transition-transform"
                      />
                    ) : (
                      <span className="text-xs font-medium text-slate-400">Preview</span>
                    )}
                  </div>
                  <div className="space-y-2 flex-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml"
                      onChange={handleLogoChange}
                      className="hidden"
                      aria-label="Upload company logo"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {logoPreview ? 'Replace logo' : 'Upload logo'}
                      </button>
                      {logoPreview && (
                        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                          <ZoomIn className="h-3.5 w-3.5" />
                          Crop zoom
                          <input
                            type="range"
                            min={1}
                            max={2}
                            step={0.05}
                            value={logoZoom}
                            onChange={(e) => setLogoZoom(Number(e.target.value))}
                            className="w-24"
                          />
                        </label>
                      )}
                    </div>
                    {logoError && <p className="text-xs text-red-600 dark:text-red-400">{logoError}</p>}
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Company Admin Account */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                02. Company Administrator Account
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-contact-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Contact Person (Company Admin) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-contact-name"
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Work Email ID <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@company.in"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Password <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 10 characters"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Password <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-confirm-password"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              {password.length > 0 && (
                <div className="text-xs space-y-1 text-slate-600 dark:text-slate-400">
                  <p className="font-medium">
                    Password strength: <span className="tabular-nums">{pwCheck.score}/5</span>
                  </p>
                  {pwCheck.errors.map((eMsg) => (
                    <p key={eMsg} className="text-amber-700 dark:text-amber-400">
                      • {eMsg}
                    </p>
                  ))}
                </div>
              )}

              {/* India DPDP Consent Notice */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dpdpConsent}
                    onChange={(e) => setDpdpConsent(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0F294A]"
                  />
                  <span>
                    In accordance with India&apos;s Digital Personal Data Protection (DPDP) Act, I consent to{' '}
                    {BRAND.PRODUCT_NAME} ({BRAND.DEVELOPER_BYLINE}) processing these company and contact details solely to provision and administer our isolated workspace, and I accept the{' '}
                    <button
                      type="button"
                      onClick={() => setLegalDoc('terms')}
                      className="text-[#1D4ED8] dark:text-sky-400 underline"
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => setLegalDoc('privacy')}
                      className="text-[#1D4ED8] dark:text-sky-400 underline"
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </label>
              </div>
            </section>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onBackToLogin}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#173B6B] dark:hover:bg-sky-500 disabled:opacity-60"
              >
                {submitting ? 'Submitting registration...' : 'Submit company registration'}
              </button>
            </div>
          </form>
        )}
      </main>

      <LegalAndAboutModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
};

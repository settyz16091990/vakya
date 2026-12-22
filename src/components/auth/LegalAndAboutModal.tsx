import React from 'react';
import { Modal } from '../Modal';
import { BRAND } from '../../config/brand';

export type LegalDocType = 'terms' | 'privacy' | 'about' | null;

export const LegalAndAboutModal: React.FC<{
  docType: LegalDocType;
  onClose: () => void;
}> = ({ docType, onClose }) => {
  if (!docType) return null;

  const title =
    docType === 'terms'
      ? `${BRAND.PRODUCT_NAME} — Terms of Service`
      : docType === 'privacy'
        ? `${BRAND.PRODUCT_NAME} — Privacy & India DPDP Notice`
        : `About ${BRAND.PRODUCT_NAME}`;

  return (
    <Modal open={true} onClose={onClose} title={title} maxWidth="lg">
      {docType === 'terms' && (
        <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Editable legal placeholder · Effective for {BRAND.PRODUCT_NAME} subscriptions operated {BRAND.DEVELOPER_BYLINE}.
          </p>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              1. Multi-Tenant Workspace Isolation
            </h3>
            <p>
              Each approved subscriber company receives an isolated private workspace under {BRAND.PRODUCT_NAME}. Company Administrators control all user accounts, designations, visibility scopes, and vendor access within their organization.
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              2. Subscription Plans & Limits
            </h3>
            <p>
              Module access, user counts, vendor counts, and storage limits are governed by the company&apos;s active subscription plan. Expired plans transition to read-only mode until renewed with {BRAND.DEVELOPER_NAME}.
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              3. Data Ownership & Retention
            </h3>
            <p>
              Subscriber companies retain full ownership of all uploaded documents and business records. Suspended companies scheduled for removal remain restorable for 30 days before permanent erasure.
            </p>
          </section>
        </div>
      )}

      {docType === 'privacy' && (
        <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Digital Personal Data Protection Act (DPDP), India Compliance Notice · Editable placeholder.
          </p>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              1. Purpose of Collection
            </h3>
            <p>
              {BRAND.PRODUCT_NAME} ({BRAND.DEVELOPER_BYLINE}) collects company registration details, verified work email addresses, and workspace records solely to provide enterprise business software services to your organization.
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              2. Zero Cross-Company Access
            </h3>
            <p>
              All business records and uploaded files are stored exclusively inside your company&apos;s isolated database and storage path. Platform administrators cannot browse or open your internal records, employee data, or files.
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              3. Data Principal Rights & Auditability
            </h3>
            <p>
              Company Administrators may export company data, manage sensitive field permissions (salary, PAN, Aadhaar), review the immutable audit log, and request workspace deletion at any time.
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
              4. AI-Assisted Screening Disclosure
            </h3>
            <p>
              When AI screening is enabled by your Company Admin, cleaned resume text (with personal identifiers such as name, email, phone, address, date of birth, gender, marital status, nationality, photo references, PAN, and Aadhaar removed beforehand) is processed by an AI service solely to assist recruiters with job-fit review. A human recruiter always makes the final decision.
            </p>
          </section>
        </div>
      )}

      {docType === 'about' && (
        <div className="space-y-5 text-sm text-slate-700 dark:text-slate-300">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              {BRAND.PRODUCT_NAME}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {BRAND.TAGLINE} · {BRAND.DEVELOPER_BYLINE} ({BRAND.DEVELOPER_LEGAL_NAME})
            </p>
          </div>
          <p className="leading-relaxed">
            {BRAND.PRODUCT_NAME} is an enterprise multi-tenant SaaS business platform designed for Indian startups, small businesses, and mid-size organizations across industries. Built with strict company-level data isolation, role and scope permissions, vendor management, and modular scalability.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Developer</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {BRAND.DEVELOPER_LEGAL_NAME}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Default Locale</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                INR (₹) · IST (UTC+05:30) · DD-MMM-YYYY
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Support Contact</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {BRAND.SUPPORT_EMAIL}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Copyright</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {BRAND.COPYRIGHT}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </Modal>
  );
};

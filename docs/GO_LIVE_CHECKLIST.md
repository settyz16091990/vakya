# Vakya Go-Live Checklist & Readiness Report

**Product:** Vakya (by Jashwantech)  
**Generated:** 22-Dec-2026

---

## 1. Security
- [x] Firestore & Storage security rules audited, MIME-type tightened, linted, and deployed (`firestore.rules` + `storage.rules`).
- [x] Zero open tenant rules (`industryPacks` list and public `platform/legal/docs` read only).
- [x] Firebase App Check (`enforceAppCheck: true`) enabled on **every callable Cloud Function**.
- [x] Login sliding-window rate limit + 15-minute lockout after 5 failed attempts.
- [x] Public company registration bot protection (honeypot, minimum fill time, link spam guard — client + server).
- [x] Strict Hosting CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` in `firebase.json`.
- [x] Developer security checklist, secret inventory (`.env.example`), dependency scan, and staging pentest scope documented in `docs/SECURITY_CHECKLIST_AND_PENTEST_SCOPE.md`.
- [x] Collection-wide tenant isolation test suite covers every top-level and module subcollection.
- [ ] **Open:** Switch App Check enforcement ON in Firebase Console with production reCAPTCHA site key (`VITE_RECAPTCHA_SITE_KEY`).
- [ ] **Open:** Plan migration off `xlsx@0.18.5` (2 high advisories in `bun audit`) or move to SheetJS `>= 0.20.2` / `exceljs`.
- [ ] **Open:** Run external penetration test against **staging** environment.

## 2. Reliability
- [x] `.firebaserc.example` & `docs/ENVIRONMENTS_AND_BACKUPS.md` created for separate dev / staging / prod projects.
- [x] `scheduledDailyFirestoreBackup` Cloud Function implemented (`02:30 IST` daily export).
- [x] Composite indexes expanded across all modules in `firestore.indexes.json`.
- [x] Multi-tenant scale benchmark test added (50 isolated companies × 5,000 records simulation).
- [x] Dedicated resume search migration plan documented.
- [ ] **Open:** Create separate `vakya-staging` and `vakya-prod` Firebase projects, configure `BACKUP_BUCKET_URI`, enable PITR, and execute the quarterly restore drill.
- [ ] **Open:** Configure Cloud Monitoring uptime checks, error-rate alerts, and GCP budget alerts in production.

## 3. Compliance & Legal
- [x] 11 editable, lawyer-review-flagged policies live inside **Workspace → Legal & Compliance** and **Super Admin → Launch Readiness**.
- [x] Cookie Notice Banner, DPDP Consent Registry, Data Subject Request (DSR) tracker (Access/Correction/Deletion/Export with 30-day SLA), Data Retention Schedule, Breach-Response Checklist, and CSV/JSON Audit-Log Export live.
- [ ] **Open:** Have Indian corporate/privacy legal counsel review and approve all 11 draft documents, insert Grievance Officer contact details, and finalize GST/refund language with your CA.

## 4. Product Polish
- [x] Branded XSS-safe HTML/text email templates (`src/lib/brandedEmailTemplates.ts`).
- [x] Service Status board, In-App Release Notes, interactive Company Onboarding Checklist, and Module Sample Guides integrated inside **Help Centre**.
- [x] PWA manifest, install button, dismissible install banner, and desktop/mobile viewport checks verified.
- [x] Custom domain/SSL, SPF/DKIM/DMARC, and optional Android/iOS packaging guide documented in `docs/LAUNCH_POLISH_AND_MOBILE.md`.
- [ ] **Open:** Point custom production domain, verify SSL, configure SPF/DKIM/DMARC records, and deploy `/functions` with all secrets listed in `.env.example`.

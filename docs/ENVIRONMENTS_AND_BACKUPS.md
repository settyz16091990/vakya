# Vakya Environments, Backups, Monitoring & Search Scaling Plan

**Product:** Vakya (by Jashwantech)

---

## 1. Separate Firebase Projects (Dev / Staging / Production)

1. Create three isolated Firebase projects in **Asia South (Mumbai — `asia-south1`)**:
   - `vakya-dev` (internal development & emulator testing)
   - `vakya-staging` (QA, load testing, external penetration testing)
   - `vakya-prod` (paying customers only; no test accounts)
2. Copy `.firebaserc.example` to `.firebaserc` and fill in your three real project IDs.
3. Configure distinct secrets per project in Secret Manager (never reuse prod keys in dev/staging).
4. Enable **App Check** (reCAPTCHA v3 / Enterprise) and **Identity Platform** abuse protection separately in each project.

### Deployment Commands
```bash
# Deploy to staging
firebase use staging
npm run build
firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting

# Promote verified build to production
firebase use prod
npm run build
firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting
```

---

## 2. Automated Daily Backups & Tested Restore Procedure

### Automated Export
- `scheduledDailyFirestoreBackup` runs daily at **02:30 IST** and exports all collections to `BACKUP_BUCKET_URI` (`gs://<prod-backup-bucket>/firestore/bkp_YYYYMMDD`).
- Configure a Cloud Storage **Bucket Lifecycle Rule** on `<prod-backup-bucket>`:
  - Keep daily backups for 35 days.
  - Archive monthly snapshots to Coldline for 365 days.
- Also enable **Firestore Point-in-Time Recovery (PITR)** (7-day window) and **Object Versioning** on the main uploads bucket in production.

### Required IAM Role for Export
Grant the Cloud Functions runtime service account:
- `roles/datastore.importExportAdmin`
- `roles/storage.objectAdmin` on the backup bucket only

### Quarterly Restore Drill (Must Be Tested Before Launch)
1. Pick the latest `bkp_YYYYMMDD` prefix in `gs://<prod-backup-bucket>/firestore/`.
2. Restore into a **disposable staging database** (never overwrite prod during a drill):
   ```bash
   gcloud firestore import gs://<prod-backup-bucket>/firestore/bkp_YYYYMMDD --project=vakya-staging
   ```
3. Verify:
   - Document counts match across `companies`, `candidates`, `employees`, `invoices`, `auditLogs`.
   - Security rules remain intact and Company A cannot read Company B.
   - Sample PDF resumes download intact and match original SHA-256 hashes.
4. Record completion date, elapsed RTO/RPO, and tester name in the launch log.

---

## 3. Error Monitoring, Performance Monitoring & Alerts

- **Cloud Logging & Error Reporting:** Create log-based alerts for `severity >= ERROR` across Cloud Functions (`apiV1`, `razorpayWebhook`, `submitCompanyRegistration`, `dailyPlatformMaintenance`, `scheduledDailyFirestoreBackup`).
- **Budget & Billing Alerts:** Set GCP budget alerts at 50%, 80%, and 100% of monthly spend, plus sudden spike notifications.
- **Uptime Checks:** Configure Cloud Monitoring HTTPS uptime checks against:
  - Production web app URL
  - `apiV1` health check
  - Webhook failure queue backlog (alert if `webhookDeliveries` with `status == 'pending_retry'` > 50).
- **Performance:** Monitor composite query latencies using `firestore.indexes.json` and Firebase Performance Monitoring (Web Vitals: LCP, INP, CLS).

---

## 4. Dedicated Search Service Migration Plan (Resume Scale)

Current architecture uses Firestore tokenized `searchIndex` arrays scoped strictly per company (`companyId + ownerId/teamId/departmentId + tokens`). This works cleanly up to ~5,000–10,000 resumes per company.

### Triggers to Migrate
- Any single company exceeds **15,000 resumes**, OR
- Multi-keyword boolean search latency p95 exceeds **800 ms**, OR
- Full-phrase/fuzzy/typo-tolerant resume search is requested across 250k+ total resumes.

### Target Architecture (Strict Tenant Isolation Preserved)
- Evaluate **Typesense Cloud** (Mumbai region) or **OpenSearch** (private VPC).
- **One index/collection per company** OR mandatory signed scoped search key locked to `companyId == <tenant>` (never accept `companyId` from the browser).
- Sync pipeline: Cloud Function trigger on `candidates/{candidateId}/resumeTexts/{v}` writes cleaned searchable text, skills, location, experience years, and `ownerId`/`teamId`/`departmentId` scope tags to the search index.
- Original PDF/DOC/DOCX files stay untouched in Cloud Storage; search returns IDs only, and Firestore rules remain the source of truth when opening records.
- **Backout strategy:** Keep Firestore `searchIndex` active during dual-write validation for 30 days.

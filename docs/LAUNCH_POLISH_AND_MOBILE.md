# Vakya Launch Polish: Custom Domain, Email DNS, Accessibility & Mobile Packaging

**Product:** Vakya (by Jashwantech)

---

## 1. Custom Domain & SSL Setup
1. In **Firebase Console → Hosting → Add custom domain**, enter your production domain (e.g., `app.vakya.in`) and redirect `www.vakya.in` → `app.vakya.in`.
2. Add the TXT verification record and A/AAAA records shown by Firebase in your DNS provider.
3. Wait for automatic Google-managed SSL certificate provisioning (`HTTPS` enforced via `Strict-Transport-Security` header in `firebase.json`).
4. Add the custom domain to **Firebase Authentication → Settings → Authorized domains** and reCAPTCHA App Check allowed domains.

---

## 2. Email Sending Domain Setup (SPF, DKIM, DMARC)
Configure these DNS records on your sending domain (e.g., `mail.vakya.in`) with your transactional email provider (Resend / Postmark / SendGrid):
- **SPF (TXT):** Authorize your email provider to send on behalf of your domain (combine into one SPF record — never publish two `v=spf1` records).
- **DKIM (CNAME / TXT):** Publish the 2–3 selector keys provided by your email vendor so every email is cryptographically signed.
- **DMARC (TXT at `_dmarc.vakya.in`):** Start with monitoring: `v=DMARC1; p=none; rua=mailto:dmarc@vakya.in` → move to `p=quarantine` → `p=reject` after 2–4 weeks of clean reports.
- **Branded Templates:** Pre-built XSS-safe HTML & plain-text templates live in `src/lib/brandedEmailTemplates.ts` (`buildWelcomeCompanyEmail`, `buildUserInviteEmail`, `buildGstInvoiceEmail`, `buildDsrAcknowledgementEmail`).

---

## 3. Accessibility & Mobile Checks
- **Semantic HTML & ARIA:** All forms have explicit `<label htmlFor>` / `aria-label`, modals use `role="dialog" aria-modal="true"`, alerts use `role="alert"`/`role="status"`, and banners are keyboard-dismissible.
- **Viewport Verification:** Verified at desktop (`1440×900`) and mobile (`390×844`) with zero console errors or warnings.
- **PWA Installability:** Manifest (`display: standalone`, separate `any` and `maskable` icons, `apple-touch-icon.png`), Workbox offline caching, `PWAInstallButton` (iOS instructions + Android/Desktop prompt), and dismissible `PWAInstallBanner`.

---

## 4. Optional Android & iOS Native App Packaging
Vakya is built as a responsive installable PWA, so native store packaging is straightforward when ready:
- **Android (Google Play — Trusted Web Activity / TWA):**
  1. Verify `/.well-known/assetlinks.json` on your custom HTTPS domain.
  2. Package with **Bubblewrap CLI** (`npx @bubblewrap/cli init --manifest=https://app.vakya.in/manifest.webmanifest`).
  3. Sign with a Play App Signing upload key and submit `.aab`.
- **iOS & Android (Capacitor wrapper — if native push/biometrics are needed later):**
  1. Add `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios`.
  2. Run `npm run build && npx cap sync` pointing `webDir` to `dist`.
  3. Configure Apple Developer signing, privacy nutrition labels, and camera/file usage descriptions before App Store submission.

import { BRAND } from '../config/brand';
import { escapeHtml, isSafeHttpUrl } from './launchHardeningEngine';

export interface BrandedEmailOutput {
  subject: string;
  html: string;
  text: string;
}

function wrapBrandedEmail(params: {
  heading: string;
  bodyHtml: string;
  bodyText: string;
  ctaLabel?: string;
  ctaUrl?: string;
  companyName?: string;
}): { html: string; text: string } {
  const safeHeading = escapeHtml(params.heading);
  const safeCompany = params.companyName ? ` · ${escapeHtml(params.companyName)}` : '';
  const hasCta = params.ctaLabel && params.ctaUrl && isSafeHttpUrl(params.ctaUrl);
  const safeCtaUrl = hasCta ? escapeHtml(params.ctaUrl!) : '';
  const safeCtaLabel = hasCta ? escapeHtml(params.ctaLabel!) : '';

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:#0F294A;padding:20px 28px;color:#FFFFFF;">
              <strong style="font-size:18px;letter-spacing:-0.01em;">${escapeHtml(BRAND.PRODUCT_NAME)}</strong>
              <span style="font-size:12px;color:#CBD5E1;margin-left:8px;">${escapeHtml(BRAND.DEVELOPER_BYLINE)}${safeCompany}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 14px;font-size:20px;color:#0F172A;">${safeHeading}</h1>
              <div style="font-size:14px;line-height:1.6;color:#334155;">${params.bodyHtml}</div>
              ${
                hasCta
                  ? `<p style="margin:24px 0 0;"><a href="${safeCtaUrl}" style="display:inline-block;background:#0F294A;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:600;padding:11px 22px;border-radius:8px;">${safeCtaLabel}</a></p>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:16px 28px;font-size:12px;color:#64748B;">
              ${escapeHtml(BRAND.PRODUCT_NAME)} ${escapeHtml(BRAND.DEVELOPER_BYLINE)} · ${escapeHtml(BRAND.COPYRIGHT)}<br/>
              Support: ${escapeHtml(BRAND.SUPPORT_EMAIL)} · Do not reply with sensitive passwords, PAN, or Aadhaar details.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${BRAND.PRODUCT_NAME} ${BRAND.DEVELOPER_BYLINE}${params.companyName ? ` · ${params.companyName}` : ''}`,
    '',
    params.heading,
    '',
    params.bodyText,
    ...(hasCta ? ['', `${params.ctaLabel}: ${params.ctaUrl}`] : []),
    '',
    `--`,
    `${BRAND.PRODUCT_NAME} ${BRAND.DEVELOPER_BYLINE} · ${BRAND.COPYRIGHT}`,
    `Support: ${BRAND.SUPPORT_EMAIL}`,
  ].join('\n');

  return { html, text };
}

export function buildWelcomeCompanyEmail(params: { companyName: string; adminName: string; loginUrl: string }): BrandedEmailOutput {
  const safeName = escapeHtml(params.adminName);
  const safeCompany = escapeHtml(params.companyName);
  const wrapped = wrapBrandedEmail({
    heading: `Welcome to ${BRAND.PRODUCT_NAME}, ${params.adminName}`,
    companyName: params.companyName,
    bodyHtml: `<p>Your private workspace for <strong>${safeCompany}</strong> has been approved and is ready to use.</p><p>Start by completing your onboarding checklist: upload your logo, verify departments, and invite your team.</p>`,
    bodyText: `Your private workspace for ${params.companyName} has been approved and is ready to use.\nStart by completing your onboarding checklist.`,
    ctaLabel: `Open ${BRAND.PRODUCT_NAME}`,
    ctaUrl: params.loginUrl,
  });
  return { subject: `${BRAND.PRODUCT_NAME}: Your workspace for ${params.companyName} is approved`, ...wrapped };
}

export function buildUserInviteEmail(params: { companyName: string; inviteeName: string; inviteUrl: string; expiresLabel: string }): BrandedEmailOutput {
  const wrapped = wrapBrandedEmail({
    heading: `You're invited to join ${params.companyName}`,
    companyName: params.companyName,
    bodyHtml: `<p>Hello ${escapeHtml(params.inviteeName)},</p><p>Your administrator has invited you to join <strong>${escapeHtml(params.companyName)}</strong> on ${escapeHtml(BRAND.PRODUCT_NAME)}. This single-use link expires on <strong>${escapeHtml(params.expiresLabel)}</strong>.</p>`,
    bodyText: `Hello ${params.inviteeName},\nYou are invited to join ${params.companyName} on ${BRAND.PRODUCT_NAME}. Expires on ${params.expiresLabel}.`,
    ctaLabel: 'Accept Invitation',
    ctaUrl: params.inviteUrl,
  });
  return { subject: `${BRAND.PRODUCT_NAME}: Invitation to join ${params.companyName}`, ...wrapped };
}

export function buildGstInvoiceEmail(params: { companyName: string; invoiceNumber: string; totalInrFormatted: string; billingUrl: string }): BrandedEmailOutput {
  const wrapped = wrapBrandedEmail({
    heading: `GST Tax Invoice ${params.invoiceNumber}`,
    companyName: params.companyName,
    bodyHtml: `<p>Thank you for your payment. Invoice <strong>${escapeHtml(params.invoiceNumber)}</strong> for <strong>${escapeHtml(params.totalInrFormatted)}</strong> is now available inside your Billing section.</p>`,
    bodyText: `Thank you for your payment. Invoice ${params.invoiceNumber} for ${params.totalInrFormatted} is available in your Billing section.`,
    ctaLabel: 'View Invoice',
    ctaUrl: params.billingUrl,
  });
  return { subject: `${BRAND.PRODUCT_NAME}: Invoice ${params.invoiceNumber} (${params.totalInrFormatted})`, ...wrapped };
}

export function buildDsrAcknowledgementEmail(params: { companyName: string; requesterName: string; requestType: string; ticketId: string; dueDateLabel: string }): BrandedEmailOutput {
  const wrapped = wrapBrandedEmail({
    heading: `Data Request Received (${params.ticketId})`,
    companyName: params.companyName,
    bodyHtml: `<p>Hello ${escapeHtml(params.requesterName)},</p><p>We have logged your <strong>${escapeHtml(params.requestType)}</strong> data request under India's DPDP process. Our target completion date is <strong>${escapeHtml(params.dueDateLabel)}</strong>.</p>`,
    bodyText: `Hello ${params.requesterName},\nYour ${params.requestType} data request (${params.ticketId}) has been logged. Target completion: ${params.dueDateLabel}.`,
  });
  return { subject: `${BRAND.PRODUCT_NAME}: Data request ${params.ticketId} received`, ...wrapped };
}

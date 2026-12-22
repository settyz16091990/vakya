/**
 * Vakya Phase 6 — Pure Digital Marketing & Lead Management Engine (Zero Firebase imports)
 * Handles form validation, spam/honeypot/rate-limit checks, duplicate detection & merge,
 * lead scoring, auto-assignment with working hours & capacity, SLA tracking,
 * email suppression/unsubscribe guard, merge-field rendering, and analytics/ROI math.
 */
import type {
  MarketingAssignmentRuleRecord,
  MarketingAttribution,
  MarketingCampaignRecord,
  MarketingFormRecord,
  MarketingLeadRecord,
  MarketingLeadStage,
  MarketingScoringRuleRecord,
  MarketingSequenceRecord,
  MarketingSettingsRecord,
  MarketingSpendRecord,
  MarketingSuppressionRecord,
} from '../types/marketing';

export function normalizeMarketingEmail(email?: string): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizeMarketingPhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

export function suppressionDocIdForEmail(email: string): string {
  const normalized = normalizeMarketingEmail(email);
  return normalized.replace(/[^a-z0-9]/g, '_').slice(0, 120) || 'unknown';
}

export function generateFormKey(prefix = 'vkf'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = `${prefix}_`;
  for (let i = 0; i < 24; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Pure heuristic check for spam submissions (honeypot, excessive links, suspicious keywords, gibberish).
 */
export function evaluateSpamSubmission(input: {
  honeypotValue?: unknown;
  fullName?: string;
  email?: string;
  notes?: string;
  elapsedMs?: number;
}): { isSpam: boolean; reason?: string } {
  if (input.honeypotValue !== undefined && input.honeypotValue !== null && String(input.honeypotValue).trim() !== '') {
    return { isSpam: true, reason: 'honeypot_triggered' };
  }
  if (typeof input.elapsedMs === 'number' && input.elapsedMs >= 0 && input.elapsedMs < 800) {
    return { isSpam: true, reason: 'submitted_too_fast' };
  }
  const blob = `${input.fullName || ''} ${input.notes || ''}`.toLowerCase();
  const linkCount = (blob.match(/https?:\/\//g) || []).length;
  if (linkCount >= 3) {
    return { isSpam: true, reason: 'excessive_links' };
  }
  const spamKeywords = ['crypto airdrop', 'viagra', 'casino bonus', 'guaranteed loan 100%', 'buy backlinks', 'seo blast'];
  if (spamKeywords.some((kw) => blob.includes(kw))) {
    return { isSpam: true, reason: 'spam_keyword_match' };
  }
  const email = normalizeMarketingEmail(input.email);
  const disposableDomains = ['mailinator.com', 'guerrillamail.com', 'tempmail.com', '10minutemail.com'];
  if (email && disposableDomains.some((d) => email.endsWith(`@${d}`))) {
    return { isSpam: true, reason: 'disposable_email_domain' };
  }
  return { isSpam: false };
}

/**
 * Sliding 1-hour rate limit evaluator used by both the Cloud Function and tests.
 */
export function evaluateRateLimitWindow(input: {
  windowStartIso?: string;
  count: number;
  maxPerHour: number;
  nowIso: string;
}): { allowed: boolean; nextWindowStartIso: string; nextCount: number } {
  const nowMs = Date.parse(input.nowIso);
  const windowStartMs = input.windowStartIso ? Date.parse(input.windowStartIso) : NaN;
  const oneHourMs = 60 * 60 * 1000;

  if (Number.isNaN(windowStartMs) || nowMs - windowStartMs >= oneHourMs) {
    return { allowed: input.maxPerHour > 0, nextWindowStartIso: input.nowIso, nextCount: 1 };
  }
  if (input.count >= input.maxPerHour) {
    return { allowed: false, nextWindowStartIso: input.windowStartIso!, nextCount: input.count };
  }
  return { allowed: true, nextWindowStartIso: input.windowStartIso!, nextCount: input.count + 1 };
}

/**
 * Strict per-company & per-form submission gate.
 * Company A's form key can NEVER write to Company B's workspace.
 */
export function validatePublicFormSubmission(input: {
  targetCompanyId: string;
  form: Pick<MarketingFormRecord, 'id' | 'companyId' | 'formKey' | 'active' | 'requireDpdpConsent' | 'honeypotField'> | null;
  providedFormKey: string;
  payload: Record<string, unknown>;
  method?: string;
  ipRateLimit?: { allowed: boolean };
  formRateLimit?: { allowed: boolean };
}): { ok: boolean; statusCode: number; error?: string; reason?: string } {
  if (input.method && input.method.toUpperCase() !== 'POST') {
    return { ok: false, statusCode: 405, error: 'Method not allowed. This endpoint is write-only.', reason: 'method_not_allowed' };
  }
  if (!input.form || !input.form.active) {
    return { ok: false, statusCode: 404, error: 'Form is unavailable.', reason: 'form_not_found_or_inactive' };
  }
  if (input.form.companyId !== input.targetCompanyId) {
    return { ok: false, statusCode: 403, error: 'Form does not belong to this workspace.', reason: 'cross_tenant_key_denied' };
  }
  if (!input.providedFormKey || input.providedFormKey !== input.form.formKey) {
    return { ok: false, statusCode: 403, error: 'Invalid form key.', reason: 'invalid_form_key' };
  }
  if (input.ipRateLimit && !input.ipRateLimit.allowed) {
    return { ok: false, statusCode: 429, error: 'Too many submissions. Please try again later.', reason: 'ip_rate_limited' };
  }
  if (input.formRateLimit && !input.formRateLimit.allowed) {
    return { ok: false, statusCode: 429, error: 'Form submission limit reached. Please try again later.', reason: 'form_rate_limited' };
  }
  const spamCheck = evaluateSpamSubmission({
    honeypotValue: input.payload[input.form.honeypotField || '_gotcha'],
    fullName: String(input.payload.fullName || input.payload.name || ''),
    email: String(input.payload.email || ''),
    notes: String(input.payload.notes || input.payload.message || ''),
    elapsedMs: typeof input.payload._elapsedMs === 'number' ? input.payload._elapsedMs : undefined,
  });
  if (spamCheck.isSpam) {
    return { ok: false, statusCode: 400, error: 'Submission could not be accepted.', reason: spamCheck.reason };
  }
  if (input.form.requireDpdpConsent && input.payload.dpdpConsentGranted !== true && input.payload.dpdpConsentGranted !== 'true') {
    return { ok: false, statusCode: 400, error: 'Consent is required before submitting.', reason: 'dpdp_consent_required' };
  }
  const name = String(input.payload.fullName || input.payload.name || '').trim();
  const email = normalizeMarketingEmail(String(input.payload.email || ''));
  const phone = normalizeMarketingPhone(String(input.payload.phone || input.payload.mobile || ''));
  if (!name || (!email && phone.length < 10)) {
    return { ok: false, statusCode: 400, error: 'Please provide a name and either a valid email or 10-digit mobile number.', reason: 'missing_required_fields' };
  }
  return { ok: true, statusCode: 201 };
}

export function extractAttributionFromPayload(
  payload: Record<string, unknown>,
  fallback?: { referrer?: string; userAgent?: string; landingPage?: string; campaignId?: string }
): MarketingAttribution {
  const ua = String(payload.userAgent || fallback?.userAgent || '').toLowerCase();
  let device: MarketingAttribution['device'] = 'Unknown';
  if (/ipad|tablet/.test(ua)) device = 'Tablet';
  else if (/mobile|iphone|android/.test(ua)) device = 'Mobile';
  else if (ua) device = 'Desktop';

  return {
    utmSource: strOrUndef(payload.utm_source ?? payload.utmSource),
    utmMedium: strOrUndef(payload.utm_medium ?? payload.utmMedium),
    utmCampaign: strOrUndef(payload.utm_campaign ?? payload.utmCampaign),
    utmTerm: strOrUndef(payload.utm_term ?? payload.utmTerm),
    utmContent: strOrUndef(payload.utm_content ?? payload.utmContent),
    referrer: strOrUndef(payload.referrer ?? fallback?.referrer),
    campaignId: strOrUndef(payload.campaignId ?? fallback?.campaignId),
    campaignName: strOrUndef(payload.campaignName ?? payload.campaign_name ?? payload.utm_campaign),
    adSet: strOrUndef(payload.adSet ?? payload.adset_name ?? payload.ad_group),
    adName: strOrUndef(payload.adName ?? payload.ad_name),
    keyword: strOrUndef(payload.keyword ?? payload.utm_term),
    device,
    landingPage: strOrUndef(payload.landingPage ?? payload.pageUrl ?? fallback?.landingPage),
  };
}

function strOrUndef(val: unknown): string | undefined {
  const s = String(val ?? '').trim();
  return s ? s : undefined;
}

/**
 * Finds duplicate marketing leads by normalized email or 10-digit Indian phone.
 */
export function detectDuplicateMarketingLeads(
  existing: MarketingLeadRecord[],
  candidate: { email?: string; phone?: string },
  excludeId?: string
): MarketingLeadRecord[] {
  const email = normalizeMarketingEmail(candidate.email);
  const phone = normalizeMarketingPhone(candidate.phone);
  return existing.filter((l) => {
    if (excludeId && l.id === excludeId) return false;
    const matchEmail = Boolean(email && l.normalizedEmail && l.normalizedEmail === email);
    const matchPhone = Boolean(phone && phone.length >= 10 && l.normalizedPhone && l.normalizedPhone === phone);
    return matchEmail || matchPhone;
  });
}

/**
 * Merges a secondary lead into the primary lead, preserving history, tags, DPDP consent, and higher score.
 */
export function mergeMarketingLeads(
  primary: MarketingLeadRecord,
  secondary: MarketingLeadRecord,
  actorUid: string,
  actorName: string,
  nowIso: string
): MarketingLeadRecord {
  const mergedTags = Array.from(new Set([...(primary.tags || []), ...(secondary.tags || [])]));
  const mergeActivity = {
    id: `act_merge_${Date.now()}`,
    type: 'merge' as const,
    summary: `Merged duplicate lead (${secondary.fullName})`,
    detail: `Source preserved: ${secondary.source}. Email: ${secondary.email || '—'}, Phone: ${secondary.phone || '—'}.`,
    actorUid,
    actorName,
    createdAt: nowIso,
  };
  return {
    ...primary,
    companyName: primary.companyName || secondary.companyName,
    designation: primary.designation || secondary.designation,
    email: primary.email || secondary.email,
    normalizedEmail: primary.normalizedEmail || secondary.normalizedEmail,
    phone: primary.phone || secondary.phone,
    normalizedPhone: primary.normalizedPhone || secondary.normalizedPhone,
    city: primary.city || secondary.city,
    state: primary.state || secondary.state,
    productInterest: primary.productInterest || secondary.productInterest,
    score: Math.max(primary.score || 0, secondary.score || 0),
    tags: mergedTags,
    dpdpConsentGranted: primary.dpdpConsentGranted || secondary.dpdpConsentGranted,
    dpdpConsentAt: primary.dpdpConsentAt || secondary.dpdpConsentAt,
    doNotContact: primary.doNotContact || secondary.doNotContact,
    emailOpenedCount: (primary.emailOpenedCount || 0) + (secondary.emailOpenedCount || 0),
    emailClickedCount: (primary.emailClickedCount || 0) + (secondary.emailClickedCount || 0),
    attribution: {
      ...secondary.attribution,
      ...Object.fromEntries(Object.entries(primary.attribution || {}).filter(([, v]) => Boolean(v))),
    },
    activities: [mergeActivity, ...(primary.activities || []), ...(secondary.activities || [])],
    lastActivityAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Evaluates all active scoring rules against a marketing lead (fit, engagement, negative inactivity).
 */
export function calculateLeadScore(
  lead: Partial<MarketingLeadRecord>,
  rules: MarketingScoringRuleRecord[],
  hotLeadThreshold = 60,
  nowMs = Date.now()
): { score: number; isHotLead: boolean; matchedRules: Array<{ name: string; points: number }> } {
  let total = 0;
  const matchedRules: Array<{ name: string; points: number }> = [];

  const lastMs = lead.lastActivityAt ? Date.parse(lead.lastActivityAt) : nowMs;
  const daysInactive = Number.isNaN(lastMs) ? 0 : Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000));

  for (const rule of rules) {
    if (!rule.active) continue;
    let fieldValue: unknown;
    switch (rule.field) {
      case 'daysInactive':
        fieldValue = daysInactive;
        break;
      case 'emailOpenedCount':
        fieldValue = lead.emailOpenedCount || 0;
        break;
      case 'emailClickedCount':
        fieldValue = lead.emailClickedCount || 0;
        break;
      case 'campaign':
        fieldValue = lead.attribution?.utmCampaign || lead.attribution?.campaignName || '';
        break;
      default:
        fieldValue = (lead as Record<string, unknown>)[rule.field];
    }

    let matched = false;
    const strVal = String(fieldValue ?? '').toLowerCase();
    const ruleVal = String(rule.value ?? '').toLowerCase();
    const numVal = Number(fieldValue ?? 0);
    const ruleNum = Number(rule.value ?? 0);

    if (rule.operator === 'exists') matched = fieldValue !== undefined && fieldValue !== null && strVal !== '' && strVal !== 'false';
    else if (rule.operator === 'equals') matched = strVal === ruleVal;
    else if (rule.operator === 'contains') matched = Boolean(ruleVal) && strVal.includes(ruleVal);
    else if (rule.operator === 'gte') matched = !Number.isNaN(numVal) && !Number.isNaN(ruleNum) && numVal >= ruleNum;
    else if (rule.operator === 'lte') matched = !Number.isNaN(numVal) && !Number.isNaN(ruleNum) && numVal <= ruleNum;

    if (matched) {
      total += rule.points;
      matchedRules.push({ name: rule.name, points: rule.points });
    }
  }

  const clamped = Math.max(0, Math.min(100, Math.round(total)));
  return {
    score: clamped,
    isHotLead: clamped >= hotLeadThreshold,
    matchedRules,
  };
}

/**
 * Checks whether an ISO timestamp falls inside the company's IST working hours.
 */
export function isWithinIstWorkingHours(
  iso: string,
  settings: Pick<MarketingSettingsRecord, 'workingHoursStart' | 'workingHoursEnd' | 'workingDays'>
): boolean {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return true;
  // Shift to IST (+05:30)
  const istMs = dt.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const day = ist.getUTCDay(); // 0=Sun ... 6=Sat
  const allowedDays = settings.workingDays?.length ? settings.workingDays : [1, 2, 3, 4, 5, 6];
  if (!allowedDays.includes(day)) return false;

  const hhmm = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const [sh, sm] = (settings.workingHoursStart || '09:30').split(':').map(Number);
  const [eh, em] = (settings.workingHoursEnd || '18:30').split(':').map(Number);
  const startMins = (sh || 0) * 60 + (sm || 0);
  const endMins = (eh || 18) * 60 + (em || 30);
  return hhmm >= startMins && hhmm <= endMins;
}

/**
 * Auto-assigns a marketing lead via active rules respecting working hours & daily rep capacity.
 */
export function selectLeadAssignee(input: {
  lead: Pick<MarketingLeadRecord, 'source' | 'city' | 'state' | 'productInterest' | 'attribution'>;
  rules: MarketingAssignmentRuleRecord[];
  dailyCountsByUid: Record<string, number>;
  fallbackUid: string;
  settings: Pick<MarketingSettingsRecord, 'workingHoursStart' | 'workingHoursEnd' | 'workingDays'>;
  nowIso: string;
}): { assigneeUid: string; ruleId?: string; nextCursor?: number; deferredForWorkingHours: boolean } {
  const activeRules = [...input.rules]
    .filter((r) => r.active && r.assigneeUids.length > 0)
    .sort((a, b) => a.priority - b.priority);

  const inHours = isWithinIstWorkingHours(input.nowIso, input.settings);

  for (const rule of activeRules) {
    const match = (rule.matchValue || '').trim().toLowerCase();
    let applies = false;
    if (rule.mode === 'round_robin') applies = true;
    else if (rule.mode === 'by_source') applies = Boolean(match && input.lead.source.toLowerCase().includes(match));
    else if (rule.mode === 'by_location') {
      const loc = `${input.lead.city || ''} ${input.lead.state || ''}`.toLowerCase();
      applies = Boolean(match && loc.includes(match));
    } else if (rule.mode === 'by_product') {
      applies = Boolean(match && (input.lead.productInterest || '').toLowerCase().includes(match));
    } else if (rule.mode === 'by_campaign') {
      const camp = `${input.lead.attribution?.campaignId || ''} ${input.lead.attribution?.utmCampaign || ''} ${input.lead.attribution?.campaignName || ''}`.toLowerCase();
      applies = Boolean(match && camp.includes(match));
    }

    if (!applies) continue;
    if (rule.respectWorkingHours && !inHours) {
      return { assigneeUid: input.fallbackUid, ruleId: rule.id, deferredForWorkingHours: true };
    }

    const total = rule.assigneeUids.length;
    for (let offset = 0; offset < total; offset += 1) {
      const idx = ((rule.roundRobinCursor || 0) + offset) % total;
      const uid = rule.assigneeUids[idx];
      const used = input.dailyCountsByUid[uid] || 0;
      if (rule.maxLeadsPerRepPerDay <= 0 || used < rule.maxLeadsPerRepPerDay) {
        return {
          assigneeUid: uid,
          ruleId: rule.id,
          nextCursor: (idx + 1) % total,
          deferredForWorkingHours: false,
        };
      }
    }
  }

  return { assigneeUid: input.fallbackUid, deferredForWorkingHours: false };
}

export function computeFirstResponseSlaDueIso(createdIso: string, slaMinutes: number): string {
  const baseMs = Date.parse(createdIso);
  const validMs = Number.isNaN(baseMs) ? Date.now() : baseMs;
  return new Date(validMs + Math.max(5, slaMinutes) * 60_000).toISOString();
}

export function isSlaBreached(
  lead: Pick<MarketingLeadRecord, 'slaDueAt' | 'firstRespondedAt' | 'stage'>,
  nowMs = Date.now()
): boolean {
  if (lead.firstRespondedAt) {
    if (!lead.slaDueAt) return false;
    return Date.parse(lead.firstRespondedAt) > Date.parse(lead.slaDueAt);
  }
  if (!lead.slaDueAt || lead.stage === 'Converted' || lead.stage === 'Lost') return false;
  return nowMs > Date.parse(lead.slaDueAt);
}

/**
 * HARD GUARD: Unsubscribed, bounced, or Do Not Contact recipients can NEVER be emailed.
 */
export function canEmailRecipient(input: {
  email?: string;
  lead?: Pick<MarketingLeadRecord, 'doNotContact' | 'unsubscribedAt' | 'emailBounced'> | null;
  suppressionList: MarketingSuppressionRecord[];
}): { allowed: boolean; reason?: string } {
  const normalized = normalizeMarketingEmail(input.email);
  if (!normalized || !normalized.includes('@')) {
    return { allowed: false, reason: 'invalid_email' };
  }
  if (input.lead?.doNotContact || input.lead?.unsubscribedAt) {
    return { allowed: false, reason: 'unsubscribed_or_dnc' };
  }
  if (input.lead?.emailBounced) {
    return { allowed: false, reason: 'email_bounced' };
  }
  const suppressed = input.suppressionList.some((s) => normalizeMarketingEmail(s.email) === normalized);
  if (suppressed) {
    return { allowed: false, reason: 'in_suppression_list' };
  }
  return { allowed: true };
}

export function renderMarketingMergeTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : '';
  });
}

export function buildFormEmbedSnippet(input: {
  endpointUrl: string;
  companyId: string;
  form: Pick<MarketingFormRecord, 'id' | 'formKey' | 'name' | 'dpdpConsentText' | 'honeypotField'>;
}): string {
  const safeEndpoint = input.endpointUrl || 'https://YOUR_REGION-YOUR_PROJECT.cloudfunctions.net/submitMarketingLead';
  return `<form action="${safeEndpoint}?companyId=${encodeURIComponent(input.companyId)}&formId=${encodeURIComponent(input.form.id)}" method="POST" data-vakya-form="${input.form.id}">
  <input type="hidden" name="formKey" value="${input.form.formKey}" />
  <input type="text" name="${input.form.honeypotField || '_gotcha'}" style="display:none" tabindex="-1" autocomplete="off" />
  <label>Full Name * <input type="text" name="fullName" required /></label>
  <label>Email * <input type="email" name="email" required /></label>
  <label>Mobile <input type="tel" name="phone" /></label>
  <label><input type="checkbox" name="dpdpConsentGranted" value="true" required /> ${input.form.dpdpConsentText}</label>
  <button type="submit">Submit</button>
</form>`;
}

export function computeMarketingReports(input: {
  leads: MarketingLeadRecord[];
  campaigns: MarketingCampaignRecord[];
  spend: MarketingSpendRecord[];
  sequences: MarketingSequenceRecord[];
  forms: MarketingFormRecord[];
  dateFrom?: string;
  dateTo?: string;
  channelFilter?: string;
  ownerFilter?: string;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const inRange = (isoOrYmd?: string) => {
    if (!isoOrYmd) return true;
    const d = isoOrYmd.slice(0, 10);
    if (input.dateFrom && d < input.dateFrom) return false;
    if (input.dateTo && d > input.dateTo) return false;
    return true;
  };

  const leads = input.leads.filter((l) => {
    if (!inRange(l.createdAt)) return false;
    if (input.ownerFilter && input.ownerFilter !== 'all' && l.ownerId !== input.ownerFilter) return false;
    if (input.channelFilter && input.channelFilter !== 'all' && l.source !== input.channelFilter) return false;
    return true;
  });
  const spend = input.spend.filter((s) => {
    if (!inRange(s.date)) return false;
    if (input.channelFilter && input.channelFilter !== 'all' && s.channel !== input.channelFilter) return false;
    return true;
  });

  const totalLeads = leads.length;
  const qualifiedLeads = leads.filter((l) => ['Marketing Qualified', 'Sales Qualified', 'Converted'].includes(l.stage)).length;
  const convertedLeads = leads.filter((l) => l.stage === 'Converted').length;
  const totalSpendInr = spend.reduce((sum, s) => sum + (s.amountInr || 0), 0);
  const totalAttributedRevenueInr = input.campaigns.reduce((sum, c) => sum + (c.attributedRevenueInr || 0), 0);

  const cpl = totalLeads > 0 ? Math.round(totalSpendInr / totalLeads) : 0;
  const cpql = qualifiedLeads > 0 ? Math.round(totalSpendInr / qualifiedLeads) : 0;
  const cpc = convertedLeads > 0 ? Math.round(totalSpendInr / convertedLeads) : 0;
  const roiPct = totalSpendInr > 0 ? Math.round(((totalAttributedRevenueInr - totalSpendInr) / totalSpendInr) * 100) : 0;
  const roas = totalSpendInr > 0 ? Number((totalAttributedRevenueInr / totalSpendInr).toFixed(2)) : 0;

  // Response SLA average & breach count
  const responded = leads.filter((l) => l.firstRespondedAt && l.createdAt);
  const avgResponseMins = responded.length > 0
    ? Math.round(responded.reduce((sum, l) => sum + Math.max(0, (Date.parse(l.firstRespondedAt!) - Date.parse(l.createdAt)) / 60_000), 0) / responded.length)
    : 0;
  const slaBreachedCount = leads.filter((l) => isSlaBreached(l, nowMs)).length;

  // Time to convert (days)
  const convertedWithDates = leads.filter((l) => l.convertedAt && l.createdAt);
  const avgTimeToConvertDays = convertedWithDates.length > 0
    ? Number((convertedWithDates.reduce((sum, l) => sum + Math.max(0, (Date.parse(l.convertedAt!) - Date.parse(l.createdAt)) / 86_400_000), 0) / convertedWithDates.length).toFixed(1))
    : 0;

  // Email open & click rates
  const totalSent = input.sequences.reduce((s, seq) => s + (seq.sentCount || 0), 0);
  const totalOpened = input.sequences.reduce((s, seq) => s + (seq.openedCount || 0), 0);
  const totalClicked = input.sequences.reduce((s, seq) => s + (seq.clickedCount || 0), 0);
  const emailOpenRatePct = totalSent > 0 ? Number(((totalOpened / totalSent) * 100).toFixed(1)) : 0;
  const emailClickRatePct = totalSent > 0 ? Number(((totalClicked / totalSent) * 100).toFixed(1)) : 0;

  // Breakdowns
  const groupCount = (fn: (l: MarketingLeadRecord) => string) => {
    const map = new Map<string, number>();
    for (const l of leads) {
      const k = fn(l) || 'Unspecified';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  };

  const stages: MarketingLeadStage[] = ['New', 'Contacted', 'Engaged', 'Marketing Qualified', 'Sales Qualified', 'Converted', 'Lost'];
  const funnel = stages.map((stage) => ({
    stage,
    count: leads.filter((l) => l.stage === stage).length,
  }));

  const scoreDistribution = [
    { band: '0–20 (Cold)', count: leads.filter((l) => l.score <= 20).length },
    { band: '21–40 (Cool)', count: leads.filter((l) => l.score >= 21 && l.score <= 40).length },
    { band: '41–60 (Warm)', count: leads.filter((l) => l.score >= 41 && l.score <= 60).length },
    { band: '61–80 (Hot)', count: leads.filter((l) => l.score >= 61 && l.score <= 80).length },
    { band: '81–100 (Very Hot)', count: leads.filter((l) => l.score >= 81).length },
  ];

  const formPerformance = input.forms.map((f) => {
    const formLeads = leads.filter((l) => l.formId === f.id);
    const qualified = formLeads.filter((l) => ['Marketing Qualified', 'Sales Qualified', 'Converted'].includes(l.stage)).length;
    return {
      formId: f.id,
      name: f.name,
      submissions: f.submissionsCount || formLeads.length,
      spamBlocked: f.spamBlockedCount || 0,
      qualified,
      qualificationRatePct: (f.submissionsCount || formLeads.length) > 0
        ? Math.round((qualified / (f.submissionsCount || formLeads.length)) * 100)
        : 0,
    };
  });

  return {
    kpis: {
      totalLeads,
      qualifiedLeads,
      convertedLeads,
      totalSpendInr,
      totalAttributedRevenueInr,
      cpl,
      cpql,
      cpc,
      roiPct,
      roas,
      avgResponseMins,
      slaBreachedCount,
      avgTimeToConvertDays,
      emailOpenRatePct,
      emailClickRatePct,
    },
    funnel,
    bySource: groupCount((l) => l.source),
    byCampaign: groupCount((l) => l.attribution?.campaignName || l.attribution?.utmCampaign || 'Direct'),
    byMedium: groupCount((l) => l.attribution?.utmMedium || 'Direct'),
    byOwner: groupCount((l) => l.ownerName || l.ownerId),
    scoreDistribution,
    formPerformance,
  };
}

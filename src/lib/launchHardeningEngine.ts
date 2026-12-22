/**
 * Pure Phase 7C Launch Hardening Engine:
 * - Login & Public Endpoint Sliding-Window Rate Limiting + Lockout
 * - Registration Bot Protection (Honeypot, Minimum Fill Time, Input Hygiene)
 * - Security Headers & CSP Validation Helpers
 * - Data Retention & Audit-Log Export Formatting (CSV with formula-injection neutralization)
 * - Multi-Tenant Scale Benchmark Utility
 * Zero Firebase / Node-only imports so it runs identically in browsers & tests.
 */

export interface AuthRateLimitState {
  failedAttempts: number;
  windowStartMs: number;
  lockedUntilMs: number | null;
}

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout after threshold

export function evaluateLoginAttempt(
  state: AuthRateLimitState | null,
  nowMs: number,
  didFail: boolean
): {
  allowed: boolean;
  retryAfterSeconds: number;
  nextState: AuthRateLimitState;
} {
  const base: AuthRateLimitState = state || {
    failedAttempts: 0,
    windowStartMs: nowMs,
    lockedUntilMs: null,
  };

  if (base.lockedUntilMs && nowMs < base.lockedUntilMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((base.lockedUntilMs - nowMs) / 1000)),
      nextState: base,
    };
  }

  // Reset expired window or expired lockout
  const expired =
    (base.lockedUntilMs !== null && nowMs >= base.lockedUntilMs) ||
    nowMs - base.windowStartMs >= LOGIN_WINDOW_MS;

  if (!didFail) {
    return {
      allowed: true,
      retryAfterSeconds: 0,
      nextState: { failedAttempts: 0, windowStartMs: nowMs, lockedUntilMs: null },
    };
  }

  const nextFailures = expired ? 1 : base.failedAttempts + 1;
  const nextWindowStart = expired ? nowMs : base.windowStartMs;

  if (nextFailures >= LOGIN_MAX_ATTEMPTS) {
    const lockedUntil = nowMs + LOGIN_LOCKOUT_MS;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000),
      nextState: {
        failedAttempts: nextFailures,
        windowStartMs: nextWindowStart,
        lockedUntilMs: lockedUntil,
      },
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    nextState: {
      failedAttempts: nextFailures,
      windowStartMs: nextWindowStart,
      lockedUntilMs: null,
    },
  };
}

export function checkLoginLocked(state: AuthRateLimitState | null, nowMs: number): { locked: boolean; retryAfterSeconds: number } {
  if (state?.lockedUntilMs && nowMs < state.lockedUntilMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((state.lockedUntilMs - nowMs) / 1000)),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

/**
 * Bot protection check for public company registration.
 * Rejects filled honeypot fields, impossibly fast submissions (< 3s), or excessive link spam.
 */
export function evaluateRegistrationBotGuard(params: {
  honeypotValue?: string;
  formOpenedAtMs: number;
  submittedAtMs: number;
  companyName: string;
  address: string;
  minElapsedMs?: number;
}): { allowed: boolean; reason?: string } {
  const minMs = params.minElapsedMs ?? 3000;
  if (String(params.honeypotValue || '').trim().length > 0) {
    return { allowed: false, reason: 'bot_honeypot_triggered' };
  }
  if (!Number.isFinite(params.formOpenedAtMs) || params.submittedAtMs - params.formOpenedAtMs < minMs) {
    return { allowed: false, reason: 'submitted_too_fast' };
  }
  const combined = `${params.companyName} ${params.address}`;
  const urlCount = (combined.match(/https?:\/\//gi) || []).length;
  if (urlCount >= 2) {
    return { allowed: false, reason: 'excessive_links' };
  }
  return { allowed: true };
}

/**
 * Neutralizes CSV formula injection (=, +, -, @, \t, \r) before exporting audit logs or DSR files.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export interface AuditLogExportRow {
  id: string;
  companyId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  createdAt: string;
}

export function buildAuditLogCsv(rows: AuditLogExportRow[]): string {
  const header = ['Log ID', 'Company ID', 'Actor Email', 'Action', 'Resource Type', 'Resource ID', 'Summary', 'Timestamp (ISO)']
    .map(sanitizeCsvCell)
    .join(',');
  const body = rows.map((r) =>
    [r.id, r.companyId, r.actorEmail, r.action, r.resourceType, r.resourceId, r.summary, r.createdAt]
      .map(sanitizeCsvCell)
      .join(',')
  );
  return [header, ...body].join('\n');
}

/**
 * Evaluates whether a record is eligible for retention purge under a retention rule.
 */
export function isPastRetentionWindow(params: {
  recordDateIso: string;
  retentionDays: number;
  nowIso: string;
}): boolean {
  const recMs = Date.parse(params.recordDateIso);
  const nowMs = Date.parse(params.nowIso);
  if (Number.isNaN(recMs) || Number.isNaN(nowMs) || params.retentionDays <= 0) return false;
  return nowMs - recMs >= params.retentionDays * 24 * 60 * 60 * 1000;
}

/**
 * Validates required production HTTP security headers (used by automated config tests).
 */
export const REQUIRED_HOSTING_HEADERS = [
  'Content-Security-Policy',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Permissions-Policy',
  'Strict-Transport-Security',
  'X-Frame-Options',
] as const;

export function verifySecurityHeaders(headers: Record<string, string>): { valid: boolean; missing: string[]; weak: string[] } {
  const lowerMap = new Map<string, string>();
  Object.entries(headers).forEach(([k, v]) => lowerMap.set(k.toLowerCase(), v));

  const missing: string[] = [];
  const weak: string[] = [];
  for (const h of REQUIRED_HOSTING_HEADERS) {
    const val = lowerMap.get(h.toLowerCase());
    if (!val) missing.push(h);
  }
  const csp = lowerMap.get('content-security-policy') || '';
  if (csp && (!csp.includes("default-src 'self'") || csp.includes("object-src *") || !csp.includes("object-src 'none'"))) {
    weak.push('Content-Security-Policy');
  }
  const nosniff = lowerMap.get('x-content-type-options') || '';
  if (nosniff && nosniff.toLowerCase() !== 'nosniff') {
    weak.push('X-Content-Type-Options');
  }
  const hsts = lowerMap.get('strict-transport-security') || '';
  if (hsts && !hsts.includes('max-age=')) {
    weak.push('Strict-Transport-Security');
  }
  return { valid: missing.length === 0 && weak.length === 0, missing, weak };
}

/**
 * Escapes untrusted text for safe HTML inclusion inside branded email templates.
 */
export function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Rejects dangerous URL schemes (javascript:, data:, vbscript:) before placing links in emails or UI.
 */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Generic sliding-window rate limiter (used by login, registration & public endpoints).
 */
export function evaluateSlidingWindowRateLimit(params: {
  timestampsMs: number[];
  windowMs: number;
  maxRequests: number;
  nowMs: number;
}): { allowed: boolean; nextTimestampsMs: number[]; retryAfterSeconds: number } {
  const cutoff = params.nowMs - params.windowMs;
  const active = params.timestampsMs.filter((t) => t > cutoff);
  if (active.length >= params.maxRequests) {
    const oldest = active[0];
    return {
      allowed: false,
      nextTimestampsMs: active,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + params.windowMs - params.nowMs) / 1000)),
    };
  }
  return {
    allowed: true,
    nextTimestampsMs: [...active, params.nowMs],
    retryAfterSeconds: 0,
  };
}

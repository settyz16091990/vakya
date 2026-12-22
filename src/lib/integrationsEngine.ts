/**
 * Pure Phase 7B Engine: API Key Authorization, IP Allow-List (Exact + IPv4 CIDR),
 * Sliding-Window Rate Limiter, Webhook URL SSRF Guard, Exponential Retry Backoff,
 * Signature Header Parsing, and Job Board Adapter Contract.
 * Zero Firebase / Node-only imports so it runs identically in browsers & tests.
 */
import type { ApiKeyRecord, ApiKeyScope, WebhookDeliveryStatus } from '../types/integrations';

export const WEBHOOK_BACKOFF_SECONDS = [60, 300, 1800, 7200, 21600] as const; // 1m, 5m, 30m, 2h, 6h
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_BACKOFF_SECONDS.length + 1; // 1 initial + 5 retries

export function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const octet = Number(p);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) + octet;
  }
  return num >>> 0;
}

export function isPrivateOrUnsafeIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0.0.0.0' ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fc') ||
    clean.startsWith('fd')
  ) {
    return true;
  }
  const v4 = ipv4ToInt(clean);
  if (v4 === null) return false;
  const b0 = (v4 >>> 24) & 0xff;
  const b1 = (v4 >>> 16) & 0xff;
  if (b0 === 10) return true; // 10.0.0.0/8
  if (b0 === 127) return true; // 127.0.0.0/8 loopback
  if (b0 === 0) return true; // 0.0.0.0/8
  if (b0 === 169 && b1 === 254) return true; // 169.254.0.0/16 cloud metadata
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // 172.16.0.0/12
  if (b0 === 192 && b1 === 168) return true; // 192.168.0.0/16
  return false;
}

/**
 * Validates that a user-registered webhook URL uses HTTPS and cannot target
 * loopback, private networks, or cloud metadata endpoints.
 */
export function validateWebhookTargetUrl(rawUrl: string): { valid: boolean; reason?: string; normalizedUrl?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { valid: false, reason: 'Webhook URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Please enter a valid URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Webhook endpoints must use HTTPS.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    isPrivateOrUnsafeIp(host)
  ) {
    return { valid: false, reason: 'Private, loopback, or internal metadata addresses are not allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Credentials must not be embedded in the webhook URL.' };
  }
  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Matches a client IP against an allow-list of exact IPs or IPv4 CIDRs.
 * Empty allow-list allows any IP.
 */
export function isIpInAllowList(clientIp: string, allowList: string[]): boolean {
  const cleanedList = (allowList || []).map((x) => x.trim()).filter(Boolean);
  if (cleanedList.length === 0) return true;
  const normalizedClient = String(clientIp || '').trim().toLowerCase();
  const clientInt = ipv4ToInt(normalizedClient);

  for (const entry of cleanedList) {
    if (entry.includes('/')) {
      const [base, maskStr] = entry.split('/');
      const maskBits = Number(maskStr);
      const baseInt = ipv4ToInt(base);
      if (clientInt !== null && baseInt !== null && Number.isInteger(maskBits) && maskBits >= 0 && maskBits <= 32) {
        const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
        if ((clientInt & mask) === (baseInt & mask)) return true;
      }
    } else if (entry.toLowerCase() === normalizedClient) {
      return true;
    }
  }
  return false;
}

export interface ApiAuthEvaluationResult {
  allowed: boolean;
  statusCode: number;
  reason: string;
}

/**
 * Enforces API key lifecycle, expiration, tenant binding, IP allow-list,
 * and granular scope check for every public REST API call.
 */
export function evaluateApiKeyRequest(params: {
  key: Pick<ApiKeyRecord, 'companyId' | 'status' | 'scopes' | 'ipAllowList' | 'expiresAt'> | null;
  requiredScope: ApiKeyScope;
  requestedCompanyId?: string | null;
  clientIp: string;
  nowIso: string;
}): ApiAuthEvaluationResult {
  const { key, requiredScope, requestedCompanyId, clientIp, nowIso } = params;
  if (!key) return { allowed: false, statusCode: 401, reason: 'invalid_api_key' };
  if (key.status !== 'active') return { allowed: false, statusCode: 401, reason: 'api_key_revoked' };
  if (key.expiresAt && Date.parse(nowIso) >= Date.parse(key.expiresAt)) {
    return { allowed: false, statusCode: 401, reason: 'api_key_expired' };
  }
  // Cross-tenant attempt strictly blocked even if key is otherwise valid
  if (requestedCompanyId && requestedCompanyId !== key.companyId) {
    return { allowed: false, statusCode: 403, reason: 'cross_tenant_denied' };
  }
  if (!isIpInAllowList(clientIp, key.ipAllowList)) {
    return { allowed: false, statusCode: 403, reason: 'ip_not_allowed' };
  }
  if (!key.scopes.includes(requiredScope)) {
    return { allowed: false, statusCode: 403, reason: 'insufficient_scope' };
  }
  return { allowed: true, statusCode: 200, reason: 'ok' };
}

/**
 * Per-key 1-minute sliding window rate limiter.
 */
export function evaluateApiKeyRateLimit(params: {
  windowStartIso?: string | null;
  countInWindow?: number;
  limitPerMinute: number;
  nowIso: string;
}): { allowed: boolean; nextWindowStartIso: string; nextCount: number; retryAfterSeconds: number } {
  const nowMs = Date.parse(params.nowIso);
  const winStartMs = params.windowStartIso ? Date.parse(params.windowStartIso) : 0;
  const elapsedMs = nowMs - winStartMs;
  const limit = Math.max(1, params.limitPerMinute || 60);

  if (!params.windowStartIso || Number.isNaN(winStartMs) || elapsedMs >= 60_000) {
    return {
      allowed: true,
      nextWindowStartIso: params.nowIso,
      nextCount: 1,
      retryAfterSeconds: 0,
    };
  }
  const currentCount = Math.max(0, params.countInWindow || 0);
  if (currentCount >= limit) {
    return {
      allowed: false,
      nextWindowStartIso: params.windowStartIso,
      nextCount: currentCount,
      retryAfterSeconds: Math.max(1, Math.ceil((60_000 - elapsedMs) / 1000)),
    };
  }
  return {
    allowed: true,
    nextWindowStartIso: params.windowStartIso,
    nextCount: currentCount + 1,
    retryAfterSeconds: 0,
  };
}

/**
 * Computes next retry timestamp with exponential backoff on failed webhook deliveries.
 */
export function computeWebhookRetrySchedule(params: {
  attempt: number; // 1-based attempt number just executed
  httpStatus?: number | null;
  nowIso: string;
}): { status: WebhookDeliveryStatus; nextRetryAtIso: string | null; backoffSeconds: number } {
  const code = params.httpStatus ?? 0;
  if (code >= 200 && code < 300) {
    return { status: 'delivered', nextRetryAtIso: null, backoffSeconds: 0 };
  }
  // 4xx client errors except 408/429 are terminal — don't endlessly retry bad destinations
  if (code >= 400 && code < 500 && code !== 408 && code !== 429) {
    return { status: 'failed', nextRetryAtIso: null, backoffSeconds: 0 };
  }
  if (params.attempt >= WEBHOOK_MAX_ATTEMPTS) {
    return { status: 'failed', nextRetryAtIso: null, backoffSeconds: 0 };
  }
  const backoffSeconds = WEBHOOK_BACKOFF_SECONDS[Math.min(params.attempt - 1, WEBHOOK_BACKOFF_SECONDS.length - 1)];
  const nextRetryAtIso = new Date(Date.parse(params.nowIso) + backoffSeconds * 1000).toISOString();
  return { status: 'pending_retry', nextRetryAtIso, backoffSeconds };
}

/**
 * Parses `X-Vakya-Signature: t=<unix>,v1=<hex>` header for verification.
 */
export function parseWebhookSignatureHeader(header?: string | null): { timestamp: string; v1: string } | null {
  if (!header) return null;
  const parts = Object.fromEntries(
    header
      .split(',')
      .map((kv) => kv.trim().split('='))
      .filter((pair) => pair.length === 2)
  );
  if (!parts.t || !/^\d+$/.test(parts.t) || !parts.v1 || !/^[a-f0-9]{64}$/i.test(parts.v1)) {
    return null;
  }
  return { timestamp: parts.t, v1: parts.v1.toLowerCase() };
}

/**
 * Pluggable Job Board Adapter contract so specific boards (Naukri, LinkedIn, Foundit)
 * can be plugged in later without restructuring ATS or integrations.
 */
export interface JobBoardPostingInput {
  jobId: string;
  title: string;
  locations: string[];
  workMode: 'Onsite' | 'Hybrid' | 'Remote';
  description: string;
  experienceMin?: number;
  experienceMax?: number;
}

export interface JobBoardPostingAdapter {
  boardKey: string;
  formatPayload(job: JobBoardPostingInput): Record<string, unknown>;
}

export const GENERIC_JOB_BOARD_FEED_ADAPTER: JobBoardPostingAdapter = {
  boardKey: 'custom_feed',
  formatPayload(job) {
    return {
      referenceId: job.jobId,
      title: job.title,
      locations: job.locations,
      workMode: job.workMode,
      summary: job.description.slice(0, 5000),
      experienceRange:
        job.experienceMin !== undefined || job.experienceMax !== undefined
          ? { min: job.experienceMin ?? 0, max: job.experienceMax ?? null }
          : null,
    };
  },
};

export function maskSecretPrefix(secret: string): string {
  const s = String(secret || '');
  if (s.length <= 12) return `${s.slice(0, 4)}••••`;
  return `${s.slice(0, 12)}••••${s.slice(-4)}`;
}

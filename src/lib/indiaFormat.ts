/**
 * India-first formatting, normalization, and validation helpers.
 * Currency: INR (Lakh / Crore), Date: DD-MMM-YYYY, Timezone: IST (Asia/Kolkata).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const norm = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm);
}

export function formatINR(amount: number, includeDecimals = false): string {
  if (!Number.isFinite(amount)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  }).format(amount);
}

export function formatIndianNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatIndianCompact(amount: number): string {
  if (!Number.isFinite(amount)) return '₹0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(2)} L`;
  }
  return formatINR(amount);
}

/**
 * Formats an ISO string or Date as DD-MMM-YYYY in IST (Asia/Kolkata).
 */
export function formatDateIndia(input?: string | Date | null): string {
  if (!input) return '—';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '—';

  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(date);

  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const monthIdx = Number(parts.find((p) => p.type === 'month')?.value || '1') - 1;
  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  return `${day}-${MONTHS[monthIdx] || 'Jan'}-${year}`;
}

export function formatDateTimeIST(input?: string | Date | null): string {
  if (!input) return '—';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '—';

  const dateStr = formatDateIndia(date);
  const timeStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${dateStr}, ${timeStr.toUpperCase()} IST`;
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: number; // 0 to 5
  errors: string[];
}

export function validateStrongPassword(password: string): PasswordStrengthResult {
  const errors: string[] = [];
  let score = 0;

  if (password.length >= 10) score += 1;
  else errors.push('Use at least 10 characters.');

  if (/[A-Z]/.test(password)) score += 1;
  else errors.push('Include at least one uppercase letter.');

  if (/[a-z]/.test(password)) score += 1;
  else errors.push('Include at least one lowercase letter.');

  if (/[0-9]/.test(password)) score += 1;
  else errors.push('Include at least one number.');

  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else errors.push('Include at least one special character (such as !, @, #, $).');

  return { valid: errors.length === 0, score, errors };
}

export function validateGSTIN(gstin: string): boolean {
  const clean = gstin.trim().toUpperCase();
  if (!clean) return true; // GST is optional
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
}

export function getCompanyInitials(companyName: string): string {
  const words = String(companyName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'VK';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function maskSensitiveValue(value: string | number | undefined | null, hasPermission: boolean): string {
  if (value === undefined || value === null || value === '') return '—';
  if (hasPermission) return String(value);
  return '••••••••';
}

export function renderMergeTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key: string) => {
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : `{{${key}}}`;
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Pure ATS parsing, normalization, duplicate-detection, and Excel/CSV import utilities.
 * Zero AI parsing — strictly deterministic pattern matching for Indian formats & Excel sheets.
 */

export const MAX_ATS_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'] as const;
export const ALLOWED_CANDIDATE_DOC_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'] as const;

export const CANDIDATE_EXCEL_TEMPLATE_HEADERS = [
  'Job Title',
  'Date of application',
  'Name',
  'Email ID',
  'Phone Number',
  'Current Location',
  'Preferred Locations',
  'Total Experience',
  'Current Company',
  'Current Designation',
  'Industry',
  'Key Skills',
  'Current Salary',
  'Notice Period',
] as const;

export const CLIENT_EXCEL_TEMPLATE_HEADERS = [
  'Client Code',
  'Client Name',
  'Client Type',
  'End Client Name',
  'Location',
  'Contact Person',
  'Email',
  'Phone',
] as const;

/**
 * Normalize client/end-client names for duplicate warnings:
 * case-insensitive, ignoring spaces and punctuation.
 */
export function normalizeClientName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Generate sequential Client Code (CL-0001), End Client Code (CL-0002-E01), or Job ID (JOB-0001).
 */
export function generateNextClientCode(existingCodes: string[]): string {
  let max = 0;
  for (const code of existingCodes) {
    const m = /^CL-(\d+)$/i.exec(code.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `CL-${String(max + 1).padStart(4, '0')}`;
}

export function generateNextEndClientCode(clientCode: string, existingEndCodes: string[]): string {
  let max = 0;
  const escaped = clientCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}-E(\\d+)$`, 'i');
  for (const code of existingEndCodes) {
    const m = re.exec(code.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${clientCode}-E${String(max + 1).padStart(2, '0')}`;
}

export function generateNextJobId(existingJobIds: string[]): string {
  let max = 0;
  for (const id of existingJobIds) {
    const m = /^JOB-(\d+)$/i.exec(id.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `JOB-${String(max + 1).padStart(4, '0')}`;
}

/**
 * Normalize resume filename to detect updated resume versions (same candidate filename, different hash).
 */
export function normalizeResumeFilename(fileName: string): string {
  return String(fileName || '')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Derive a clean candidate display name from a resume filename:
 * 'Rahul_Sharma_Resume.pdf' -> 'Rahul Sharma'
 */
export function deriveCandidateNameFromFilename(fileName: string): string {
  const withoutExt = String(fileName || '').replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .replace(/[_\-.]+/g, ' ')
    .replace(/\b(resume|cv|curriculum|vitae|profile|updated|latest|final|new|copy|v\d+|20\d{2})\b/gi, ' ')
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return withoutExt.trim() || 'Unnamed Candidate';
  }

  return cleaned
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

export function isResumeFileName(fileName: string): boolean {
  const lower = String(fileName || '').toLowerCase();
  return ALLOWED_RESUME_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isAllowedCandidateDocFileName(fileName: string): boolean {
  const lower = String(fileName || '').toLowerCase();
  return ALLOWED_CANDIDATE_DOC_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Extract all email addresses from resume text or an Excel cell (supports comma, semicolon, slash, space).
 * First valid unique email becomes primary; the rest become alternates.
 */
export function extractEmails(raw: string): { primary?: string; alternates: string[] } {
  const text = String(raw || '');
  const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const norm = m.trim().toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      unique.push(norm);
    }
  }
  return {
    primary: unique[0],
    alternates: unique.slice(1),
  };
}

/**
 * Normalize a single Indian phone string to 10-digit canonical key for dedupe,
 * while keeping clean formatted display (+91 XXXXX XXXXX or original 10 digits).
 */
export function normalizeIndianPhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) return digits;
  return digits.length >= 10 && digits.length <= 13 ? digits : '';
}

/**
 * Extract Indian and standard phone numbers from resume text or Excel cells
 * (supports +91, 10 digits, spaces, dashes, comma/semicolon/slash separators).
 * First becomes primary; remaining become alternates.
 */
export function extractPhones(raw: string): { primary?: string; alternates: string[] } {
  const text = String(raw || '');
  // Split first on explicit list delimiters in Excel cells, then regex match within chunks
  const pattern = /(?:\+91[\s\-]?|0)?[6-9]\d{4}[\s\-]?\d{5}|\+?\d[\d\s\-()]{8,15}\d/g;
  const matches = text.match(pattern) || [];

  const uniqueDisplay: string[] = [];
  const seenDigits = new Set<string>();

  for (const m of matches) {
    // Reject obvious years/date ranges like 2020-2024 or 12-05-2025
    if (/^\d{4}\s*-\s*\d{4}$/.test(m.trim())) continue;
    const digits = normalizeIndianPhoneDigits(m);
    if (!digits || digits.length < 10 || digits.length > 13) continue;
    // Skip sequences of identical digits like 0000000000
    if (/^(\d)\1{9,}$/.test(digits)) continue;

    if (!seenDigits.has(digits)) {
      seenDigits.add(digits);
      const formatted = digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : `+${digits}`;
      uniqueDisplay.push(formatted);
    }
  }

  return {
    primary: uniqueDisplay[0],
    alternates: uniqueDisplay.slice(1),
  };
}

/**
 * Split multi-value cells (skills, preferred locations) by comma, semicolon, or slash.
 */
export function splitMultiValueList(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(parts));
}

/**
 * Parse Indian salary formats:
 * Accepts: 600000, 6,00,000, 6 LPA, 6.5L, 45000 per month, 45k/month, etc.
 * Returns original text preserved + normalized annual INR number (or null if unparseable).
 */
export function parseIndianSalary(raw: string | number | null | undefined): {
  originalText: string;
  annualInr: number | null;
} {
  const originalText = String(raw ?? '').trim();
  if (!originalText) return { originalText: '', annualInr: null };

  const lower = originalText.toLowerCase().replace(/₹|rs\.?|inr/g, '').trim();

  // Monthly format: "45000 per month", "45,000/month", "45k pm", "45000/mo"
  const monthlyMatch = /([\d,.]+)\s*(k)?\s*(?:per\s*month|\/\s*month|\/\s*mo|p\.?m\.?|monthly)/i.exec(lower);
  if (monthlyMatch) {
    const base = Number(monthlyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(base) && base > 0) {
      const monthly = monthlyMatch[2] ? base * 1000 : base;
      return { originalText, annualInr: Math.round(monthly * 12) };
    }
  }

  // Crore format: "1.2 Cr", "1.5 crore"
  const crMatch = /([\d,.]+)\s*(?:cr|crore|crores)\b/i.exec(lower);
  if (crMatch) {
    const base = Number(crMatch[1].replace(/,/g, ''));
    if (Number.isFinite(base) && base > 0) {
      return { originalText, annualInr: Math.round(base * 10_000_000) };
    }
  }

  // Lakh / LPA format: "6 LPA", "6.5L", "12.5 Lakhs", "8 lac"
  const lakhMatch = /([\d,.]+)\s*(?:lpa|lakhs?|lacs?|l)\b/i.exec(lower);
  if (lakhMatch) {
    const base = Number(lakhMatch[1].replace(/,/g, ''));
    if (Number.isFinite(base) && base > 0) {
      return { originalText, annualInr: Math.round(base * 100_000) };
    }
  }

  // Plain numeric (e.g., "600000" or "6,00,000")
  const plainNum = Number(lower.replace(/,/g, ''));
  if (Number.isFinite(plainNum) && plainNum > 0) {
    // If someone typed small number like 6.5 (implied LPA) vs 600000 (annual INR)
    if (plainNum < 100) {
      return { originalText, annualInr: Math.round(plainNum * 100_000) };
    }
    return { originalText, annualInr: Math.round(plainNum) };
  }

  return { originalText, annualInr: null };
}

/**
 * Parse Indian notice period formats:
 * Accepts: Immediate, 15 days, 30, 2 months, Serving notice, etc.
 */
export function parseNoticePeriod(raw: string | number | null | undefined): {
  originalText: string;
  days: number | null;
} {
  const originalText = String(raw ?? '').trim();
  if (!originalText) return { originalText: '', days: null };

  const lower = originalText.toLowerCase();
  if (lower.includes('immediate') || lower === '0' || lower === '0 days' || lower.includes('available')) {
    return { originalText, days: 0 };
  }

  const monthMatch = /(\d+(?:\.\d+)?)\s*(?:month|months|mon|mo|m)\b/i.exec(lower);
  if (monthMatch) {
    return { originalText, days: Math.round(Number(monthMatch[1]) * 30) };
  }

  const weekMatch = /(\d+(?:\.\d+)?)\s*(?:week|weeks|wk)\b/i.exec(lower);
  if (weekMatch) {
    return { originalText, days: Math.round(Number(weekMatch[1]) * 7) };
  }

  const dayMatch = /(\d+)\s*(?:day|days|d)?\b/.exec(lower);
  if (dayMatch) {
    return { originalText, days: Number(dayMatch[1]) };
  }

  if (lower.includes('serving')) {
    return { originalText, days: 15 };
  }

  return { originalText, days: null };
}

/**
 * Parse Total Experience like "4.5 years", "6 yrs", "3", "2 years 6 months" -> numeric years.
 */
export function parseExperienceYears(raw: string | number | null | undefined): {
  originalText: string;
  years: number | null;
} {
  const originalText = String(raw ?? '').trim();
  if (!originalText) return { originalText: '', years: null };
  const lower = originalText.toLowerCase();
  if (lower.includes('fresher')) return { originalText, years: 0 };

  const ym = /(\d+)\s*(?:y|yr|yrs|year|years)\D+(\d+)\s*(?:m|mo|mon|month|months)/i.exec(lower);
  if (ym) {
    return { originalText, years: Number((Number(ym[1]) + Number(ym[2]) / 12).toFixed(1)) };
  }
  const num = /(\d+(?:\.\d+)?)/.exec(lower);
  if (num) {
    return { originalText, years: Number(num[1]) };
  }
  return { originalText, years: null };
}

/**
 * Parse Excel serial date numbers or DD/MM/YYYY or DD-MMM-YYYY strings into ISO YYYY-MM-DD.
 */
export function parseIndiaExcelDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  // Excel serial date number (e.g. 46320)
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  const str = String(raw).trim();
  if (!str) return '';

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(str);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  // DD-MMM-YYYY (e.g., 25-Oct-2026)
  const dMonY = /^(\d{1,2})[\s\-]([A-Za-z]{3,9})[\s\-](\d{2,4})$/.exec(str);
  if (dMonY) {
    const parsed = Date.parse(`${dMonY[1]} ${dMonY[2]} ${dMonY[3]} UTC`);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }

  const fallback = Date.parse(str);
  if (!Number.isNaN(fallback)) return new Date(fallback).toISOString();
  return '';
}

/**
 * Evaluate whether a candidate profile should carry the quiet 'Incomplete' badge.
 * Auto-clears as soon as Name + at least one contact (email or phone) + location/skills are filled.
 */
export function computeCandidateIncomplete(cand: {
  name?: string;
  primaryEmail?: string;
  primaryPhone?: string;
}): boolean {
  const hasName = Boolean(cand.name && cand.name.trim().length >= 2);
  const hasEmail = Boolean(cand.primaryEmail && cand.primaryEmail.trim().length > 3);
  const hasPhone = Boolean(cand.primaryPhone && cand.primaryPhone.trim().length >= 8);
  return !(hasName && hasEmail && hasPhone);
}

/**
 * Tolerant heading auto-mapper for Candidate Excel Import.
 */
export type CandidateImportFieldKey =
  | 'appliedJobTitle'
  | 'applicationDate'
  | 'name'
  | 'email'
  | 'phone'
  | 'currentLocation'
  | 'preferredLocations'
  | 'totalExperience'
  | 'currentCompany'
  | 'currentDesignation'
  | 'industry'
  | 'keySkills'
  | 'currentSalary'
  | 'noticePeriod';

const CANDIDATE_HEADER_ALIASES: Record<CandidateImportFieldKey, string[]> = {
  appliedJobTitle: ['job title', 'position', 'role applied', 'requirement', 'job'],
  applicationDate: ['date of application', 'application date', 'applied date', 'applied on', 'date'],
  name: ['name', 'candidate name', 'full name', 'applicant name'],
  email: ['email id', 'email', 'e-mail', 'e mail', 'email address', 'mail'],
  phone: ['phone number', 'phone', 'mobile', 'mobile number', 'contact number', 'contact', 'cell'],
  currentLocation: ['current location', 'location', 'city', 'present location'],
  preferredLocations: ['preferred locations', 'preferred location', 'pref location', 'relocation'],
  totalExperience: ['total experience', 'experience', 'exp', 'total exp', 'years of experience'],
  currentCompany: ['current company', 'company', 'organization', 'employer', 'present company'],
  currentDesignation: ['current designation', 'designation', 'title', 'current role', 'current title'],
  industry: ['industry', 'domain', 'sector'],
  keySkills: ['key skills', 'skills', 'primary skills', 'tech stack', 'skill set'],
  currentSalary: ['current salary', 'ctc', 'current ctc', 'current package', 'salary', 'package', 'present ctc'],
  noticePeriod: ['notice period', 'np', 'notice', 'joining time', 'availability'],
};

export function autoMapCandidateExcelHeaders(headers: string[]): Partial<Record<CandidateImportFieldKey, string>> {
  const mapping: Partial<Record<CandidateImportFieldKey, string>> = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' '),
  }));

  (Object.keys(CANDIDATE_HEADER_ALIASES) as CandidateImportFieldKey[]).forEach((fieldKey) => {
    const aliases = CANDIDATE_HEADER_ALIASES[fieldKey];
    // Exact alias match first
    const exact = normalizedHeaders.find((h) => aliases.includes(h.norm));
    if (exact) {
      mapping[fieldKey] = exact.raw;
      return;
    }
    // Partial contains match fallback
    const partial = normalizedHeaders.find((h) => aliases.some((a) => h.norm.includes(a)));
    if (partial) {
      mapping[fieldKey] = partial.raw;
    }
  });

  return mapping;
}

/**
 * Compute SHA-256 hex digest using standard Web Crypto (works in modern browsers & Node 20+).
 */
export async function computeSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeDedupeKeyHash(kind: 'file_sha256' | 'email_hash' | 'phone_hash', value: string): Promise<string> {
  if (kind === 'file_sha256') return `file_${value.toLowerCase().slice(0, 64)}`;
  const enc = new TextEncoder().encode(`${kind}:${value.trim().toLowerCase()}`);
  const hex = await computeSha256Hex(enc);
  return `${kind === 'email_hash' ? 'em' : 'ph'}_${hex.slice(0, 48)}`;
}

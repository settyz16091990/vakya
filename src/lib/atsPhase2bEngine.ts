/**
 * Pure, deterministic Phase 2B ATS Engine:
 * - IST (Asia/Kolkata, UTC+05:30) inclusive date-range calculations & presets
 * - Duplicate submission lock-period enforcement
 * - Stale submission flagging
 * - Interview 24h & 1h reminder scheduling + copyable candidate message builder
 * - Placement fee & guarantee expiry calculation
 * - Requirement stage funnel aggregation
 */
import type {
  AtsDateRangePreset,
  AtsFeeType,
  AtsInterviewRecord,
  AtsSubmissionRecord,
} from '../types/ats';
import { formatDateIndia, formatINR } from './indiaFormat';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Converts any ISO timestamp or Date into a YYYY-MM-DD calendar date in IST (Asia/Kolkata, UTC+5:30).
 */
export function toIstYmd(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Converts an IST calendar date (YYYY-MM-DD) and 24-hour time (HH:mm) into a canonical UTC ISO timestamp.
 */
export function istDateTimeToUtcIso(ymd: string, hm: string): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const [hh, mm] = (hm || '10:00').split(':').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date().toISOString();
  const utcMs = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/**
 * Formats an ISO timestamp into readable IST date + time (e.g., "14-Apr-2026, 02:30 PM IST").
 */
export function formatDateTimeIst(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = formatDateIndia(d);
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const h24 = ist.getUTCHours();
  const mins = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${datePart}, ${String(h12).padStart(2, '0')}:${mins} ${ampm} IST`;
}

/**
 * Shifts a YYYY-MM-DD date string by deltaDays (positive or negative) cleanly in UTC calendar math.
 */
export function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

/**
 * Computes inclusive From/To YYYY-MM-DD bounds in IST for every Phase 2B date preset.
 */
export function getIstDatePresetRange(
  preset: Exclude<AtsDateRangePreset, 'all' | 'custom'>,
  now: Date = new Date()
): { from: string; to: string; label: string } {
  const today = toIstYmd(now);
  const [ty, tm] = today.split('-').map((n) => parseInt(n, 10));

  switch (preset) {
    case 'today':
      return { from: today, to: today, label: 'Today' };
    case 'yesterday': {
      const yest = addDaysToYmd(today, -1);
      return { from: yest, to: yest, label: 'Yesterday' };
    }
    case 'last_7_days':
      return { from: addDaysToYmd(today, -6), to: today, label: 'Last 7 days' };
    case 'last_30_days':
      return { from: addDaysToYmd(today, -29), to: today, label: 'Last 30 days' };
    case 'this_month': {
      const firstOfMonth = `${ty}-${String(tm).padStart(2, '0')}-01`;
      return { from: firstOfMonth, to: today, label: 'This month' };
    }
    case 'last_month': {
      const prevMonthEnd = new Date(Date.UTC(ty, tm - 1, 0));
      const py = prevMonthEnd.getUTCFullYear();
      const pm = String(prevMonthEnd.getUTCMonth() + 1).padStart(2, '0');
      const pd = String(prevMonthEnd.getUTCDate()).padStart(2, '0');
      return {
        from: `${py}-${pm}-01`,
        to: `${py}-${pm}-${pd}`,
        label: 'Last month',
      };
    }
  }
}

/**
 * Checks whether an ISO timestamp falls inside [fromYmd, toYmd] INCLUSIVE in IST (Asia/Kolkata).
 * Specifically ensures 23:59:59.999 IST on the `toYmd` date is INCLUDED!
 */
export function isTimestampInIstDateRange(
  isoTimestamp: string,
  fromYmd?: string,
  toYmd?: string
): boolean {
  if (!fromYmd && !toYmd) return true;
  const recordIstYmd = toIstYmd(isoTimestamp);
  if (!recordIstYmd) return false;
  if (fromYmd && recordIstYmd < fromYmd) return false;
  if (toYmd && recordIstYmd > toYmd) return false;
  return true;
}

/**
 * Deterministic blind dedupe key for preventing duplicate candidate submissions to the same requirement.
 */
export function buildSubmissionDedupeId(requirementId: string, candidateId: string): string {
  return `${requirementId}__${candidateId}`;
}

/**
 * Evaluates whether an existing blind dedupe record blocks re-submission.
 * lockPeriodDays === 0 => permanently blocked while submission exists.
 * lockPeriodDays > 0  => blocked if submittedAt is within the last `lockPeriodDays` days.
 */
export function isSubmissionLocked(
  existingSubmittedAtIso: string | null | undefined,
  lockPeriodDays: number,
  now: Date = new Date()
): boolean {
  if (!existingSubmittedAtIso) return false;
  if (!lockPeriodDays || lockPeriodDays <= 0) return true;
  const submittedMs = new Date(existingSubmittedAtIso).getTime();
  if (Number.isNaN(submittedMs)) return true;
  const elapsedDays = (now.getTime() - submittedMs) / (1000 * 60 * 60 * 24);
  return elapsedDays < lockPeriodDays;
}

export const TERMINAL_NON_STALE_STAGES = new Set([
  'Joined',
  'Rejected',
  'Dropped Out',
]);

/**
 * Flags submissions with no pipeline stage update for >= staleDays (default 7).
 * Terminal stages (Joined, Rejected, Dropped Out) are never flagged stale.
 */
export function isSubmissionStale(
  lastStageUpdatedAtIso: string,
  stage: string,
  staleDays = 7,
  now: Date = new Date()
): boolean {
  if (TERMINAL_NON_STALE_STAGES.has(stage)) return false;
  const updatedMs = new Date(lastStageUpdatedAtIso).getTime();
  if (Number.isNaN(updatedMs)) return false;
  const diffDays = (now.getTime() - updatedMs) / (1000 * 60 * 60 * 24);
  return diffDays >= Math.max(1, staleDays);
}

/**
 * Returns exact days since the last stage change.
 */
export function daysSinceStageUpdate(
  lastStageUpdatedAtIso: string,
  now: Date = new Date()
): number {
  const updatedMs = new Date(lastStageUpdatedAtIso).getTime();
  if (Number.isNaN(updatedMs)) return 0;
  return Math.max(0, Math.floor((now.getTime() - updatedMs) / (1000 * 60 * 60 * 24)));
}

/**
 * Computes the exact 24-hour-before and 1-hour-before reminder records for a scheduled interview.
 */
export function computeInterviewReminders(
  scheduledAtIso: string
): { offsetHours: 24 | 1; remindAtIso: string }[] {
  const scheduledMs = new Date(scheduledAtIso).getTime();
  if (Number.isNaN(scheduledMs)) return [];
  const minus24h = new Date(scheduledMs - 24 * 60 * 60 * 1000).toISOString();
  const minus1h = new Date(scheduledMs - 1 * 60 * 60 * 1000).toISOString();
  return [
    { offsetHours: 24, remindAtIso: minus24h },
    { offsetHours: 1, remindAtIso: minus1h },
  ];
}

/**
 * Builds a clean, copyable plain-text candidate message template for WhatsApp/Email/SMS.
 */
export function buildCandidateInterviewMessage(
  interview: Pick<
    AtsInterviewRecord,
    | 'candidateName'
    | 'requirementTitle'
    | 'clientName'
    | 'round'
    | 'mode'
    | 'scheduledDateYmd'
    | 'scheduledTimeHm'
    | 'meetingLinkOrLocation'
    | 'interviewerName'
    | 'instructions'
  >,
  companyName: string
): string {
  const dateDisplay = formatDateIndia(interview.scheduledDateYmd);
  const [hhRaw, mmRaw] = (interview.scheduledTimeHm || '10:00').split(':');
  const hh = parseInt(hhRaw || '10', 10);
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  const timeDisplay = `${String(h12).padStart(2, '0')}:${mmRaw || '00'} ${ampm} IST`;

  const lines = [
    `Dear ${interview.candidateName},`,
    ``,
    `Your interview for the position of ${interview.requirementTitle} (${interview.clientName}) has been scheduled.`,
    ``,
    `Round: ${interview.round}`,
    `Date: ${dateDisplay}`,
    `Time: ${timeDisplay}`,
    `Mode: ${interview.mode}`,
  ];
  if (interview.meetingLinkOrLocation) {
    lines.push(
      `${interview.mode === 'In-person' ? 'Location' : 'Meeting Link / Details'}: ${interview.meetingLinkOrLocation}`
    );
  }
  if (interview.interviewerName) {
    lines.push(`Interviewer: ${interview.interviewerName}`);
  }
  if (interview.instructions) {
    lines.push(`Instructions: ${interview.instructions}`);
  }
  lines.push(``, `Please confirm your availability. Best regards,`, companyName);
  return lines.join('\n');
}

/**
 * Computes expected placement fee in INR from annual offered CTC and fee type/value.
 */
export function computeExpectedFeeInr(
  offeredCtcAnnualInr: number | null | undefined,
  feeType: AtsFeeType,
  feeValue: number
): number {
  const val = Number.isFinite(feeValue) && feeValue > 0 ? feeValue : 0;
  if (feeType === 'fixed') return Math.round(val);
  const ctc = Number.isFinite(offeredCtcAnnualInr || 0) && (offeredCtcAnnualInr || 0) > 0 ? Number(offeredCtcAnnualInr) : 0;
  return Math.round((ctc * val) / 100);
}

/**
 * Computes guarantee end date (YYYY-MM-DD) from joining date + guarantee days.
 */
export function computeGuaranteeEndDate(joiningDateYmd: string | undefined, guaranteeDays: number): string {
  if (!joiningDateYmd || !guaranteeDays || guaranteeDays <= 0) return '';
  return addDaysToYmd(joiningDateYmd, guaranteeDays);
}

/**
 * Returns remaining calendar days in IST until guarantee expiry (negative if already expired).
 */
export function getGuaranteeDaysRemaining(
  guaranteeEndDateYmd: string | undefined,
  now: Date = new Date()
): number | null {
  if (!guaranteeEndDateYmd) return null;
  const todayIst = toIstYmd(now);
  const [ty, tm, td] = todayIst.split('-').map((n) => parseInt(n, 10));
  const [ey, em, ed] = guaranteeEndDateYmd.split('-').map((n) => parseInt(n, 10));
  if (!ty || !ey) return null;
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

/**
 * Aggregates counts per stage for a requirement mini-funnel.
 */
export interface RequirementFunnelItem {
  stage: string;
  count: number;
  percentOfTotal: number;
}

export function computeRequirementFunnel(
  submissions: Pick<AtsSubmissionRecord, 'stage'>[],
  stages: string[]
): RequirementFunnelItem[] {
  const total = submissions.length;
  const counts = new Map<string, number>();
  for (const s of submissions) {
    counts.set(s.stage, (counts.get(s.stage) || 0) + 1);
  }
  const orderedStages = [...stages];
  for (const existingStage of counts.keys()) {
    if (!orderedStages.includes(existingStage)) orderedStages.push(existingStage);
  }
  return orderedStages
    .map((stage) => {
      const count = counts.get(stage) || 0;
      return {
        stage,
        count,
        percentOfTotal: total > 0 ? Math.round((count / total) * 100) : 0,
      };
    })
    .filter((item) => item.count > 0 || stages.slice(0, 6).includes(item.stage));
}

/**
 * Formats placement fee cleanly for display (with INR Lakh/Crore formatting).
 */
export function formatFeeSummary(feeType: AtsFeeType, feeValue: number, expectedFeeInr: number): string {
  if (feeType === 'percentage') {
    return `${feeValue}% (${formatINR(expectedFeeInr)})`;
  }
  return formatINR(expectedFeeInr || feeValue);
}

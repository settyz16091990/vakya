import type {
  AtsRequirementRecord,
  AtsSubmissionRecord,
  AtsVendorRequirementProjection,
  AtsVendorSubmissionRecord,
} from '../types/ats';
import type { VendorInviteRecord } from '../types/vakya';

export const DEFAULT_VENDOR_SHARED_STAGES = [
  'Submitted',
  'Shortlisted',
  'Interview Scheduled',
  'Selected',
  'Offered',
  'Joined',
  'Rejected',
  'On Hold',
];

export const DEFAULT_VENDOR_TERMS_TEXT =
  'By registering as a vendor partner, you agree to handle all shared job requirements and candidate personal data strictly in compliance with applicable data protection laws including India DPDP Act, submit only genuine candidates with explicit consent, and maintain confidentiality of client details.';

/**
 * Projects an internal ATS Requirement into a strictly vendor-safe document.
 * - Returns null if Closed, On Hold, or Not shared with vendors.
 * - Strips clientProfileNotes and internal notes unconditionally.
 * - Hides clientName / endClientName unless revealClientToVendors === true.
 * - Hides budgetOrSalary unless showBudgetToVendors === true.
 */
export function projectRequirementForVendor(
  req: AtsRequirementRecord
): AtsVendorRequirementProjection | null {
  if (req.status !== 'Open') return null;
  const shareMode = req.vendorShareMode || 'none';
  if (shareMode === 'none') return null;

  const revealClient = Boolean(req.revealClientToVendors);
  const showBudget = Boolean(req.showBudgetToVendors);

  const clientDisplay = revealClient
    ? req.clientName
    : req.clientCode || 'Confidential client';
  const endClientDisplay = revealClient
    ? req.endClientName || null
    : req.endClientCode || (req.endClientId ? 'Confidential end client' : null);

  return {
    id: req.id,
    companyId: req.companyId,
    jobId: req.jobId,
    title: req.title,
    requirementType: req.requirementType,
    engagementType: req.engagementType,
    skills: Array.from(new Set([...(req.mustHaveSkills || []), ...(req.niceToHaveSkills || [])])),
    mustHaveSkills: req.mustHaveSkills || [],
    niceToHaveSkills: req.niceToHaveSkills || [],
    experienceRangeText: req.experienceRangeText || 'As per JD',
    locations: req.locations || [],
    workMode: req.workMode,
    openings: req.openings,
    jobDescriptionText: req.jobDescriptionText || '',
    postedAt: req.postedAt,
    status: req.status,
    clientDisplay,
    endClientDisplay,
    budgetDisplay: showBudget ? req.budgetOrSalary || null : null,
    vendorShareMode: shareMode,
    sharedVendorIds: shareMode === 'selected' ? req.sharedVendorIds || [] : [],
    maxSubmissionsPerVendor: req.maxSubmissionsPerVendor ?? null,
    updatedAt: req.updatedAt,
  };
}

/**
 * Checks whether a specific vendorId can view a projected requirement.
 */
export function isRequirementVisibleToVendor(
  proj: AtsVendorRequirementProjection | null | undefined,
  vendorId: string | undefined | null
): boolean {
  if (!proj || !vendorId) return false;
  if (proj.status !== 'Open') return false;
  if (proj.vendorShareMode === 'all_approved') return true;
  if (proj.vendorShareMode === 'selected') {
    return Array.isArray(proj.sharedVendorIds) && proj.sharedVendorIds.includes(vendorId);
  }
  return false;
}

/**
 * Maps internal submission stage & feedback to vendor-visible display values.
 * Never exposes internal comments, recruiter names, or AI screening data.
 */
export function projectVendorStageAndFeedback(
  sub: Pick<AtsSubmissionRecord, 'stage' | 'sharedFeedback'>,
  allowedSharedStages?: string[]
): Pick<AtsVendorSubmissionRecord, 'stageDisplay' | 'sharedFeedback'> {
  const sharedSet = new Set(
    allowedSharedStages && allowedSharedStages.length > 0
      ? allowedSharedStages
      : DEFAULT_VENDOR_SHARED_STAGES
  );
  return {
    stageDisplay: sharedSet.has(sub.stage) ? sub.stage : 'In Review',
    sharedFeedback: sub.sharedFeedback || null,
  };
}

/**
 * Enforces max submissions per vendor on a shared requirement.
 */
export function checkVendorSubmissionLimit(
  maxPerVendor: number | null | undefined,
  existingVendorSubmissionsForReq: number
): { allowed: boolean; message?: string } {
  if (!maxPerVendor || maxPerVendor <= 0) return { allowed: true };
  if (existingVendorSubmissionsForReq >= maxPerVendor) {
    return {
      allowed: false,
      message: `Submission limit reached for this requirement (${maxPerVendor} per vendor).`,
    };
  }
  return { allowed: true };
}

/**
 * Validates a single-use, email-bound, 7-day VMS invitation link.
 */
export function validateVendorInviteToken(
  invite: VendorInviteRecord | null | undefined,
  emailAttempt: string,
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!invite) return { valid: false, reason: 'This VMS invitation link is invalid.' };
  if (invite.status === 'cancelled') {
    return { valid: false, reason: 'This VMS invitation has been cancelled by the Company Admin.' };
  }
  if (invite.status === 'accepted') {
    return { valid: false, reason: 'This single-use VMS link has already been used.' };
  }
  const expiresMs = new Date(invite.expiresAt).getTime();
  if (invite.status === 'expired' || Number.isNaN(expiresMs) || expiresMs < nowMs) {
    return { valid: false, reason: 'This VMS invitation link has expired. Request a new link from the Company Admin.' };
  }
  const normAttempt = String(emailAttempt || '').trim().toLowerCase();
  const normBound = String(invite.contactEmail || '').trim().toLowerCase();
  if (!normAttempt || normAttempt !== normBound) {
    return { valid: false, reason: 'This invitation link is bound to a different email address.' };
  }
  return { valid: true };
}

export interface VendorPerformanceRow {
  vendorId: string;
  vendorName: string;
  submissions: number;
  shortlisted: number;
  selected: number;
  joined: number;
  rejected: number;
  shortlistRatePct: number;
}

const SHORTLISTED_SET = new Set([
  'Shortlisted',
  'Interview Scheduled',
  'Interview Completed',
  'Selected',
  'Offer Released',
  'Offer Accepted',
  'Joined',
]);
const SELECTED_SET = new Set(['Selected', 'Offer Released', 'Offer Accepted', 'Joined']);

export function computeVendorPerformance(
  submissions: AtsSubmissionRecord[]
): VendorPerformanceRow[] {
  const map = new Map<string, VendorPerformanceRow>();
  for (const s of submissions) {
    if (s.sourceType !== 'vendor' || !s.vendorId) continue;
    const key = s.vendorId;
    const existing = map.get(key) || {
      vendorId: key,
      vendorName: s.vendorName || 'Vendor Partner',
      submissions: 0,
      shortlisted: 0,
      selected: 0,
      joined: 0,
      rejected: 0,
      shortlistRatePct: 0,
    };
    existing.submissions += 1;
    if (SHORTLISTED_SET.has(s.stage)) existing.shortlisted += 1;
    if (SELECTED_SET.has(s.stage)) existing.selected += 1;
    if (s.stage === 'Joined') existing.joined += 1;
    if (s.stage === 'Rejected') existing.rejected += 1;
    map.set(key, existing);
  }
  return Array.from(map.values())
    .map((r) => ({
      ...r,
      shortlistRatePct: r.submissions > 0 ? Math.round((r.shortlisted / r.submissions) * 100) : 0,
    }))
    .sort((a, b) => b.submissions - a.submissions);
}

import type {
  HrmsAssetRecord,
  HrmsCompetencyItem,
  HrmsCourseAssignmentRecord,
  HrmsExpenseCategory,
  HrmsExpenseClaimRecord,
  HrmsExpensePolicyRecord,
  HrmsExpenseStatus,
  HrmsGoalRecord,
  HrmsHelpdeskTicketRecord,
  HrmsReviewCycleType,
  HrmsReviewManagerRatingRecord,
  HrmsReviewRecord,
  HrmsSurveyRecord,
  HrmsSurveyResponseRecord,
  HrmsTicketPriority,
} from '../types/hrms';

// =============================================================================
// PERFORMANCE ENGINE
// =============================================================================

export function computeGoalProgressFromKeyResults(
  keyResults: { target: number; current: number }[]
): number {
  if (!keyResults.length) return 0;
  let sum = 0;
  for (const kr of keyResults) {
    if (kr.target <= 0) continue;
    const pct = Math.max(0, Math.min(100, (kr.current / kr.target) * 100));
    sum += pct;
  }
  return Math.round((sum / keyResults.length) * 10) / 10;
}

export function canEmployeeSeeManagerRating(input: {
  isHrOrAdmin: boolean;
  isReportingManager: boolean;
  isSubjectEmployee: boolean;
  isCyclePublished: boolean;
}): boolean {
  if (input.isHrOrAdmin || input.isReportingManager) return true;
  if (input.isSubjectEmployee) return input.isCyclePublished;
  return false;
}

export function getPerformanceDefaultsForPack(packId: string): {
  ratingScaleMax: number;
  ratingLabels: Record<string, string>;
  competencies: HrmsCompetencyItem[];
} {
  const baseLabels: Record<string, string> = {
    '1': 'Needs Improvement',
    '2': 'Below Expectations',
    '3': 'Meets Expectations',
    '4': 'Exceeds Expectations',
    '5': 'Outstanding',
  };

  if (packId === 'it_software' || packId === 'it') {
    return {
      ratingScaleMax: 5,
      ratingLabels: baseLabels,
      competencies: [
        { id: 'c1', name: 'Technical Quality & Craft', description: 'Delivers reliable, maintainable solutions.', weightPct: 30 },
        { id: 'c2', name: 'Problem Solving', description: 'Breaks down complex issues cleanly.', weightPct: 25 },
        { id: 'c3', name: 'Ownership & Delivery', description: 'Meets commitments proactively.', weightPct: 25 },
        { id: 'c4', name: 'Collaboration & Mentoring', description: 'Supports teammates and code reviews.', weightPct: 20 },
      ],
    };
  }
  if (packId === 'manufacturing' || packId === 'logistics') {
    return {
      ratingScaleMax: 5,
      ratingLabels: baseLabels,
      competencies: [
        { id: 'c1', name: 'Safety & Compliance', description: 'Adheres strictly to SOPs and safety standards.', weightPct: 30 },
        { id: 'c2', name: 'Quality & Precision', description: 'Minimises defects and rework.', weightPct: 25 },
        { id: 'c3', name: 'Throughput & Timeliness', description: 'Meets shift and dispatch targets.', weightPct: 25 },
        { id: 'c4', name: 'Teamwork', description: 'Coordinates smoothly across shifts.', weightPct: 20 },
      ],
    };
  }
  return {
    ratingScaleMax: 5,
    ratingLabels: baseLabels,
    competencies: [
      { id: 'c1', name: 'Job Knowledge & Execution', description: 'Delivers quality work on time.', weightPct: 30 },
      { id: 'c2', name: 'Communication', description: 'Communicates clearly with peers and stakeholders.', weightPct: 25 },
      { id: 'c3', name: 'Ownership & Reliability', description: 'Takes accountability for outcomes.', weightPct: 25 },
      { id: 'c4', name: 'Collaboration & Values', description: 'Works respectfully and supports the team.', weightPct: 20 },
    ],
  };
}

export function getCycleTypeLabel(type: HrmsReviewCycleType): string {
  switch (type) {
    case 'probation_confirmation':
      return 'Probation & Confirmation';
    case 'half_yearly':
      return 'Half-Yearly';
    case 'quarterly':
      return 'Quarterly';
    default:
      return 'Annual';
  }
}

// =============================================================================
// EXPENSES & MULTI-LEVEL APPROVAL CHAIN ENGINE
// =============================================================================

export const HRMS_EXPENSE_CATEGORIES: readonly HrmsExpenseCategory[] = [
  'Travel',
  'Meals',
  'Lodging',
  'Mileage',
  'Per Diem',
  'Office Supplies',
  'Client Entertainment',
  'Other',
];

export function calculateExpenseAmount(input: {
  claimMode: 'standard' | 'per_diem' | 'mileage';
  rawAmountInr?: number;
  daysCount?: number;
  perDiemRateInr?: number;
  distanceKm?: number;
  mileageRatePerKmInr?: number;
}): number {
  if (input.claimMode === 'per_diem') {
    return Math.round(Math.max(0, input.daysCount || 0) * Math.max(0, input.perDiemRateInr || 0) * 100) / 100;
  }
  if (input.claimMode === 'mileage') {
    return Math.round(Math.max(0, input.distanceKm || 0) * Math.max(0, input.mileageRatePerKmInr || 0) * 100) / 100;
  }
  return Math.round(Math.max(0, input.rawAmountInr || 0) * 100) / 100;
}

export function evaluateExpensePolicy(input: {
  category: HrmsExpenseCategory;
  designationName?: string;
  amountInr: number;
  hasReceipt: boolean;
  policies: HrmsExpensePolicyRecord[];
}): {
  matchedPolicy: HrmsExpensePolicyRecord | null;
  policyLimitInr: number;
  overPolicyLimit: boolean;
  requiresFinanceApproval: boolean;
  receiptMissing: boolean;
} {
  const desig = (input.designationName || '').trim().toLowerCase();
  const active = input.policies.filter((p) => p.isActive && p.category === input.category);
  const specific = active.find((p) => p.designationName.trim().toLowerCase() === desig);
  const fallback = active.find((p) => p.designationName.trim() === '*');
  const matched = specific || fallback || null;

  const policyLimitInr = matched?.maxAmountInr ?? 5000;
  const financeThreshold = matched?.financeApprovalThresholdInr ?? 2500;
  const receiptAbove = matched?.receiptRequiredAboveInr ?? 500;

  return {
    matchedPolicy: matched,
    policyLimitInr,
    overPolicyLimit: input.amountInr > policyLimitInr,
    requiresFinanceApproval: input.amountInr > financeThreshold || input.amountInr > policyLimitInr,
    receiptMissing: input.amountInr > receiptAbove && !input.hasReceipt,
  };
}

/**
 * Strict multi-level expense transition validator:
 * - Blocks self-approval ALWAYS (even for Company Admin).
 * - Blocks skipping manager step when claim is in pending_manager.
 * - Blocks skipping finance step when requiresFinanceApproval is true.
 */
export function canTransitionExpenseClaim(input: {
  claim: Pick<HrmsExpenseClaimRecord, 'status' | 'requesterUid' | 'reportingManagerUid' | 'requiresFinanceApproval'>;
  nextStatus: HrmsExpenseStatus;
  actorUid: string;
  isAdmin: boolean;
  isFinanceApprover: boolean;
  isManagerApprover: boolean;
}): { allowed: boolean; reason?: string } {
  const { claim, nextStatus, actorUid } = input;
  const isOwn = claim.requesterUid === actorUid;

  if (nextStatus === 'cancelled') {
    return isOwn && ['draft', 'pending_manager'].includes(claim.status)
      ? { allowed: true }
      : { allowed: false, reason: 'Only the submitter can cancel a draft or pending claim.' };
  }

  if (nextStatus === 'pending_manager') {
    return isOwn && claim.status === 'draft'
      ? { allowed: true }
      : { allowed: false, reason: 'Only draft claims can be submitted by the owner.' };
  }

  // All approval, rejection, and payout actions strictly forbid self-approval
  if (isOwn) {
    return { allowed: false, reason: 'You cannot approve, reject, or mark payout for your own expense claim.' };
  }

  if (claim.status === 'pending_manager') {
    if (nextStatus === 'approved' && claim.requiresFinanceApproval) {
      return { allowed: false, reason: 'This claim exceeds the manager limit and must go through Finance approval first.' };
    }
    if (nextStatus === 'paid') {
      return { allowed: false, reason: 'Approval steps cannot be skipped before payout.' };
    }
    const isMgr = input.isAdmin || (claim.reportingManagerUid === actorUid) || input.isManagerApprover;
    if (!isMgr) {
      return { allowed: false, reason: 'Only the reporting manager or Admin can decide this step.' };
    }
    if (nextStatus === 'pending_finance' && claim.requiresFinanceApproval) return { allowed: true };
    if (nextStatus === 'approved' && !claim.requiresFinanceApproval) return { allowed: true };
    if (nextStatus === 'rejected') return { allowed: true };
    return { allowed: false, reason: 'Invalid transition from Manager Approval.' };
  }

  if (claim.status === 'pending_finance') {
    if (nextStatus === 'paid') {
      return { allowed: false, reason: 'Finance must approve the claim before marking payout.' };
    }
    if (!(input.isAdmin || input.isFinanceApprover)) {
      return { allowed: false, reason: 'Only Finance approvers or Admin can complete this step.' };
    }
    if (nextStatus === 'approved' || nextStatus === 'rejected') return { allowed: true };
    return { allowed: false, reason: 'Invalid transition from Finance Approval.' };
  }

  if (claim.status === 'approved' && nextStatus === 'paid') {
    if (!(input.isAdmin || input.isFinanceApprover)) {
      return { allowed: false, reason: 'Only Finance or Admin can mark an approved claim as paid.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'This expense transition is not allowed.' };
}

// =============================================================================
// HELPDESK SLA ENGINE
// =============================================================================

export const DEFAULT_SLA_HOURS_BY_PRIORITY: Record<HrmsTicketPriority, number> = {
  urgent: 4,
  high: 12,
  medium: 24,
  low: 72,
};

export function computeTicketSlaDueIso(createdAtIso: string, slaHours: number): string {
  const ms = new Date(createdAtIso).getTime();
  return new Date(ms + Math.max(1, slaHours) * 3600000).toISOString();
}

export function isTicketSlaBreached(
  ticket: Pick<HrmsHelpdeskTicketRecord, 'status' | 'slaDueAt' | 'resolvedAt'>,
  nowMs = Date.now()
): boolean {
  const dueMs = new Date(ticket.slaDueAt).getTime();
  if (Number.isNaN(dueMs)) return false;
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    return ticket.resolvedAt ? new Date(ticket.resolvedAt).getTime() > dueMs : false;
  }
  return nowMs > dueMs;
}

// =============================================================================
// ANONYMOUS PULSE SURVEY AGGREGATION (THRESHOLD >= 5)
// =============================================================================

export const ANONYMOUS_SURVEY_MIN_RESPONSES = 5;

export function aggregateSurveyResults(
  survey: Pick<HrmsSurveyRecord, 'isAnonymous' | 'minResponsesForResults' | 'questions'>,
  responses: HrmsSurveyResponseRecord[]
): {
  unlocked: boolean;
  responseCount: number;
  requiredCount: number;
  questionStats: {
    questionId: string;
    text: string;
    type: 'scale_5' | 'yes_no' | 'text';
    average?: number;
    yesCount?: number;
    noCount?: number;
    comments?: string[];
  }[];
} {
  const requiredCount = survey.isAnonymous
    ? Math.max(ANONYMOUS_SURVEY_MIN_RESPONSES, survey.minResponsesForResults || ANONYMOUS_SURVEY_MIN_RESPONSES)
    : 1;
  const responseCount = responses.length;
  if (responseCount < requiredCount) {
    return { unlocked: false, responseCount, requiredCount, questionStats: [] };
  }

  const questionStats = survey.questions.map((q) => {
    const vals = responses.map((r) => r.answers[q.id]).filter((v) => v !== undefined && v !== '');
    if (q.type === 'scale_5') {
      const nums = vals.map(Number).filter((n) => !Number.isNaN(n) && n >= 1 && n <= 5);
      const avg = nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : 0;
      return { questionId: q.id, text: q.text, type: q.type, average: avg };
    }
    if (q.type === 'yes_no') {
      const yesCount = vals.filter((v) => String(v).toLowerCase() === 'yes').length;
      const noCount = vals.filter((v) => String(v).toLowerCase() === 'no').length;
      return { questionId: q.id, text: q.text, type: q.type, yesCount, noCount };
    }
    return { questionId: q.id, text: q.text, type: q.type, comments: vals.map(String) };
  });

  return { unlocked: true, responseCount, requiredCount, questionStats };
}

/**
 * Strips any accidental identity field before writing an anonymous survey response.
 */
export function sanitizeAnonymousSurveyResponse(input: {
  companyId: string;
  surveyId: string;
  answers: Record<string, string | number>;
  submittedDay?: string;
}): Omit<HrmsSurveyResponseRecord, 'id'> {
  return {
    companyId: input.companyId,
    surveyId: input.surveyId,
    answers: input.answers,
    submittedDay: input.submittedDay || new Date().toISOString().slice(0, 10),
  };
}

// =============================================================================
// LEARNING & CERTIFICATE EXPIRY
// =============================================================================

export function getExpiringCertificates(
  assignments: HrmsCourseAssignmentRecord[],
  todayYmd: string,
  windowDays = 30
): HrmsCourseAssignmentRecord[] {
  const todayMs = new Date(`${todayYmd}T00:00:00.000Z`).getTime();
  return assignments.filter((a) => {
    if (!a.certificateExpiryDate) return false;
    const expMs = new Date(`${a.certificateExpiryDate}T00:00:00.000Z`).getTime();
    const diffDays = Math.round((expMs - todayMs) / 86400000);
    return diffDays <= windowDays;
  });
}

// =============================================================================
// PHASE 3C REPORTS AGGREGATOR
// =============================================================================

export function computePhase3cReports(input: {
  goals: HrmsGoalRecord[];
  reviews: HrmsReviewRecord[];
  managerRatings: HrmsReviewManagerRatingRecord[];
  expenses: HrmsExpenseClaimRecord[];
  tickets: HrmsHelpdeskTicketRecord[];
  assets: HrmsAssetRecord[];
  courseAssignments: HrmsCourseAssignmentRecord[];
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const avgGoalProgressPct = input.goals.length
    ? Math.round((input.goals.reduce((s, g) => s + (g.progressPct || 0), 0) / input.goals.length) * 10) / 10
    : 0;

  const reviewTotal = input.reviews.length;
  const reviewCompleted = input.reviews.filter((r) => ['submitted', 'calibrated', 'published'].includes(r.status)).length;
  const reviewCompletionPct = reviewTotal ? Math.round((reviewCompleted / reviewTotal) * 1000) / 10 : 0;

  const ratingDist: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const mr of input.managerRatings) {
    const score = Math.round(mr.calibratedRating ?? mr.managerRating ?? 0);
    if (score >= 1 && score <= 5) ratingDist[String(score)] += 1;
  }

  const expByCategory = new Map<string, number>();
  const expByDepartment = new Map<string, number>();
  const expByMonth = new Map<string, number>();
  const expByEmployee = new Map<string, number>();
  let totalApprovedOrPaidInr = 0;

  for (const c of input.expenses) {
    if (c.status === 'rejected' || c.status === 'cancelled') continue;
    expByCategory.set(c.category, (expByCategory.get(c.category) || 0) + c.amountInr);
    expByDepartment.set(c.departmentName || c.departmentId, (expByDepartment.get(c.departmentName || c.departmentId) || 0) + c.amountInr);
    const month = c.expenseDate.slice(0, 7);
    expByMonth.set(month, (expByMonth.get(month) || 0) + c.amountInr);
    expByEmployee.set(c.employeeName, (expByEmployee.get(c.employeeName) || 0) + c.amountInr);
    if (c.status === 'approved' || c.status === 'paid') totalApprovedOrPaidInr += c.amountInr;
  }

  const ticketBreaches = input.tickets.filter((t) => isTicketSlaBreached(t, nowMs)).length;
  const ticketByCategory = new Map<string, number>();
  for (const t of input.tickets) {
    ticketByCategory.set(t.category, (ticketByCategory.get(t.category) || 0) + 1);
  }

  const assetTotal = input.assets.length;
  const assetAssigned = input.assets.filter((a) => a.status === 'assigned').length;
  const assetAvailable = input.assets.filter((a) => a.status === 'available').length;
  const assetInRepair = input.assets.filter((a) => a.status === 'in_repair').length;

  const trainingTotal = input.courseAssignments.length;
  const trainingCompleted = input.courseAssignments.filter((a) => a.status === 'completed').length;
  const trainingCompletionPct = trainingTotal ? Math.round((trainingCompleted / trainingTotal) * 1000) / 10 : 0;

  return {
    avgGoalProgressPct,
    reviewTotal,
    reviewCompleted,
    reviewCompletionPct,
    ratingDistribution: Object.entries(ratingDist).map(([rating, count]) => ({ rating: `${rating}★`, count })),
    expenseTotalInr: Math.round(totalApprovedOrPaidInr * 100) / 100,
    expenseByCategory: Array.from(expByCategory.entries()).map(([name, amount]) => ({ name, amount: Math.round(amount) })),
    expenseByDepartment: Array.from(expByDepartment.entries()).map(([name, amount]) => ({ name, amount: Math.round(amount) })),
    expenseByMonth: Array.from(expByMonth.entries()).sort().map(([month, amount]) => ({ month, amount: Math.round(amount) })),
    expenseByEmployee: Array.from(expByEmployee.entries()).map(([name, amount]) => ({ name, amount: Math.round(amount) })),
    ticketTotal: input.tickets.length,
    ticketBreaches,
    ticketByCategory: Array.from(ticketByCategory.entries()).map(([name, count]) => ({ name, count })),
    assetTotal,
    assetAssigned,
    assetAvailable,
    assetInRepair,
    trainingTotal,
    trainingCompleted,
    trainingCompletionPct,
  };
}

// =============================================================================
// EDITABLE DEFAULT POLICIES, KB & REQUEST CATALOGUE (ZERO DEMO EMPLOYEE DATA)
// =============================================================================

export function getPhase3cDefaults(packId: string) {
  const perf = getPerformanceDefaultsForPack(packId);
  const expensePolicies: Omit<HrmsExpensePolicyRecord, 'companyId' | 'createdAt' | 'updatedAt'>[] = [
    { id: 'ep_travel', category: 'Travel', designationName: '*', maxAmountInr: 15000, financeApprovalThresholdInr: 5000, receiptRequiredAboveInr: 500, isActive: true },
    { id: 'ep_meals', category: 'Meals', designationName: '*', maxAmountInr: 2500, financeApprovalThresholdInr: 1500, receiptRequiredAboveInr: 300, isActive: true },
    { id: 'ep_lodging', category: 'Lodging', designationName: '*', maxAmountInr: 8000, financeApprovalThresholdInr: 4000, receiptRequiredAboveInr: 500, isActive: true },
    { id: 'ep_mileage', category: 'Mileage', designationName: '*', maxAmountInr: 5000, financeApprovalThresholdInr: 2000, mileageRatePerKmInr: 12, receiptRequiredAboveInr: 2000, isActive: true },
    { id: 'ep_perdiem', category: 'Per Diem', designationName: '*', maxAmountInr: 10000, financeApprovalThresholdInr: 3000, perDiemRateInr: 1200, receiptRequiredAboveInr: 10000, isActive: true },
  ];
  const catalogueItems = [
    { id: 'cat_id_card', category: 'Admin' as const, title: 'ID Card Replacement', description: 'Request a replacement office access/ID card.', slaHours: 48, requiresApproval: false, isActive: true },
    { id: 'cat_bonafide', category: 'HR' as const, title: 'Bonafide / Address Proof Letter', description: 'Request an official employment verification letter.', slaHours: 24, requiresApproval: true, isActive: true },
    { id: 'cat_software', category: 'IT' as const, title: 'Software Licence Request', description: 'Request access or licence for a work tool.', slaHours: 24, requiresApproval: true, isActive: true },
  ];
  return { perf, expensePolicies, catalogueItems };
}

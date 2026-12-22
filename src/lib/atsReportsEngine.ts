import { isTimestampInIstDateRange } from './atsPhase2bEngine';
import type {
  AtsInterviewRecord,
  AtsPlacementRecord,
  AtsRequirementRecord,
  AtsSubmissionRecord,
} from '../types/ats';

export interface AtsReportFilters {
  dateFrom?: string;
  dateTo?: string;
  recruiterUid?: string;
  clientId?: string;
  requirementId?: string;
  vendorId?: string;
}

export interface AtsReportsComputed {
  kpis: {
    openRequirements: number;
    submissions: number;
    interviews: number;
    offers: number;
    joinings: number;
    rejections: number;
  };
  metrics: {
    subToInterviewPct: number;
    interviewToOfferPct: number;
    offerToJoiningPct: number;
    avgTimeToFillDays: number | null;
  };
  pipelineFunnel: { stage: string; count: number }[];
  submissionsPerRequirement: { label: string; jobId: string; count: number }[];
  recruiterWise: {
    uid: string;
    name: string;
    submissions: number;
    interviews: number;
    offers: number;
    joinings: number;
  }[];
  clientWise: {
    clientId: string;
    name: string;
    submissions: number;
    offers: number;
    joinings: number;
  }[];
  endClientWise: {
    name: string;
    submissions: number;
    joinings: number;
  }[];
  itVsNonIt: { type: string; submissions: number; requirements: number }[];
  vendorWise: {
    vendorId: string;
    name: string;
    submissions: number;
    shortlisted: number;
    selected: number;
    joined: number;
  }[];
  monthlyTrends: { month: string; submissions: number; interviews: number; joinings: number }[];
  filteredSubmissions: AtsSubmissionRecord[];
}

const INTERVIEW_STAGE_SET = new Set([
  'Interview Scheduled',
  'Interview Completed',
  'Selected',
  'Offer Released',
  'Offer Accepted',
  'Joined',
]);
const OFFER_STAGE_SET = new Set(['Offer Released', 'Offer Accepted', 'Joined']);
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

function pct(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function toMonthKey(iso?: string): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Computes all Phase 2C ATS analytics strictly over the caller's already visibility-scoped records.
 */
export function computeAtsReports(input: {
  requirements: AtsRequirementRecord[];
  submissions: AtsSubmissionRecord[];
  interviews: AtsInterviewRecord[];
  placements: AtsPlacementRecord[];
  pipelineStages: string[];
  filters: AtsReportFilters;
}): AtsReportsComputed {
  const { requirements, submissions, interviews, placements, pipelineStages, filters } = input;
  const reqMap = new Map(requirements.map((r) => [r.id, r]));

  const filteredSubs = submissions.filter((s) => {
    if ((filters.dateFrom || filters.dateTo) && !isTimestampInIstDateRange(s.submittedAt, filters.dateFrom || '', filters.dateTo || '')) {
      return false;
    }
    if (filters.recruiterUid && s.createdBy !== filters.recruiterUid) return false;
    if (filters.clientId && s.clientId !== filters.clientId) return false;
    if (filters.requirementId && s.requirementId !== filters.requirementId) return false;
    if (filters.vendorId) {
      if (filters.vendorId === '__internal__' && s.sourceType === 'vendor') return false;
      if (filters.vendorId !== '__internal__' && s.vendorId !== filters.vendorId) return false;
    }
    return true;
  });

  const subIds = new Set(filteredSubs.map((s) => s.id));
  const filteredInterviews = interviews.filter(
    (i) => i.status !== 'Cancelled' && (subIds.has(i.submissionId) || (!filters.recruiterUid && !filters.clientId && !filters.requirementId && !filters.vendorId && isTimestampInIstDateRange(i.scheduledAtIso, filters.dateFrom || '', filters.dateTo || '')))
  );
  const filteredPlacements = placements.filter((p) => subIds.has(p.submissionId));

  const openReqs = requirements.filter((r) => {
    if (r.status !== 'Open') return false;
    if (filters.clientId && r.clientId !== filters.clientId) return false;
    if (filters.requirementId && r.id !== filters.requirementId) return false;
    return true;
  });

  const interviewedSubCount = new Set([
    ...filteredInterviews.map((i) => i.submissionId),
    ...filteredSubs.filter((s) => INTERVIEW_STAGE_SET.has(s.stage)).map((s) => s.id),
  ]).size;

  const offeredCount = Math.max(
    filteredPlacements.filter((p) => ['Offered', 'Accepted', 'Joined', 'Backed out', 'Replaced'].includes(p.status)).length,
    filteredSubs.filter((s) => OFFER_STAGE_SET.has(s.stage)).length
  );

  const joinedPlacements = filteredPlacements.filter((p) => p.status === 'Joined');
  const joinedCount = Math.max(
    joinedPlacements.length,
    filteredSubs.filter((s) => s.stage === 'Joined').length
  );

  const rejectionsCount = filteredSubs.filter((s) => s.stage === 'Rejected').length;

  // Avg time to fill (requirement postedAt -> placement actualJoiningDate or joiningDate)
  const fillDurations: number[] = [];
  for (const p of joinedPlacements) {
    const req = reqMap.get(p.requirementId);
    const joinIso = p.actualJoiningDate || p.joiningDate || p.updatedAt;
    if (req?.postedAt && joinIso) {
      const start = new Date(req.postedAt).getTime();
      const end = new Date(joinIso).getTime();
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        fillDurations.push((end - start) / (1000 * 60 * 60 * 24));
      }
    }
  }
  const avgTimeToFillDays =
    fillDurations.length > 0
      ? Math.round((fillDurations.reduce((a, b) => a + b, 0) / fillDurations.length) * 10) / 10
      : null;

  // Pipeline funnel
  const stageCounts = new Map<string, number>();
  pipelineStages.forEach((st) => stageCounts.set(st, 0));
  filteredSubs.forEach((s) => stageCounts.set(s.stage, (stageCounts.get(s.stage) || 0) + 1));
  const pipelineFunnel = Array.from(stageCounts.entries()).map(([stage, count]) => ({ stage, count }));

  // Submissions per requirement
  const reqCounts = new Map<string, { label: string; jobId: string; count: number }>();
  for (const s of filteredSubs) {
    const prev = reqCounts.get(s.requirementId) || {
      label: s.requirementTitle.length > 26 ? `${s.requirementTitle.slice(0, 24)}…` : s.requirementTitle,
      jobId: s.requirementJobId,
      count: 0,
    };
    prev.count += 1;
    reqCounts.set(s.requirementId, prev);
  }
  const submissionsPerRequirement = Array.from(reqCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  // Recruiter-wise performance
  const recMap = new Map<string, { uid: string; name: string; submissions: number; interviews: number; offers: number; joinings: number }>();
  for (const s of filteredSubs) {
    const key = s.sourceType === 'vendor' ? `vendor:${s.vendorId || 'unknown'}` : s.createdBy;
    const name = s.sourceType === 'vendor' ? `${s.vendorName || 'Vendor'} (Vendor)` : s.createdByName || 'Recruiter';
    const prev = recMap.get(key) || { uid: key, name, submissions: 0, interviews: 0, offers: 0, joinings: 0 };
    prev.submissions += 1;
    if (INTERVIEW_STAGE_SET.has(s.stage)) prev.interviews += 1;
    if (OFFER_STAGE_SET.has(s.stage)) prev.offers += 1;
    if (s.stage === 'Joined') prev.joinings += 1;
    recMap.set(key, prev);
  }
  const recruiterWise = Array.from(recMap.values()).sort((a, b) => b.submissions - a.submissions);

  // Client-wise
  const cliMap = new Map<string, { clientId: string; name: string; submissions: number; offers: number; joinings: number }>();
  for (const s of filteredSubs) {
    const prev = cliMap.get(s.clientId) || { clientId: s.clientId, name: `${s.clientCode} ${s.clientName}`, submissions: 0, offers: 0, joinings: 0 };
    prev.submissions += 1;
    if (OFFER_STAGE_SET.has(s.stage)) prev.offers += 1;
    if (s.stage === 'Joined') prev.joinings += 1;
    cliMap.set(s.clientId, prev);
  }
  const clientWise = Array.from(cliMap.values()).sort((a, b) => b.submissions - a.submissions);

  // End-client-wise
  const ecMap = new Map<string, { name: string; submissions: number; joinings: number }>();
  for (const s of filteredSubs) {
    const label = s.endClientName ? `${s.endClientName}` : 'Direct Client';
    const prev = ecMap.get(label) || { name: label, submissions: 0, joinings: 0 };
    prev.submissions += 1;
    if (s.stage === 'Joined') prev.joinings += 1;
    ecMap.set(label, prev);
  }
  const endClientWise = Array.from(ecMap.values()).sort((a, b) => b.submissions - a.submissions);

  // IT vs Non-IT
  let itSubs = 0;
  let nonItSubs = 0;
  for (const s of filteredSubs) {
    const rType = s.requirementType || reqMap.get(s.requirementId)?.requirementType || 'IT';
    if (rType === 'Non-IT') nonItSubs += 1;
    else itSubs += 1;
  }
  const itVsNonIt = [
    {
      type: 'IT',
      submissions: itSubs,
      requirements: requirements.filter((r) => r.requirementType === 'IT').length,
    },
    {
      type: 'Non-IT',
      submissions: nonItSubs,
      requirements: requirements.filter((r) => r.requirementType === 'Non-IT').length,
    },
  ];

  // Vendor-wise
  const vMap = new Map<string, { vendorId: string; name: string; submissions: number; shortlisted: number; selected: number; joined: number }>();
  for (const s of filteredSubs) {
    if (s.sourceType !== 'vendor' || !s.vendorId) continue;
    const prev = vMap.get(s.vendorId) || {
      vendorId: s.vendorId,
      name: s.vendorName || 'Vendor',
      submissions: 0,
      shortlisted: 0,
      selected: 0,
      joined: 0,
    };
    prev.submissions += 1;
    if (SHORTLISTED_SET.has(s.stage)) prev.shortlisted += 1;
    if (SELECTED_SET.has(s.stage)) prev.selected += 1;
    if (s.stage === 'Joined') prev.joined += 1;
    vMap.set(s.vendorId, prev);
  }
  const vendorWise = Array.from(vMap.values()).sort((a, b) => b.submissions - a.submissions);

  // Monthly trends
  const mMap = new Map<string, { month: string; submissions: number; interviews: number; joinings: number }>();
  for (const s of filteredSubs) {
    const mk = toMonthKey(s.submittedAt);
    const prev = mMap.get(mk) || { month: mk, submissions: 0, interviews: 0, joinings: 0 };
    prev.submissions += 1;
    if (INTERVIEW_STAGE_SET.has(s.stage)) prev.interviews += 1;
    if (s.stage === 'Joined') prev.joinings += 1;
    mMap.set(mk, prev);
  }
  const monthlyTrends = Array.from(mMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return {
    kpis: {
      openRequirements: openReqs.length,
      submissions: filteredSubs.length,
      interviews: filteredInterviews.length,
      offers: offeredCount,
      joinings: joinedCount,
      rejections: rejectionsCount,
    },
    metrics: {
      subToInterviewPct: pct(interviewedSubCount, filteredSubs.length),
      interviewToOfferPct: pct(offeredCount, interviewedSubCount),
      offerToJoiningPct: pct(joinedCount, offeredCount),
      avgTimeToFillDays,
    },
    pipelineFunnel,
    submissionsPerRequirement,
    recruiterWise,
    clientWise,
    endClientWise,
    itVsNonIt,
    vendorWise,
    monthlyTrends,
    filteredSubmissions: filteredSubs,
  };
}

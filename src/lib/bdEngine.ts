import {
  BD_BAD_NUMBER_REASONS,
  type BdAnsweredOutcome,
  type BdCallLogRecord,
  type BdCallStatus,
  type BdLeadRecord,
  type BdLeadStage,
  type BdNotAnsweredReason,
  type BdNotInterestedReason,
  type BdSubTab,
} from '../types/bd';

export interface BdImportCanonicalField {
  key:
    | 'companyName'
    | 'industry'
    | 'companySize'
    | 'website'
    | 'city'
    | 'state'
    | 'contactName'
    | 'designation'
    | 'mobileNumber'
    | 'alternateMobileNumber'
    | 'email'
    | 'leadSource'
    | 'hiringNeeds'
    | 'assignedTo'
    | 'remarks';
  label: string;
  required: boolean;
  aliases: string[];
}

export const BD_IMPORT_FIELDS: readonly BdImportCanonicalField[] = [
  { key: 'companyName', label: 'Company Name', required: true, aliases: ['company name', 'company', 'organization', 'organisation', 'account name', 'client'] },
  { key: 'industry', label: 'Industry', required: false, aliases: ['industry', 'sector', 'vertical', 'domain'] },
  { key: 'companySize', label: 'Company Size', required: false, aliases: ['company size', 'size', 'headcount', 'employees', 'employee count'] },
  { key: 'website', label: 'Website', required: false, aliases: ['website', 'web', 'url', 'domain url'] },
  { key: 'city', label: 'City', required: false, aliases: ['city', 'location', 'town'] },
  { key: 'state', label: 'State', required: false, aliases: ['state', 'region', 'province'] },
  { key: 'contactName', label: 'Contact Person Name', required: true, aliases: ['contact person name', 'contact name', 'contact person', 'person name', 'name', 'poc'] },
  { key: 'designation', label: 'Designation', required: false, aliases: ['designation', 'title', 'role', 'job title', 'position'] },
  { key: 'mobileNumber', label: 'Mobile Number', required: true, aliases: ['mobile number', 'mobile', 'phone', 'phone number', 'contact number', 'cell'] },
  { key: 'alternateMobileNumber', label: 'Alternate Mobile Number', required: false, aliases: ['alternate mobile number', 'alternate mobile', 'alt mobile', 'alt phone', 'secondary phone', 'alternate number'] },
  { key: 'email', label: 'Email ID', required: false, aliases: ['email id', 'email', 'email address', 'work email', 'mail'] },
  { key: 'leadSource', label: 'Lead Source', required: false, aliases: ['lead source', 'source', 'channel'] },
  { key: 'hiringNeeds', label: 'Hiring Needs / Requirements', required: false, aliases: ['hiring needs / requirements', 'hiring needs', 'requirements', 'requirement', 'needs', 'roles'] },
  { key: 'assignedTo', label: 'Assigned To', required: false, aliases: ['assigned to', 'assignee', 'owner', 'bd executive', 'executive email', 'assigned email'] },
  { key: 'remarks', label: 'Remarks', required: false, aliases: ['remarks', 'notes', 'comment', 'comments'] },
];

export function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .replace(/\*/g, '')
    .replace(/[()]/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Tolerant heading auto-mapper matching Excel columns to canonical BD fields.
 */
export function autoMapBdHeaders(headers: string[]): Record<string, BdImportCanonicalField['key'] | ''> {
  const mapping: Record<string, BdImportCanonicalField['key'] | ''> = {};
  const used = new Set<string>();
  for (const h of headers) {
    const norm = normalizeHeaderKey(h);
    let matched: BdImportCanonicalField['key'] | '' = '';
    for (const f of BD_IMPORT_FIELDS) {
      if (used.has(f.key)) continue;
      if (f.aliases.some((a) => norm === a || norm.includes(a) || a.includes(norm))) {
        matched = f.key;
        used.add(f.key);
        break;
      }
    }
    mapping[h] = matched;
  }
  return mapping;
}

/**
 * Normalize & validate an Indian 10-digit mobile number (with or without +91 / 91 / 0 prefix).
 */
export function normalizeIndianMobile(raw: unknown): { valid: boolean; normalized: string; display: string } {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let ten = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    ten = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    ten = digits.slice(1);
  }
  const valid = /^[6-9]\d{9}$/.test(ten);
  return {
    valid,
    normalized: ten,
    display: valid ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : String(raw ?? '').trim(),
  };
}

export function isValidOptionalEmail(raw: unknown): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

export function maskMobileNumber(mobile: string, canSeeFull: boolean): string {
  if (canSeeFull) return mobile;
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••••';
  return `••••••${digits.slice(-4)}`;
}

export interface BdValidatedImportRow {
  rowNumber: number;
  data: {
    companyName: string;
    industry?: string;
    companySize?: string;
    website?: string;
    city?: string;
    state?: string;
    contactName: string;
    designation?: string;
    mobileNumber: string;
    normalizedMobile: string;
    alternateMobileNumber?: string;
    normalizedAltMobile?: string;
    email?: string;
    normalizedEmail?: string;
    leadSource?: string;
    hiringNeeds?: string;
    assignedTo?: string;
    remarks?: string;
  };
  errors: string[];
  isDuplicate: boolean;
  duplicateReason?: string;
}

export function validateBdImportRows(
  rows: Record<string, unknown>[],
  mapping: Record<string, BdImportCanonicalField['key'] | ''>,
  existingMobiles: Set<string>,
  existingEmails: Set<string>
): { valid: BdValidatedImportRow[]; duplicates: BdValidatedImportRow[]; errors: BdValidatedImportRow[] } {
  const seenMobiles = new Set(existingMobiles);
  const seenEmails = new Set(existingEmails);
  const valid: BdValidatedImportRow[] = [];
  const duplicates: BdValidatedImportRow[] = [];
  const errors: BdValidatedImportRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rec: Record<string, string> = {};
    Object.entries(mapping).forEach(([header, fieldKey]) => {
      if (!fieldKey) return;
      rec[fieldKey] = String(rawRow[header] ?? '').trim();
    });

    const rowErrors: string[] = [];
    if (!rec.companyName) rowErrors.push('Company Name is required.');
    if (!rec.contactName) rowErrors.push('Contact Person Name is required.');

    const mob = normalizeIndianMobile(rec.mobileNumber);
    if (!rec.mobileNumber) {
      rowErrors.push('Mobile Number is required.');
    } else if (!mob.valid) {
      rowErrors.push('Mobile Number must be a valid 10-digit Indian mobile (with or without +91).');
    }

    let altNormalized = '';
    if (rec.alternateMobileNumber) {
      const altMob = normalizeIndianMobile(rec.alternateMobileNumber);
      if (!altMob.valid) {
        rowErrors.push('Alternate Mobile Number must be a valid 10-digit Indian mobile.');
      } else {
        altNormalized = altMob.normalized;
      }
    }

    if (!isValidOptionalEmail(rec.email)) {
      rowErrors.push('Email ID format is invalid.');
    }

    const normEmail = rec.email ? rec.email.toLowerCase() : '';
    let isDuplicate = false;
    let duplicateReason: string | undefined;

    if (mob.valid && seenMobiles.has(mob.normalized)) {
      isDuplicate = true;
      duplicateReason = `Duplicate mobile (${mob.normalized})`;
    } else if (normEmail && seenEmails.has(normEmail)) {
      isDuplicate = true;
      duplicateReason = `Duplicate email (${normEmail})`;
    }

    const validatedRow: BdValidatedImportRow = {
      rowNumber: idx + 2,
      data: {
        companyName: rec.companyName || '',
        industry: rec.industry || undefined,
        companySize: rec.companySize || undefined,
        website: rec.website || undefined,
        city: rec.city || undefined,
        state: rec.state || undefined,
        contactName: rec.contactName || '',
        designation: rec.designation || undefined,
        mobileNumber: mob.display || rec.mobileNumber || '',
        normalizedMobile: mob.normalized,
        alternateMobileNumber: rec.alternateMobileNumber || undefined,
        normalizedAltMobile: altNormalized || undefined,
        email: rec.email || undefined,
        normalizedEmail: normEmail || undefined,
        leadSource: rec.leadSource || undefined,
        hiringNeeds: rec.hiringNeeds || undefined,
        assignedTo: rec.assignedTo || undefined,
        remarks: rec.remarks || undefined,
      },
      errors: rowErrors,
      isDuplicate,
      duplicateReason,
    };

    if (rowErrors.length > 0) {
      errors.push(validatedRow);
    } else if (isDuplicate) {
      duplicates.push(validatedRow);
    } else {
      if (mob.valid) seenMobiles.add(mob.normalized);
      if (normEmail) seenEmails.add(normEmail);
      valid.push(validatedRow);
    }
  });

  return { valid, duplicates, errors };
}

/**
 * Assign a batch of leads using from_column, round_robin, by_location, or unassigned.
 */
export function assignImportedLead(input: {
  index: number;
  mode: 'from_column' | 'round_robin' | 'by_location' | 'unassigned';
  assignedToEmail?: string;
  state?: string;
  city?: string;
  members: { uid: string; name: string; email: string; teamId?: string; departmentId?: string }[];
  locationMap?: Record<string, string>; // lowercase state/city -> member uid
}): { uid?: string; name?: string; email?: string; teamId?: string; departmentId?: string } {
  if (input.mode === 'unassigned') return {};
  if (input.mode === 'from_column' && input.assignedToEmail) {
    const emailLower = input.assignedToEmail.trim().toLowerCase();
    const match = input.members.find((m) => m.email.toLowerCase() === emailLower);
    if (match) return match;
  }
  if (input.mode === 'round_robin' && input.members.length > 0) {
    return input.members[input.index % input.members.length];
  }
  if (input.mode === 'by_location' && input.locationMap) {
    const cityKey = (input.city || '').trim().toLowerCase();
    const stateKey = (input.state || '').trim().toLowerCase();
    const uid = input.locationMap[cityKey] || input.locationMap[stateKey];
    const match = input.members.find((m) => m.uid === uid);
    if (match) return match;
  }
  return {};
}

export function isBadNumberReason(reason?: BdNotAnsweredReason): boolean {
  return Boolean(reason && BD_BAD_NUMBER_REASONS.includes(reason));
}

export function suggestRetryIso(reason: BdNotAnsweredReason, nowMs = Date.now()): string | undefined {
  if (isBadNumberReason(reason)) return undefined;
  const d = new Date(nowMs);
  if (reason === 'Busy or call disconnected' || reason === 'Ringing with no response') {
    d.setHours(d.getHours() + 3);
  } else {
    d.setDate(d.getDate() + 1);
    d.setHours(10, 30, 0, 0);
  }
  return d.toISOString();
}

/**
 * Derive the automatic lead stage update from a logged call result.
 */
export function deriveStageFromCall(input: {
  callStatus: BdCallStatus;
  outcome?: BdAnsweredOutcome;
  notInterestedReason?: BdNotInterestedReason;
  notAnsweredReason?: BdNotAnsweredReason;
  currentStage: BdLeadStage;
}): { stage: BdLeadStage; isDoNotCall: boolean; numberMarkedBad: boolean } {
  if (input.callStatus === 'Not Answered') {
    const bad = isBadNumberReason(input.notAnsweredReason);
    return {
      stage: input.currentStage === 'New' ? 'Contacted' : input.currentStage,
      isDoNotCall: false,
      numberMarkedBad: bad,
    };
  }
  if (input.outcome === 'Not Interested') {
    const dnc = input.notInterestedReason === 'Do not call again';
    return {
      stage: dnc ? 'Do Not Call' : 'Lost',
      isDoNotCall: dnc,
      numberMarkedBad: false,
    };
  }
  if (input.outcome === 'Interested') {
    return { stage: 'Interested', isDoNotCall: false, numberMarkedBad: false };
  }
  if (input.outcome === 'Meeting Scheduled') {
    return { stage: 'Meeting', isDoNotCall: false, numberMarkedBad: false };
  }
  if (input.outcome === 'Requirement Received') {
    return { stage: 'Proposal', isDoNotCall: false, numberMarkedBad: false };
  }
  if (input.outcome === 'Already working with another agency') {
    return { stage: 'Lost', isDoNotCall: false, numberMarkedBad: false };
  }
  return {
    stage: input.currentStage === 'New' ? 'Contacted' : input.currentStage,
    isDoNotCall: false,
    numberMarkedBad: false,
  };
}

export function getTodayYmd(now = new Date()): string {
  // Format in local/IST calendar day YYYY-MM-DD
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  return ist.toISOString().slice(0, 10);
}

export function getFollowUpBucket(lead: BdLeadRecord, todayYmd = getTodayYmd()): 'today' | 'overdue' | 'upcoming' | 'none' {
  if (!lead.nextFollowUpAt || lead.isDoNotCall || lead.stage === 'Converted' || lead.stage === 'Lost' || lead.stage === 'Do Not Call') {
    return 'none';
  }
  const fYmd = lead.nextFollowUpAt.slice(0, 10);
  if (fYmd < todayYmd) return 'overdue';
  if (fYmd === todayYmd) return 'today';
  return 'upcoming';
}

/**
 * Determine if a lead belongs in a given sub-tab (enforcing Do Not Call exclusion from call queues).
 */
export function leadMatchesSubTab(lead: BdLeadRecord, tab: BdSubTab, todayYmd = getTodayYmd()): boolean {
  if (tab === 'all') return true;
  if (tab === 'converted') return lead.stage === 'Converted';
  if (tab === 'lost_dnc') return lead.stage === 'Lost' || lead.stage === 'Do Not Call' || lead.isDoNotCall;
  // Active call queues exclude DNC, Lost, and Converted
  if (lead.isDoNotCall || lead.stage === 'Do Not Call' || lead.stage === 'Lost' || lead.stage === 'Converted') {
    return false;
  }
  if (tab === 'today') return getFollowUpBucket(lead, todayYmd) === 'today';
  if (tab === 'overdue') return getFollowUpBucket(lead, todayYmd) === 'overdue';
  if (tab === 'new') return lead.attemptCount === 0 && lead.stage === 'New';
  if (tab === 'answered') return lead.lastCallStatus === 'Answered';
  if (tab === 'not_answered') return lead.lastCallStatus === 'Not Answered';
  return true;
}

export function countLeadsBySubTab(leads: BdLeadRecord[], todayYmd = getTodayYmd()): Record<BdSubTab, number> {
  const tabs: BdSubTab[] = ['today', 'overdue', 'new', 'answered', 'not_answered', 'converted', 'lost_dnc', 'all'];
  const out = {} as Record<BdSubTab, number>;
  for (const t of tabs) {
    out[t] = leads.filter((l) => leadMatchesSubTab(l, t, todayYmd)).length;
  }
  return out;
}

export function getStaleLeads(leads: BdLeadRecord[], days = 7, nowMs = Date.now()): BdLeadRecord[] {
  const cutoff = nowMs - days * 86400_000;
  return leads.filter((l) => {
    if (l.isDoNotCall || l.stage === 'Converted' || l.stage === 'Lost' || l.stage === 'Do Not Call') return false;
    const ref = l.lastCallAt || l.updatedAt || l.createdAt;
    const t = new Date(ref).getTime();
    return Number.isFinite(t) && t < cutoff;
  });
}

export function buildDailyDigestText(leads: BdLeadRecord[], todayYmd = getTodayYmd()): {
  todayCount: number;
  overdueCount: number;
  staleCount: number;
  message: string;
} {
  const todayCount = leads.filter((l) => leadMatchesSubTab(l, 'today', todayYmd)).length;
  const overdueCount = leads.filter((l) => leadMatchesSubTab(l, 'overdue', todayYmd)).length;
  const staleCount = getStaleLeads(leads, 7).length;
  const message = `${todayCount} follow-up${todayCount === 1 ? '' : 's'} today, ${overdueCount} overdue${staleCount > 0 ? `, ${staleCount} inactive for 7+ days` : ''}.`;
  return { todayCount, overdueCount, staleCount, message };
}

export function buildWhatsAppUrl(mobile: string, contactName: string, companyName: string): string {
  const norm = normalizeIndianMobile(mobile);
  const phone = norm.valid ? `91${norm.normalized}` : mobile.replace(/\D/g, '');
  const text = encodeURIComponent(`Hello ${contactName}, I am reaching out from ${companyName}. Would you have a few minutes to connect?`);
  return `https://wa.me/${phone}?text=${text}`;
}

/**
 * Compute Manager Dashboard KPIs, member table, outcome/reason breakdowns, and charts.
 */
export function computeBdDashboardStats(input: {
  leads: BdLeadRecord[];
  calls: BdCallLogRecord[];
  members: { uid: string; name: string; dailyTarget?: number }[];
  todayYmd?: string;
}) {
  const todayYmd = input.todayYmd || getTodayYmd();
  const nowMs = Date.now();
  const weekAgoIso = new Date(nowMs - 7 * 86400_000).toISOString();
  const monthPrefix = todayYmd.slice(0, 7);

  const leadsAssigned = input.leads.length;
  const notYetCalled = input.leads.filter((l) => l.attemptCount === 0).length;
  const callsMade = input.calls.length;
  const answeredCalls = input.calls.filter((c) => c.callStatus === 'Answered').length;
  const notAnsweredCalls = input.calls.filter((c) => c.callStatus === 'Not Answered').length;
  const interested = input.leads.filter((l) => l.stage === 'Interested' || l.lastOutcome === 'Interested').length;
  const notInterested = input.leads.filter((l) => l.lastOutcome === 'Not Interested').length;
  const callBacks = input.leads.filter((l) => l.lastOutcome === 'Call Back').length;
  const followUpsDue = input.leads.filter((l) => leadMatchesSubTab(l, 'today', todayYmd)).length;
  const overdue = input.leads.filter((l) => leadMatchesSubTab(l, 'overdue', todayYmd)).length;
  const meetings = input.leads.filter((l) => l.lastOutcome === 'Meeting Scheduled' || l.stage === 'Meeting').length;
  const requirementsReceived = input.leads.filter((l) => l.lastOutcome === 'Requirement Received' || l.stage === 'Proposal').length;
  const converted = input.leads.filter((l) => l.stage === 'Converted').length;

  // Breakdowns
  const answeredOutcomeMap = new Map<string, number>();
  const notAnsweredReasonMap = new Map<string, number>();
  const callsByDayMap = new Map<string, { day: string; answered: number; notAnswered: number }>();

  for (const c of input.calls) {
    if (c.callStatus === 'Answered' && c.outcome) {
      answeredOutcomeMap.set(c.outcome, (answeredOutcomeMap.get(c.outcome) || 0) + 1);
    }
    if (c.callStatus === 'Not Answered' && c.notAnsweredReason) {
      notAnsweredReasonMap.set(c.notAnsweredReason, (notAnsweredReasonMap.get(c.notAnsweredReason) || 0) + 1);
    }
    const day = (c.calledAt || c.createdAt || '').slice(0, 10);
    if (day) {
      const cur = callsByDayMap.get(day) || { day, answered: 0, notAnswered: 0 };
      if (c.callStatus === 'Answered') cur.answered += 1;
      else cur.notAnswered += 1;
      callsByDayMap.set(day, cur);
    }
  }

  const teamRows = input.members.map((m) => {
    const memberLeads = input.leads.filter((l) => l.assigneeId === m.uid || l.ownerId === m.uid);
    const memberCalls = input.calls.filter((c) => c.calledByUid === m.uid);
    const callsToday = memberCalls.filter((c) => (c.calledAt || '').slice(0, 10) === todayYmd).length;
    const callsWeek = memberCalls.filter((c) => (c.calledAt || '') >= weekAgoIso).length;
    const callsMonth = memberCalls.filter((c) => (c.calledAt || '').slice(0, 7) === monthPrefix).length;
    const ans = memberCalls.filter((c) => c.callStatus === 'Answered').length;
    const total = memberCalls.length;
    const lastAct = memberCalls
      .map((c) => c.calledAt || c.createdAt)
      .sort((a, b) => b.localeCompare(a))[0];

    return {
      uid: m.uid,
      name: m.name,
      dailyTarget: m.dailyTarget || 40,
      leadsCount: memberLeads.length,
      callsToday,
      callsWeek,
      callsMonth,
      answeredPct: total > 0 ? Math.round((ans / total) * 100) : 0,
      notAnsweredPct: total > 0 ? Math.round(((total - ans) / total) * 100) : 0,
      interested: memberLeads.filter((l) => l.lastOutcome === 'Interested' || l.stage === 'Interested').length,
      pendingFollowUps: memberLeads.filter((l) => leadMatchesSubTab(l, 'today', todayYmd)).length,
      overdueFollowUps: memberLeads.filter((l) => leadMatchesSubTab(l, 'overdue', todayYmd)).length,
      meetings: memberLeads.filter((l) => l.stage === 'Meeting' || l.lastOutcome === 'Meeting Scheduled').length,
      conversions: memberLeads.filter((l) => l.stage === 'Converted').length,
      lastActivity: lastAct || '',
    };
  });

  const funnel = [
    { stage: 'Leads', count: leadsAssigned },
    { stage: 'Called', count: leadsAssigned - notYetCalled },
    { stage: 'Answered', count: input.leads.filter((l) => l.lastCallStatus === 'Answered').length },
    { stage: 'Interested', count: interested },
    { stage: 'Meeting', count: meetings },
    { stage: 'Converted', count: converted },
  ];

  return {
    cards: {
      leadsAssigned,
      notYetCalled,
      callsMade,
      answeredCalls,
      notAnsweredCalls,
      interested,
      notInterested,
      callBacks,
      followUpsDue,
      overdue,
      meetings,
      requirementsReceived,
      converted,
    },
    answeredBreakdown: Array.from(answeredOutcomeMap.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    notAnsweredBreakdown: Array.from(notAnsweredReasonMap.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    callsPerDay: Array.from(callsByDayMap.values()).sort((a, b) => a.day.localeCompare(b.day)).slice(-14),
    teamRows,
    funnel,
  };
}

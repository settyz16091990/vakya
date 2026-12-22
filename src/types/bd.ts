export type BdLeadStage =
  | 'New'
  | 'Contacted'
  | 'Interested'
  | 'Meeting'
  | 'Proposal'
  | 'Converted'
  | 'Lost'
  | 'Do Not Call';

export type BdCallStatus = 'Answered' | 'Not Answered';

export type BdAnsweredOutcome =
  | 'Interested'
  | 'Not Interested'
  | 'Call Back'
  | 'Follow-up 1'
  | 'Follow-up 2'
  | 'Follow-up 3'
  | 'Follow-up 4+'
  | 'Meeting Scheduled'
  | 'Requirement Received'
  | 'Already working with another agency'
  | 'Wrong person or referred';

export type BdNotInterestedReason =
  | 'No hiring currently'
  | 'Using in-house team'
  | 'Using another agency'
  | 'Budget or commission issue'
  | 'Not the decision maker'
  | 'Do not call again'
  | 'Other';

export type BdNotAnsweredReason =
  | 'Switched off'
  | 'No network or out of coverage'
  | 'Not reachable'
  | 'Ringing with no response'
  | 'Busy or call disconnected'
  | 'Call declined'
  | 'Number not in use'
  | 'Wrong number'
  | 'Invalid or does not exist'
  | 'Incoming calls barred'
  | 'Other';

export type BdInterestLevel = 'Hot' | 'Warm' | 'Cold';

export type BdMeetingMode = 'Video Call' | 'Phone Call' | 'In Person';

export type BdSubTab =
  | 'today'
  | 'overdue'
  | 'new'
  | 'answered'
  | 'not_answered'
  | 'converted'
  | 'lost_dnc'
  | 'all';

export type BdAssignmentMode = 'from_column' | 'round_robin' | 'by_location' | 'unassigned';

export const BD_EXCEL_TEMPLATE_HEADERS: readonly string[] = [
  'Company Name *',
  'Industry',
  'Company Size',
  'Website',
  'City',
  'State',
  'Contact Person Name *',
  'Designation',
  'Mobile Number *',
  'Alternate Mobile Number',
  'Email ID',
  'Lead Source',
  'Hiring Needs / Requirements',
  'Assigned To',
  'Remarks',
];

export const BD_ANSWERED_OUTCOMES: readonly BdAnsweredOutcome[] = [
  'Interested',
  'Not Interested',
  'Call Back',
  'Follow-up 1',
  'Follow-up 2',
  'Follow-up 3',
  'Follow-up 4+',
  'Meeting Scheduled',
  'Requirement Received',
  'Already working with another agency',
  'Wrong person or referred',
];

export const BD_NOT_INTERESTED_REASONS: readonly BdNotInterestedReason[] = [
  'No hiring currently',
  'Using in-house team',
  'Using another agency',
  'Budget or commission issue',
  'Not the decision maker',
  'Do not call again',
  'Other',
];

export const BD_NOT_ANSWERED_REASONS: readonly BdNotAnsweredReason[] = [
  'Switched off',
  'No network or out of coverage',
  'Not reachable',
  'Ringing with no response',
  'Busy or call disconnected',
  'Call declined',
  'Number not in use',
  'Wrong number',
  'Invalid or does not exist',
  'Incoming calls barred',
  'Other',
];

export const BD_BAD_NUMBER_REASONS: readonly BdNotAnsweredReason[] = [
  'Number not in use',
  'Wrong number',
  'Invalid or does not exist',
];

export const BD_LEAD_STAGES: readonly BdLeadStage[] = [
  'New',
  'Contacted',
  'Interested',
  'Meeting',
  'Proposal',
  'Converted',
  'Lost',
  'Do Not Call',
];

export interface BdBatchRecord {
  id: string;
  companyId: string;
  name: string;
  fileName: string;
  totalRows: number;
  importedCount: number;
  skippedDuplicateCount: number;
  errorCount: number;
  assignmentMode: BdAssignmentMode;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt: string;
}

export interface BdLeadRecord {
  id: string;
  companyId: string;
  batchId?: string;
  batchName?: string;
  // Exact sample template fields
  companyName: string;
  industry?: string;
  companySize?: string;
  website?: string;
  city?: string;
  state?: string;
  contactName: string;
  designation?: string;
  mobileNumber: string;
  normalizedMobile: string; // 10-digit Indian mobile
  alternateMobileNumber?: string;
  normalizedAltMobile?: string;
  email?: string;
  normalizedEmail?: string;
  leadSource?: string;
  hiringNeeds?: string;
  remarks?: string;
  // Workflow & status
  stage: BdLeadStage;
  isDoNotCall: boolean;
  numberMarkedBad: boolean;
  badNumberReason?: BdNotAnsweredReason;
  attemptCount: number;
  lastCallStatus?: BdCallStatus;
  lastOutcome?: BdAnsweredOutcome;
  lastNotInterestedReason?: BdNotInterestedReason;
  lastNotAnsweredReason?: BdNotAnsweredReason;
  lastCallNotes?: string;
  lastCallAt?: string;
  lastCalledByUid?: string;
  lastCalledByName?: string;
  nextFollowUpAt?: string; // ISO string or YYYY-MM-DDTHH:MM
  interestLevel?: BdInterestLevel;
  expectedRequirement?: string;
  decisionMaker?: string;
  bestTimeToCall?: string;
  // Meeting / requirement metadata
  meetingAt?: string;
  meetingMode?: BdMeetingMode;
  requirementRoles?: string;
  requirementCount?: number;
  requirementLocation?: string;
  referredContactName?: string;
  referredContactPhone?: string;
  // Duplicate & conversion
  duplicateWarning?: string;
  convertedTo?: 'ats_client' | 'crm_account' | 'both';
  convertedRecordId?: string;
  convertedAt?: string;
  // Ownership & visibility scope
  assigneeId?: string;
  assigneeName?: string;
  assigneeEmail?: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BdCallLogRecord {
  id: string;
  companyId: string;
  leadId: string;
  attemptNumber: number;
  calledByUid: string;
  calledByName: string;
  calledAt: string; // ISO
  callStatus: BdCallStatus;
  outcome?: BdAnsweredOutcome;
  notInterestedReason?: BdNotInterestedReason;
  notAnsweredReason?: BdNotAnsweredReason;
  callNotes?: string;
  followUpNotes?: string;
  nextFollowUpAt?: string;
  interestLevel?: BdInterestLevel;
  expectedRequirement?: string;
  decisionMaker?: string;
  bestTimeToCall?: string;
  meetingAt?: string;
  meetingMode?: BdMeetingMode;
  requirementRoles?: string;
  requirementCount?: number;
  requirementLocation?: string;
  referredContactName?: string;
  referredContactPhone?: string;
  callDurationSec?: number;
  // Admin correction metadata (audit logged)
  adminCorrected?: boolean;
  adminCorrectionReason?: string;
  adminCorrectedByUid?: string;
  adminCorrectedByName?: string;
  adminCorrectedAt?: string;
  // Visibility mirrors parent lead
  ownerId: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
}

export interface BdAssignmentHistoryRecord {
  id: string;
  companyId: string;
  leadId: string;
  fromAssigneeId?: string;
  fromAssigneeName?: string;
  toAssigneeId?: string;
  toAssigneeName?: string;
  reassignedByUid: string;
  reassignedByName: string;
  reason?: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
}

export interface BdTargetRecord {
  id: string; // member uid
  companyId: string;
  userUid: string;
  userName: string;
  dailyCallTarget: number;
  updatedByUid: string;
  updatedAt: string;
}

export interface BdAuditRecord {
  id: string;
  companyId: string;
  action: string;
  resourceId?: string;
  actorUid: string;
  actorName: string;
  summary: string;
  reason?: string;
  createdAt: string;
}

export function bdPaths(companyId: string) {
  const root = `companies/${companyId}/bd/${companyId}_bd`;
  return {
    root,
    batches: `${root}/batches`,
    batchDoc: (id: string) => `${root}/batches/${id}`,
    leads: `${root}/leads`,
    leadDoc: (leadId: string) => `${root}/leads/${leadId}`,
    leadCalls: (leadId: string) => `${root}/leads/${leadId}/calls`,
    leadCallDoc: (leadId: string, callId: string) => `${root}/leads/${leadId}/calls/${callId}`,
    leadAssignments: (leadId: string) => `${root}/leads/${leadId}/assignments`,
    leadAssignmentDoc: (leadId: string, histId: string) => `${root}/leads/${leadId}/assignments/${histId}`,
    targets: `${root}/targets`,
    targetDoc: (uid: string) => `${root}/targets/${uid}`,
    auditLogs: `${root}/audit`,
    auditDoc: (id: string) => `${root}/audit/${id}`,
  };
}

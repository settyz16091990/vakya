export type AtsClientType = 'direct' | 'has_end_clients';
export type AtsActiveStatus = 'active' | 'inactive';

export interface AtsClientRecord {
  id: string;
  companyId: string;
  clientCode: string; // e.g. CL-0001
  name: string;
  normalizedName: string; // lowercase, stripped spaces & punctuation for duplicate warning
  clientType: AtsClientType;
  status: AtsActiveStatus;
  contactPerson?: string;
  email?: string;
  phone?: string;
  location?: string;
  notes?: string;
  clientProfileNotes?: string; // Culture & deal-breakers for later AI screening; NEVER shown to vendors
  requirementsCount?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AtsEndClientRecord {
  id: string;
  companyId: string;
  clientId: string;
  clientCode: string;
  endClientCode: string; // e.g. CL-0002-E01
  name: string;
  normalizedName: string;
  status: AtsActiveStatus;
  location?: string;
  notes?: string;
  requirementsCount?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type AtsRequirementType = 'IT' | 'Non-IT';
export type AtsWorkMode = 'Onsite' | 'Hybrid' | 'Remote';
export type AtsPriority = 'High' | 'Medium' | 'Low';
export type AtsRequirementStatus = 'Open' | 'On Hold' | 'Closed';
export type AtsEngagementType = 'Full-Time' | 'Contract' | 'Contract-to-Hire' | 'Part-Time';
export type AtsRequirementVisibility = 'all_recruiters' | 'selected';

export interface AtsRequirementRecord {
  id: string;
  companyId: string;
  jobId: string; // e.g. JOB-0001
  title: string;
  clientId: string;
  clientCode: string; // Snapshot copy
  clientName: string; // Snapshot copy
  endClientId?: string | null; // null => Direct (no end client)
  endClientCode?: string;
  endClientName?: string;
  requirementType: AtsRequirementType;
  engagementType?: AtsEngagementType;
  locations: string[];
  workMode: AtsWorkMode;
  experienceMin?: number;
  experienceMax?: number;
  experienceRangeText: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  budgetOrSalary?: string;
  openings: number;
  jobDescriptionText?: string;
  jdFileName?: string;
  jdStoragePath?: string;
  noticePeriodPreference?: string;
  priority: AtsPriority;
  status: AtsRequirementStatus;
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  statusUpdatedByName?: string;
  assignedRecruiterUids: string[];
  assignedTeamIds: string[];
  visibility: AtsRequirementVisibility;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  // Phase 2C: Vendor sharing controls
  vendorShareMode?: 'none' | 'all_approved' | 'selected';
  sharedVendorIds?: string[];
  maxSubmissionsPerVendor?: number | null;
  showBudgetToVendors?: boolean;
  revealClientToVendors?: boolean;
  postedAt: string; // ISO full timestamp for exact NEWEST FIRST sorting
  createdAt: string;
  updatedAt: string;
}

export type ResumeExtractionStatus =
  | 'reading'
  | 'indexed'
  | 'scanned_no_text'
  | 'unreadable_doc'
  | 'no_resume';

export interface AtsResumeVersion {
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storagePath: string;
  uploadedBy: string;
  uploadedByName?: string;
  uploadedAt: string;
}

export interface AtsCandidateRecord {
  id: string;
  companyId: string;
  name: string;
  primaryEmail?: string;
  alternateEmails: string[];
  primaryPhone?: string;
  alternatePhones: string[];
  currentLocation?: string;
  preferredLocations: string[];
  totalExperienceYears?: number | null;
  totalExperienceText?: string;
  currentCompany?: string;
  currentDesignation?: string;
  industry?: string;
  keySkills: string[];
  // NOTE: Current & Expected salary are stored ONLY in the split subcollection
  // companies/{companyId}/ats/{companyId}_candidates/items/{candidateId}/salary/current
  // guarded by ats.salary.view in Firestore rules!
  hasSalaryOnFile?: boolean;
  noticePeriodText?: string;
  noticePeriodDays?: number | null;
  source: 'resume_upload' | 'excel_import' | 'manual';
  appliedJobTitle?: string;
  suggestedRequirementId?: string | null;
  uploadedBy: string;
  uploadedByName?: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  uploadBatchId?: string;
  uploadBatchName?: string;
  notes?: string;
  isIncomplete: boolean;
  doNotContact: boolean;
  isSoftDeleted?: boolean;
  softDeletedAt?: string | null;
  purgeScheduledAt?: string | null;
  resumeStatus: ResumeExtractionStatus;
  currentResume?: AtsResumeVersion | null;
  previousResumes: AtsResumeVersion[];
  normalizedFileName?: string;
  fileSha256?: string;
  restrictedDocTypes?: string[]; // Non-PII type labels (e.g. 'PAN Card') so unauthorized viewers see 'Restricted' rows while rules block actual doc & file access
  createdAt: string;
  updatedAt: string;
}

/**
 * Split-collection salary record strictly gated by `ats.salary.view` in Firestore rules.
 */
export interface AtsCandidateSalaryRecord {
  id: string;
  companyId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  currentSalaryText?: string;
  currentSalaryAnnualInr?: number | null;
  expectedSalaryText?: string;
  expectedSalaryAnnualInr?: number | null;
  updatedAt: string;
}

/**
 * Separate subcollection for extracted resume text (up to 200,000 chars) so the main
 * candidate document stays tiny and well below Firestore's 1 MB document limit.
 */
export interface AtsResumeTextRecord {
  id: string;
  companyId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  version: number;
  rawText: string; // Truncated safely to 200,000 characters
  lowercaseText: string;
  extractionStatus: ResumeExtractionStatus;
  pageCount?: number;
  updatedAt: string;
}

/**
 * Per-resume inverted search index for sub-2-second search across 5,000+ resumes
 * using Firestore `array-contains-any` on `tokens` + client-side TF ranking.
 */
export interface AtsSearchIndexRecord {
  id: string; // same as candidateId
  companyId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  tokens: string[]; // Deduplicated normalized tokens & canonical phrases (<= 1000)
  tokenFreq: Record<string, number>; // Term frequency for relevance ranking
  snippetSource: string; // First 25,000 chars of clean text for instant highlighted snippets
  skillsLower: string[];
  updatedAt: string;
}

export type AtsCandidateDocType = 'Resume' | 'PAN Card' | 'Aadhaar Card' | 'RTR' | 'Other';

export interface AtsCandidateDocumentRecord {
  id: string;
  companyId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  documentType: AtsCandidateDocType;
  customTypeName?: string;
  isSensitive: boolean; // true for PAN Card and Aadhaar Card
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  storagePath: string;
  uploadedBy: string;
  uploadedByName?: string;
  createdAt: string;
}

export interface AtsUploadBatchRecord {
  id: string;
  companyId: string;
  name: string;
  source: 'resume_upload' | 'excel_import' | 'client_excel_import';
  uploadedBy: string;
  uploadedByName?: string;
  totalFiles: number;
  uploadedCount: number;
  duplicateSkippedCount: number;
  updatedVersionCount: number;
  incompleteCount: number;
  failedCount: number;
  createdAt: string;
}

export interface AtsIndustryDefaults {
  requirementTypes: AtsRequirementType[];
  priorities: AtsPriority[];
  statuses: AtsRequirementStatus[];
  engagementTypes: AtsEngagementType[];
  defaultRequirementType: AtsRequirementType;
}

// ============================================================================
// PHASE 2B: SUBMISSIONS, PIPELINE, INTERVIEWS & PLACEMENTS
// ============================================================================

export type AtsDateRangePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type AtsAiModelId = 'claude-sonnet-5-5' | 'claude-haiku-5-5';
export type AtsAiScreeningStatus =
  | 'not_screened'
  | 'waiting_for_resume_text'
  | 'no_readable_text'
  | 'queued'
  | 'screening'
  | 'completed'
  | 'failed'
  | 'quota_reached'
  | 'disabled';

export type AtsAiRecommendation = 'Submit' | 'Hold' | 'Reject';
export type AtsAiRecruiterDecision = 'agree' | 'override';

export interface AtsSettingsRecord {
  id: string;
  companyId: string;
  pipelineStages: string[];
  outcomeStages: string[]; // e.g. Rejected, On Hold, Dropped Out
  duplicateLockPeriodDays: number; // 0 = forever (no duplicate ever allowed); >0 = lock period in days
  staleSubmissionDays: number; // default 7
  guaranteeReminderDays: number; // default 14
  // Phase 2C settings
  vendorSharedStages?: string[];
  vendorShareNotesByDefault?: boolean;
  vendorTermsText?: string;
  aiScreeningEnabled?: boolean;
  aiScreeningModel?: AtsAiModelId;
  aiMonthlyQuota?: number; // Monthly cap configured by Admin/plan
  weeklySummaryEnabled?: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export interface AtsSubmissionRecord {
  id: string;
  companyId: string;
  requirementId: string;
  requirementJobId: string;
  requirementTitle: string;
  requirementType?: AtsRequirementType;
  clientId: string;
  clientCode: string;
  clientName: string;
  endClientId?: string | null;
  endClientCode?: string;
  endClientName?: string;
  candidateId: string;
  candidateName: string;
  candidateEmail?: string;
  candidatePhone?: string;
  // NOTE: Current CTC & Expected CTC are stored ONLY in the split subcollection
  // companies/{companyId}/ats/{companyId}_ats/submissions/{subId}/salary/current
  // strictly guarded by ats.salary.view in Firestore rules!
  hasSalaryOnFile?: boolean;
  noticePeriodText?: string;
  currentLocation?: string;
  totalExperienceText?: string;
  relevantExperienceText?: string;
  skills: string[];
  recruiterNotes?: string;
  // Non-PII document badge summary (actual files & PAN/Aadhaar docs stay under candidate/documents gated by rules)
  documentTypesPresent: AtsCandidateDocType[];
  stage: string;
  stageReason?: string;
  lastStageUpdatedAt: string; // ISO timestamp for stale-submission tracking
  submittedAt: string; // Full ISO timestamp for exact NEWEST FIRST sorting & IST range filtering
  createdBy: string;
  createdByName: string;
  ownerId: string; // Matches createdBy for Own/Team/Department/All visibility scope rules
  teamId?: string;
  departmentId?: string;
  // Phase 2C: Vendor origin (strictly internal view; vendor reads VendorSubmission projection only)
  sourceType?: 'internal' | 'vendor';
  vendorId?: string | null;
  vendorName?: string | null;
  vendorSubmittedByUid?: string | null;
  vendorSubmittedByName?: string | null;
  sharedFeedback?: string | null;
  resumeFileName?: string | null;
  resumeStoragePath?: string | null;
  // Phase 2C: AI Screening summary (NEVER exposed to vendors; scoped identically to submission)
  aiScreeningStatus?: AtsAiScreeningStatus;
  aiScore?: number | null;
  aiRecommendation?: AtsAiRecommendation | null;
  aiScreenedAt?: string | null;
  aiResumeVersion?: number | null;
  aiPromptVersion?: string | null;
  aiModel?: string | null;
  aiRecruiterDecision?: AtsAiRecruiterDecision | null;
  aiRecruiterDecisionNote?: string | null;
  aiRecruiterDecidedBy?: string | null;
  aiRecruiterDecidedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Split-collection submission CTC record strictly gated by `ats.salary.view` + scope.
 */
export interface AtsSubmissionSalaryRecord {
  id: string;
  companyId: string;
  submissionId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  currentCtcText?: string;
  currentCtcAnnualInr?: number | null;
  expectedCtcText?: string;
  expectedCtcAnnualInr?: number | null;
  updatedAt: string;
}

export interface AtsStageHistoryRecord {
  id: string;
  companyId: string;
  submissionId: string;
  requirementId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  fromStage: string | null;
  toStage: string;
  comment?: string;
  reason?: string;
  changedBy: string;
  changedByName: string;
  changedAt: string; // Full ISO timestamp
}

export interface AtsSubmissionCommentRecord {
  id: string;
  companyId: string;
  submissionId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export type AtsInterviewMode = 'Phone' | 'Video' | 'In-person';
export type AtsInterviewStatus = 'Scheduled' | 'Rescheduled' | 'Completed' | 'Cancelled';
export type AtsInterviewOutcome = 'Selected' | 'Rejected' | 'Next round' | 'On hold';

export interface AtsInterviewRecord {
  id: string;
  companyId: string;
  submissionId: string;
  requirementId: string;
  requirementJobId: string;
  requirementTitle: string;
  clientId: string;
  clientCode: string;
  clientName: string;
  candidateId: string;
  candidateName: string;
  candidatePhone?: string;
  candidateEmail?: string;
  scheduledDateYmd: string; // YYYY-MM-DD in IST
  scheduledTimeHm: string; // HH:mm (24h) in IST
  scheduledAtIso: string; // Exact ISO instant in UTC corresponding to IST date+time
  round: string; // e.g. Round 1, Technical, Managerial, HR, Final
  mode: AtsInterviewMode;
  meetingLinkOrLocation?: string;
  interviewerName?: string;
  interviewerContact?: string;
  instructions?: string;
  status: AtsInterviewStatus;
  cancelReason?: string;
  outcome?: AtsInterviewOutcome | null;
  rating?: number | null; // 1 to 5
  feedback?: string;
  ownerId: string; // Matches submission ownerId for strict visibility scope
  createdBy: string;
  createdByName: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AtsInterviewReminderRecord {
  id: string;
  companyId: string;
  interviewId: string;
  submissionId: string;
  candidateName: string;
  requirementTitle: string;
  recipientUid: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  offsetHours: 24 | 1;
  remindAtIso: string;
  channel: 'in_app_and_email';
  status: 'scheduled' | 'sent' | 'cancelled';
  createdAt: string;
}

export type AtsPlacementStatus = 'Offered' | 'Accepted' | 'Joined' | 'Backed out' | 'Replaced';
export type AtsFeeType = 'percentage' | 'fixed';

export interface AtsPlacementRecord {
  id: string;
  companyId: string;
  submissionId: string;
  requirementId: string;
  requirementJobId: string;
  requirementTitle: string;
  clientId: string;
  clientCode: string;
  clientName: string;
  endClientId?: string | null;
  endClientCode?: string;
  endClientName?: string;
  candidateId: string;
  candidateName: string;
  offerDate?: string; // YYYY-MM-DD
  joiningDate?: string; // YYYY-MM-DD expected
  actualJoiningDate?: string; // YYYY-MM-DD actual
  guaranteeDays: number;
  guaranteeEndDate?: string; // YYYY-MM-DD auto-calculated
  status: AtsPlacementStatus;
  notes?: string;
  // NOTE: Offered CTC lives in /placements/{id}/salary/current (ats.salary.view)
  // NOTE: Client fee & expectedFeeAmount live in /placements/{id}/fees/current (ats.placements.view_fees)
  hasSalaryOnFile?: boolean;
  hasFeeOnFile?: boolean;
  ownerId: string; // Submission owner for visibility scope
  createdBy: string;
  createdByName: string;
  teamId?: string;
  departmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AtsPlacementSalaryRecord {
  id: string;
  companyId: string;
  placementId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  offeredCtcText?: string;
  offeredCtcAnnualInr?: number | null;
  updatedAt: string;
}

export interface AtsPlacementFeeRecord {
  id: string;
  companyId: string;
  placementId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  feeType: AtsFeeType;
  feeValue: number; // Percentage (e.g. 8.33) or fixed INR amount
  expectedFeeAmountInr: number;
  updatedAt: string;
}

// ============================================================================
// PHASE 2C: VENDORS (VMS), AI SCREENING & REPORTS
// ============================================================================

/**
 * Vendor-safe projection of a shared Job Requirement.
 * Contains ZERO clientProfileNotes, ZERO internal notes, and hides clientName/endClientName/budget
 * unless explicitly toggled ON for that requirement.
 */
export interface AtsVendorRequirementProjection {
  id: string; // Same as requirementId
  companyId: string;
  jobId: string;
  title: string;
  requirementType: AtsRequirementType;
  engagementType?: AtsEngagementType;
  skills: string[];
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  experienceRangeText: string;
  locations: string[];
  workMode: AtsWorkMode;
  openings: number;
  jobDescriptionText?: string;
  postedAt: string;
  status: AtsRequirementStatus;
  clientDisplay: string; // Either clientCode / 'Confidential client', or revealed clientName
  endClientDisplay?: string | null;
  budgetDisplay?: string | null; // Null unless showBudgetToVendors === true
  vendorShareMode: 'all_approved' | 'selected';
  sharedVendorIds: string[];
  maxSubmissionsPerVendor?: number | null;
  updatedAt: string;
}

/**
 * Vendor-safe projection of a submission made by a vendor.
 * Never contains internal notes, other vendors' info, clientProfileNotes, or AI screening results.
 */
export interface AtsVendorSubmissionRecord {
  id: string; // Matches company submission id
  companyId: string;
  vendorId: string;
  vendorName: string;
  requirementId: string;
  requirementJobId: string;
  requirementTitle: string;
  clientDisplay: string;
  candidateName: string;
  candidateEmail?: string;
  candidatePhone?: string;
  currentCtcText?: string;
  expectedCtcText?: string;
  noticePeriodText?: string;
  currentLocation?: string;
  totalExperienceText?: string;
  relevantExperienceText?: string;
  skills: string[];
  vendorNotes?: string;
  resumeFileName: string;
  resumeMimeType: string;
  resumeSizeBytes: number;
  resumeStoragePath: string;
  stageDisplay: string; // Only stages permitted by vendorSharedStages, else 'In Review'
  sharedFeedback?: string | null; // Only company-shared notes
  submittedByUid: string; // Vendor recruiter who submitted (Own scope for vendor_user)
  submittedByName: string;
  submittedAt: string;
  updatedAt: string;
}

export interface AiMustHaveMatch {
  requirement: string;
  evidence: string;
}

export interface AiRedFlag {
  type: string;
  detail: string;
}

export interface AiSkillRow {
  skill: string;
  importance: 'must_have' | 'nice_to_have' | 'other';
  found: 'yes' | 'partial' | 'no' | 'not stated';
  evidence: string;
  yearsStated: string;
  lastUsedStated: string;
}

export interface AiInterviewQuestion {
  question: string;
  purpose: string;
}

export interface AtsAiScreeningResultJson {
  score: number; // 1 to 10
  scoreJustification: string;
  summary: string;
  mustHaveMatches: AiMustHaveMatch[];
  gaps: string[];
  redFlags: AiRedFlag[];
  toVerify: string[];
  skillTable: AiSkillRow[];
  interviewQuestions: AiInterviewQuestion[]; // 6 to 10
  recommendation: AtsAiRecommendation;
  recommendationReason: string;
  missingInformation: string[];
}

export interface AtsAiScreeningReportRecord {
  id: string;
  companyId: string;
  submissionId: string;
  requirementId: string;
  candidateId: string;
  ownerId: string;
  teamId?: string;
  departmentId?: string;
  resumeVersion: number;
  promptVersion: string; // e.g. 'screening-v1'
  model: AtsAiModelId;
  status: 'completed' | 'failed' | 'no_readable_text';
  idempotencyKey: string;
  result?: AtsAiScreeningResultJson | null;
  errorMessage?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  repairedOnRetry?: boolean;
  recruiterDecision?: AtsAiRecruiterDecision | null;
  recruiterDecisionNote?: string | null;
  recruiterDecidedBy?: string | null;
  recruiterDecidedAt?: string | null;
  screenedBy: 'auto_trigger' | 'manual' | 'bulk_screen';
  screenedAt: string;
}

export interface AtsAiUsageRecord {
  id: string; // YYYY-MM
  companyId: string;
  monthKey: string;
  screeningsCount: number;
  failedCount: number;
  totalTokens: number;
  monthlyLimit: number;
  updatedAt: string;
}

/**
 * Helper for tenant-scoped ATS collection paths strictly under companies/{companyId}/ats/...
 * Uses {companyId}-prefixed bucket IDs rather than generic fixed singleton names like main/default.
 */
export function atsPaths(companyId: string) {
  const root = `companies/${companyId}/ats/${companyId}_ats`;
  return {
    settings: `${root}/settings`,
    settingsDoc: `${root}/settings/${companyId}_ats_config`,
    clients: `${root}/clients`,
    clientDoc: (clientId: string) => `${root}/clients/${clientId}`,
    endClients: (clientId: string) => `${root}/clients/${clientId}/endClients`,
    endClientDoc: (clientId: string, endClientId: string) =>
      `${root}/clients/${clientId}/endClients/${endClientId}`,
    requirements: `${root}/requirements`,
    requirementDoc: (reqId: string) => `${root}/requirements/${reqId}`,
    candidates: `${root}/candidates`,
    candidateDoc: (candId: string) => `${root}/candidates/${candId}`,
    candidateSalaryDoc: (candId: string) => `${root}/candidates/${candId}/salary/current`,
    candidateResumeTexts: (candId: string) => `${root}/candidates/${candId}/resumeTexts`,
    candidateDocuments: (candId: string) => `${root}/candidates/${candId}/documents`,
    searchIndex: `${root}/searchIndex`,
    searchIndexDoc: (candId: string) => `${root}/searchIndex/${candId}`,
    uploadBatches: `${root}/uploadBatches`,
    dedupeIndex: `${root}/dedupeIndex`,
    dedupeDoc: (keyHash: string) => `${root}/dedupeIndex/${keyHash}`,
    // Phase 2B paths
    submissions: `${root}/submissions`,
    submissionDoc: (subId: string) => `${root}/submissions/${subId}`,
    submissionSalaryDoc: (subId: string) => `${root}/submissions/${subId}/salary/current`,
    submissionStageHistory: (subId: string) => `${root}/submissions/${subId}/stageHistory`,
    submissionComments: (subId: string) => `${root}/submissions/${subId}/comments`,
    submissionDedupeIndex: `${root}/submissionDedupeIndex`,
    submissionDedupeDoc: (reqId: string, candId: string) =>
      `${root}/submissionDedupeIndex/${reqId}__${candId}`,
    interviews: `${root}/interviews`,
    interviewDoc: (interviewId: string) => `${root}/interviews/${interviewId}`,
    interviewReminders: `${root}/interviewReminders`,
    interviewReminderDoc: (reminderId: string) => `${root}/interviewReminders/${reminderId}`,
    placements: `${root}/placements`,
    placementDoc: (placementId: string) => `${root}/placements/${placementId}`,
    placementSalaryDoc: (placementId: string) => `${root}/placements/${placementId}/salary/current`,
    placementFeesDoc: (placementId: string) => `${root}/placements/${placementId}/fees/current`,
    // Phase 2C paths
    vendorRequirements: `${root}/vendorRequirements`,
    vendorRequirementDoc: (reqId: string) => `${root}/vendorRequirements/${reqId}`,
    vendorSubmissions: `${root}/vendorSubmissions`,
    vendorSubmissionDoc: (subId: string) => `${root}/vendorSubmissions/${subId}`,
    screeningReports: (subId: string) => `${root}/submissions/${subId}/screeningReports`,
    screeningReportDoc: (subId: string, reportId: string) =>
      `${root}/submissions/${subId}/screeningReports/${reportId}`,
    aiUsage: `${root}/aiUsage`,
    aiUsageDoc: (monthKey: string) => `${root}/aiUsage/${monthKey}`,
    // Storage paths
    storageResume: (candId: string, version: number, fileName: string) =>
      `companies/${companyId}/ats/resumes/${candId}/v${version}/${fileName}`,
    storageCandidateDoc: (candId: string, docId: string, version: number, fileName: string) =>
      `companies/${companyId}/ats/documents/${candId}/${docId}/v${version}/${fileName}`,
    storageJdFile: (reqId: string, fileName: string) =>
      `companies/${companyId}/ats/jobDescriptions/${reqId}/${fileName}`,
    storageVendorResume: (vendorId: string, subId: string, fileName: string) =>
      `companies/${companyId}/ats/vendorResumes/${vendorId}/${subId}/${fileName}`,
    storageVendorDoc: (vendorId: string, docId: string, fileName: string) =>
      `companies/${companyId}/vendors/${vendorId}/documents/${docId}/${fileName}`,
  };
}

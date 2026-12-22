export type HrmsEmploymentType =
  | 'Full-time'
  | 'Part-time'
  | 'Contract'
  | 'Intern'
  | 'Consultant';

export type HrmsEmployeeStatus =
  | 'Probation'
  | 'Confirmed'
  | 'On Notice'
  | 'Exited';

export type HrmsWorkMode = 'Onsite' | 'Hybrid' | 'Remote';

export type HrmsDocumentType =
  | 'ID Proof'
  | 'Education'
  | 'Experience Letter'
  | 'Offer Letter'
  | 'Contract'
  | 'Other';

export type HrmsOwnerRole = 'HR' | 'IT' | 'Admin' | 'Manager' | 'Employee';

export type HrmsTaskStatus = 'pending' | 'in_progress' | 'done';

export interface HrmsSettingsRecord {
  id: 'default';
  companyId: string;
  employeeIdPrefix: string; // e.g., 'EMP'
  employeeIdPadDigits: number; // e.g., 4 -> EMP-0001
  nextEmployeeSeq: number;
  defaultProbationDays: number;
  birthdayRemindersEnabled: boolean;
  anniversaryRemindersEnabled: boolean;
  // Phase 3B optional company settings
  timesheetsEnabled?: boolean;
  geoRestrictionEnabled?: boolean;
  allowedOfficeLat?: number;
  allowedOfficeLng?: number;
  allowedRadiusMeters?: number;
  ipRestrictionEnabled?: boolean;
  allowedIps?: string[];
  regularisationHrSecondStep?: boolean;
  leaveHrSecondStep?: boolean;
  updatedAt: string;
}

export interface HrmsBranchRecord {
  id: string;
  companyId: string;
  name: string;
  code: string;
  city: string;
  state: string;
  address?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsCostCentreRecord {
  id: string;
  companyId: string;
  name: string;
  code: string;
  departmentId?: string;
  departmentName?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Non-sensitive employee profile record.
 * Strictly NEVER stores DOB, PAN, Aadhaar, UAN, bank account number, or IFSC.
 */
export interface HrmsEmployeeRecord {
  id: string;
  companyId: string;
  employeeCode: string; // e.g., EMP-0001
  fullName: string;
  workEmail: string;
  personalEmail?: string;
  phone?: string;
  gender?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  photoUrl?: string;
  departmentId: string;
  departmentName: string;
  designationId?: string;
  designationName: string;
  reportingManagerEmployeeId?: string;
  reportingManagerUid?: string;
  reportingManagerName?: string;
  branchId?: string;
  branchName?: string;
  costCentreId?: string;
  costCentreName?: string;
  employmentType: HrmsEmploymentType;
  dateOfJoining: string; // YYYY-MM-DD
  probationEndDate?: string; // YYYY-MM-DD
  lastWorkingDay?: string; // YYYY-MM-DD
  status: HrmsEmployeeStatus;
  workMode: HrmsWorkMode;
  linkedUid?: string;
  sourceCandidateId?: string;
  ownerId: string;
  teamId?: string;
  customFields?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Strictly restricted statutory & bank details subdocument.
 * Enforced in Firestore security rules under hrms.sensitive.view.
 */
export interface HrmsEmployeeSensitiveRecord {
  id: 'current';
  companyId: string;
  employeeId: string;
  dateOfBirth?: string; // YYYY-MM-DD
  panNumber?: string;
  aadhaarNumber?: string;
  uanNumber?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  ownerId: string;
  departmentId: string;
  reportingManagerUid?: string;
  linkedUid?: string;
  updatedAt: string;
}

export interface HrmsMaskedSensitiveSummary {
  dateOfBirth: string;
  panNumber: string;
  aadhaarNumber: string;
  uanNumber: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  isMasked: boolean;
}

export interface HrmsEmployeeDocumentRecord {
  id: string;
  companyId: string;
  employeeId: string;
  documentType: HrmsDocumentType;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  expiryDate?: string; // YYYY-MM-DD
  isSensitive: boolean;
  ownerId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  departmentId: string;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt: string;
}

export type HrmsHistoryEventType =
  | 'Joining'
  | 'Promotion'
  | 'Transfer'
  | 'Designation Change'
  | 'Confirmation'
  | 'Status Change'
  | 'Resignation'
  | 'Exit';

export interface HrmsEmployeeHistoryRecord {
  id: string;
  companyId: string;
  employeeId: string;
  eventType: HrmsHistoryEventType;
  effectiveDate: string; // YYYY-MM-DD
  summary: string;
  previousValue?: string;
  newValue?: string;
  recordedByUid: string;
  recordedByName: string;
  createdAt: string;
}

export interface HrmsChecklistTaskTemplate {
  id: string;
  title: string;
  ownerRole: HrmsOwnerRole;
  dueOffsetDays: number; // relative to dateOfJoining (onboarding) or lastWorkingDay (offboarding)
}

export interface HrmsChecklistTemplateRecord {
  id: string;
  companyId: string;
  kind: 'onboarding' | 'offboarding';
  name: string;
  welcomeNote?: string;
  tasks: HrmsChecklistTaskTemplate[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsOnboardingTaskRecord {
  id: string;
  companyId: string;
  employeeId: string;
  title: string;
  ownerRole: HrmsOwnerRole;
  dueDate: string; // YYYY-MM-DD
  status: HrmsTaskStatus;
  notes?: string;
  completedAt?: string;
  completedByUid?: string;
  ownerId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  departmentId: string;
  createdAt: string;
  updatedAt: string;
}

export type HrmsExitStatus =
  | 'initiated'
  | 'in_notice'
  | 'clearance_pending'
  | 'completed'
  | 'withdrawn';

export interface HrmsClearanceItem {
  id: string;
  title: string;
  ownerRole: HrmsOwnerRole;
  status: HrmsTaskStatus;
  completedAt?: string;
}

export interface HrmsOffboardingRecord {
  id: string; // same as employeeId
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  resignationDate: string; // YYYY-MM-DD
  lastWorkingDay: string; // YYYY-MM-DD
  noticePeriodDays: number;
  reason?: string;
  clearanceChecklist: HrmsClearanceItem[];
  exitInterviewNotes?: string;
  rehireEligible?: boolean;
  exitStatus: HrmsExitStatus;
  linkedUid?: string;
  ownerId: string;
  departmentId: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsProfileChangeRequestRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  requesterUid: string;
  requestedChanges: {
    phone?: string;
    personalEmail?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    emergencyContactRelation?: string;
  };
  note?: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionNote?: string;
  decidedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export type HrmsAudienceType = 'all' | 'department' | 'location';

export interface HrmsAnnouncementRecord {
  id: string;
  companyId: string;
  title: string;
  body: string;
  audienceType: HrmsAudienceType;
  audienceIds: string[];
  audienceLabel: string;
  attachmentName?: string;
  attachmentStoragePath?: string;
  acknowledgedUids: string[];
  publishedByUid: string;
  publishedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsPolicyAck {
  uid: string;
  name: string;
  version: number;
  acknowledgedAt: string;
}

export interface HrmsPolicyRecord {
  id: string;
  companyId: string;
  title: string;
  category: string;
  version: number;
  effectiveDate: string; // YYYY-MM-DD
  summary: string;
  content?: string;
  fileName?: string;
  storagePath?: string;
  acknowledgements: HrmsPolicyAck[];
  isActive: boolean;
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsHireCandidatePrefill {
  candidateId: string;
  fullName: string;
  personalEmail?: string;
  phone?: string;
  currentLocation?: string;
  designationName?: string;
}

/**
 * Single source of truth for HRMS Firestore and Cloud Storage paths.
 * Every record lives strictly under companies/{companyId}/hrms/{companyId}_hrms/...
 */
export function hrmsPaths(companyId: string) {
  const root = `companies/${companyId}/hrms/${companyId}_hrms`;
  return {
    root,
    settingsDoc: `${root}/settings/default`,
    branches: `${root}/branches`,
    branchDoc: (id: string) => `${root}/branches/${id}`,
    costCentres: `${root}/costCentres`,
    costCentreDoc: (id: string) => `${root}/costCentres/${id}`,
    employees: `${root}/employees`,
    employeeDoc: (empId: string) => `${root}/employees/${empId}`,
    employeeSensitiveDoc: (empId: string) => `${root}/employees/${empId}/sensitive/current`,
    employeeDocuments: (empId: string) => `${root}/employees/${empId}/documents`,
    employeeDocumentDoc: (empId: string, docId: string) => `${root}/employees/${empId}/documents/${docId}`,
    employeeHistory: (empId: string) => `${root}/employees/${empId}/history`,
    employeeHistoryDoc: (empId: string, eventId: string) => `${root}/employees/${empId}/history/${eventId}`,
    employeeOnboarding: (empId: string) => `${root}/employees/${empId}/onboarding`,
    employeeOnboardingDoc: (empId: string, taskId: string) => `${root}/employees/${empId}/onboarding/${taskId}`,
    checklistTemplates: `${root}/checklistTemplates`,
    checklistTemplateDoc: (id: string) => `${root}/checklistTemplates/${id}`,
    offboardings: `${root}/offboardings`,
    offboardingDoc: (empId: string) => `${root}/offboardings/${empId}`,
    changeRequests: `${root}/changeRequests`,
    changeRequestDoc: (id: string) => `${root}/changeRequests/${id}`,
    announcements: `${root}/announcements`,
    announcementDoc: (id: string) => `${root}/announcements/${id}`,
    policies: `${root}/policies`,
    policyDoc: (id: string) => `${root}/policies/${id}`,
    storageEmployeeDoc: (empId: string, docId: string, fileName: string) =>
      `companies/${companyId}/hrms/documents/${empId}/${docId}/${fileName}`,
    storageEmployeePhoto: (empId: string, fileName: string) =>
      `companies/${companyId}/hrms/photos/${empId}/${fileName}`,
    storageAnnouncementFile: (annId: string, fileName: string) =>
      `companies/${companyId}/hrms/announcements/${annId}/${fileName}`,
    storagePolicyFile: (policyId: string, version: number, fileName: string) =>
      `companies/${companyId}/hrms/policies/${policyId}/v${version}/${fileName}`,
    // Phase 3B paths (strictly isolated under companies/{companyId}/hrms/{companyId}_hrms/...)
    shifts: `${root}/shifts`,
    shiftDoc: (id: string) => `${root}/shifts/${id}`,
    shiftAssignments: `${root}/shiftAssignments`,
    shiftAssignmentDoc: (id: string) => `${root}/shiftAssignments/${id}`,
    attendance: `${root}/attendance`,
    attendanceDoc: (id: string) => `${root}/attendance/${id}`,
    regularisations: `${root}/regularisations`,
    regularisationDoc: (id: string) => `${root}/regularisations/${id}`,
    holidays: `${root}/holidays`,
    holidayDoc: (id: string) => `${root}/holidays/${id}`,
    leavePolicies: `${root}/leavePolicies`,
    leavePolicyDoc: (id: string) => `${root}/leavePolicies/${id}`,
    leaveBalances: `${root}/leaveBalances`,
    leaveBalanceDoc: (id: string) => `${root}/leaveBalances/${id}`,
    leaveLedger: `${root}/leaveLedger`,
    leaveLedgerDoc: (id: string) => `${root}/leaveLedger/${id}`,
    leaveRequests: `${root}/leaveRequests`,
    leaveRequestDoc: (id: string) => `${root}/leaveRequests/${id}`,
    projects: `${root}/projects`,
    projectDoc: (id: string) => `${root}/projects/${id}`,
    timesheets: `${root}/timesheets`,
    timesheetDoc: (id: string) => `${root}/timesheets/${id}`,
    timesheetLocks: `${root}/timesheetLocks`,
    timesheetLockDoc: (id: string) => `${root}/timesheetLocks/${id}`,
    storageLeaveAttachment: (reqId: string, fileName: string) =>
      `companies/${companyId}/hrms/leave/${reqId}/${fileName}`,
    // Phase 3C paths (strictly isolated under companies/{companyId}/hrms/{companyId}_hrms/...)
    goals: `${root}/goals`,
    goalDoc: (id: string) => `${root}/goals/${id}`,
    performanceTemplates: `${root}/performanceTemplates`,
    performanceTemplateDoc: (id: string) => `${root}/performanceTemplates/${id}`,
    reviewCycles: `${root}/reviewCycles`,
    reviewCycleDoc: (id: string) => `${root}/reviewCycles/${id}`,
    reviews: `${root}/reviews`,
    reviewDoc: (id: string) => `${root}/reviews/${id}`,
    reviewManagerRatingDoc: (reviewId: string) => `${root}/reviews/${reviewId}/managerRating/current`,
    oneOnOnes: `${root}/oneOnOnes`,
    oneOnOneDoc: (id: string) => `${root}/oneOnOnes/${id}`,
    feedbackRequests: `${root}/feedbackRequests`,
    feedbackRequestDoc: (id: string) => `${root}/feedbackRequests/${id}`,
    pips: `${root}/pips`,
    pipDoc: (id: string) => `${root}/pips/${id}`,
    expensePolicies: `${root}/expensePolicies`,
    expensePolicyDoc: (id: string) => `${root}/expensePolicies/${id}`,
    expenseAdvances: `${root}/expenseAdvances`,
    expenseAdvanceDoc: (id: string) => `${root}/expenseAdvances/${id}`,
    expenseClaims: `${root}/expenseClaims`,
    expenseClaimDoc: (id: string) => `${root}/expenseClaims/${id}`,
    helpdeskTickets: `${root}/helpdeskTickets`,
    helpdeskTicketDoc: (id: string) => `${root}/helpdeskTickets/${id}`,
    kbArticles: `${root}/kbArticles`,
    kbArticleDoc: (id: string) => `${root}/kbArticles/${id}`,
    catalogueItems: `${root}/catalogueItems`,
    catalogueItemDoc: (id: string) => `${root}/catalogueItems/${id}`,
    assets: `${root}/assets`,
    assetDoc: (id: string) => `${root}/assets/${id}`,
    courses: `${root}/courses`,
    courseDoc: (id: string) => `${root}/courses/${id}`,
    courseAssignments: `${root}/courseAssignments`,
    courseAssignmentDoc: (id: string) => `${root}/courseAssignments/${id}`,
    employeeSkills: `${root}/employeeSkills`,
    employeeSkillDoc: (id: string) => `${root}/employeeSkills/${id}`,
    surveys: `${root}/surveys`,
    surveyDoc: (id: string) => `${root}/surveys/${id}`,
    surveyParticipation: `${root}/surveyParticipation`,
    surveyParticipationDoc: (surveyId: string, uid: string) => `${root}/surveyParticipation/${surveyId}_${uid}`,
    surveyResponses: `${root}/surveyResponses`,
    surveyResponseDoc: (id: string) => `${root}/surveyResponses/${id}`,
    kudos: `${root}/kudos`,
    kudosDoc: (id: string) => `${root}/kudos/${id}`,
    storageExpenseReceipt: (claimId: string, fileName: string) =>
      `companies/${companyId}/hrms/expenses/${claimId}/${fileName}`,
    storageHelpdeskAttachment: (ticketId: string, fileName: string) =>
      `companies/${companyId}/hrms/helpdesk/${ticketId}/${fileName}`,
    storageLearningFile: (courseId: string, fileName: string) =>
      `companies/${companyId}/hrms/learning/${courseId}/${fileName}`,
    storageCertificateFile: (assignId: string, fileName: string) =>
      `companies/${companyId}/hrms/certificates/${assignId}/${fileName}`,
    // Phase 3D Payroll paths (strictly isolated under companies/{companyId}/hrms/{companyId}_hrms/...)
    payrollComponents: `${root}/payrollComponents`,
    payrollComponentDoc: (id: string) => `${root}/payrollComponents/${id}`,
    salaryTemplates: `${root}/salaryTemplates`,
    salaryTemplateDoc: (id: string) => `${root}/salaryTemplates/${id}`,
    salaryAssignments: `${root}/salaryAssignments`,
    salaryAssignmentDoc: (empId: string) => `${root}/salaryAssignments/${empId}`,
    salaryRevisions: (empId: string) => `${root}/salaryAssignments/${empId}/revisions`,
    salaryRevisionDoc: (empId: string, revId: string) => `${root}/salaryAssignments/${empId}/revisions/${revId}`,
    statutoryConfigDoc: `${root}/statutoryConfig/default`,
    payrollAdjustments: `${root}/payrollAdjustments`,
    payrollAdjustmentDoc: (id: string) => `${root}/payrollAdjustments/${id}`,
    payrollRuns: `${root}/payrollRuns`,
    payrollRunDoc: (runId: string) => `${root}/payrollRuns/${runId}`,
    payrollRunLines: (runId: string) => `${root}/payrollRuns/${runId}/lines`,
    payrollRunLineDoc: (runId: string, empId: string) => `${root}/payrollRuns/${runId}/lines/${empId}`,
    payrollAuditLogs: `${root}/payrollAudit`,
    payrollAuditDoc: (id: string) => `${root}/payrollAudit/${id}`,
    payslips: `${root}/payslips`,
    payslipDoc: (id: string) => `${root}/payslips/${id}`,
    storagePayslipPdf: (runId: string, empId: string, fileName: string) =>
      `companies/${companyId}/hrms/payslips/${runId}/${empId}/${fileName}`,
  };
}

// =============================================================================
// PHASE 3B: ATTENDANCE, SHIFTS, LEAVE & TIMESHEETS
// =============================================================================

export type HrmsAttendanceStatus =
  | 'Present'
  | 'Absent'
  | 'Half day'
  | 'On leave'
  | 'Holiday'
  | 'Weekly off'
  | 'Work from home';

export interface HrmsShiftRecord {
  id: string;
  companyId: string;
  name: string;
  code: string;
  startTime: string; // HH:MM (24h IST)
  endTime: string; // HH:MM (24h IST)
  breakMinutes: number;
  graceMinutes: number;
  weeklyOffDays: number[]; // 0=Sun, 6=Sat
  isNightShift: boolean;
  overtimeEnabled: boolean;
  overtimeAfterMinutes: number; // e.g., 480 (8h)
  halfDayThresholdMinutes: number; // e.g., 240 (4h)
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsShiftAssignmentRecord {
  id: string;
  companyId: string;
  targetType: 'employee' | 'department';
  targetId: string;
  targetName: string;
  shiftId: string;
  shiftName: string;
  rotatingShiftIds?: string[];
  rotationCycleDays?: number;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface HrmsAttendanceRecord {
  id: string; // `${employeeId}_${dateYmd}`
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  dateYmd: string; // YYYY-MM-DD
  shiftId?: string;
  shiftName?: string;
  checkInAt?: string; // ISO
  checkOutAt?: string; // ISO
  checkInLat?: number;
  checkInLng?: number;
  checkInIp?: string;
  source: 'web' | 'pwa' | 'biometric_csv' | 'manual' | 'regularised';
  status: HrmsAttendanceStatus;
  lateArrival: boolean;
  earlyExit: boolean;
  missingCheckOut: boolean;
  workedMinutes: number;
  overtimeMinutes: number;
  isLop?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type HrmsWorkflowStatus =
  | 'pending_manager'
  | 'pending_hr'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'withdrawn';

export interface HrmsRegularisationRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  dateYmd: string;
  requestedCheckInHm: string; // HH:MM
  requestedCheckOutHm: string; // HH:MM
  requestedStatus: HrmsAttendanceStatus;
  reason: string;
  status: HrmsWorkflowStatus;
  managerUid?: string;
  managerComment?: string;
  hrUid?: string;
  hrComment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsHolidayRecord {
  id: string;
  companyId: string;
  dateYmd: string; // YYYY-MM-DD
  name: string;
  isOptional?: boolean;
  location?: string;
  createdAt: string;
}

export type HrmsLeaveAccrualMode = 'monthly' | 'yearly';
export type HrmsLeaveGenderEligibility = 'all' | 'female' | 'male';

export interface HrmsLeavePolicyRecord {
  id: string;
  companyId: string;
  code: string; // CL, SL, EL, ML, PL, COMP, LOP, custom
  name: string;
  description?: string;
  yearlyEntitlement: number;
  accrualMode: HrmsLeaveAccrualMode;
  carryForwardAllowed: boolean;
  carryForwardCap: number;
  encashmentAllowed: boolean;
  maxConsecutiveDays: number;
  minNoticeDays: number;
  eligibleDuringProbation: boolean;
  genderEligibility: HrmsLeaveGenderEligibility;
  halfDayAllowed: boolean;
  attachmentRequiredAfterDays: number; // 0 = never required
  isLossOfPay: boolean;
  isPaid: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsLeaveBalanceRecord {
  id: string; // `${employeeId}_${policyId}_${year}`
  companyId: string;
  employeeId: string;
  employeeName: string;
  policyId: string;
  policyCode: string;
  policyName: string;
  year: number;
  opening: number;
  carryForward: number;
  accrued: number;
  used: number;
  adjusted: number;
  available: number;
  linkedUid?: string;
  reportingManagerUid?: string;
  departmentId: string;
  ownerId: string;
  updatedAt: string;
}

export type HrmsLeaveLedgerType = 'credit' | 'debit' | 'adjustment' | 'carry_forward';

export interface HrmsLeaveLedgerRecord {
  id: string;
  companyId: string;
  employeeId: string;
  policyId: string;
  policyCode: string;
  year: number;
  entryType: HrmsLeaveLedgerType;
  days: number; // positive credit/carry_forward, negative debit, signed adjustment
  balanceAfter: number;
  reason: string;
  referenceId?: string;
  actorUid: string;
  actorName: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  departmentId: string;
  ownerId: string;
  createdAt: string;
}

export interface HrmsLeaveRequestRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName?: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  policyId: string;
  policyCode: string;
  policyName: string;
  isLossOfPay: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  isHalfDay: boolean;
  halfDaySession?: 'first_half' | 'second_half';
  chargeableDays: number;
  excludedDates: string[];
  reason: string;
  attachmentName?: string;
  attachmentStoragePath?: string;
  teamConflictCount?: number;
  status: HrmsWorkflowStatus;
  managerUid?: string;
  managerComment?: string;
  hrUid?: string;
  hrComment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsProjectRecord {
  id: string;
  companyId: string;
  code: string;
  name: string;
  clientName?: string;
  tasks: string[];
  billableByDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsTimesheetEntry {
  id: string;
  dateYmd: string;
  projectId: string;
  projectName: string;
  taskName: string;
  hours: number;
  billable: boolean;
  notes?: string;
}

export type HrmsTimesheetStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'locked';

export interface HrmsTimesheetRecord {
  id: string; // `${employeeId}_${weekStartYmd}`
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  weekStartYmd: string; // Monday YYYY-MM-DD
  weekEndYmd: string; // Sunday YYYY-MM-DD
  entries: HrmsTimesheetEntry[];
  totalHours: number;
  billableHours: number;
  status: HrmsTimesheetStatus;
  isLocked: boolean;
  approverUid?: string;
  approverComment?: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsTimesheetLockRecord {
  id: string;
  companyId: string;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  lockedByUid: string;
  lockedByName: string;
  createdAt: string;
}

// =============================================================================
// PHASE 3C: PERFORMANCE, EXPENSES, HELPDESK, ASSETS, LEARNING & ENGAGEMENT
// =============================================================================

export type HrmsGoalLevel = 'company' | 'department' | 'individual';
export type HrmsGoalStatus = 'not_started' | 'on_track' | 'at_risk' | 'behind' | 'completed';

export interface HrmsGoalRecord {
  id: string;
  companyId: string;
  level: HrmsGoalLevel;
  title: string;
  description?: string;
  keyResults: { id: string; title: string; target: number; current: number; unit: string }[];
  progressPct: number;
  parentGoalId?: string;
  departmentId?: string;
  departmentName?: string;
  employeeId?: string;
  employeeName?: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  quarterLabel: string; // e.g., Q4 2026
  status: HrmsGoalStatus;
  createdAt: string;
  updatedAt: string;
}

export type HrmsReviewCycleType = 'annual' | 'half_yearly' | 'quarterly' | 'probation_confirmation';

export interface HrmsCompetencyItem {
  id: string;
  name: string;
  description: string;
  weightPct: number;
}

export interface HrmsPerformanceTemplateRecord {
  id: string;
  companyId: string;
  name: string;
  cycleType: HrmsReviewCycleType;
  ratingScaleMax: number; // e.g., 5
  ratingLabels: Record<string, string>; // "1": "Needs Improvement" ...
  competencies: HrmsCompetencyItem[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsReviewCycleRecord {
  id: string;
  companyId: string;
  name: string;
  cycleType: HrmsReviewCycleType;
  templateId: string;
  templateName: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  selfReviewDueDate: string; // YYYY-MM-DD
  managerReviewDueDate: string; // YYYY-MM-DD
  include360: boolean;
  status: 'draft' | 'open' | 'calibration' | 'published' | 'closed';
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Employee-visible review record.
 * Strictly NEVER stores managerRating or calibratedRating (stored in split managerRating/current subdoc).
 */
export interface HrmsReviewRecord {
  id: string;
  companyId: string;
  cycleId: string;
  cycleName: string;
  cycleType: HrmsReviewCycleType;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName?: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  reportingManagerName?: string;
  ownerId: string;
  selfRating?: number;
  selfComments?: string;
  selfCompetencyScores?: Record<string, number>;
  selfSubmittedAt?: string;
  peerFeedback?: { fromName: string; relationship: string; comments: string; rating?: number; submittedAt: string }[];
  developmentPlan?: string;
  isCyclePublished: boolean;
  status: 'pending_self' | 'pending_manager' | 'submitted' | 'calibrated' | 'published';
  createdAt: string;
  updatedAt: string;
}

/**
 * Split manager rating subdocument: reviews/{reviewId}/managerRating/current.
 * Firestore rules DENY employee read until isPublished == true!
 */
export interface HrmsReviewManagerRatingRecord {
  id: 'current';
  companyId: string;
  reviewId: string;
  employeeId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  managerRating?: number;
  managerComments?: string;
  competencyScores?: Record<string, number>;
  calibratedRating?: number;
  calibrationNote?: string;
  recommendation?: 'confirm' | 'extend_probation' | 'promote' | 'pip' | 'retain';
  isPublished: boolean;
  submittedAt?: string;
  updatedAt: string;
}

export interface HrmsOneOnOneNoteRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  meetingDate: string; // YYYY-MM-DD
  agenda: string;
  notes: string;
  actionItems: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
}

export interface HrmsFeedbackRequestRecord {
  id: string;
  companyId: string;
  subjectEmployeeId: string;
  subjectEmployeeName: string;
  subjectUid?: string;
  requesterUid: string;
  requesterName: string;
  reviewerUid: string;
  reviewerName: string;
  reportingManagerUid?: string;
  ownerId: string;
  prompt: string;
  response?: string;
  status: 'requested' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface HrmsPipRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  reason: string;
  milestones: { id: string; title: string; dueDate: string; status: 'pending' | 'met' | 'missed' }[];
  startDate: string;
  endDate: string;
  status: 'active' | 'completed_improved' | 'extended' | 'closed';
  createdAt: string;
  updatedAt: string;
}

// --- Expenses & Reimbursements ---
export type HrmsExpenseCategory =
  | 'Travel'
  | 'Meals'
  | 'Lodging'
  | 'Mileage'
  | 'Per Diem'
  | 'Office Supplies'
  | 'Client Entertainment'
  | 'Other';

export type HrmsExpenseStatus =
  | 'draft'
  | 'pending_manager'
  | 'pending_finance'
  | 'approved'
  | 'rejected'
  | 'paid'
  | 'cancelled';

export interface HrmsExpensePolicyRecord {
  id: string;
  companyId: string;
  category: HrmsExpenseCategory;
  designationName: string; // '*' for all designations
  maxAmountInr: number;
  financeApprovalThresholdInr: number;
  perDiemRateInr?: number;
  mileageRatePerKmInr?: number;
  receiptRequiredAboveInr: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsExpenseAdvanceRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  amountInr: number;
  purpose: string;
  status: 'pending_manager' | 'pending_finance' | 'disbursed' | 'settled' | 'rejected';
  referenceNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsExpenseClaimRecord {
  id: string;
  companyId: string;
  claimNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName?: string;
  designationName?: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  category: HrmsExpenseCategory;
  claimMode: 'standard' | 'per_diem' | 'mileage';
  amountInr: number;
  distanceKm?: number;
  daysCount?: number;
  expenseDate: string; // YYYY-MM-DD
  merchant: string;
  notes?: string;
  policyLimitInr?: number;
  overPolicyLimit: boolean;
  requiresFinanceApproval: boolean;
  receiptFileName?: string;
  receiptStoragePath?: string;
  status: HrmsExpenseStatus;
  managerUid?: string;
  managerComment?: string;
  managerDecidedAt?: string;
  financeUid?: string;
  financeComment?: string;
  financeDecidedAt?: string;
  payoutReference?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
}

// --- Helpdesk ---
export type HrmsTicketCategory = 'HR' | 'IT' | 'Admin' | 'Finance';
export type HrmsTicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type HrmsTicketStatus = 'open' | 'in_progress' | 'waiting_employee' | 'resolved' | 'closed';

export interface HrmsHelpdeskComment {
  id: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface HrmsHelpdeskTicketRecord {
  id: string;
  companyId: string;
  ticketNumber: string;
  category: HrmsTicketCategory;
  priority: HrmsTicketPriority;
  subject: string;
  description: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  requesterUid: string;
  reportingManagerUid?: string;
  ownerId: string;
  assigneeUid?: string;
  assigneeName?: string;
  catalogueItemId?: string;
  requiresApproval?: boolean;
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
  slaHours: number;
  slaDueAt: string; // ISO
  resolvedAt?: string;
  status: HrmsTicketStatus;
  attachmentName?: string;
  attachmentStoragePath?: string;
  comments: HrmsHelpdeskComment[];
  createdAt: string;
  updatedAt: string;
}

export interface HrmsKbArticleRecord {
  id: string;
  companyId: string;
  category: HrmsTicketCategory;
  title: string;
  body: string;
  tags: string[];
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsCatalogueItemRecord {
  id: string;
  companyId: string;
  category: HrmsTicketCategory;
  title: string;
  description: string;
  slaHours: number;
  requiresApproval: boolean;
  isActive: boolean;
  createdAt: string;
}

// --- Assets ---
export type HrmsAssetCondition = 'New' | 'Good' | 'Fair' | 'Damaged' | 'Retired';
export type HrmsAssetStatus = 'available' | 'assigned' | 'in_repair' | 'retired';

export interface HrmsAssetHistoryEvent {
  id: string;
  action: 'added' | 'issued' | 'acknowledged' | 'returned' | 'repair' | 'retired';
  employeeId?: string;
  employeeName?: string;
  notes?: string;
  actorName: string;
  at: string;
}

export interface HrmsAssetRecord {
  id: string;
  companyId: string;
  assetCode: string;
  assetType: string; // Laptop, Phone, Monitor, Access Card, Chair...
  brandModel: string;
  serialNumber: string;
  purchaseDate: string; // YYYY-MM-DD
  warrantyEndDate?: string; // YYYY-MM-DD
  condition: HrmsAssetCondition;
  status: HrmsAssetStatus;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  assignedEmployeeUid?: string;
  assignedAt?: string;
  acknowledgedAt?: string;
  history: HrmsAssetHistoryEvent[];
  createdAt: string;
  updatedAt: string;
}

// --- Learning & Skills ---
export type HrmsCourseFormat = 'link' | 'video' | 'document';

export interface HrmsCourseRecord {
  id: string;
  companyId: string;
  title: string;
  category: string;
  format: HrmsCourseFormat;
  description: string;
  url?: string;
  fileName?: string;
  storagePath?: string;
  durationMinutes: number;
  mandatory: boolean;
  validityDays?: number; // certificate validity
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsCourseAssignmentRecord {
  id: string;
  companyId: string;
  courseId: string;
  courseTitle: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  dueDate?: string; // YYYY-MM-DD
  status: 'assigned' | 'in_progress' | 'completed';
  completedAt?: string;
  certificateName?: string;
  certificateStoragePath?: string;
  certificateExpiryDate?: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface HrmsEmployeeSkillRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  linkedUid?: string;
  reportingManagerUid?: string;
  ownerId: string;
  skillName: string;
  proficiency: 1 | 2 | 3 | 4 | 5; // 1=Beginner .. 5=Expert
  verifiedByManager?: boolean;
  updatedAt: string;
}

// --- Pulse Surveys & Recognition ---
export interface HrmsSurveyQuestion {
  id: string;
  text: string;
  type: 'scale_5' | 'yes_no' | 'text';
}

export interface HrmsSurveyRecord {
  id: string;
  companyId: string;
  title: string;
  description?: string;
  isAnonymous: boolean;
  status: 'draft' | 'open' | 'closed';
  minResponsesForResults: number; // default 5 for anonymous
  questions: HrmsSurveyQuestion[];
  responseCount: number;
  createdByName: string;
  closesAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Only records that a user has already voted (prevents duplicate submissions).
 * NEVER stores answers or a link to any surveyResponses document.
 */
export interface HrmsSurveyParticipationRecord {
  id: string; // `${surveyId}_${uid}`
  companyId: string;
  surveyId: string;
  responded: true;
}

/**
 * Strictly anonymous survey answer document.
 * NEVER stores uid, email, employeeId, ownerId, departmentId, or createdBy!
 */
export interface HrmsSurveyResponseRecord {
  id: string;
  companyId: string;
  surveyId: string;
  answers: Record<string, string | number>;
  submittedDay: string; // YYYY-MM-DD only (no exact timestamp correlation)
}

export interface HrmsKudosRecord {
  id: string;
  companyId: string;
  fromUid: string;
  fromName: string;
  toEmployeeId: string;
  toEmployeeName: string;
  badge: 'Teamwork' | 'Innovation' | 'Customer Focus' | 'Ownership' | 'Leadership';
  message: string;
  likedByUids: string[];
  createdAt: string;
}

// =============================================================================
// PHASE 3D (OPTIONAL, HIGH RISK): PAYROLL FOUNDATIONS
// All statutory rates/slabs live in editable config tables (OFF by default) and
// require professional validation by a qualified CA / payroll specialist.
// =============================================================================

export type PayrollComponentKind = 'earning' | 'deduction' | 'employer_contribution';
export type PayrollCalcType = 'fixed' | 'formula';

export interface HrmsPayrollComponentRecord {
  id: string;
  companyId: string;
  code: string; // e.g., BASIC, HRA, SPECIAL, BONUS
  name: string;
  kind: PayrollComponentKind;
  calcType: PayrollCalcType;
  defaultAmountInr?: number;
  formula?: string; // Safe arithmetic expression referencing BASIC, GROSS, etc. (never eval)
  taxable: boolean;
  prorateByLop: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsSalaryTemplateLine {
  componentId: string;
  code: string;
  name: string;
  kind: PayrollComponentKind;
  calcType: PayrollCalcType;
  value: number; // fixed monthly INR when fixed
  formula?: string;
  taxable: boolean;
  prorateByLop: boolean;
}

export interface HrmsSalaryTemplateRecord {
  id: string;
  companyId: string;
  name: string;
  designationName?: string;
  grade?: string;
  lines: HrmsSalaryTemplateLine[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsSalaryAssignmentRecord {
  id: string; // employeeId
  companyId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName?: string;
  designationName?: string;
  linkedUid?: string;
  templateId?: string;
  templateName?: string;
  effectiveFrom: string; // YYYY-MM-DD
  annualCtcInr: number;
  monthlyGrossInr: number;
  components: HrmsSalaryTemplateLine[];
  bankAccountLast4?: string;
  bankIfsc?: string;
  bankName?: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsSalaryRevisionRecord {
  id: string;
  companyId: string;
  employeeId: string;
  effectiveFrom: string; // YYYY-MM-DD
  previousAnnualCtcInr: number;
  newAnnualCtcInr: number;
  previousMonthlyGrossInr: number;
  newMonthlyGrossInr: number;
  reason: string;
  changedByUid: string;
  changedByName: string;
  createdAt: string;
}

export interface HrmsPtSlab {
  id: string;
  state: string;
  minMonthlyGrossInr: number;
  maxMonthlyGrossInr: number;
  monthlyTaxInr: number;
}

export interface HrmsTdsSlab {
  id: string;
  regime: 'old' | 'new';
  minAnnualInr: number;
  maxAnnualInr: number;
  ratePct: number;
}

/**
 * Editable statutory placeholder configuration.
 * Feature flags are ALL OFF (false) by default.
 * ZERO statutory rates are presented as final; a qualified CA must validate.
 */
export interface HrmsStatutoryConfigRecord {
  id: 'default';
  companyId: string;
  validationStatus: 'unvalidated' | 'validated_by_professional';
  validatedByName?: string;
  validatedAt?: string;
  // PF (Off by default)
  pfEnabled: boolean;
  pfEmployeeRatePct: number | null;
  pfEmployerRatePct: number | null;
  pfWageCeilingInr: number | null;
  // ESI (Off by default)
  esiEnabled: boolean;
  esiEmployeeRatePct: number | null;
  esiEmployerRatePct: number | null;
  esiWageCeilingInr: number | null;
  // Professional Tax by State (Off by default)
  ptEnabled: boolean;
  ptSlabs: HrmsPtSlab[];
  // TDS / Income Tax (Off by default)
  tdsEnabled: boolean;
  tdsSlabs: HrmsTdsSlab[];
  // Form 16 workflow placeholder (Off by default)
  form16Enabled: boolean;
  form16Checklist: { id: string; step: string; completed: boolean }[];
  notes?: string;
  updatedByUid: string;
  updatedAt: string;
}

export type PayrollAdjustmentKind = 'bonus' | 'arrears' | 'deduction' | 'one_time_earning';

export interface HrmsPayrollAdjustmentRecord {
  id: string;
  companyId: string;
  periodMonth: string; // YYYY-MM
  employeeId: string;
  employeeName: string;
  kind: PayrollAdjustmentKind;
  label: string;
  amountInr: number;
  taxable: boolean;
  createdByUid: string;
  createdAt: string;
}

export type PayrollRunStatus = 'draft' | 'pending_approval' | 'approved' | 'locked';

export interface HrmsPayrollErrorItem {
  employeeId?: string;
  employeeName?: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface HrmsPayrollRunRecord {
  id: string; // e.g. run_2026_12
  companyId: string;
  periodMonth: string; // YYYY-MM
  calendarDays: number;
  status: PayrollRunStatus;
  employeeCount: number;
  totalGrossInr: number;
  totalReimbursementsInr: number;
  totalAdjustmentsInr: number;
  totalDeductionsInr: number;
  totalStatutoryPlaceholderInr: number;
  totalEmployerContributionsInr: number;
  totalNetPayInr: number;
  previousMonthNetInr: number;
  varianceAmountInr: number;
  variancePct: number;
  errors: HrmsPayrollErrorItem[];
  statutoryFlagsSnapshot: {
    pfEnabled: boolean;
    esiEnabled: boolean;
    ptEnabled: boolean;
    tdsEnabled: boolean;
    form16Enabled: boolean;
    validationStatus: 'unvalidated' | 'validated_by_professional';
  };
  preparedByUid: string;
  preparedByName: string;
  preparedAt: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  lockedAt?: string;
  unlockReason?: string;
  unlockedByUid?: string;
  unlockedAt?: string;
  updatedAt: string;
}

export interface HrmsPayrollRunLineRecord {
  id: string; // employeeId
  companyId: string;
  runId: string;
  periodMonth: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName?: string;
  designationName?: string;
  linkedUid?: string;
  calendarDays: number;
  lopDays: number;
  paidDays: number;
  earnings: { code: string; name: string; amountInr: number; taxable: boolean }[];
  deductions: { code: string; name: string; amountInr: number }[];
  employerContributions: { code: string; name: string; amountInr: number }[];
  statutoryPlaceholders: { code: 'PF_EE' | 'PF_ER' | 'ESI_EE' | 'ESI_ER' | 'PT' | 'TDS'; label: string; amountInr: number; requiresValidation: true }[];
  reimbursementsInr: number;
  adjustmentsInr: number;
  grossEarningsInr: number;
  totalDeductionsInr: number;
  netPayInr: number;
  previousMonthNetInr: number;
  varianceInr: number;
  bankAccountLast4?: string;
  bankIfsc?: string;
  bankName?: string;
  updatedAt: string;
}

export interface HrmsPayslipRecord {
  id: string; // `${runId}_${employeeId}`
  companyId: string;
  runId: string;
  periodMonth: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentName?: string;
  designationName?: string;
  linkedUid?: string;
  ownerId: string;
  calendarDays: number;
  lopDays: number;
  paidDays: number;
  earnings: { code: string; name: string; amountInr: number }[];
  deductions: { code: string; name: string; amountInr: number }[];
  statutoryPlaceholders: { code: string; label: string; amountInr: number; requiresValidation: true }[];
  reimbursementsInr: number;
  grossEarningsInr: number;
  totalDeductionsInr: number;
  netPayInr: number;
  statutoryDisclaimer: string;
  pdfStoragePath?: string;
  emailStatus?: 'not_sent' | 'queued_manual';
  publishedAt: string;
}

export interface HrmsPayrollAuditRecord {
  id: string;
  companyId: string;
  action: string;
  runId?: string;
  employeeId?: string;
  actorUid: string;
  actorName: string;
  reason?: string;
  summary: string;
  createdAt: string;
}




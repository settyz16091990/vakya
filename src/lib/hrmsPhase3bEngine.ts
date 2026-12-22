import type {
  HrmsAttendanceRecord,
  HrmsAttendanceStatus,
  HrmsEmployeeRecord,
  HrmsHolidayRecord,
  HrmsLeaveBalanceRecord,
  HrmsLeaveLedgerRecord,
  HrmsLeavePolicyRecord,
  HrmsLeaveRequestRecord,
  HrmsShiftAssignmentRecord,
  HrmsShiftRecord,
  HrmsTimesheetEntry,
  HrmsTimesheetLockRecord,
  HrmsTimesheetRecord,
} from '../types/hrms';

// =============================================================================
// TIME & DATE HELPERS (IST-FRIENDLY)
// =============================================================================

export const HRMS_ATTENDANCE_STATUSES: readonly HrmsAttendanceStatus[] = [
  'Present',
  'Absent',
  'Half day',
  'On leave',
  'Holiday',
  'Weekly off',
  'Work from home',
];

export function parseHmToMinutes(hm: string): number {
  const m = String(hm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

export function isoToIstDateYmd(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function isoToIstMinutes(iso: string): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function ymdDayOfWeek(ymd: string): number {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? 0 : d.getUTCDay();
}

export function listYmdRange(startYmd: string, endYmd: string): string[] {
  const start = new Date(`${startYmd}T00:00:00.000Z`);
  const end = new Date(`${endYmd}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const out: string[] = [];
  const cur = new Date(start.getTime());
  let guard = 0;
  while (cur <= end && guard < 366) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return out;
}

export function getMondayOfWeekYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  const dow = d.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// =============================================================================
// SELF-APPROVAL BLOCKER (ALWAYS ENFORCED)
// =============================================================================

export function canApproveHrmsRequest(input: {
  requesterUid: string;
  approverUid: string;
  isAdminOrHrApprover: boolean;
  isReportingManager: boolean;
}): { allowed: boolean; reason?: string } {
  if (!input.approverUid) {
    return { allowed: false, reason: 'Approver account is required.' };
  }
  if (input.requesterUid === input.approverUid) {
    return { allowed: false, reason: 'You cannot approve or reject your own request.' };
  }
  if (input.isAdminOrHrApprover || input.isReportingManager) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'Only the reporting manager, HR, or Admin can approve this request.' };
}

// =============================================================================
// SHIFTS, GEO/IP & ATTENDANCE FLAG CALCULATIONS
// =============================================================================

export function evaluateCheckInOutFlags(input: {
  checkInIso?: string;
  checkOutIso?: string;
  shift: Pick<
    HrmsShiftRecord,
    'startTime' | 'endTime' | 'breakMinutes' | 'graceMinutes' | 'isNightShift' | 'overtimeEnabled' | 'overtimeAfterMinutes' | 'halfDayThresholdMinutes'
  >;
  isWfh?: boolean;
}): {
  status: HrmsAttendanceStatus;
  lateArrival: boolean;
  earlyExit: boolean;
  missingCheckOut: boolean;
  workedMinutes: number;
  overtimeMinutes: number;
} {
  if (!input.checkInIso) {
    return {
      status: 'Absent',
      lateArrival: false,
      earlyExit: false,
      missingCheckOut: false,
      workedMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const shiftStart = parseHmToMinutes(input.shift.startTime);
  let shiftEnd = parseHmToMinutes(input.shift.endTime);
  if (input.shift.isNightShift && shiftEnd <= shiftStart) {
    shiftEnd += 24 * 60;
  }

  let checkInMin = isoToIstMinutes(input.checkInIso);
  if (input.shift.isNightShift && checkInMin < shiftStart - 240) {
    checkInMin += 24 * 60;
  }

  const lateArrival = checkInMin > shiftStart + (input.shift.graceMinutes || 0);

  if (!input.checkOutIso) {
    return {
      status: input.isWfh ? 'Work from home' : 'Present',
      lateArrival,
      earlyExit: false,
      missingCheckOut: true,
      workedMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const inMs = new Date(input.checkInIso).getTime();
  const outMs = new Date(input.checkOutIso).getTime();
  const rawSpanMinutes = Math.max(0, Math.round((outMs - inMs) / 60000));
  const workedMinutes = Math.max(0, rawSpanMinutes - (input.shift.breakMinutes || 0));

  let checkOutMin = isoToIstMinutes(input.checkOutIso);
  if (input.shift.isNightShift && checkOutMin <= shiftStart) {
    checkOutMin += 24 * 60;
  }
  const earlyExit = checkOutMin < shiftEnd;

  const overtimeMinutes =
    input.shift.overtimeEnabled && workedMinutes > (input.shift.overtimeAfterMinutes || 480)
      ? workedMinutes - (input.shift.overtimeAfterMinutes || 480)
      : 0;

  let status: HrmsAttendanceStatus = input.isWfh ? 'Work from home' : 'Present';
  if (workedMinutes > 0 && workedMinutes < (input.shift.halfDayThresholdMinutes || 240)) {
    status = 'Half day';
  }

  return {
    status,
    lateArrival,
    earlyExit,
    missingCheckOut: false,
    workedMinutes,
    overtimeMinutes,
  };
}

export function isWithinGeoFence(
  userLat: number,
  userLng: number,
  officeLat: number,
  officeLng: number,
  radiusMeters: number
): { allowed: boolean; distanceMeters: number } {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(userLat - officeLat);
  const dLng = toRad(userLng - officeLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(officeLat)) * Math.cos(toRad(userLat)) * Math.sin(dLng / 2) ** 2;
  const distanceMeters = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  return { allowed: distanceMeters <= radiusMeters, distanceMeters };
}

export function isIpAllowed(clientIp: string | undefined, allowedIps: string[] | undefined): boolean {
  if (!allowedIps || allowedIps.length === 0) return true;
  if (!clientIp) return false;
  const clean = clientIp.trim();
  return allowedIps.some((ip) => ip.trim() === clean);
}

export function getRotatingShiftForDate(
  assignment: Pick<HrmsShiftAssignmentRecord, 'shiftId' | 'rotatingShiftIds' | 'rotationCycleDays' | 'effectiveFrom'>,
  dateYmd: string,
  shifts: HrmsShiftRecord[]
): HrmsShiftRecord | undefined {
  const ids = assignment.rotatingShiftIds?.length ? assignment.rotatingShiftIds : [assignment.shiftId];
  const cycleDays = Math.max(1, assignment.rotationCycleDays || 7);
  const startMs = new Date(`${assignment.effectiveFrom}T00:00:00.000Z`).getTime();
  const targetMs = new Date(`${dateYmd}T00:00:00.000Z`).getTime();
  const diffDays = Math.max(0, Math.floor((targetMs - startMs) / 86400000));
  const idx = Math.floor(diffDays / cycleDays) % ids.length;
  return shifts.find((s) => s.id === ids[idx]) || shifts.find((s) => s.id === assignment.shiftId);
}

export interface BiometricCsvRow {
  employeeCode: string;
  dateYmd: string;
  checkInHm: string;
  checkOutHm: string;
}

export function parseBiometricAttendanceCsv(csvText: string): BiometricCsvRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length <= 1) return [];
  const rows: BiometricCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;
    const [employeeCode, dateYmd, checkInHm, checkOutHm = ''] = cols;
    if (!employeeCode || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) continue;
    rows.push({ employeeCode, dateYmd, checkInHm, checkOutHm });
  }
  return rows;
}

// =============================================================================
// LEAVE POLICY, BALANCE LEDGER, ACCRUALS & HOLIDAY EXCLUSION
// =============================================================================

export function calculateLeaveDaysExcludingHolidays(input: {
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  holidays: Pick<HrmsHolidayRecord, 'dateYmd' | 'isOptional'>[];
  weeklyOffDays: number[]; // e.g., [0, 6]
}): {
  totalCalendarDays: number;
  chargeableDays: number;
  excludedDates: string[];
  workingDates: string[];
} {
  const dates = listYmdRange(input.startDate, input.endDate);
  const holidaySet = new Set(input.holidays.filter((h) => !h.isOptional).map((h) => h.dateYmd));
  const offSet = new Set(input.weeklyOffDays);

  const excludedDates: string[] = [];
  const workingDates: string[] = [];

  for (const d of dates) {
    if (holidaySet.has(d) || offSet.has(ymdDayOfWeek(d))) {
      excludedDates.push(d);
    } else {
      workingDates.push(d);
    }
  }

  let chargeableDays = workingDates.length;
  if (input.isHalfDay) {
    chargeableDays = workingDates.length > 0 ? 0.5 : 0;
  }

  return {
    totalCalendarDays: dates.length,
    chargeableDays,
    excludedDates,
    workingDates,
  };
}

export function computeLeaveBalanceFromLedger(
  entries: Pick<HrmsLeaveLedgerRecord, 'entryType' | 'days'>[]
): {
  opening: number;
  carryForward: number;
  accrued: number;
  used: number;
  adjusted: number;
  available: number;
} {
  let carryForward = 0;
  let accrued = 0;
  let used = 0;
  let adjusted = 0;

  for (const e of entries) {
    if (e.entryType === 'carry_forward') carryForward += e.days;
    else if (e.entryType === 'credit') accrued += e.days;
    else if (e.entryType === 'debit') used += Math.abs(e.days);
    else if (e.entryType === 'adjustment') adjusted += e.days;
  }

  const available = Math.round((carryForward + accrued + adjusted - used) * 100) / 100;
  return {
    opening: 0,
    carryForward: Math.round(carryForward * 100) / 100,
    accrued: Math.round(accrued * 100) / 100,
    used: Math.round(used * 100) / 100,
    adjusted: Math.round(adjusted * 100) / 100,
    available,
  };
}

export function computeAccrualForPeriod(
  policy: Pick<HrmsLeavePolicyRecord, 'yearlyEntitlement' | 'accrualMode' | 'isLossOfPay'>,
  monthsElapsed = 1
): number {
  if (policy.isLossOfPay || policy.yearlyEntitlement <= 0) return 0;
  if (policy.accrualMode === 'yearly') return Math.round(policy.yearlyEntitlement * 100) / 100;
  const perMonth = policy.yearlyEntitlement / 12;
  return Math.round(perMonth * monthsElapsed * 100) / 100;
}

export function computeYearEndCarryForward(
  policy: Pick<HrmsLeavePolicyRecord, 'carryForwardAllowed' | 'carryForwardCap'>,
  closingAvailable: number
): number {
  if (!policy.carryForwardAllowed || closingAvailable <= 0) return 0;
  const cap = Math.max(0, policy.carryForwardCap);
  return Math.round(Math.min(closingAvailable, cap) * 100) / 100;
}

export function canEmployeeApplyLeave(input: {
  employee: Pick<HrmsEmployeeRecord, 'status' | 'gender'>;
  policy: HrmsLeavePolicyRecord;
  chargeableDays: number;
  startDate: string;
  todayYmd: string;
  availableBalance: number;
  isHalfDay: boolean;
  hasAttachment: boolean;
}): { allowed: boolean; errors: string[] } {
  const errors: string[] = [];
  const { employee, policy } = input;

  if (!policy.isActive) errors.push('This leave type is currently inactive.');
  if (input.chargeableDays <= 0) {
    errors.push('Selected dates fall entirely on holidays or weekly offs.');
  }
  if (!policy.eligibleDuringProbation && employee.status === 'Probation') {
    errors.push(`${policy.name} is not available during probation.`);
  }
  if (policy.genderEligibility !== 'all') {
    const empGender = (employee.gender || '').trim().toLowerCase();
    if (empGender && empGender !== policy.genderEligibility) {
      errors.push(`${policy.name} is eligible for ${policy.genderEligibility} employees only.`);
    }
  }
  if (input.isHalfDay && !policy.halfDayAllowed) {
    errors.push(`Half-day requests are not allowed for ${policy.name}.`);
  }
  if (policy.maxConsecutiveDays > 0 && input.chargeableDays > policy.maxConsecutiveDays) {
    errors.push(`Maximum ${policy.maxConsecutiveDays} consecutive days allowed for ${policy.name}.`);
  }
  if (policy.minNoticeDays > 0) {
    const startMs = new Date(`${input.startDate}T00:00:00.000Z`).getTime();
    const todayMs = new Date(`${input.todayYmd}T00:00:00.000Z`).getTime();
    const noticeGiven = Math.round((startMs - todayMs) / 86400000);
    if (noticeGiven < policy.minNoticeDays) {
      errors.push(`${policy.name} requires at least ${policy.minNoticeDays} day(s) advance notice.`);
    }
  }
  if (!policy.isLossOfPay && input.chargeableDays > input.availableBalance) {
    errors.push(`Insufficient ${policy.code} balance (${input.availableBalance} available, ${input.chargeableDays} requested).`);
  }
  if (
    policy.attachmentRequiredAfterDays > 0 &&
    input.chargeableDays > policy.attachmentRequiredAfterDays &&
    !input.hasAttachment
  ) {
    errors.push(`Supporting attachment is required for ${policy.name} exceeding ${policy.attachmentRequiredAfterDays} day(s).`);
  }

  return { allowed: errors.length === 0, errors };
}

export function detectTeamLeaveConflicts(
  requests: HrmsLeaveRequestRecord[],
  departmentId: string,
  startDate: string,
  endDate: string,
  excludeEmployeeId: string
): HrmsLeaveRequestRecord[] {
  return requests.filter((r) => {
    if (r.departmentId !== departmentId) return false;
    if (r.employeeId === excludeEmployeeId) return false;
    if (r.status !== 'approved' && r.status !== 'pending_manager' && r.status !== 'pending_hr') return false;
    return r.startDate <= endDate && r.endDate >= startDate;
  });
}

export function getWhoIsOutOnDate(
  requests: HrmsLeaveRequestRecord[],
  dateYmd: string
): HrmsLeaveRequestRecord[] {
  return requests.filter(
    (r) => r.status === 'approved' && r.startDate <= dateYmd && r.endDate >= dateYmd
  );
}

// =============================================================================
// TIMESHEETS & LOCKED PERIODS
// =============================================================================

export function isDateInLockedPeriod(
  dateYmd: string,
  locks: Pick<HrmsTimesheetLockRecord, 'startDate' | 'endDate'>[]
): boolean {
  return locks.some((l) => l.startDate <= dateYmd && l.endDate >= dateYmd);
}

export function canEditTimesheet(
  timesheet: Pick<HrmsTimesheetRecord, 'status' | 'isLocked' | 'weekStartYmd' | 'weekEndYmd'>,
  locks: Pick<HrmsTimesheetLockRecord, 'startDate' | 'endDate'>[]
): boolean {
  if (timesheet.isLocked || timesheet.status === 'locked' || timesheet.status === 'approved') {
    return false;
  }
  if (isDateInLockedPeriod(timesheet.weekStartYmd, locks) || isDateInLockedPeriod(timesheet.weekEndYmd, locks)) {
    return false;
  }
  return true;
}

export function computeTimesheetTotals(entries: HrmsTimesheetEntry[]): {
  totalHours: number;
  billableHours: number;
  nonBillableHours: number;
  billablePct: number;
} {
  let totalHours = 0;
  let billableHours = 0;
  for (const e of entries) {
    const h = Math.max(0, Number(e.hours) || 0);
    totalHours += h;
    if (e.billable) billableHours += h;
  }
  totalHours = Math.round(totalHours * 100) / 100;
  billableHours = Math.round(billableHours * 100) / 100;
  const nonBillableHours = Math.round((totalHours - billableHours) * 100) / 100;
  const billablePct = totalHours > 0 ? Math.round((billableHours / totalHours) * 1000) / 10 : 0;
  return { totalHours, billableHours, nonBillableHours, billablePct };
}

// =============================================================================
// REPORTS (ATTENDANCE, LEAVE, TIMESHEETS)
// =============================================================================

export function computeAttendanceReport(records: HrmsAttendanceRecord[]) {
  let present = 0;
  let wfh = 0;
  let halfDay = 0;
  let absent = 0;
  let onLeave = 0;
  let lopDays = 0;
  let lateCount = 0;
  let earlyExitCount = 0;
  let missingOutCount = 0;
  let totalOvertimeMinutes = 0;

  const lateByEmployee = new Map<string, { employeeName: string; count: number }>();

  for (const r of records) {
    if (r.status === 'Present') present += 1;
    else if (r.status === 'Work from home') wfh += 1;
    else if (r.status === 'Half day') halfDay += 1;
    else if (r.status === 'Absent') absent += 1;
    else if (r.status === 'On leave') onLeave += 1;
    if (r.isLop) lopDays += r.status === 'Half day' ? 0.5 : 1;
    if (r.lateArrival) {
      lateCount += 1;
      const prev = lateByEmployee.get(r.employeeId) || { employeeName: r.employeeName, count: 0 };
      prev.count += 1;
      lateByEmployee.set(r.employeeId, prev);
    }
    if (r.earlyExit) earlyExitCount += 1;
    if (r.missingCheckOut) missingOutCount += 1;
    totalOvertimeMinutes += r.overtimeMinutes || 0;
  }

  return {
    totalRecords: records.length,
    present,
    wfh,
    halfDay,
    absent,
    onLeave,
    lopDays,
    lateCount,
    earlyExitCount,
    missingOutCount,
    totalOvertimeHours: Math.round((totalOvertimeMinutes / 60) * 10) / 10,
    topLateComers: Array.from(lateByEmployee.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
  };
}

export function computeLeaveReport(
  balances: HrmsLeaveBalanceRecord[],
  requests: HrmsLeaveRequestRecord[]
) {
  const byType = new Map<string, { code: string; name: string; accrued: number; used: number; available: number }>();
  for (const b of balances) {
    const prev = byType.get(b.policyCode) || { code: b.policyCode, name: b.policyName, accrued: 0, used: 0, available: 0 };
    prev.accrued += b.accrued + b.carryForward + b.adjusted;
    prev.used += b.used;
    prev.available += b.available;
    byType.set(b.policyCode, prev);
  }
  const lopDays = requests
    .filter((r) => r.status === 'approved' && r.isLossOfPay)
    .reduce((sum, r) => sum + r.chargeableDays, 0);

  return {
    byType: Array.from(byType.values()).map((x) => ({
      ...x,
      accrued: Math.round(x.accrued * 100) / 100,
      used: Math.round(x.used * 100) / 100,
      available: Math.round(x.available * 100) / 100,
    })),
    approvedCount: requests.filter((r) => r.status === 'approved').length,
    pendingCount: requests.filter((r) => r.status === 'pending_manager' || r.status === 'pending_hr').length,
    lopDays,
  };
}

export function computeTimesheetReport(timesheets: HrmsTimesheetRecord[]) {
  const allEntries = timesheets.flatMap((t) => t.entries);
  const totals = computeTimesheetTotals(allEntries);
  const byProject = new Map<string, { name: string; billable: number; nonBillable: number }>();
  for (const e of allEntries) {
    const prev = byProject.get(e.projectId) || { name: e.projectName, billable: 0, nonBillable: 0 };
    if (e.billable) prev.billable += e.hours;
    else prev.nonBillable += e.hours;
    byProject.set(e.projectId, prev);
  }
  return {
    ...totals,
    timesheetCount: timesheets.length,
    approvedCount: timesheets.filter((t) => t.status === 'approved' || t.status === 'locked').length,
    byProject: Array.from(byProject.values()).map((p) => ({
      ...p,
      billable: Math.round(p.billable * 100) / 100,
      nonBillable: Math.round(p.nonBillable * 100) / 100,
    })),
  };
}

// =============================================================================
// INDIAN DEFAULTS (SEEDED PER COMPANY, ALL EDITABLE)
// =============================================================================

export function getHrmsPhase3bDefaultsForPack(packId: string, year = new Date().getUTCFullYear()) {
  const isShiftHeavy = packId === 'manufacturing' || packId === 'healthcare' || packId === 'logistics';

  const shifts: Omit<HrmsShiftRecord, 'companyId' | 'createdAt' | 'updatedAt'>[] = [
    {
      id: 'shift_general',
      name: 'General Day Shift',
      code: 'GEN',
      startTime: '09:30',
      endTime: '18:30',
      breakMinutes: 60,
      graceMinutes: 15,
      weeklyOffDays: [0, 6],
      isNightShift: false,
      overtimeEnabled: isShiftHeavy,
      overtimeAfterMinutes: 480,
      halfDayThresholdMinutes: 240,
      isDefault: true,
    },
    ...(isShiftHeavy
      ? [
          {
            id: 'shift_night',
            name: 'Night Shift',
            code: 'NGT',
            startTime: '22:00',
            endTime: '06:00',
            breakMinutes: 45,
            graceMinutes: 15,
            weeklyOffDays: [0],
            isNightShift: true,
            overtimeEnabled: true,
            overtimeAfterMinutes: 480,
            halfDayThresholdMinutes: 240,
            isDefault: false,
          },
        ]
      : []),
  ];

  const leavePolicies: Omit<HrmsLeavePolicyRecord, 'companyId' | 'createdAt' | 'updatedAt'>[] = [
    { id: 'lp_cl', code: 'CL', name: 'Casual Leave', yearlyEntitlement: 12, accrualMode: 'monthly', carryForwardAllowed: false, carryForwardCap: 0, encashmentAllowed: false, maxConsecutiveDays: 3, minNoticeDays: 1, eligibleDuringProbation: false, genderEligibility: 'all', halfDayAllowed: true, attachmentRequiredAfterDays: 0, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_sl', code: 'SL', name: 'Sick Leave', yearlyEntitlement: 12, accrualMode: 'monthly', carryForwardAllowed: true, carryForwardCap: 6, encashmentAllowed: false, maxConsecutiveDays: 7, minNoticeDays: 0, eligibleDuringProbation: true, genderEligibility: 'all', halfDayAllowed: true, attachmentRequiredAfterDays: 2, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_el', code: 'EL', name: 'Earned / Privilege Leave', yearlyEntitlement: 15, accrualMode: 'monthly', carryForwardAllowed: true, carryForwardCap: 30, encashmentAllowed: true, maxConsecutiveDays: 15, minNoticeDays: 7, eligibleDuringProbation: false, genderEligibility: 'all', halfDayAllowed: true, attachmentRequiredAfterDays: 0, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_ml', code: 'ML', name: 'Maternity Leave', yearlyEntitlement: 182, accrualMode: 'yearly', carryForwardAllowed: false, carryForwardCap: 0, encashmentAllowed: false, maxConsecutiveDays: 182, minNoticeDays: 30, eligibleDuringProbation: true, genderEligibility: 'female', halfDayAllowed: false, attachmentRequiredAfterDays: 1, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_pl', code: 'PL', name: 'Paternity Leave', yearlyEntitlement: 15, accrualMode: 'yearly', carryForwardAllowed: false, carryForwardCap: 0, encashmentAllowed: false, maxConsecutiveDays: 15, minNoticeDays: 7, eligibleDuringProbation: true, genderEligibility: 'male', halfDayAllowed: false, attachmentRequiredAfterDays: 0, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_comp', code: 'COMP', name: 'Compensatory Off', yearlyEntitlement: 0, accrualMode: 'yearly', carryForwardAllowed: false, carryForwardCap: 0, encashmentAllowed: false, maxConsecutiveDays: 3, minNoticeDays: 1, eligibleDuringProbation: true, genderEligibility: 'all', halfDayAllowed: true, attachmentRequiredAfterDays: 0, isLossOfPay: false, isPaid: true, isActive: true },
    { id: 'lp_lop', code: 'LOP', name: 'Loss of Pay', yearlyEntitlement: 0, accrualMode: 'yearly', carryForwardAllowed: false, carryForwardCap: 0, encashmentAllowed: false, maxConsecutiveDays: 30, minNoticeDays: 0, eligibleDuringProbation: true, genderEligibility: 'all', halfDayAllowed: true, attachmentRequiredAfterDays: 0, isLossOfPay: true, isPaid: false, isActive: true },
  ];

  const holidays: Omit<HrmsHolidayRecord, 'companyId' | 'createdAt'>[] = [
    { id: `hol_${year}_0126`, dateYmd: `${year}-01-26`, name: 'Republic Day', isOptional: false },
    { id: `hol_${year}_0815`, dateYmd: `${year}-08-15`, name: 'Independence Day', isOptional: false },
    { id: `hol_${year}_1002`, dateYmd: `${year}-10-02`, name: 'Gandhi Jayanti', isOptional: false },
    { id: `hol_${year}_1225`, dateYmd: `${year}-12-25`, name: 'Christmas', isOptional: false },
  ];

  return { shifts, leavePolicies, holidays };
}

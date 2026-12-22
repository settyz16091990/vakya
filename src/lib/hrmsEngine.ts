import { isValidEmail, maskSensitiveValue, normalizeEmail } from './indiaFormat';
import { hasPermission } from './permissions';
import type {
  HrmsEmployeeDocumentRecord,
  HrmsEmployeeRecord,
  HrmsEmployeeSensitiveRecord,
  HrmsEmployeeStatus,
  HrmsEmploymentType,
  HrmsHireCandidatePrefill,
  HrmsMaskedSensitiveSummary,
  HrmsOnboardingTaskRecord,
  HrmsWorkMode,
} from '../types/hrms';
import type { AtsCandidateRecord } from '../types/ats';
import type { AuthClaims } from '../types/vakya';

export const HRMS_EMPLOYEE_EXCEL_HEADERS = [
  'Employee ID',
  'Full Name',
  'Work Email',
  'Personal Email',
  'Phone',
  'Department',
  'Designation',
  'Location',
  'Manager Email',
  'Employment Type',
  'Work Mode',
  'Date of Joining (YYYY-MM-DD)',
  'Probation End Date (YYYY-MM-DD)',
  'Status',
] as const;

export const VALID_EMPLOYMENT_TYPES: readonly HrmsEmploymentType[] = [
  'Full-time',
  'Part-time',
  'Contract',
  'Intern',
  'Consultant',
];

export const VALID_EMPLOYEE_STATUSES: readonly HrmsEmployeeStatus[] = [
  'Probation',
  'Confirmed',
  'On Notice',
  'Exited',
];

export const VALID_WORK_MODES: readonly HrmsWorkMode[] = [
  'Onsite',
  'Hybrid',
  'Remote',
];

export const HRMS_DOCUMENT_TYPES = [
  'ID Proof',
  'Education',
  'Experience Letter',
  'Offer Letter',
  'Contract',
  'Other',
] as const;

export function formatEmployeeCode(prefix = 'EMP', seq = 1, padDigits = 4): string {
  const cleanPrefix = (prefix || 'EMP').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'EMP';
  const digits = Math.max(2, Math.min(8, Math.floor(padDigits || 4)));
  const num = Math.max(1, Math.floor(seq || 1));
  return `${cleanPrefix}-${String(num).padStart(digits, '0')}`;
}

export function addDaysToYmd(ymd: string, offsetDays: number): string {
  const base = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return ymd;
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Checks whether caller can see all employees (HR/Admin), reportees (Manager), or own profile only.
 */
export function isHrAllScope(claims: Pick<AuthClaims, 'role' | 'visibilityScope' | 'permissions' | 'sensitivePermissions'> | null | undefined): boolean {
  if (!claims) return false;
  if (claims.role === 'company_admin') return true;
  if (claims.role === 'super_admin' || claims.role === 'vendor_admin' || claims.role === 'vendor_user') {
    return false;
  }
  return (
    claims.visibilityScope === 'all_company' ||
    hasPermission(claims, 'hrms.employees.create') ||
    hasPermission(claims, 'hrms.employees.edit') ||
    hasPermission(claims, 'hrms.onboarding.manage')
  );
}

export function canReadEmployeeProfile(
  claims: AuthClaims | null | undefined,
  emp: Pick<HrmsEmployeeRecord, 'companyId' | 'ownerId' | 'linkedUid' | 'reportingManagerUid' | 'departmentId'>,
  currentUid?: string
): boolean {
  if (!claims || claims.status !== 'active' || claims.role === 'super_admin') return false;
  if (claims.role === 'vendor_admin' || claims.role === 'vendor_user') return false;
  if (!claims.companyId || claims.companyId !== emp.companyId) return false;
  if (isHrAllScope(claims)) return true;
  if (currentUid && (emp.linkedUid === currentUid || emp.ownerId === currentUid)) return true;
  if (currentUid && emp.reportingManagerUid && emp.reportingManagerUid === currentUid) return true;
  if (claims.visibilityScope === 'department' && claims.departmentId && emp.departmentId === claims.departmentId) {
    return true;
  }
  return false;
}

export function filterVisibleEmployees(
  employees: HrmsEmployeeRecord[],
  claims: AuthClaims | null | undefined,
  currentUid?: string
): HrmsEmployeeRecord[] {
  return employees.filter((emp) => canReadEmployeeProfile(claims, emp, currentUid));
}

function maskKeepLast(value: string, visibleTail = 4): string {
  const clean = value.trim();
  if (!clean) return 'Restricted';
  if (clean.length <= visibleTail) return '••••';
  return `${'•'.repeat(Math.max(4, clean.length - visibleTail))}${clean.slice(-visibleTail)}`;
}

/**
 * Returns masked statutory & bank values when caller lacks hrms.sensitive.view.
 */
export function maskHrmsSensitiveFields(
  sensitive: Partial<HrmsEmployeeSensitiveRecord> | null | undefined,
  canViewSensitive: boolean
): HrmsMaskedSensitiveSummary {
  if (canViewSensitive) {
    return {
      dateOfBirth: sensitive?.dateOfBirth || '—',
      panNumber: sensitive?.panNumber || '—',
      aadhaarNumber: sensitive?.aadhaarNumber || '—',
      uanNumber: sensitive?.uanNumber || '—',
      bankAccountNumber: sensitive?.bankAccountNumber || '—',
      bankIfsc: sensitive?.bankIfsc || '—',
      bankName: sensitive?.bankName || '—',
      isMasked: false,
    };
  }
  return {
    dateOfBirth: sensitive?.dateOfBirth ? '**/**/****' : 'Restricted',
    panNumber: sensitive?.panNumber ? maskKeepLast(sensitive.panNumber, 4) : 'Restricted',
    aadhaarNumber: sensitive?.aadhaarNumber ? maskKeepLast(sensitive.aadhaarNumber, 4) : 'Restricted',
    uanNumber: sensitive?.uanNumber ? maskKeepLast(sensitive.uanNumber, 4) : 'Restricted',
    bankAccountNumber: sensitive?.bankAccountNumber ? maskKeepLast(sensitive.bankAccountNumber, 4) : 'Restricted',
    bankIfsc: sensitive?.bankIfsc ? maskKeepLast(sensitive.bankIfsc, 4) : 'Restricted',
    bankName: sensitive?.bankName ? maskSensitiveValue(sensitive.bankName, false) : 'Restricted',
    isMasked: true,
  };
}

/**
 * Copies non-sensitive fields from an ATS Candidate into an HRMS New Employee prefill payload.
 */
export function buildHireFromCandidatePrefill(
  candidate: Pick<AtsCandidateRecord, 'id' | 'name' | 'primaryEmail' | 'primaryPhone' | 'currentLocation' | 'currentDesignation'>
): HrmsHireCandidatePrefill {
  return {
    candidateId: candidate.id,
    fullName: candidate.name || '',
    personalEmail: candidate.primaryEmail || '',
    phone: candidate.primaryPhone || '',
    currentLocation: candidate.currentLocation || '',
    designationName: candidate.currentDesignation || '',
  };
}

// =============================================================================
// ORG CHART TREE BUILDER
// =============================================================================

export interface OrgChartNode {
  employee: HrmsEmployeeRecord;
  reports: OrgChartNode[];
}

export function buildOrgChartTree(employees: HrmsEmployeeRecord[]): OrgChartNode[] {
  const active = employees.filter((e) => e.status !== 'Exited');
  const byId = new Map<string, OrgChartNode>();
  active.forEach((emp) => {
    byId.set(emp.id, { employee: emp, reports: [] });
  });

  const roots: OrgChartNode[] = [];
  for (const emp of active) {
    const node = byId.get(emp.id)!;
    const managerNode = emp.reportingManagerEmployeeId
      ? byId.get(emp.reportingManagerEmployeeId)
      : undefined;
    if (managerNode && managerNode.employee.id !== emp.id) {
      managerNode.reports.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortRec = (nodes: OrgChartNode[]) => {
    nodes.sort((a, b) => a.employee.fullName.localeCompare(b.employee.fullName));
    nodes.forEach((n) => sortRec(n.reports));
  };
  sortRec(roots);
  return roots;
}

// =============================================================================
// EXCEL IMPORT VALIDATION & DUPLICATE REJECTION
// =============================================================================

export interface HrmsImportRowInput {
  rowIndex: number;
  raw: Record<string, unknown>;
}

export interface HrmsImportValidatedRow {
  rowIndex: number;
  status: 'valid' | 'duplicate' | 'error';
  errors: string[];
  parsed: {
    employeeCode: string;
    fullName: string;
    workEmail: string;
    personalEmail: string;
    phone: string;
    departmentName: string;
    designationName: string;
    branchName: string;
    managerEmail: string;
    employmentType: HrmsEmploymentType;
    workMode: HrmsWorkMode;
    dateOfJoining: string;
    probationEndDate: string;
    status: HrmsEmployeeStatus;
  };
}

export interface HrmsImportPreview {
  rows: HrmsImportValidatedRow[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

function str(v: unknown): string {
  return String(v ?? '').trim();
}

export function validateHrmsEmployeeImport(
  rawRows: Record<string, unknown>[],
  existingEmployees: Pick<HrmsEmployeeRecord, 'employeeCode' | 'workEmail'>[],
  prefix = 'EMP',
  startSeq = 1,
  padDigits = 4
): HrmsImportPreview {
  const existingCodes = new Set(existingEmployees.map((e) => e.employeeCode.trim().toLowerCase()));
  const existingEmails = new Set(existingEmployees.map((e) => normalizeEmail(e.workEmail)));
  const seenCodes = new Set<string>();
  const seenEmails = new Set<string>();

  let nextSeq = startSeq;
  const rows: HrmsImportValidatedRow[] = [];

  rawRows.forEach((raw, idx) => {
    const errors: string[] = [];
    const providedCode = str(raw['Employee ID'] ?? raw['employeeCode'] ?? raw['Emp ID']);
    const fullName = str(raw['Full Name'] ?? raw['fullName'] ?? raw['Name']);
    const workEmail = normalizeEmail(str(raw['Work Email'] ?? raw['workEmail'] ?? raw['Email']));
    const personalEmail = normalizeEmail(str(raw['Personal Email'] ?? raw['personalEmail']));
    const phone = str(raw['Phone'] ?? raw['phone']);
    const departmentName = str(raw['Department'] ?? raw['departmentName'] ?? 'General');
    const designationName = str(raw['Designation'] ?? raw['designationName'] ?? 'Team Member');
    const branchName = str(raw['Location'] ?? raw['Branch'] ?? raw['branchName']);
    const managerEmail = normalizeEmail(str(raw['Manager Email'] ?? raw['managerEmail']));
    const rawEmpType = str(raw['Employment Type'] ?? raw['employmentType']) || 'Full-time';
    const rawWorkMode = str(raw['Work Mode'] ?? raw['workMode']) || 'Onsite';
    const rawStatus = str(raw['Status'] ?? raw['status']) || 'Probation';
    const dateOfJoining =
      str(raw['Date of Joining (YYYY-MM-DD)'] ?? raw['Date of Joining'] ?? raw['dateOfJoining']) ||
      new Date().toISOString().slice(0, 10);
    const probationEndDate = str(raw['Probation End Date (YYYY-MM-DD)'] ?? raw['Probation End Date'] ?? raw['probationEndDate']);

    const employeeCode = providedCode || formatEmployeeCode(prefix, nextSeq++, padDigits);

    if (!fullName) errors.push('Full Name is required.');
    if (!workEmail || !isValidEmail(workEmail)) errors.push('A valid Work Email is required.');
    if (personalEmail && !isValidEmail(personalEmail)) errors.push('Personal Email is invalid.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfJoining)) errors.push('Date of Joining must be YYYY-MM-DD.');
    if (probationEndDate && !/^\d{4}-\d{2}-\d{2}$/.test(probationEndDate)) {
      errors.push('Probation End Date must be YYYY-MM-DD.');
    }

    const matchedEmpType =
      VALID_EMPLOYMENT_TYPES.find((t) => t.toLowerCase() === rawEmpType.toLowerCase()) || 'Full-time';
    const matchedMode =
      VALID_WORK_MODES.find((m) => m.toLowerCase() === rawWorkMode.toLowerCase()) || 'Onsite';
    const matchedStatus =
      VALID_EMPLOYEE_STATUSES.find((s) => s.toLowerCase() === rawStatus.toLowerCase()) || 'Probation';

    const codeKey = employeeCode.toLowerCase();
    const isDuplicate =
      existingCodes.has(codeKey) ||
      (Boolean(workEmail) && existingEmails.has(workEmail)) ||
      seenCodes.has(codeKey) ||
      (Boolean(workEmail) && seenEmails.has(workEmail));

    let status: HrmsImportValidatedRow['status'] = 'valid';
    if (isDuplicate) {
      status = 'duplicate';
      errors.push('Duplicate Employee ID or Work Email.');
    } else if (errors.length > 0) {
      status = 'error';
    } else {
      seenCodes.add(codeKey);
      seenEmails.add(workEmail);
    }

    rows.push({
      rowIndex: idx + 2,
      status,
      errors,
      parsed: {
        employeeCode,
        fullName,
        workEmail,
        personalEmail,
        phone,
        departmentName,
        designationName,
        branchName,
        managerEmail,
        employmentType: matchedEmpType,
        workMode: matchedMode,
        dateOfJoining,
        probationEndDate,
        status: matchedStatus,
      },
    });
  });

  return {
    rows,
    validCount: rows.filter((r) => r.status === 'valid').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
  };
}

// =============================================================================
// REMINDERS & REPORTS ENGINE
// =============================================================================

export interface HrmsReminderItem {
  id: string;
  kind: 'probation_end' | 'document_expiry' | 'birthday' | 'anniversary';
  employeeId: string;
  employeeName: string;
  title: string;
  dateYmd: string;
  daysUntil: number;
}

export function computeHrmsReminders(input: {
  employees: HrmsEmployeeRecord[];
  documents?: HrmsEmployeeDocumentRecord[];
  birthdays?: { employeeId: string; dateOfBirth?: string }[];
  todayYmd?: string;
  windowDays?: number;
  includeBirthdays?: boolean;
  includeAnniversaries?: boolean;
}): HrmsReminderItem[] {
  const today = input.todayYmd || new Date().toISOString().slice(0, 10);
  const windowDays = input.windowDays ?? 30;
  const todayMs = new Date(`${today}T00:00:00.000Z`).getTime();
  const out: HrmsReminderItem[] = [];

  const diffDays = (targetYmd: string): number | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) return null;
    const ms = new Date(`${targetYmd}T00:00:00.000Z`).getTime();
    if (Number.isNaN(ms)) return null;
    return Math.round((ms - todayMs) / (1000 * 60 * 60 * 24));
  };

  const nextAnnualDate = (ymd: string): string | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    const [, mm, dd] = ymd.split('-');
    const year = Number(today.slice(0, 4));
    const candidate = `${year}-${mm}-${dd}`;
    const d = diffDays(candidate);
    if (d !== null && d >= 0) return candidate;
    return `${year + 1}-${mm}-${dd}`;
  };

  for (const emp of input.employees) {
    if (emp.status === 'Exited') continue;
    if (emp.status === 'Probation' && emp.probationEndDate) {
      const days = diffDays(emp.probationEndDate);
      if (days !== null && days >= -7 && days <= windowDays) {
        out.push({
          id: `prob_${emp.id}`,
          kind: 'probation_end',
          employeeId: emp.id,
          employeeName: emp.fullName,
          title: days < 0 ? 'Probation confirmation overdue' : 'Probation ending soon',
          dateYmd: emp.probationEndDate,
          daysUntil: days,
        });
      }
    }
    if (input.includeAnniversaries && emp.dateOfJoining) {
      const nextAnn = nextAnnualDate(emp.dateOfJoining);
      if (nextAnn && nextAnn.slice(0, 4) !== emp.dateOfJoining.slice(0, 4)) {
        const days = diffDays(nextAnn);
        if (days !== null && days >= 0 && days <= windowDays) {
          out.push({
            id: `ann_${emp.id}`,
            kind: 'anniversary',
            employeeId: emp.id,
            employeeName: emp.fullName,
            title: 'Work anniversary',
            dateYmd: nextAnn,
            daysUntil: days,
          });
        }
      }
    }
  }

  for (const doc of input.documents || []) {
    if (!doc.expiryDate) continue;
    const days = diffDays(doc.expiryDate);
    if (days !== null && days >= -7 && days <= windowDays) {
      const emp = input.employees.find((e) => e.id === doc.employeeId);
      out.push({
        id: `doc_${doc.id}`,
        kind: 'document_expiry',
        employeeId: doc.employeeId,
        employeeName: emp?.fullName || 'Employee',
        title: `${doc.title} expiring`,
        dateYmd: doc.expiryDate,
        daysUntil: days,
      });
    }
  }

  if (input.includeBirthdays) {
    for (const b of input.birthdays || []) {
      if (!b.dateOfBirth) continue;
      const nextBday = nextAnnualDate(b.dateOfBirth);
      if (!nextBday) continue;
      const days = diffDays(nextBday);
      if (days !== null && days >= 0 && days <= windowDays) {
        const emp = input.employees.find((e) => e.id === b.employeeId && e.status !== 'Exited');
        if (emp) {
          out.push({
            id: `bday_${emp.id}`,
            kind: 'birthday',
            employeeId: emp.id,
            employeeName: emp.fullName,
            title: 'Birthday',
            dateYmd: nextBday,
            daysUntil: days,
          });
        }
      }
    }
  }

  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

export interface HrmsReportsComputed {
  headcountActive: number;
  headcountExited: number;
  probationCount: number;
  onNoticeCount: number;
  avgTenureMonths: number;
  attritionRatePct: number;
  byDepartment: { name: string; count: number }[];
  byLocation: { name: string; count: number }[];
  byStatus: { name: string; count: number }[];
  monthlyMovements: { month: string; joiners: number; leavers: number }[];
  probationDue: HrmsEmployeeRecord[];
  expiringDocs: HrmsEmployeeDocumentRecord[];
  onboardingProgressPct: number;
}

export function computeHrmsReports(input: {
  employees: HrmsEmployeeRecord[];
  documents?: HrmsEmployeeDocumentRecord[];
  onboardingTasks?: HrmsOnboardingTaskRecord[];
  todayYmd?: string;
}): HrmsReportsComputed {
  const today = input.todayYmd || new Date().toISOString().slice(0, 10);
  const todayMs = new Date(`${today}T00:00:00.000Z`).getTime();
  const active = input.employees.filter((e) => e.status !== 'Exited');
  const exited = input.employees.filter((e) => e.status === 'Exited');

  const deptMap = new Map<string, number>();
  const locMap = new Map<string, number>();
  const statusMap = new Map<string, number>();
  const monthMap = new Map<string, { joiners: number; leavers: number }>();

  let tenureSumMonths = 0;
  let tenureCount = 0;

  for (const emp of input.employees) {
    statusMap.set(emp.status, (statusMap.get(emp.status) || 0) + 1);
    if (emp.status !== 'Exited') {
      const dept = emp.departmentName || 'Unassigned';
      deptMap.set(dept, (deptMap.get(dept) || 0) + 1);
      const loc = emp.branchName || 'Unassigned';
      locMap.set(loc, (locMap.get(loc) || 0) + 1);
      if (/^\d{4}-\d{2}-\d{2}$/.test(emp.dateOfJoining)) {
        const joinMs = new Date(`${emp.dateOfJoining}T00:00:00.000Z`).getTime();
        if (!Number.isNaN(joinMs) && todayMs >= joinMs) {
          tenureSumMonths += (todayMs - joinMs) / (1000 * 60 * 60 * 24 * 30.44);
          tenureCount += 1;
        }
      }
    }
    if (emp.dateOfJoining && emp.dateOfJoining.length >= 7) {
      const mk = emp.dateOfJoining.slice(0, 7);
      const prev = monthMap.get(mk) || { joiners: 0, leavers: 0 };
      prev.joiners += 1;
      monthMap.set(mk, prev);
    }
    if (emp.status === 'Exited' && emp.lastWorkingDay && emp.lastWorkingDay.length >= 7) {
      const mk = emp.lastWorkingDay.slice(0, 7);
      const prev = monthMap.get(mk) || { joiners: 0, leavers: 0 };
      prev.leavers += 1;
      monthMap.set(mk, prev);
    }
  }

  const avgHeadcount = (active.length + input.employees.length) / 2;
  const attritionRatePct =
    avgHeadcount > 0 ? Math.round((exited.length / avgHeadcount) * 1000) / 10 : 0;

  const probationDue = active.filter((e) => {
    if (e.status !== 'Probation' || !e.probationEndDate) return false;
    const ms = new Date(`${e.probationEndDate}T00:00:00.000Z`).getTime();
    const diff = (ms - todayMs) / (1000 * 60 * 60 * 24);
    return diff <= 30;
  });

  const expiringDocs = (input.documents || []).filter((d) => {
    if (!d.expiryDate) return false;
    const ms = new Date(`${d.expiryDate}T00:00:00.000Z`).getTime();
    const diff = (ms - todayMs) / (1000 * 60 * 60 * 24);
    return diff <= 30;
  });

  const tasks = input.onboardingTasks || [];
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const onboardingProgressPct =
    tasks.length > 0 ? Math.round((doneTasks / tasks.length) * 100) : 0;

  return {
    headcountActive: active.length,
    headcountExited: exited.length,
    probationCount: active.filter((e) => e.status === 'Probation').length,
    onNoticeCount: active.filter((e) => e.status === 'On Notice').length,
    avgTenureMonths: tenureCount > 0 ? Math.round((tenureSumMonths / tenureCount) * 10) / 10 : 0,
    attritionRatePct,
    byDepartment: Array.from(deptMap.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    byLocation: Array.from(locMap.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    byStatus: Array.from(statusMap.entries()).map(([name, count]) => ({ name, count })),
    monthlyMovements: Array.from(monthMap.entries())
      .map(([month, v]) => ({ month, ...v }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    probationDue,
    expiringDocs,
    onboardingProgressPct,
  };
}

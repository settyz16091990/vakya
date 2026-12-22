import type {
  HrmsPayrollAdjustmentRecord,
  HrmsPayrollComponentRecord,
  HrmsPayrollErrorItem,
  HrmsPayrollRunLineRecord,
  HrmsSalaryAssignmentRecord,
  HrmsSalaryTemplateLine,
  HrmsStatutoryConfigRecord,
} from '../types/hrms';

export const PAYROLL_VALIDATION_NOTICE =
  'Draft payroll configuration — requires professional validation by a qualified payroll professional or chartered accountant before real use. No statutory rates are hard-coded as final.';

/**
 * Safe recursive-descent arithmetic formula evaluator.
 * Supports: numbers, identifiers (BASIC, GROSS, CTC, etc.), +, -, *, /, parentheses.
 * Strictly NEVER uses eval() or new Function().
 */
export function evaluateSafeFormula(formula: string, vars: Record<string, number>): number {
  const cleaned = String(formula || '').trim();
  if (!cleaned) return 0;
  // Tokenize
  const tokens: string[] = [];
  const re = /\s*([A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|[+\-*/()])\s*/g;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  while ((match = re.exec(cleaned)) !== null) {
    if (match.index !== lastIndex) {
      throw new Error(`Invalid token in formula: ${cleaned}`);
    }
    tokens.push(match[1]);
    lastIndex = re.lastIndex;
  }
  if (lastIndex !== cleaned.length) {
    throw new Error(`Invalid characters in formula: ${cleaned}`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '/') {
        val = right === 0 ? 0 : val / right;
      } else {
        val = val * right;
      }
    }
    return val;
  }

  function parseFactor(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of formula');
    if (tok === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('Mismatched parentheses');
      return val;
    }
    if (tok === '-') {
      consume();
      return -parseFactor();
    }
    if (tok === '+') {
      consume();
      return parseFactor();
    }
    consume();
    if (/^\d/.test(tok)) return Number(tok);
    const key = tok.toUpperCase();
    return Number.isFinite(vars[key]) ? vars[key] : 0;
  }

  const result = parseExpression();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected token: ${tokens[pos]}`);
  }
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : 0;
}

export function getCalendarDaysInMonth(periodMonth: string): number {
  const [yStr, mStr] = periodMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function getPreviousPeriodMonth(periodMonth: string): string {
  const [yStr, mStr] = periodMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m)) return periodMonth;
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Editable default component structure (zero statutory rates hard-coded).
 */
export function getDefaultPayrollComponents(): Omit<HrmsPayrollComponentRecord, 'companyId' | 'createdAt' | 'updatedAt'>[] {
  return [
    { id: 'cmp_basic', code: 'BASIC', name: 'Basic Salary', kind: 'earning', calcType: 'fixed', defaultAmountInr: 0, taxable: true, prorateByLop: true, isActive: true },
    { id: 'cmp_hra', code: 'HRA', name: 'House Rent Allowance', kind: 'earning', calcType: 'formula', formula: 'BASIC * 0.40', taxable: true, prorateByLop: true, isActive: true },
    { id: 'cmp_special', code: 'SPECIAL', name: 'Special Allowance', kind: 'earning', calcType: 'fixed', defaultAmountInr: 0, taxable: true, prorateByLop: true, isActive: true },
    { id: 'cmp_other_ded', code: 'OTHER_DED', name: 'Other Deduction', kind: 'deduction', calcType: 'fixed', defaultAmountInr: 0, taxable: false, prorateByLop: false, isActive: true },
  ];
}

/**
 * Safe default statutory configuration: EVERY feature flag is OFF (false) and
 * EVERY statutory rate is null until configured & validated by a qualified professional.
 */
export function getDefaultStatutoryConfig(companyId: string, actorUid: string): HrmsStatutoryConfigRecord {
  return {
    id: 'default',
    companyId,
    validationStatus: 'unvalidated',
    pfEnabled: false,
    pfEmployeeRatePct: null,
    pfEmployerRatePct: null,
    pfWageCeilingInr: null,
    esiEnabled: false,
    esiEmployeeRatePct: null,
    esiEmployerRatePct: null,
    esiWageCeilingInr: null,
    ptEnabled: false,
    ptSlabs: [],
    tdsEnabled: false,
    tdsSlabs: [],
    form16Enabled: false,
    form16Checklist: [
      { id: 'f16_1', step: 'Collect employee investment declarations', completed: false },
      { id: 'f16_2', step: 'Verify TDS remittances with Chartered Accountant', completed: false },
      { id: 'f16_3', step: 'Import TRACES Part A certificate', completed: false },
      { id: 'f16_4', step: 'Generate & review Part B annexure with CA', completed: false },
    ],
    notes: PAYROLL_VALIDATION_NOTICE,
    updatedByUid: actorUid,
    updatedAt: new Date().toISOString(),
  };
}

export function resolveTemplateLines(lines: HrmsSalaryTemplateLine[], monthlyGrossBase = 0): {
  earnings: { code: string; name: string; amountInr: number; taxable: boolean; prorateByLop: boolean }[];
  deductions: { code: string; name: string; amountInr: number }[];
  employerContributions: { code: string; name: string; amountInr: number }[];
} {
  const vars: Record<string, number> = { GROSS: monthlyGrossBase };
  const resolved: { line: HrmsSalaryTemplateLine; amount: number }[] = [];

  // First pass: fixed lines
  for (const line of lines) {
    if (line.calcType === 'fixed') {
      const amt = Math.round(Math.max(0, Number(line.value) || 0) * 100) / 100;
      vars[line.code.toUpperCase()] = amt;
      resolved.push({ line, amount: amt });
    }
  }
  // Update GROSS if not explicitly set
  if (monthlyGrossBase <= 0) {
    vars.GROSS = resolved
      .filter((r) => r.line.kind === 'earning')
      .reduce((s, r) => s + r.amount, 0);
  }
  // Second pass: formula lines
  for (const line of lines) {
    if (line.calcType === 'formula') {
      const amt = Math.max(0, evaluateSafeFormula(line.formula || '0', vars));
      vars[line.code.toUpperCase()] = amt;
      resolved.push({ line, amount: amt });
    }
  }

  return {
    earnings: resolved
      .filter((r) => r.line.kind === 'earning')
      .map((r) => ({ code: r.line.code, name: r.line.name, amountInr: r.amount, taxable: r.line.taxable, prorateByLop: r.line.prorateByLop })),
    deductions: resolved
      .filter((r) => r.line.kind === 'deduction')
      .map((r) => ({ code: r.line.code, name: r.line.name, amountInr: r.amount })),
    employerContributions: resolved
      .filter((r) => r.line.kind === 'employer_contribution')
      .map((r) => ({ code: r.line.code, name: r.line.name, amountInr: r.amount })),
  };
}

/**
 * Calculates one employee's payroll line strictly from configured salary lines,
 * LOP days, reimbursements, adjustments, and optional validated/configured statutory placeholders.
 */
export function computeEmployeePayrollLine(input: {
  companyId: string;
  runId: string;
  periodMonth: string;
  assignment: HrmsSalaryAssignmentRecord;
  calendarDays: number;
  lopDays: number;
  reimbursementsInr: number;
  adjustments: HrmsPayrollAdjustmentRecord[];
  statutoryConfig: HrmsStatutoryConfigRecord;
  employeeState?: string;
  previousMonthNetInr?: number;
}): HrmsPayrollRunLineRecord {
  const calendarDays = Math.max(1, input.calendarDays);
  const lopDays = Math.max(0, Math.min(calendarDays, input.lopDays));
  const paidDays = Math.round((calendarDays - lopDays) * 100) / 100;
  const factor = paidDays / calendarDays;

  const base = resolveTemplateLines(input.assignment.components, input.assignment.monthlyGrossInr);

  const earnings = base.earnings.map((e) => ({
    code: e.code,
    name: e.name,
    taxable: e.taxable,
    amountInr: Math.round((e.prorateByLop ? e.amountInr * factor : e.amountInr) * 100) / 100,
  }));

  const deductions = base.deductions.map((d) => ({ ...d }));
  const employerContributions = base.employerContributions.map((c) => ({ ...c }));

  let adjustmentsInr = 0;
  for (const adj of input.adjustments) {
    if (adj.kind === 'deduction') {
      deductions.push({ code: 'ADJ_DED', name: adj.label, amountInr: Math.round(adj.amountInr * 100) / 100 });
      adjustmentsInr -= adj.amountInr;
    } else {
      earnings.push({ code: adj.kind.toUpperCase(), name: adj.label, amountInr: Math.round(adj.amountInr * 100) / 100, taxable: adj.taxable });
      adjustmentsInr += adj.amountInr;
    }
  }

  const grossEarningsInr = Math.round(earnings.reduce((s, e) => s + e.amountInr, 0) * 100) / 100;
  const basicAmount = earnings.find((e) => e.code.toUpperCase() === 'BASIC')?.amountInr ?? 0;

  // Statutory placeholders — ONLY calculated if the Admin explicitly turned the flag ON and entered rates.
  const statutoryPlaceholders: HrmsPayrollRunLineRecord['statutoryPlaceholders'] = [];
  const cfg = input.statutoryConfig;

  if (cfg.pfEnabled && cfg.pfEmployeeRatePct !== null && cfg.pfWageCeilingInr !== null) {
    const baseWage = cfg.pfWageCeilingInr > 0 ? Math.min(basicAmount, cfg.pfWageCeilingInr) : basicAmount;
    const eePf = Math.round(baseWage * (cfg.pfEmployeeRatePct / 100));
    statutoryPlaceholders.push({ code: 'PF_EE', label: 'PF (Employee) — requires validation', amountInr: eePf, requiresValidation: true });
    if (cfg.pfEmployerRatePct !== null) {
      const erPf = Math.round(baseWage * (cfg.pfEmployerRatePct / 100));
      statutoryPlaceholders.push({ code: 'PF_ER', label: 'PF (Employer) — requires validation', amountInr: erPf, requiresValidation: true });
    }
  }

  if (cfg.esiEnabled && cfg.esiEmployeeRatePct !== null && cfg.esiWageCeilingInr !== null) {
    if (grossEarningsInr <= cfg.esiWageCeilingInr) {
      const eeEsi = Math.ceil(grossEarningsInr * (cfg.esiEmployeeRatePct / 100));
      statutoryPlaceholders.push({ code: 'ESI_EE', label: 'ESI (Employee) — requires validation', amountInr: eeEsi, requiresValidation: true });
      if (cfg.esiEmployerRatePct !== null) {
        const erEsi = Math.ceil(grossEarningsInr * (cfg.esiEmployerRatePct / 100));
        statutoryPlaceholders.push({ code: 'ESI_ER', label: 'ESI (Employer) — requires validation', amountInr: erEsi, requiresValidation: true });
      }
    }
  }

  if (cfg.ptEnabled && cfg.ptSlabs.length > 0 && input.employeeState) {
    const matchSlab = cfg.ptSlabs.find(
      (s) =>
        s.state.trim().toLowerCase() === input.employeeState!.trim().toLowerCase()
        && grossEarningsInr >= s.minMonthlyGrossInr
        && grossEarningsInr <= s.maxMonthlyGrossInr
    );
    if (matchSlab) {
      statutoryPlaceholders.push({ code: 'PT', label: `Professional Tax (${matchSlab.state}) — requires validation`, amountInr: matchSlab.monthlyTaxInr, requiresValidation: true });
    }
  }

  if (cfg.tdsEnabled && cfg.tdsSlabs.length > 0) {
    const annualProj = grossEarningsInr * 12;
    let annualTax = 0;
    for (const slab of cfg.tdsSlabs.filter((s) => s.regime === 'new')) {
      if (annualProj > slab.minAnnualInr) {
        const upper = slab.maxAnnualInr > 0 ? Math.min(annualProj, slab.maxAnnualInr) : annualProj;
        annualTax += Math.max(0, upper - slab.minAnnualInr) * (slab.ratePct / 100);
      }
    }
    const monthlyTds = Math.round(annualTax / 12);
    if (monthlyTds > 0) {
      statutoryPlaceholders.push({ code: 'TDS', label: 'TDS Estimate — requires validation', amountInr: monthlyTds, requiresValidation: true });
    }
  }

  const statutoryEeDeductions = statutoryPlaceholders
    .filter((p) => p.code === 'PF_EE' || p.code === 'ESI_EE' || p.code === 'PT' || p.code === 'TDS')
    .reduce((s, p) => s + p.amountInr, 0);

  const totalDeductionsInr = Math.round((deductions.reduce((s, d) => s + d.amountInr, 0) + statutoryEeDeductions) * 100) / 100;
  const reimbursementsInr = Math.round(Math.max(0, input.reimbursementsInr) * 100) / 100;
  const netPayInr = Math.round((grossEarningsInr + reimbursementsInr - totalDeductionsInr) * 100) / 100;
  const previousMonthNetInr = Math.round((input.previousMonthNetInr || 0) * 100) / 100;
  const varianceInr = Math.round((netPayInr - previousMonthNetInr) * 100) / 100;

  return {
    id: input.assignment.employeeId,
    companyId: input.companyId,
    runId: input.runId,
    periodMonth: input.periodMonth,
    employeeId: input.assignment.employeeId,
    employeeCode: input.assignment.employeeCode,
    employeeName: input.assignment.employeeName,
    departmentId: input.assignment.departmentId,
    departmentName: input.assignment.departmentName,
    designationName: input.assignment.designationName,
    linkedUid: input.assignment.linkedUid,
    calendarDays,
    lopDays,
    paidDays,
    earnings,
    deductions,
    employerContributions,
    statutoryPlaceholders,
    reimbursementsInr,
    adjustmentsInr: Math.round(adjustmentsInr * 100) / 100,
    grossEarningsInr,
    totalDeductionsInr,
    netPayInr,
    previousMonthNetInr,
    varianceInr,
    bankAccountLast4: input.assignment.bankAccountLast4,
    bankIfsc: input.assignment.bankIfsc,
    bankName: input.assignment.bankName,
    updatedAt: new Date().toISOString(),
  };
}

export function validatePayrollRun(input: {
  activeEmployees: { id: string; fullName: string }[];
  assignments: HrmsSalaryAssignmentRecord[];
  lines: HrmsPayrollRunLineRecord[];
  statutoryConfig: HrmsStatutoryConfigRecord;
}): HrmsPayrollErrorItem[] {
  const errors: HrmsPayrollErrorItem[] = [];
  const assignedIds = new Set(input.assignments.map((a) => a.employeeId));

  for (const emp of input.activeEmployees) {
    if (!assignedIds.has(emp.id)) {
      errors.push({
        employeeId: emp.id,
        employeeName: emp.fullName,
        severity: 'warning',
        code: 'MISSING_SALARY_ASSIGNMENT',
        message: `${emp.fullName} has no active salary structure assigned.`,
      });
    }
  }

  for (const line of input.lines) {
    if (line.netPayInr < 0) {
      errors.push({
        employeeId: line.employeeId,
        employeeName: line.employeeName,
        severity: 'error',
        code: 'NEGATIVE_NET_PAY',
        message: `${line.employeeName} has negative net pay (₹${line.netPayInr}). Review deductions or LOP days.`,
      });
    }
    if (!line.bankAccountLast4 || !line.bankIfsc) {
      errors.push({
        employeeId: line.employeeId,
        employeeName: line.employeeName,
        severity: 'warning',
        code: 'MISSING_BANK_DETAILS',
        message: `${line.employeeName} is missing bank account / IFSC for bank transfer advice.`,
      });
    }
  }

  const anyStatOn =
    input.statutoryConfig.pfEnabled
    || input.statutoryConfig.esiEnabled
    || input.statutoryConfig.ptEnabled
    || input.statutoryConfig.tdsEnabled
    || input.statutoryConfig.form16Enabled;

  if (anyStatOn && input.statutoryConfig.validationStatus !== 'validated_by_professional') {
    errors.push({
      severity: 'warning',
      code: 'STATUTORY_UNVALIDATED',
      message: 'Statutory calculations are enabled but have not been marked validated by a qualified professional.',
    });
  }

  return errors;
}

export function buildBankAdviceRows(lines: HrmsPayrollRunLineRecord[], periodMonth: string) {
  return lines
    .filter((l) => l.netPayInr > 0)
    .map((l) => [
      periodMonth,
      l.employeeCode,
      l.employeeName,
      l.bankName || 'MISSING',
      l.bankAccountLast4 ? `XXXX${l.bankAccountLast4}` : 'MISSING',
      l.bankIfsc || 'MISSING',
      l.netPayInr,
      'NEFT',
      `Salary ${periodMonth}`,
    ]);
}

export function computePayrollVariance(currentNet: number, previousNet: number): { varianceAmountInr: number; variancePct: number } {
  const varianceAmountInr = Math.round((currentNet - previousNet) * 100) / 100;
  const variancePct = previousNet > 0 ? Math.round((varianceAmountInr / previousNet) * 1000) / 10 : 0;
  return { varianceAmountInr, variancePct };
}

export function computePayrollReports(lines: HrmsPayrollRunLineRecord[]) {
  const byDept = new Map<string, { department: string; headcount: number; grossInr: number; netInr: number; deductionsInr: number }>();
  const statutoryTotals: Record<string, number> = { PF_EE: 0, PF_ER: 0, ESI_EE: 0, ESI_ER: 0, PT: 0, TDS: 0 };

  for (const l of lines) {
    const key = l.departmentName || l.departmentId || 'General';
    const cur = byDept.get(key) || { department: key, headcount: 0, grossInr: 0, netInr: 0, deductionsInr: 0 };
    cur.headcount += 1;
    cur.grossInr = Math.round((cur.grossInr + l.grossEarningsInr) * 100) / 100;
    cur.netInr = Math.round((cur.netInr + l.netPayInr) * 100) / 100;
    cur.deductionsInr = Math.round((cur.deductionsInr + l.totalDeductionsInr) * 100) / 100;
    byDept.set(key, cur);

    for (const sp of l.statutoryPlaceholders) {
      statutoryTotals[sp.code] = Math.round(((statutoryTotals[sp.code] || 0) + sp.amountInr) * 100) / 100;
    }
  }

  return {
    totalHeadcount: lines.length,
    totalGrossInr: Math.round(lines.reduce((s, l) => s + l.grossEarningsInr, 0) * 100) / 100,
    totalNetInr: Math.round(lines.reduce((s, l) => s + l.netPayInr, 0) * 100) / 100,
    totalDeductionsInr: Math.round(lines.reduce((s, l) => s + l.totalDeductionsInr, 0) * 100) / 100,
    totalReimbursementsInr: Math.round(lines.reduce((s, l) => s + l.reimbursementsInr, 0) * 100) / 100,
    byDepartment: Array.from(byDept.values()),
    statutoryTotals,
  };
}

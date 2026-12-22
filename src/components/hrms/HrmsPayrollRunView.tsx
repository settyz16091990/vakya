import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, query, setDoc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Mail,
  Play,
  Plus,
  Send,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { db, storage } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook } from '../../lib/atsResumeExtractor';
import {
  buildBankAdviceRows,
  computeEmployeePayrollLine,
  computePayrollVariance,
  getCalendarDaysInMonth,
  getDefaultStatutoryConfig,
  getPreviousPeriodMonth,
  PAYROLL_VALIDATION_NOTICE,
  validatePayrollRun,
} from '../../lib/hrmsPayrollEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsAttendanceRecord,
  type HrmsEmployeeRecord,
  type HrmsExpenseClaimRecord,
  type HrmsLeaveRequestRecord,
  type HrmsPayrollAdjustmentRecord,
  type HrmsPayrollRunLineRecord,
  type HrmsPayrollRunRecord,
  type HrmsPayslipRecord,
  type HrmsSalaryAssignmentRecord,
  type HrmsStatutoryConfigRecord,
  type PayrollAdjustmentKind,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsPayrollRunViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  attendance: HrmsAttendanceRecord[];
  leaveRequests: HrmsLeaveRequestRecord[];
  expenseClaims: HrmsExpenseClaimRecord[];
  assignments: HrmsSalaryAssignmentRecord[];
  statutoryConfig: HrmsStatutoryConfigRecord | null;
  adjustments: HrmsPayrollAdjustmentRecord[];
  runs: HrmsPayrollRunRecord[];
  payslips: HrmsPayslipRecord[];
}

function generatePayslipPdfBlob(companyName: string, p: HrmsPayslipRecord): Blob {
  const docPdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = docPdf.internal.pageSize.getWidth();
  // Header banner
  docPdf.setFillColor(15, 41, 74);
  docPdf.rect(0, 0, w, 74, 'F');
  docPdf.setTextColor(255, 255, 255);
  docPdf.setFontSize(18);
  docPdf.text(companyName, 40, 34);
  docPdf.setFontSize(10);
  docPdf.text(`PAYSLIP — ${p.periodMonth}`, 40, 54);
  docPdf.text('Vakya', w - 40, 34, { align: 'right' });
  docPdf.setFontSize(8);
  docPdf.text('by Jashwantech', w - 40, 48, { align: 'right' });

  // Employee summary
  docPdf.setTextColor(30, 41, 59);
  docPdf.setFontSize(10);
  let y = 104;
  docPdf.text(`Employee: ${p.employeeName} (${p.employeeCode})`, 40, y);
  docPdf.text(`Period: ${p.periodMonth}`, w - 40, y, { align: 'right' });
  y += 18;
  docPdf.text(`Department: ${p.departmentName || '-'}  |  Designation: ${p.designationName || '-'}`, 40, y);
  y += 18;
  docPdf.text(`Calendar Days: ${p.calendarDays}   |   LOP Days: ${p.lopDays}   |   Paid Days: ${p.paidDays}`, 40, y);
  y += 22;

  // Earnings table
  docPdf.setDrawColor(203, 213, 225);
  docPdf.line(40, y, w - 40, y);
  y += 16;
  docPdf.setFontSize(11);
  docPdf.text('Earnings', 40, y);
  docPdf.text('Amount (INR)', w - 40, y, { align: 'right' });
  y += 14;
  docPdf.setFontSize(9.5);
  for (const e of p.earnings) {
    docPdf.text(`${e.name} (${e.code})`, 44, y);
    docPdf.text(e.amountInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 44, y, { align: 'right' });
    y += 15;
  }
  if (p.reimbursementsInr > 0) {
    docPdf.text('Approved Expense Reimbursements', 44, y);
    docPdf.text(p.reimbursementsInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 44, y, { align: 'right' });
    y += 15;
  }
  docPdf.setFontSize(10);
  docPdf.text('Gross Earnings', 40, y + 4);
  docPdf.text(p.grossEarningsInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 40, y + 4, { align: 'right' });
  y += 26;

  // Deductions table
  docPdf.line(40, y, w - 40, y);
  y += 16;
  docPdf.setFontSize(11);
  docPdf.text('Deductions', 40, y);
  docPdf.text('Amount (INR)', w - 40, y, { align: 'right' });
  y += 14;
  docPdf.setFontSize(9.5);
  for (const d of p.deductions) {
    docPdf.text(`${d.name} (${d.code})`, 44, y);
    docPdf.text(d.amountInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 44, y, { align: 'right' });
    y += 15;
  }
  for (const sp of p.statutoryPlaceholders) {
    if (sp.code.endsWith('_EE') || sp.code === 'PT' || sp.code === 'TDS') {
      docPdf.text(`${sp.label}`, 44, y);
      docPdf.text(sp.amountInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 44, y, { align: 'right' });
      y += 15;
    }
  }
  if (p.deductions.length === 0 && p.statutoryPlaceholders.length === 0) {
    docPdf.text('None', 44, y);
    y += 15;
  }
  docPdf.setFontSize(10);
  docPdf.text('Total Deductions', 40, y + 4);
  docPdf.text(p.totalDeductionsInr.toLocaleString('en-IN', { minimumFractionDigits: 2 }), w - 40, y + 4, { align: 'right' });
  y += 30;

  // Net pay box
  docPdf.setFillColor(241, 245, 249);
  docPdf.rect(40, y, w - 80, 40, 'F');
  docPdf.setFontSize(13);
  docPdf.setTextColor(15, 41, 74);
  docPdf.text('NET PAY (INR)', 56, y + 25);
  docPdf.text(`Rs. ${p.netPayInr.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, w - 56, y + 25, { align: 'right' });
  y += 64;

  // Mandatory notice
  docPdf.setFontSize(8.5);
  docPdf.setTextColor(146, 64, 14);
  const splitNotice = docPdf.splitTextToSize(`Notice: ${p.statutoryDisclaimer}`, w - 80);
  docPdf.text(splitNotice, 40, y);

  docPdf.setFontSize(8);
  docPdf.setTextColor(100, 116, 139);
  docPdf.text(`Published on ${formatDateIndia(p.publishedAt)} · Generated by Vakya (by Jashwantech)`, 40, 795);

  return docPdf.output('blob');
}

export const HrmsPayrollRunView: React.FC<HrmsPayrollRunViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  attendance,
  leaveRequests,
  expenseClaims,
  assignments,
  statutoryConfig,
  adjustments,
  runs,
  payslips,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canMake = !readOnly && (isAdmin || hasPermission(claims, 'hrms.payroll.manage'));
  const canApprove = !readOnly && (isAdmin || hasPermission(claims, 'hrms.payroll.approve'));

  const [periodMonth, setPeriodMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [runLines, setRunLines] = useState<HrmsPayrollRunLineRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Adjustment form
  const [adjEmpId, setAdjEmpId] = useState('');
  const [adjKind, setAdjKind] = useState<PayrollAdjustmentKind>('bonus');
  const [adjLabel, setAdjLabel] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjTaxable, setAdjTaxable] = useState(true);

  // Unlock modal
  const [showUnlock, setShowUnlock] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');

  const activeRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) || runs.find((r) => r.periodMonth === periodMonth) || runs[0] || null,
    [runs, selectedRunId, periodMonth]
  );

  useEffect(() => {
    if (!activeRun) {
      setRunLines([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, paths.payrollRunLines(activeRun.id)), limit(300)),
      (snap) => setRunLines(snap.docs.map((d) => ({ ...(d.data() as HrmsPayrollRunLineRecord), id: d.id }))),
      () => setRunLines([])
    );
    return () => unsub();
  }, [activeRun, paths]);

  const monthAdjustments = useMemo(
    () => adjustments.filter((a) => a.periodMonth === periodMonth),
    [adjustments, periodMonth]
  );

  const logAudit = async (action: string, summary: string, runId?: string, reason?: string) => {
    const now = new Date().toISOString();
    await addDoc(collection(db, paths.payrollAuditLogs), {
      companyId,
      action,
      runId,
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      reason,
      summary,
      createdAt: now,
    }).catch(() => {});
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action,
      resourceType: 'hrms_payroll_run',
      resourceId: runId || periodMonth,
      summary,
    });
  };

  const computeLopDaysForEmployee = (empId: string, month: string): number => {
    const lopDates = new Set<string>();
    // 1. Absent days from attendance
    for (const att of attendance) {
      if (att.employeeId === empId && att.dateYmd?.startsWith(month) && att.status === 'Absent') {
        lopDates.add(att.dateYmd);
      }
    }
    // 2. Approved LOP leave requests overlapping this month
    let extraLeaveDays = 0;
    for (const lr of leaveRequests) {
      if (lr.employeeId !== empId || !lr.isLossOfPay || lr.status !== 'approved') continue;
      if (lr.startDate?.startsWith(month) || lr.endDate?.startsWith(month)) {
        if (lr.isHalfDay) {
          extraLeaveDays += 0.5;
        } else if (lr.startDate === lr.endDate && lr.startDate?.startsWith(month)) {
          lopDates.add(lr.startDate);
        } else {
          // Walk date range clipped to month
          const start = new Date(`${lr.startDate}T00:00:00Z`);
          const end = new Date(`${lr.endDate}T00:00:00Z`);
          for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
            const ymd = d.toISOString().slice(0, 10);
            if (ymd.startsWith(month)) lopDates.add(ymd);
          }
        }
      }
    }
    return Math.round((lopDates.size + extraLeaveDays) * 100) / 100;
  };

  const handlePrepareRun = async () => {
    if (!canMake) return;
    if (assignments.length === 0) {
      setNotice({ kind: 'err', text: 'Assign salary structures to at least one employee before running payroll.' });
      return;
    }
    const runId = `run_${periodMonth.replace('-', '_')}`;
    const existing = runs.find((r) => r.id === runId);
    if (existing && (existing.status === 'locked' || existing.status === 'approved')) {
      setNotice({ kind: 'err', text: `Payroll for ${periodMonth} is ${existing.status}. Unlock it first with a logged reason to recalculate.` });
      return;
    }
    setBusy(true);
    try {
      const cfg = statutoryConfig || getDefaultStatutoryConfig(companyId, currentUser.uid);
      const calDays = getCalendarDaysInMonth(periodMonth);
      const prevMonth = getPreviousPeriodMonth(periodMonth);
      const prevRun = runs.find((r) => r.periodMonth === prevMonth);
      const activeEmps = employees.filter((e) => e.status !== 'Exited');

      const lines: HrmsPayrollRunLineRecord[] = assignments.map((a) => {
        const lopDays = computeLopDaysForEmployee(a.employeeId, periodMonth);
        const reim = expenseClaims
          .filter((c) => c.employeeId === a.employeeId && c.status === 'approved' && (!c.expenseDate || c.expenseDate <= `${periodMonth}-31`))
          .reduce((s, c) => s + (Number(c.amountInr) || 0), 0);
        const empAdjs = monthAdjustments.filter((adj) => adj.employeeId === a.employeeId);
        const prevSlip = payslips.find((p) => p.employeeId === a.employeeId && p.periodMonth === prevMonth);
        return computeEmployeePayrollLine({
          companyId,
          runId,
          periodMonth,
          assignment: a,
          calendarDays: calDays,
          lopDays,
          reimbursementsInr: reim,
          adjustments: empAdjs,
          statutoryConfig: cfg,
          previousMonthNetInr: prevSlip?.netPayInr || 0,
        });
      });

      const errors = validatePayrollRun({
        activeEmployees: activeEmps.map((e) => ({ id: e.id, fullName: e.fullName })),
        assignments,
        lines,
        statutoryConfig: cfg,
      });

      const totalGross = Math.round(lines.reduce((s, l) => s + l.grossEarningsInr, 0) * 100) / 100;
      const totalReim = Math.round(lines.reduce((s, l) => s + l.reimbursementsInr, 0) * 100) / 100;
      const totalAdj = Math.round(lines.reduce((s, l) => s + l.adjustmentsInr, 0) * 100) / 100;
      const totalDed = Math.round(lines.reduce((s, l) => s + l.totalDeductionsInr, 0) * 100) / 100;
      const totalStat = Math.round(
        lines.reduce((s, l) => s + l.statutoryPlaceholders.reduce((a, p) => a + p.amountInr, 0), 0) * 100
      ) / 100;
      const totalEr = Math.round(
        lines.reduce((s, l) => s + l.employerContributions.reduce((a, c) => a + c.amountInr, 0), 0) * 100
      ) / 100;
      const totalNet = Math.round(lines.reduce((s, l) => s + l.netPayInr, 0) * 100) / 100;
      const prevNet = prevRun?.totalNetPayInr || 0;
      const variance = computePayrollVariance(totalNet, prevNet);
      const now = new Date().toISOString();

      const runRecord: HrmsPayrollRunRecord = {
        id: runId,
        companyId,
        periodMonth,
        calendarDays: calDays,
        status: 'draft',
        employeeCount: lines.length,
        totalGrossInr: totalGross,
        totalReimbursementsInr: totalReim,
        totalAdjustmentsInr: totalAdj,
        totalDeductionsInr: totalDed,
        totalStatutoryPlaceholderInr: totalStat,
        totalEmployerContributionsInr: totalEr,
        totalNetPayInr: totalNet,
        previousMonthNetInr: prevNet,
        varianceAmountInr: variance.varianceAmountInr,
        variancePct: variance.variancePct,
        errors,
        statutoryFlagsSnapshot: {
          pfEnabled: cfg.pfEnabled,
          esiEnabled: cfg.esiEnabled,
          ptEnabled: cfg.ptEnabled,
          tdsEnabled: cfg.tdsEnabled,
          form16Enabled: cfg.form16Enabled,
          validationStatus: cfg.validationStatus,
        },
        preparedByUid: currentUser.uid,
        preparedByName: currentUser.name,
        preparedAt: now,
        updatedAt: now,
      };

      await setDoc(doc(db, paths.payrollRunDoc(runId)), runRecord);
      for (const line of lines) {
        await setDoc(doc(db, paths.payrollRunLineDoc(runId, line.employeeId)), line);
      }
      await logAudit('PAYROLL_RUN_PREPARED', `Prepared draft payroll run ${periodMonth} for ${lines.length} employees (net ${formatINR(totalNet)}).`, runId);
      setSelectedRunId(runId);
      setNotice({ kind: 'ok', text: `Payroll draft prepared for ${periodMonth} (${lines.length} employees).` });
    } catch {
      setNotice({ kind: 'err', text: 'Could not prepare payroll run. Please verify permissions.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMake) return;
    const emp = employees.find((x) => x.id === adjEmpId);
    const amt = Math.max(0, Number(adjAmount) || 0);
    if (!emp || !adjLabel.trim() || amt <= 0) {
      setNotice({ kind: 'err', text: 'Select an employee, enter a label, and enter a positive INR amount.' });
      return;
    }
    try {
      const id = `adj_${Date.now()}`;
      await setDoc(doc(db, paths.payrollAdjustmentDoc(id)), {
        id,
        companyId,
        periodMonth,
        employeeId: emp.id,
        employeeName: emp.fullName,
        kind: adjKind,
        label: adjLabel.trim(),
        amountInr: amt,
        taxable: adjTaxable,
        createdByUid: currentUser.uid,
        createdAt: new Date().toISOString(),
      });
      await logAudit('PAYROLL_ADJUSTMENT_ADDED', `Added ${adjKind} "${adjLabel.trim()}" (${formatINR(amt)}) for ${emp.fullName} in ${periodMonth}.`);
      setAdjLabel('');
      setAdjAmount('');
      setNotice({ kind: 'ok', text: 'Adjustment added. Re-prepare draft run to include it.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not save adjustment.' });
    }
  };

  const handleSubmitForApproval = async () => {
    if (!activeRun || !canMake || activeRun.status !== 'draft') return;
    const blockingErrors = activeRun.errors.filter((e) => e.severity === 'error');
    if (blockingErrors.length > 0) {
      setNotice({ kind: 'err', text: 'Fix blocking errors (e.g., negative net pay) before submitting for approval.' });
      return;
    }
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.payrollRunDoc(activeRun.id)), {
        status: 'pending_approval',
        updatedAt: now,
      });
      // Shared approval engine notification record
      await addDoc(collection(db, `companies/${companyId}/approvals`), {
        companyId,
        requestType: 'payroll_run',
        title: `Payroll Approval — ${activeRun.periodMonth}`,
        details: `${activeRun.employeeCount} employees · Net pay ${formatINR(activeRun.totalNetPayInr)}. Prepared by ${activeRun.preparedByName}.`,
        requesterUid: currentUser.uid,
        requesterName: currentUser.name,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      }).catch(() => {});
      await logAudit('PAYROLL_RUN_SUBMITTED', `Submitted payroll run ${activeRun.periodMonth} for maker-checker approval.`, activeRun.id);
      setNotice({ kind: 'ok', text: 'Submitted for approval. A different authorised approver must approve this run.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not submit payroll run for approval.' });
    }
  };

  const handleApproveAndLock = async () => {
    if (!activeRun || !canApprove || activeRun.status !== 'pending_approval') return;
    if (activeRun.preparedByUid === currentUser.uid) {
      setNotice({ kind: 'err', text: 'Maker-checker rule: the person who prepared this payroll run cannot approve it.' });
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.payrollRunDoc(activeRun.id)), {
        status: 'locked',
        approvedByUid: currentUser.uid,
        approvedByName: currentUser.name,
        approvedAt: now,
        lockedAt: now,
        updatedAt: now,
      });

      // Publish employee payslips + upload PDFs
      for (const line of runLines) {
        const slipId = `${activeRun.id}_${line.employeeId}`;
        const emp = employees.find((e) => e.id === line.employeeId);
        const ownerUid = line.linkedUid || emp?.linkedUid || currentUser.uid;
        const slip: HrmsPayslipRecord = {
          id: slipId,
          companyId,
          runId: activeRun.id,
          periodMonth: activeRun.periodMonth,
          employeeId: line.employeeId,
          employeeCode: line.employeeCode,
          employeeName: line.employeeName,
          departmentName: line.departmentName,
          designationName: line.designationName,
          linkedUid: line.linkedUid || emp?.linkedUid,
          ownerId: ownerUid,
          calendarDays: line.calendarDays,
          lopDays: line.lopDays,
          paidDays: line.paidDays,
          earnings: line.earnings.map((e) => ({ code: e.code, name: e.name, amountInr: e.amountInr })),
          deductions: line.deductions,
          statutoryPlaceholders: line.statutoryPlaceholders,
          reimbursementsInr: line.reimbursementsInr,
          grossEarningsInr: line.grossEarningsInr,
          totalDeductionsInr: line.totalDeductionsInr,
          netPayInr: line.netPayInr,
          statutoryDisclaimer: PAYROLL_VALIDATION_NOTICE,
          emailStatus: 'not_sent',
          publishedAt: now,
        };
        try {
          const blob = generatePayslipPdfBlob(company.name, slip);
          const fileName = `payslip_${activeRun.periodMonth}.pdf`;
          const sPath = paths.storagePayslipPdf(activeRun.id, line.employeeId, fileName);
          await uploadBytes(storageRef(storage, sPath), blob, {
            contentType: 'application/pdf',
            customMetadata: { ownerId: ownerUid },
          });
          slip.pdfStoragePath = sPath;
        } catch {
          // PDF can still be generated live on demand from the payslip record
        }
        await setDoc(doc(db, paths.payslipDoc(slipId)), slip);
      }

      await logAudit('PAYROLL_RUN_APPROVED_LOCKED', `Approved and locked payroll run ${activeRun.periodMonth}; published ${runLines.length} payslips.`, activeRun.id);
      setNotice({ kind: 'ok', text: `Payroll ${activeRun.periodMonth} approved, locked, and ${runLines.length} payslips published.` });
    } catch {
      setNotice({ kind: 'err', text: 'Approval blocked. Remember: a different user from the preparer must approve.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockRun = async () => {
    if (!activeRun || !canApprove || activeRun.status !== 'locked') return;
    if (unlockReason.trim().length < 5) {
      setNotice({ kind: 'err', text: 'Enter a clear reason (at least 5 characters) to unlock this payroll run.' });
      return;
    }
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.payrollRunDoc(activeRun.id)), {
        status: 'draft',
        unlockReason: unlockReason.trim(),
        unlockedByUid: currentUser.uid,
        unlockedAt: now,
        updatedAt: now,
      });
      await logAudit('PAYROLL_RUN_UNLOCKED', `Unlocked payroll run ${activeRun.periodMonth}. Reason: ${unlockReason.trim()}`, activeRun.id, unlockReason.trim());
      setShowUnlock(false);
      setUnlockReason('');
      setNotice({ kind: 'ok', text: 'Payroll run unlocked back to Draft with audit reason logged.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not unlock payroll run.' });
    }
  };

  const handleExportBankAdvice = async () => {
    if (!activeRun || runLines.length === 0) return;
    const rows = buildBankAdviceRows(runLines, activeRun.periodMonth);
    downloadExcelWorkbook(
      `Bank_Advice_${activeRun.periodMonth}.xlsx`,
      'BankAdvice',
      ['Period', 'Employee Code', 'Employee Name', 'Bank', 'Account (Masked)', 'IFSC', 'Net Pay (INR)', 'Mode', 'Narration'],
      rows
    );
    await logAudit('PAYROLL_BANK_ADVICE_EXPORTED', `Exported bank transfer advice for ${activeRun.periodMonth} (${rows.length} rows).`, activeRun.id);
    setNotice({ kind: 'ok', text: 'Bank transfer advice exported and audit-logged.' });
  };

  const handleQueuePayslipEmail = async (slip: HrmsPayslipRecord) => {
    const emp = employees.find((e) => e.id === slip.employeeId);
    try {
      await updateDoc(doc(db, paths.payslipDoc(slip.id)), {
        emailStatus: 'queued_manual',
        emailQueuedAt: new Date().toISOString(),
      });
      await logAudit('PAYROLL_PAYSLIP_EMAIL_QUEUED', `Prepared manual payslip email draft for ${slip.employeeName} (${slip.periodMonth}).`, slip.runId);
      if (emp?.workEmail) {
        const subject = encodeURIComponent(`${company.name} — Payslip for ${slip.periodMonth}`);
        const body = encodeURIComponent(`Hello ${slip.employeeName},\n\nYour payslip for ${slip.periodMonth} is now available in your Vakya employee login under My Payslips.\n\nRegards,\n${company.name} Payroll Team`);
        window.location.href = `mailto:${emp.workEmail}?subject=${subject}&body=${body}`;
      }
      setNotice({ kind: 'ok', text: 'Email draft opened & marked queued. Automated bulk email sending requires a server email service.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not mark email status.' });
    }
  };

  const isPreparerSameAsUser = Boolean(activeRun && activeRun.preparedByUid === currentUser.uid);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <span><strong>Notice: </strong>{PAYROLL_VALIDATION_NOTICE}</span>
      </div>

      {notice && (
        <div className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center justify-between ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Control bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Payroll Month</label>
            <input type="month" value={periodMonth} onChange={(e) => { setPeriodMonth(e.target.value); setSelectedRunId(''); }} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs" />
          </div>
          {runs.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Saved Runs</label>
              <select value={activeRun?.id || ''} onChange={(e) => { setSelectedRunId(e.target.value); const r = runs.find((x) => x.id === e.target.value); if (r) setPeriodMonth(r.periodMonth); }} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs">
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>{r.periodMonth} ({r.status.replace('_', ' ')})</option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canMake && (
            <button type="button" disabled={busy} onClick={handlePrepareRun} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium px-3.5 py-2 disabled:opacity-50">
              <Play className="h-3.5 w-3.5" /> Prepare / Recalculate Draft
            </button>
          )}
          {activeRun && runLines.length > 0 && (
            <button type="button" onClick={handleExportBankAdvice} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Bank Advice Excel
            </button>
          )}
        </div>
      </div>

      {/* Adjustments panel */}
      {canMake && (
        <form onSubmit={handleAddAdjustment} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">One-time Adjustments for {periodMonth} (Bonus, Arrears, Deductions)</h3>
            <span className="text-[11px] text-slate-500">{monthAdjustments.length} recorded</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <select value={adjEmpId} onChange={(e) => setAdjEmpId(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs">
              <option value="">Employee...</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
            </select>
            <select value={adjKind} onChange={(e) => setAdjKind(e.target.value as PayrollAdjustmentKind)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs">
              <option value="bonus">Bonus</option>
              <option value="arrears">Arrears</option>
              <option value="one_time_earning">One-time Earning</option>
              <option value="deduction">Deduction</option>
            </select>
            <input value={adjLabel} onChange={(e) => setAdjLabel(e.target.value)} placeholder="Description (e.g., Q3 Bonus)" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs" />
            <input type="number" min={1} value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} placeholder="Amount INR" className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs" />
            <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-slate-900 dark:bg-sky-600 text-white text-xs font-medium px-3 py-1.5">
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={adjTaxable} onChange={(e) => setAdjTaxable(e.target.checked)} /> Taxable
          </label>
          {monthAdjustments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {monthAdjustments.map((a) => (
                <span key={a.id} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px]">
                  {a.employeeName}: {a.label} ({a.kind === 'deduction' ? '-' : '+'}{formatINR(a.amountInr)})
                  <button type="button" onClick={() => deleteDoc(doc(db, paths.payrollAdjustmentDoc(a.id))).catch(() => {})} className="text-red-500">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </form>
      )}

      {/* Active run summary & maker-checker */}
      {!activeRun ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
          No payroll run prepared yet for {periodMonth}. Click <strong>Prepare / Recalculate Draft</strong> to pull attendance LOP, approved expense reimbursements, and adjustments.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <p className="text-[11px] text-slate-500">Status</p>
              <p className="text-sm font-bold capitalize mt-1 flex items-center gap-1.5">
                {activeRun.status === 'locked' && <Lock className="h-3.5 w-3.5 text-emerald-600" />}
                {activeRun.status.replace('_', ' ')}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <p className="text-[11px] text-slate-500">Gross + Reimb.</p>
              <p className="text-sm font-bold font-mono mt-1">{formatINR(activeRun.totalGrossInr + activeRun.totalReimbursementsInr)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <p className="text-[11px] text-slate-500">Total Deductions</p>
              <p className="text-sm font-bold font-mono mt-1">{formatINR(activeRun.totalDeductionsInr)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <p className="text-[11px] text-slate-500">Total Net Pay</p>
              <p className="text-sm font-bold font-mono text-[#0F294A] dark:text-sky-400 mt-1">{formatINR(activeRun.totalNetPayInr)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <p className="text-[11px] text-slate-500">Variance vs Prev. Month</p>
              <p className="text-sm font-bold font-mono mt-1">
                {activeRun.varianceAmountInr >= 0 ? '+' : ''}{formatINR(activeRun.varianceAmountInr)} ({activeRun.variancePct}%)
              </p>
            </div>
          </div>

          {/* Maker-Checker Workflow Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
              <p>Prepared by <strong>{activeRun.preparedByName}</strong> on {formatDateIndia(activeRun.preparedAt)}</p>
              {activeRun.approvedByName && <p>Approved & Locked by <strong>{activeRun.approvedByName}</strong> on {formatDateIndia(activeRun.approvedAt)}</p>}
              {activeRun.unlockReason && <p className="text-amber-700 dark:text-amber-400">Last unlock reason: {activeRun.unlockReason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeRun.status === 'draft' && canMake && (
                <button type="button" onClick={handleSubmitForApproval} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 text-white text-xs font-medium px-3.5 py-2">
                  <Send className="h-3.5 w-3.5" /> Submit for Checker Approval
                </button>
              )}
              {activeRun.status === 'pending_approval' && canApprove && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || isPreparerSameAsUser}
                    onClick={handleApproveAndLock}
                    title={isPreparerSameAsUser ? 'Preparer cannot approve their own payroll run' : 'Approve, lock, and publish payslips'}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium px-3.5 py-2 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve, Lock & Publish Payslips
                  </button>
                  {isPreparerSameAsUser && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-400">
                      Maker-checker: a different user must approve.
                    </span>
                  )}
                </div>
              )}
              {activeRun.status === 'locked' && canApprove && (
                <button type="button" onClick={() => setShowUnlock(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 text-xs font-medium px-3 py-2">
                  <Unlock className="h-3.5 w-3.5" /> Unlock with Reason
                </button>
              )}
            </div>
          </div>

          {/* Errors / Warnings */}
          {activeRun.errors.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 space-y-1.5">
              <h4 className="text-xs font-semibold text-amber-800 dark:text-amber-300">Checks & Exceptions ({activeRun.errors.length})</h4>
              {activeRun.errors.map((err, i) => (
                <p key={i} className={`text-[11px] ${err.severity === 'error' ? 'text-red-600 font-medium' : 'text-slate-600 dark:text-slate-300'}`}>
                  [{err.severity.toUpperCase()}] {err.message}
                </p>
              ))}
            </div>
          )}

          {/* Lines table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Employee</th>
                    <th className="text-right px-3 py-2 font-medium">Paid / Cal</th>
                    <th className="text-right px-3 py-2 font-medium">LOP</th>
                    <th className="text-right px-3 py-2 font-medium">Gross</th>
                    <th className="text-right px-3 py-2 font-medium">Reimb.</th>
                    <th className="text-right px-3 py-2 font-medium">Deductions</th>
                    <th className="text-right px-4 py-2 font-medium">Net Pay</th>
                    <th className="text-right px-4 py-2 font-medium">Payslip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {runLines.map((l) => {
                    const slip = payslips.find((p) => p.runId === activeRun.id && p.employeeId === l.employeeId);
                    return (
                      <tr key={l.employeeId}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{l.employeeName}</div>
                          <div className="text-[11px] text-slate-500">{l.employeeCode} · {l.departmentName}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">{l.paidDays}/{l.calendarDays}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{l.lopDays}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatINR(l.grossEarningsInr)}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatINR(l.reimbursementsInr)}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatINR(l.totalDeductionsInr)}</td>
                        <td className={`px-4 py-2.5 text-right font-mono font-semibold ${l.netPayInr < 0 ? 'text-red-600' : 'text-slate-900 dark:text-slate-100'}`}>
                          {formatINR(l.netPayInr)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {slip ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  if (slip.pdfStoragePath) {
                                    try {
                                      const url = await getDownloadURL(storageRef(storage, slip.pdfStoragePath));
                                      const a = document.createElement('a');
                                      a.href = url;
                                      a.target = '_blank';
                                      a.rel = 'noopener noreferrer';
                                      a.click();
                                      return;
                                    } catch {
                                      // fall back to instant PDF render
                                    }
                                  }
                                  const blob = generatePayslipPdfBlob(company.name, slip);
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `${slip.employeeCode}_${slip.periodMonth}.pdf`;
                                  a.click();
                                  setTimeout(() => URL.revokeObjectURL(url), 5000);
                                }}
                                className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline text-[11px]"
                              >
                                <Download className="h-3 w-3" /> PDF
                              </button>
                              {canMake && (
                                <button
                                  type="button"
                                  onClick={() => handleQueuePayslipEmail(slip)}
                                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:underline text-[11px]"
                                  title="Open email draft (manual send)"
                                >
                                  <Mail className="h-3 w-3" /> {slip.emailStatus === 'queued_manual' ? 'Drafted' : 'Email'}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Draft</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Note: Payslip email opens a pre-filled draft in your email app. Automated bulk payslip emails require a configured server email backend.
          </p>
        </div>
      )}

      {/* Unlock modal */}
      {showUnlock && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-md border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Unlock Locked Payroll Run</h3>
            <p className="text-xs text-slate-500">Enter a reason explaining why this locked run is being reopened. This is permanently logged in the payroll audit trail.</p>
            <textarea value={unlockReason} onChange={(e) => setUnlockReason(e.target.value)} rows={3} placeholder="Reason for unlocking..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUnlock(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">Cancel</button>
              <button type="button" onClick={handleUnlockRun} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium">Unlock & Log Reason</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Employee self-service view: strictly shows only the logged-in user's own payslips.
 */
export const HrmsMyPayslipsView: React.FC<{
  company: CompanyRecord;
  payslips: HrmsPayslipRecord[];
  currentUid: string;
}> = ({ company, payslips, currentUid }) => {
  const mySlips = useMemo(
    () =>
      payslips
        .filter((p) => p.linkedUid === currentUid || p.ownerId === currentUid)
        .sort((a, b) => (b.periodMonth || '').localeCompare(a.periodMonth || '')),
    [payslips, currentUid]
  );

  const handleDownload = async (slip: HrmsPayslipRecord) => {
    if (slip.pdfStoragePath) {
      try {
        const url = await getDownloadURL(storageRef(storage, slip.pdfStoragePath));
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
        return;
      } catch {
        // fall back to instant branded PDF generation
      }
    }
    const blob = generatePayslipPdfBlob(company.name, slip);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slip.employeeCode}_${slip.periodMonth}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <span><strong>Notice: </strong>{PAYROLL_VALIDATION_NOTICE}</span>
      </div>
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">My Payslips ({mySlips.length})</h3>
        </div>
        {mySlips.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <FileText className="h-8 w-8 mx-auto text-slate-300 mb-2" />
            No payslips have been published to your account yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {mySlips.map((s) => (
              <div key={s.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{s.periodMonth}</p>
                  <p className="text-[11px] text-slate-500">
                    Paid {s.paidDays}/{s.calendarDays} days · Gross {formatINR(s.grossEarningsInr)} · Deductions {formatINR(s.totalDeductionsInr)}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-sm font-bold font-mono text-[#0F294A] dark:text-sky-400">{formatINR(s.netPayInr)}</span>
                  <button type="button" onClick={() => handleDownload(s)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-medium px-3 py-1.5">
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

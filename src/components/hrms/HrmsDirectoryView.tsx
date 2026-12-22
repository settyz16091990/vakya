import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Download,
  LayoutGrid,
  List,
  Plus,
  Search,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { downloadExcelWorkbook, readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import { db } from '../../lib/firebase';
import {
  addDaysToYmd,
  formatEmployeeCode,
  HRMS_EMPLOYEE_EXCEL_HEADERS,
  isHrAllScope,
  VALID_EMPLOYEE_STATUSES,
  VALID_EMPLOYMENT_TYPES,
  VALID_WORK_MODES,
  validateHrmsEmployeeImport,
  type HrmsImportPreview,
} from '../../lib/hrmsEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsBranchRecord,
  type HrmsChecklistTemplateRecord,
  type HrmsCostCentreRecord,
  type HrmsEmployeeRecord,
  type HrmsEmployeeStatus,
  type HrmsEmploymentType,
  type HrmsHireCandidatePrefill,
  type HrmsProfileChangeRequestRecord,
  type HrmsSettingsRecord,
  type HrmsWorkMode,
} from '../../types/hrms';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  CustomFieldRecord,
  DepartmentRecord,
  DesignationRecord,
} from '../../types/vakya';
import { Modal } from '../Modal';
import { HrmsEmployeeSidebar } from './HrmsEmployeeSidebar';

interface HrmsDirectoryViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  branches: HrmsBranchRecord[];
  costCentres: HrmsCostCentreRecord[];
  companyUsers: CompanyUserRecord[];
  customFields: CustomFieldRecord[];
  settings: HrmsSettingsRecord | null;
  onboardingTemplate?: HrmsChecklistTemplateRecord | null;
  offboardingTemplate?: HrmsChecklistTemplateRecord | null;
  changeRequests: HrmsProfileChangeRequestRecord[];
  hirePrefill?: HrmsHireCandidatePrefill | null;
  onConsumeHirePrefill?: () => void;
}

export const HrmsDirectoryView: React.FC<HrmsDirectoryViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  departments,
  designations,
  branches,
  costCentres,
  companyUsers,
  customFields,
  settings,
  onboardingTemplate,
  offboardingTemplate,
  changeRequests,
  hirePrefill,
  onConsumeHirePrefill,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isHr = isHrAllScope(claims);
  const canCreate = !readOnly && (isAdmin || hasPermission(claims, 'hrms.employees.create'));
  const canExport = isAdmin || hasPermission(claims, 'hrms.export');

  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [desigFilter, setDesigFilter] = useState('');
  const [locFilter, setLocFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [managerFilter, setManagerFilter] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState('');

  // Add Employee modal
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formName, setFormName] = useState('');
  const [formWorkEmail, setFormWorkEmail] = useState('');
  const [formPersonalEmail, setFormPersonalEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formDeptId, setFormDeptId] = useState('');
  const [formDesigName, setFormDesigName] = useState('');
  const [formBranchId, setFormBranchId] = useState('');
  const [formManagerId, setFormManagerId] = useState('');
  const [formType, setFormType] = useState<HrmsEmploymentType>('Full-time');
  const [formMode, setFormMode] = useState<HrmsWorkMode>('Onsite');
  const [formDoj, setFormDoj] = useState(new Date().toISOString().slice(0, 10));
  const [formProbation, setFormProbation] = useState(
    addDaysToYmd(new Date().toISOString().slice(0, 10), settings?.defaultProbationDays || 90)
  );
  const [formStatus, setFormStatus] = useState<HrmsEmployeeStatus>('Probation');
  const [formSourceCandidateId, setFormSourceCandidateId] = useState('');

  // Excel import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<HrmsImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Open prefilled modal when hiring from ATS candidate
  useEffect(() => {
    if (hirePrefill && canCreate) {
      setFormName(hirePrefill.fullName);
      setFormPersonalEmail(hirePrefill.personalEmail || '');
      setFormPhone(hirePrefill.phone || '');
      setFormDesigName(hirePrefill.designationName || '');
      setFormSourceCandidateId(hirePrefill.candidateId);
      setFormWorkEmail('');
      setFormDoj(new Date().toISOString().slice(0, 10));
      setFormProbation(addDaysToYmd(new Date().toISOString().slice(0, 10), settings?.defaultProbationDays || 90));
      setAddOpen(true);
      onConsumeHirePrefill?.();
    }
  }, [hirePrefill, canCreate, settings?.defaultProbationDays, onConsumeHirePrefill]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter && e.departmentId !== deptFilter && e.departmentName !== deptFilter) return false;
      if (desigFilter && e.designationName !== desigFilter) return false;
      if (locFilter && e.branchName !== locFilter && e.branchId !== locFilter) return false;
      if (statusFilter && e.status !== statusFilter) return false;
      if (managerFilter && e.reportingManagerEmployeeId !== managerFilter) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.workEmail.toLowerCase().includes(q) ||
        (e.departmentName || '').toLowerCase().includes(q) ||
        (e.designationName || '').toLowerCase().includes(q)
      );
    });
  }, [employees, search, deptFilter, desigFilter, locFilter, statusFilter, managerFilter]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) || null,
    [employees, selectedEmpId]
  );

  const uniqueDesignations = useMemo(
    () => Array.from(new Set(employees.map((e) => e.designationName).filter(Boolean))).sort(),
    [employees]
  );

  const pendingChangeRequests = useMemo(
    () => changeRequests.filter((r) => r.status === 'pending'),
    [changeRequests]
  );

  const assignOnboardingTasks = async (empId: string, doj: string, empMeta: { ownerId: string; departmentId: string; linkedUid?: string; reportingManagerUid?: string }) => {
    if (!onboardingTemplate?.tasks?.length) return;
    const now = new Date().toISOString();
    for (const task of onboardingTemplate.tasks) {
      await addDoc(collection(db, paths.employeeOnboarding(empId)), {
        companyId,
        employeeId: empId,
        title: task.title,
        ownerRole: task.ownerRole,
        dueDate: addDaysToYmd(doj, task.dueOffsetDays),
        status: 'pending',
        ownerId: empMeta.ownerId,
        departmentId: empMeta.departmentId,
        ...(empMeta.linkedUid ? { linkedUid: empMeta.linkedUid } : {}),
        ...(empMeta.reportingManagerUid ? { reportingManagerUid: empMeta.reportingManagerUid } : {}),
        createdAt: now,
        updatedAt: now,
      });
    }
  };

  const handleAddEmployee = async () => {
    if (!canCreate) return;
    if (!formName.trim() || !formWorkEmail.trim()) {
      setBannerNotice('Full Name and Work Email are required.');
      return;
    }
    const cleanWorkEmail = formWorkEmail.trim().toLowerCase();
    if (employees.some((e) => e.workEmail.toLowerCase() === cleanWorkEmail)) {
      setBannerNotice('An employee with this work email already exists.');
      return;
    }
    setSaving(true);
    setBannerNotice('');
    try {
      const now = new Date().toISOString();
      const seq = Math.max(settings?.nextEmployeeSeq || 1, employees.length + 1);
      const prefix = settings?.employeeIdPrefix || 'EMP';
      const pad = settings?.employeeIdPadDigits || 4;
      const employeeCode = formatEmployeeCode(prefix, seq, pad);
      const empId = `emp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const dept = departments.find((d) => d.id === formDeptId);
      const branch = branches.find((b) => b.id === formBranchId);
      const mgr = employees.find((e) => e.id === formManagerId);
      const departmentId = dept?.id || 'general';

      await setDoc(doc(db, paths.employeeDoc(empId)), {
        companyId,
        employeeCode,
        fullName: formName.trim(),
        workEmail: cleanWorkEmail,
        personalEmail: formPersonalEmail.trim().toLowerCase(),
        phone: formPhone.trim(),
        departmentId,
        departmentName: dept?.name || 'General',
        designationName: formDesigName.trim() || 'Team Member',
        ...(branch ? { branchId: branch.id, branchName: branch.name } : {}),
        ...(mgr
          ? {
              reportingManagerEmployeeId: mgr.id,
              reportingManagerName: mgr.fullName,
              ...(mgr.linkedUid ? { reportingManagerUid: mgr.linkedUid } : {}),
            }
          : {}),
        ...(formSourceCandidateId ? { sourceCandidateId: formSourceCandidateId } : {}),
        employmentType: formType,
        workMode: formMode,
        dateOfJoining: formDoj,
        ...(formProbation ? { probationEndDate: formProbation } : {}),
        status: formStatus,
        ownerId: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      });

      await addDoc(collection(db, paths.employeeHistory(empId)), {
        companyId,
        employeeId: empId,
        eventType: 'Joining',
        effectiveDate: formDoj,
        summary: formSourceCandidateId
          ? `Hired from ATS candidate record as ${formDesigName.trim() || 'Team Member'}.`
          : `Joined as ${formDesigName.trim() || 'Team Member'}.`,
        newValue: formStatus,
        recordedByUid: currentUser.uid,
        recordedByName: currentUser.name,
        createdAt: now,
      });

      await assignOnboardingTasks(empId, formDoj, {
        ownerId: currentUser.uid,
        departmentId,
        reportingManagerUid: mgr?.linkedUid,
      });

      if (settings) {
        await setDoc(
          doc(db, paths.settingsDoc),
          { ...settings, nextEmployeeSeq: seq + 1, updatedAt: now },
          { merge: true }
        );
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.employee.created',
        resourceType: 'hrms_employee',
        resourceId: empId,
        summary: `Added employee ${employeeCode} (${formName.trim()}).`,
      });

      setAddOpen(false);
      setFormName('');
      setFormWorkEmail('');
      setFormPersonalEmail('');
      setFormPhone('');
      setFormDesigName('');
      setFormSourceCandidateId('');
      setBannerNotice(`Employee ${employeeCode} added and onboarding checklist assigned.`);
    } catch (err) {
      console.error('[Vakya HRMS Add Employee]', err);
      setBannerNotice('Could not create employee record. Please verify permissions and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadTemplate = () => {
    downloadExcelWorkbook(
      'Vakya_Employee_Import_Template.xlsx',
      'Employees',
      HRMS_EMPLOYEE_EXCEL_HEADERS,
      [
        [
          'EMP-0101',
          'Example Employee (Delete Row)',
          'example.employee@company.in',
          'personal@domain.in',
          '+91 98765 43210',
          departments[0]?.name || 'Operations',
          'Executive',
          branches[0]?.name || 'Head Office',
          '',
          'Full-time',
          'Hybrid',
          new Date().toISOString().slice(0, 10),
          addDaysToYmd(new Date().toISOString().slice(0, 10), 90),
          'Probation',
        ],
      ]
    );
  };

  const handlePickImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { rows } = await readSpreadsheetFile(file);
      const preview = validateHrmsEmployeeImport(
        rows,
        employees,
        settings?.employeeIdPrefix || 'EMP',
        Math.max(settings?.nextEmployeeSeq || 1, employees.length + 1),
        settings?.employeeIdPadDigits || 4
      );
      setImportPreview(preview);
    } catch {
      setBannerNotice('Could not read the uploaded spreadsheet. Use the provided .xlsx template.');
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !canCreate) return;
    const validRows = importPreview.rows.filter((r) => r.status === 'valid');
    if (validRows.length === 0) return;
    setImporting(true);
    try {
      const now = new Date().toISOString();
      let maxSeq = Math.max(settings?.nextEmployeeSeq || 1, employees.length + 1);
      for (const r of validRows) {
        const empId = `emp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const dept = departments.find((d) => d.name.toLowerCase() === r.parsed.departmentName.toLowerCase());
        const br = branches.find((b) => b.name.toLowerCase() === r.parsed.branchName.toLowerCase());
        await setDoc(doc(db, paths.employeeDoc(empId)), {
          companyId,
          employeeCode: r.parsed.employeeCode,
          fullName: r.parsed.fullName,
          workEmail: r.parsed.workEmail,
          personalEmail: r.parsed.personalEmail,
          phone: r.parsed.phone,
          departmentId: dept?.id || 'general',
          departmentName: dept?.name || r.parsed.departmentName || 'General',
          designationName: r.parsed.designationName || 'Team Member',
          ...(br ? { branchId: br.id, branchName: br.name } : r.parsed.branchName ? { branchName: r.parsed.branchName } : {}),
          employmentType: r.parsed.employmentType,
          workMode: r.parsed.workMode,
          dateOfJoining: r.parsed.dateOfJoining,
          ...(r.parsed.probationEndDate ? { probationEndDate: r.parsed.probationEndDate } : {}),
          status: r.parsed.status,
          ownerId: currentUser.uid,
          createdAt: now,
          updatedAt: now,
        });
        maxSeq += 1;
      }
      if (settings) {
        await setDoc(doc(db, paths.settingsDoc), { ...settings, nextEmployeeSeq: maxSeq, updatedAt: now }, { merge: true });
      }
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.employees.imported',
        resourceType: 'hrms_employee',
        resourceId: 'bulk_import',
        summary: `Imported ${validRows.length} employees (${importPreview.duplicateCount} duplicates skipped, ${importPreview.errorCount} errors).`,
      });
      setImportOpen(false);
      setImportPreview(null);
      setBannerNotice(`Imported ${validRows.length} employee(s). Duplicates and invalid rows were skipped.`);
    } catch {
      setBannerNotice('Import stopped due to a permission or network issue.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadImportErrors = () => {
    if (!importPreview) return;
    const bad = importPreview.rows.filter((r) => r.status !== 'valid');
    downloadExcelWorkbook(
      'Vakya_HRMS_Import_Errors.xlsx',
      'Errors',
      ['Row', 'Status', 'Employee ID', 'Work Email', 'Issues'],
      bad.map((r) => [
        r.rowIndex,
        r.status,
        r.parsed.employeeCode,
        r.parsed.workEmail,
        r.errors.join('; '),
      ])
    );
  };

  const handleExportEmployees = async () => {
    if (!canExport) return;
    downloadExcelWorkbook(
      `Vakya_Employees_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Employees',
      HRMS_EMPLOYEE_EXCEL_HEADERS,
      filteredEmployees.map((e) => [
        e.employeeCode,
        e.fullName,
        e.workEmail,
        e.personalEmail || '',
        e.phone || '',
        e.departmentName,
        e.designationName,
        e.branchName || '',
        e.reportingManagerName || '',
        e.employmentType,
        e.workMode,
        e.dateOfJoining,
        e.probationEndDate || '',
        e.status,
      ])
    );
    await writeAtsAuditLog({
      companyId,
      actorUid: currentUser.uid,
      actorEmail: currentUser.email,
      action: 'hrms.employees.exported',
      resourceType: 'hrms_employee',
      resourceId: 'export',
      summary: `Exported ${filteredEmployees.length} employee records to Excel.`,
    });
  };

  const handleDecideChangeRequest = async (req: HrmsProfileChangeRequestRecord, approve: boolean) => {
    if (!isHr || readOnly) return;
    try {
      const now = new Date().toISOString();
      if (approve) {
        const cleanPatch: Record<string, unknown> = { updatedAt: now };
        if (req.requestedChanges.phone !== undefined) cleanPatch.phone = req.requestedChanges.phone;
        if (req.requestedChanges.personalEmail !== undefined) cleanPatch.personalEmail = req.requestedChanges.personalEmail;
        if (req.requestedChanges.address !== undefined) cleanPatch.address = req.requestedChanges.address;
        if (req.requestedChanges.emergencyContactName !== undefined) cleanPatch.emergencyContactName = req.requestedChanges.emergencyContactName;
        if (req.requestedChanges.emergencyContactPhone !== undefined) cleanPatch.emergencyContactPhone = req.requestedChanges.emergencyContactPhone;
        if (req.requestedChanges.emergencyContactRelation !== undefined) cleanPatch.emergencyContactRelation = req.requestedChanges.emergencyContactRelation;
        await updateDoc(doc(db, paths.employeeDoc(req.employeeId)), cleanPatch);
      }
      await updateDoc(doc(db, paths.changeRequestDoc(req.id)), {
        status: approve ? 'approved' : 'rejected',
        decidedByUid: currentUser.uid,
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: approve ? 'hrms.profile_change.approved' : 'hrms.profile_change.rejected',
        resourceType: 'hrms_change_request',
        resourceId: req.id,
        summary: `${approve ? 'Approved' : 'Rejected'} profile change request for ${req.employeeCode}.`,
      });
      setBannerNotice(`Change request ${approve ? 'approved' : 'rejected'}.`);
    } catch {
      setBannerNotice('Could not process change request.');
    }
  };

  return (
    <div className="space-y-4">
      {bannerNotice && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs flex items-center justify-between gap-2">
          <span>{bannerNotice}</span>
          <button type="button" onClick={() => setBannerNotice('')} className="text-slate-400 hover:text-slate-600">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Pending HR profile change requests */}
      {isHr && pendingChangeRequests.length > 0 && (
        <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[#0F294A] dark:text-sky-300">
            Pending Profile Change Requests ({pendingChangeRequests.length})
          </p>
          <div className="space-y-2">
            {pendingChangeRequests.map((req) => (
              <div key={req.id} className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {req.employeeName} <span className="font-mono text-slate-400">({req.employeeCode})</span>
                  </p>
                  <p className="text-slate-500 mt-0.5">{req.note || 'Updated personal contact / emergency details'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => void handleDecideChangeRequest(req, true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-white font-medium hover:bg-emerald-700">
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button type="button" onClick={() => void handleDecideChangeRequest(req, false)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-slate-700 dark:text-slate-300">
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, email, department..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button type="button" onClick={() => setViewMode('table')} aria-label="Table view" className={`p-1.5 rounded ${viewMode === 'table' ? 'bg-slate-100 dark:bg-slate-800 text-[#0F294A] dark:text-sky-400' : 'text-slate-400'}`}>
              <List className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => setViewMode('cards')} aria-label="Card view" className={`p-1.5 rounded ${viewMode === 'cards' ? 'bg-slate-100 dark:bg-slate-800 text-[#0F294A] dark:text-sky-400' : 'text-slate-400'}`}>
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
          {canExport && employees.length > 0 && (
            <button type="button" onClick={() => void handleExportEmployees()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          )}
          {canCreate && (
            <button type="button" onClick={() => setImportOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" />
              Import Excel
            </button>
          )}
          {canCreate && (
            <button type="button" onClick={() => setAddOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90">
              <Plus className="h-3.5 w-3.5" />
              Add Employee
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
          <option value="">All Departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={desigFilter} onChange={(e) => setDesigFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
          <option value="">All Designations</option>
          {uniqueDesignations.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select value={locFilter} onChange={(e) => setLocFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
          <option value="">All Locations</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
          <option value="">All Statuses</option>
          {VALID_EMPLOYEE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={managerFilter} onChange={(e) => setManagerFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
          <option value="">All Managers</option>
          {employees.filter((e) => e.status !== 'Exited').map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
        </select>
      </div>

      {/* Empty State */}
      {filteredEmployees.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <Users className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {employees.length === 0 ? 'No employees added yet' : 'No matching employees found'}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {employees.length === 0
              ? 'Your company starts fresh and empty. Add your first employee, import from Excel, or hire a candidate from ATS.'
              : 'Try adjusting your search or filter selections.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 font-medium">Employee</th>
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Department</th>
                <th className="px-4 py-3 font-medium">Location</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEmployees.map((emp) => (
                <tr
                  key={emp.id}
                  onClick={() => setSelectedEmpId(emp.id)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{emp.fullName}</div>
                    <div className="text-[11px] text-slate-500">{emp.designationName} · {emp.workEmail}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">{emp.employeeCode}</td>
                  <td className="px-4 py-3">{emp.departmentName}</td>
                  <td className="px-4 py-3 text-slate-500">{emp.branchName || '—'}</td>
                  <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateIndia(emp.dateOfJoining)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium ${
                        emp.status === 'Confirmed'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : emp.status === 'Probation'
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : emp.status === 'On Notice'
                              ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {emp.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredEmployees.map((emp) => (
            <button
              key={emp.id}
              type="button"
              onClick={() => setSelectedEmpId(emp.id)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-[#0F294A] dark:hover:border-sky-500 transition-colors space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-9 rounded-full bg-[#0F294A] dark:bg-sky-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {emp.fullName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{emp.fullName}</p>
                    <p className="text-[11px] text-slate-500 truncate">{emp.designationName}</p>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-slate-400">{emp.employeeCode}</span>
              </div>
              <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="truncate">{emp.departmentName}</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">{emp.status}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Add Employee Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Employee">
        <div className="space-y-3 text-xs">
          {formSourceCandidateId && (
            <div className="rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 px-3 py-2 text-sky-900 dark:text-sky-200">
              Pre-filled from ATS candidate record. Enter the employee&apos;s work email and joining details.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-medium">Full Name *</span>
              <input value={formName} onChange={(e) => setFormName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Work Email *</span>
              <input type="email" value={formWorkEmail} onChange={(e) => setFormWorkEmail(e.target.value)} placeholder="name@company.in" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Personal Email</span>
              <input type="email" value={formPersonalEmail} onChange={(e) => setFormPersonalEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Phone</span>
              <input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Department</span>
              <select value={formDeptId} onChange={(e) => setFormDeptId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                <option value="">General</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Designation</span>
              <input value={formDesigName} onChange={(e) => setFormDesigName(e.target.value)} placeholder="e.g. Software Engineer" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Branch / Location</span>
              <select value={formBranchId} onChange={(e) => setFormBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                <option value="">Unassigned</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Reporting Manager</span>
              <select value={formManagerId} onChange={(e) => setFormManagerId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                <option value="">None</option>
                {employees.filter((e) => e.status !== 'Exited').map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Employment Type</span>
              <select value={formType} onChange={(e) => setFormType(e.target.value as HrmsEmploymentType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                {VALID_EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Work Mode</span>
              <select value={formMode} onChange={(e) => setFormMode(e.target.value as HrmsWorkMode)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                {VALID_WORK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Date of Joining</span>
              <input type="date" value={formDoj} onChange={(e) => setFormDoj(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Probation End Date</span>
              <input type="date" value={formProbation} onChange={(e) => setFormProbation(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium">Initial Status</span>
              <select value={formStatus} onChange={(e) => setFormStatus(e.target.value as HrmsEmployeeStatus)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                {VALID_EMPLOYEE_STATUSES.filter((s) => s !== 'Exited').map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2">
              Cancel
            </button>
            <button type="button" disabled={saving} onClick={() => void handleAddEmployee()} className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-white font-medium disabled:opacity-50">
              {saving ? 'Adding...' : 'Create Employee'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Excel Import Modal */}
      <Modal open={importOpen} onClose={() => { setImportOpen(false); setImportPreview(null); }} title="Import Employees from Excel">
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-400">
            Download the template, fill employee details, and upload to preview. Duplicates by Employee ID or Work Email are automatically rejected.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleDownloadTemplate} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <Download className="h-3.5 w-3.5" /> Download Template
            </button>
            <input ref={importFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { void handlePickImportFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => importFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-2 text-white font-medium">
              <Upload className="h-3.5 w-3.5" /> Choose Spreadsheet
            </button>
          </div>

          {importPreview && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-2.5">
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{importPreview.validCount}</p>
                  <p className="text-[11px] text-emerald-700/80">Ready</p>
                </div>
                <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 p-2.5">
                  <p className="text-lg font-bold text-amber-700 dark:text-amber-300 tabular-nums">{importPreview.duplicateCount}</p>
                  <p className="text-[11px] text-amber-700/80">Duplicates</p>
                </div>
                <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-2.5">
                  <p className="text-lg font-bold text-red-700 dark:text-red-300 tabular-nums">{importPreview.errorCount}</p>
                  <p className="text-[11px] text-red-700/80">Errors</p>
                </div>
              </div>

              {(importPreview.duplicateCount > 0 || importPreview.errorCount > 0) && (
                <button type="button" onClick={handleDownloadImportErrors} className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium hover:underline">
                  <AlertCircle className="h-3.5 w-3.5" /> Download skipped/error rows (.xlsx)
                </button>
              )}

              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {importPreview.rows.slice(0, 50).map((r) => (
                  <div key={r.rowIndex} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium truncate">Row {r.rowIndex}: {r.parsed.fullName || '—'} ({r.parsed.employeeCode})</p>
                      <p className="text-[11px] text-slate-500 truncate">{r.parsed.workEmail} {r.errors.length ? `· ${r.errors.join(' ')}` : ''}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-medium shrink-0 ${r.status === 'valid' ? 'bg-emerald-50 text-emerald-700' : r.status === 'duplicate' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setImportPreview(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2">Reset</button>
                <button type="button" disabled={importing || importPreview.validCount === 0} onClick={() => void handleConfirmImport()} className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-white font-medium disabled:opacity-50">
                  {importing ? 'Importing...' : `Import ${importPreview.validCount} Valid`}
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Side panel */}
      {selectedEmployee && (
        <HrmsEmployeeSidebar
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employee={selectedEmployee}
          allEmployees={employees}
          departments={departments}
          designations={designations}
          branches={branches}
          costCentres={costCentres}
          companyUsers={companyUsers}
          customFields={customFields}
          offboardingTemplate={offboardingTemplate}
          onClose={() => setSelectedEmpId(null)}
        />
      )}
    </div>
  );
};

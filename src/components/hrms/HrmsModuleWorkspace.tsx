import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, query, setDoc } from 'firebase/firestore';
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  Clock,
  GitBranch,
  GraduationCap,
  HelpCircle,
  Laptop,
  Megaphone,
  Plane,
  Receipt,
  Smile,
  Target,
  Timer,
  Users,
  Wallet,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { getHrmsPhase3bDefaultsForPack } from '../../lib/hrmsPhase3bEngine';
import { getPhase3cDefaults } from '../../lib/hrmsPhase3cEngine';
import { getDefaultPayrollComponents, getDefaultStatutoryConfig } from '../../lib/hrmsPayrollEngine';
import { getHrmsDefaultsForIndustryPack } from '../../lib/industryPacks';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsAnnouncementRecord,
  type HrmsAttendanceRecord,
  type HrmsBranchRecord,
  type HrmsChecklistTemplateRecord,
  type HrmsCostCentreRecord,
  type HrmsEmployeeDocumentRecord,
  type HrmsEmployeeRecord,
  type HrmsHireCandidatePrefill,
  type HrmsHolidayRecord,
  type HrmsLeaveBalanceRecord,
  type HrmsLeaveLedgerRecord,
  type HrmsLeavePolicyRecord,
  type HrmsLeaveRequestRecord,
  type HrmsOffboardingRecord,
  type HrmsOnboardingTaskRecord,
  type HrmsPolicyRecord,
  type HrmsProfileChangeRequestRecord,
  type HrmsProjectRecord,
  type HrmsRegularisationRecord,
  type HrmsSettingsRecord,
  type HrmsShiftAssignmentRecord,
  type HrmsShiftRecord,
  type HrmsTimesheetLockRecord,
  type HrmsTimesheetRecord,
  type HrmsAssetRecord,
  type HrmsCatalogueItemRecord,
  type HrmsCourseAssignmentRecord,
  type HrmsCourseRecord,
  type HrmsEmployeeSkillRecord,
  type HrmsExpenseAdvanceRecord,
  type HrmsExpenseClaimRecord,
  type HrmsExpensePolicyRecord,
  type HrmsFeedbackRequestRecord,
  type HrmsGoalRecord,
  type HrmsHelpdeskTicketRecord,
  type HrmsKbArticleRecord,
  type HrmsKudosRecord,
  type HrmsOneOnOneNoteRecord,
  type HrmsPerformanceTemplateRecord,
  type HrmsPipRecord,
  type HrmsReviewCycleRecord,
  type HrmsReviewManagerRatingRecord,
  type HrmsReviewRecord,
  type HrmsSurveyRecord,
  type HrmsSurveyResponseRecord,
  type HrmsPayrollAdjustmentRecord,
  type HrmsPayrollAuditRecord,
  type HrmsPayrollComponentRecord,
  type HrmsPayrollRunRecord,
  type HrmsPayslipRecord,
  type HrmsSalaryAssignmentRecord,
  type HrmsSalaryTemplateRecord,
  type HrmsStatutoryConfigRecord,
} from '../../types/hrms';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  CustomFieldRecord,
  DepartmentRecord,
  DesignationRecord,
} from '../../types/vakya';
import { HrmsAnnouncementsPoliciesView } from './HrmsAnnouncementsPoliciesView';
import { HrmsAttendanceView } from './HrmsAttendanceView';
import { HrmsDirectoryView } from './HrmsDirectoryView';
import { HrmsEmployeeSidebar } from './HrmsEmployeeSidebar';
import { HrmsLeaveView } from './HrmsLeaveView';
import { HrmsOnboardingView } from './HrmsOnboardingView';
import { HrmsOrgView } from './HrmsOrgView';
import { HrmsPhase3bReportsView } from './HrmsPhase3bReportsView';
import { HrmsReportsView } from './HrmsReportsView';
import { HrmsShiftsView } from './HrmsShiftsView';
import { HrmsTimesheetsView } from './HrmsTimesheetsView';
import { HrmsAssetsView } from './HrmsAssetsView';
import { HrmsExpensesView } from './HrmsExpensesView';
import { HrmsHelpdeskView } from './HrmsHelpdeskView';
import { HrmsLearningView } from './HrmsLearningView';
import { HrmsPerformanceView } from './HrmsPerformanceView';
import { HrmsPhase3cReportsView } from './HrmsPhase3cReportsView';
import { HrmsPulseView } from './HrmsPulseView';
import { HrmsPayrollConfigView } from './HrmsPayrollConfigView';
import { HrmsPayrollRunView, HrmsMyPayslipsView } from './HrmsPayrollRunView';
import { HrmsPayrollReportsView } from './HrmsPayrollReportsView';

export type HrmsTabId =
  | 'directory'
  | 'organisation'
  | 'onboarding'
  | 'attendance'
  | 'shifts'
  | 'leave'
  | 'timesheets'
  | 'performance'
  | 'expenses'
  | 'helpdesk'
  | 'assets'
  | 'learning'
  | 'pulse'
  | 'announcements'
  | 'reports'
  | 'time_reports'
  | 'people_reports'
  | 'payroll'
  | 'my_payslips';

interface HrmsModuleWorkspaceProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  companyUsers: CompanyUserRecord[];
  customFields: CustomFieldRecord[];
  hirePrefill?: HrmsHireCandidatePrefill | null;
  onConsumeHirePrefill?: () => void;
}

export const HrmsModuleWorkspace: React.FC<HrmsModuleWorkspaceProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  departments,
  designations,
  companyUsers,
  customFields,
  hirePrefill,
  onConsumeHirePrefill,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canViewReports = isAdmin || hasPermission(claims, 'hrms.reports.view');
  const canAccessPayroll =
    isAdmin ||
    hasPermission(claims, 'hrms.payroll.view') ||
    hasPermission(claims, 'hrms.payroll.manage') ||
    hasPermission(claims, 'hrms.payroll.approve') ||
    hasPermission(claims, 'hrms.salary.view');

  const [activeTab, setActiveTab] = useState<HrmsTabId>('directory');
  const [settings, setSettings] = useState<HrmsSettingsRecord | null>(null);
  const [branches, setBranches] = useState<HrmsBranchRecord[]>([]);
  const [costCentres, setCostCentres] = useState<HrmsCostCentreRecord[]>([]);
  const [employees, setEmployees] = useState<HrmsEmployeeRecord[]>([]);
  const [templates, setTemplates] = useState<HrmsChecklistTemplateRecord[]>([]);
  const [offboardings, setOffboardings] = useState<HrmsOffboardingRecord[]>([]);
  const [changeRequests, setChangeRequests] = useState<HrmsProfileChangeRequestRecord[]>([]);
  const [announcements, setAnnouncements] = useState<HrmsAnnouncementRecord[]>([]);
  const [policies, setPolicies] = useState<HrmsPolicyRecord[]>([]);
  const [allDocuments, setAllDocuments] = useState<HrmsEmployeeDocumentRecord[]>([]);
  const [allOnboardingTasks, setAllOnboardingTasks] = useState<HrmsOnboardingTaskRecord[]>([]);
  // Phase 3B state
  const [shifts, setShifts] = useState<HrmsShiftRecord[]>([]);
  const [shiftAssignments, setShiftAssignments] = useState<HrmsShiftAssignmentRecord[]>([]);
  const [attendance, setAttendance] = useState<HrmsAttendanceRecord[]>([]);
  const [regularisations, setRegularisations] = useState<HrmsRegularisationRecord[]>([]);
  const [holidays, setHolidays] = useState<HrmsHolidayRecord[]>([]);
  const [leavePolicies, setLeavePolicies] = useState<HrmsLeavePolicyRecord[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<HrmsLeaveBalanceRecord[]>([]);
  const [leaveLedger, setLeaveLedger] = useState<HrmsLeaveLedgerRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<HrmsLeaveRequestRecord[]>([]);
  const [projects, setProjects] = useState<HrmsProjectRecord[]>([]);
  const [timesheets, setTimesheets] = useState<HrmsTimesheetRecord[]>([]);
  const [timesheetLocks, setTimesheetLocks] = useState<HrmsTimesheetLockRecord[]>([]);
  // Phase 3C state
  const [goals, setGoals] = useState<HrmsGoalRecord[]>([]);
  const [perfTemplates, setPerfTemplates] = useState<HrmsPerformanceTemplateRecord[]>([]);
  const [reviewCycles, setReviewCycles] = useState<HrmsReviewCycleRecord[]>([]);
  const [reviews, setReviews] = useState<HrmsReviewRecord[]>([]);
  const [managerRatings, setManagerRatings] = useState<HrmsReviewManagerRatingRecord[]>([]);
  const [oneOnOnes, setOneOnOnes] = useState<HrmsOneOnOneNoteRecord[]>([]);
  const [feedbackRequests, setFeedbackRequests] = useState<HrmsFeedbackRequestRecord[]>([]);
  const [pips, setPips] = useState<HrmsPipRecord[]>([]);
  const [expensePolicies, setExpensePolicies] = useState<HrmsExpensePolicyRecord[]>([]);
  const [expenseAdvances, setExpenseAdvances] = useState<HrmsExpenseAdvanceRecord[]>([]);
  const [expenseClaims, setExpenseClaims] = useState<HrmsExpenseClaimRecord[]>([]);
  const [helpdeskTickets, setHelpdeskTickets] = useState<HrmsHelpdeskTicketRecord[]>([]);
  const [kbArticles, setKbArticles] = useState<HrmsKbArticleRecord[]>([]);
  const [catalogueItems, setCatalogueItems] = useState<HrmsCatalogueItemRecord[]>([]);
  const [assets, setAssets] = useState<HrmsAssetRecord[]>([]);
  const [courses, setCourses] = useState<HrmsCourseRecord[]>([]);
  const [courseAssignments, setCourseAssignments] = useState<HrmsCourseAssignmentRecord[]>([]);
  const [employeeSkills, setEmployeeSkills] = useState<HrmsEmployeeSkillRecord[]>([]);
  const [surveys, setSurveys] = useState<HrmsSurveyRecord[]>([]);
  const [surveyResponses, setSurveyResponses] = useState<HrmsSurveyResponseRecord[]>([]);
  const [kudos, setKudos] = useState<HrmsKudosRecord[]>([]);
  // Phase 3D state
  const [payrollSubTab, setPayrollSubTab] = useState<'runs' | 'config' | 'reports'>('runs');
  const [payrollComponents, setPayrollComponents] = useState<HrmsPayrollComponentRecord[]>([]);
  const [salaryTemplates, setSalaryTemplates] = useState<HrmsSalaryTemplateRecord[]>([]);
  const [salaryAssignments, setSalaryAssignments] = useState<HrmsSalaryAssignmentRecord[]>([]);
  const [statutoryConfig, setStatutoryConfig] = useState<HrmsStatutoryConfigRecord | null>(null);
  const [payrollAdjustments, setPayrollAdjustments] = useState<HrmsPayrollAdjustmentRecord[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<HrmsPayrollRunRecord[]>([]);
  const [payslips, setPayslips] = useState<HrmsPayslipRecord[]>([]);
  const [payrollAuditLogs, setPayrollAuditLogs] = useState<HrmsPayrollAuditRecord[]>([]);
  const [sidebarEmp, setSidebarEmp] = useState<HrmsEmployeeRecord | null>(null);

  const seededRef = useRef(false);
  const seeded3bRef = useRef(false);
  const seeded3cRef = useRef(false);
  const seeded3dRef = useRef(false);

  // Switch to Directory tab when hiring a candidate from ATS
  useEffect(() => {
    if (hirePrefill) {
      setActiveTab('directory');
    }
  }, [hirePrefill]);

  // Subscribe strictly under companies/{companyId}/hrms/{companyId}_hrms/...
  useEffect(() => {
    if (!companyId) return;
    const unsubs: (() => void)[] = [];

    const listenCol = <T,>(path: string, setter: (items: T[]) => void) => {
      unsubs.push(
        onSnapshot(
          query(collection(db, path), limit(200)),
          (snap) => setter(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
          () => setter([])
        )
      );
    };

    unsubs.push(
      onSnapshot(
        doc(db, paths.settingsDoc),
        (snap) => {
          if (snap.exists()) {
            setSettings(snap.data() as HrmsSettingsRecord);
          } else {
            setSettings(null);
          }
        },
        () => setSettings(null)
      )
    );

    listenCol<HrmsBranchRecord>(paths.branches, setBranches);
    listenCol<HrmsCostCentreRecord>(paths.costCentres, setCostCentres);
    listenCol<HrmsEmployeeRecord>(paths.employees, setEmployees);
    listenCol<HrmsChecklistTemplateRecord>(paths.checklistTemplates, setTemplates);
    listenCol<HrmsOffboardingRecord>(paths.offboardings, setOffboardings);
    listenCol<HrmsProfileChangeRequestRecord>(paths.changeRequests, setChangeRequests);
    listenCol<HrmsAnnouncementRecord>(paths.announcements, (items) => {
      setAnnouncements(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsPolicyRecord>(paths.policies, (items) => {
      setPolicies(items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
    });
    // Phase 3B listeners (strictly under companies/{companyId}/hrms/{companyId}_hrms/)
    listenCol<HrmsShiftRecord>(paths.shifts, setShifts);
    listenCol<HrmsShiftAssignmentRecord>(paths.shiftAssignments, setShiftAssignments);
    listenCol<HrmsAttendanceRecord>(paths.attendance, setAttendance);
    listenCol<HrmsRegularisationRecord>(paths.regularisations, (items) => {
      setRegularisations(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsHolidayRecord>(paths.holidays, setHolidays);
    listenCol<HrmsLeavePolicyRecord>(paths.leavePolicies, setLeavePolicies);
    listenCol<HrmsLeaveBalanceRecord>(paths.leaveBalances, setLeaveBalances);
    listenCol<HrmsLeaveLedgerRecord>(paths.leaveLedger, (items) => {
      setLeaveLedger(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsLeaveRequestRecord>(paths.leaveRequests, (items) => {
      setLeaveRequests(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsProjectRecord>(paths.projects, setProjects);
    listenCol<HrmsTimesheetRecord>(paths.timesheets, (items) => {
      setTimesheets(items.sort((a, b) => (b.weekStartYmd || '').localeCompare(a.weekStartYmd || '')));
    });
    listenCol<HrmsTimesheetLockRecord>(paths.timesheetLocks, setTimesheetLocks);
    // Phase 3C listeners (strictly under companies/{companyId}/hrms/{companyId}_hrms/)
    listenCol<HrmsGoalRecord>(paths.goals, setGoals);
    listenCol<HrmsPerformanceTemplateRecord>(paths.performanceTemplates, setPerfTemplates);
    listenCol<HrmsReviewCycleRecord>(paths.reviewCycles, setReviewCycles);
    listenCol<HrmsReviewRecord>(paths.reviews, setReviews);
    listenCol<HrmsOneOnOneNoteRecord>(paths.oneOnOnes, (items) => {
      setOneOnOnes(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsFeedbackRequestRecord>(paths.feedbackRequests, (items) => {
      setFeedbackRequests(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsPipRecord>(paths.pips, setPips);
    listenCol<HrmsExpensePolicyRecord>(paths.expensePolicies, setExpensePolicies);
    listenCol<HrmsExpenseAdvanceRecord>(paths.expenseAdvances, (items) => {
      setExpenseAdvances(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsExpenseClaimRecord>(paths.expenseClaims, (items) => {
      setExpenseClaims(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsHelpdeskTicketRecord>(paths.helpdeskTickets, (items) => {
      setHelpdeskTickets(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    listenCol<HrmsKbArticleRecord>(paths.kbArticles, setKbArticles);
    listenCol<HrmsCatalogueItemRecord>(paths.catalogueItems, setCatalogueItems);
    listenCol<HrmsAssetRecord>(paths.assets, setAssets);
    listenCol<HrmsCourseRecord>(paths.courses, setCourses);
    listenCol<HrmsCourseAssignmentRecord>(paths.courseAssignments, setCourseAssignments);
    listenCol<HrmsEmployeeSkillRecord>(paths.employeeSkills, setEmployeeSkills);
    listenCol<HrmsSurveyRecord>(paths.surveys, (items) => {
      setSurveys(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });
    if (isAdmin || hasPermission(claims, 'hrms.engagement.manage')) {
      listenCol<HrmsSurveyResponseRecord>(paths.surveyResponses, setSurveyResponses);
    }
    listenCol<HrmsKudosRecord>(paths.kudos, (items) => {
      setKudos(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    });

    // Phase 3D listeners (restricted strictly to authorised payroll/salary roles; employees see own payslips)
    if (canAccessPayroll) {
      listenCol<HrmsPayrollComponentRecord>(paths.payrollComponents, setPayrollComponents);
      listenCol<HrmsSalaryTemplateRecord>(paths.salaryTemplates, setSalaryTemplates);
      listenCol<HrmsSalaryAssignmentRecord>(paths.salaryAssignments, setSalaryAssignments);
      listenCol<HrmsPayrollAdjustmentRecord>(paths.payrollAdjustments, setPayrollAdjustments);
      listenCol<HrmsPayrollRunRecord>(paths.payrollRuns, (items) => {
        setPayrollRuns(items.sort((a, b) => (b.periodMonth || '').localeCompare(a.periodMonth || '')));
      });
      listenCol<HrmsPayrollAuditRecord>(paths.payrollAuditLogs, (items) => {
        setPayrollAuditLogs(items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
      });
      unsubs.push(
        onSnapshot(
          doc(db, paths.statutoryConfigDoc),
          (snap) => setStatutoryConfig(snap.exists() ? (snap.data() as HrmsStatutoryConfigRecord) : null),
          () => setStatutoryConfig(null)
        )
      );
    }
    listenCol<HrmsPayslipRecord>(paths.payslips, (items) => {
      setPayslips(items.sort((a, b) => (b.periodMonth || '').localeCompare(a.periodMonth || '')));
    });

    return () => unsubs.forEach((u) => u());
  }, [companyId, paths, isAdmin, claims, canAccessPayroll]);

  // Aggregate per-employee documents & onboarding tasks when viewing reminders or reports
  useEffect(() => {
    if (employees.length === 0) {
      setAllDocuments([]);
      setAllOnboardingTasks([]);
      return;
    }
    if (activeTab !== 'onboarding' && activeTab !== 'reports') return;
    let active = true;
    const unsubs: (() => void)[] = [];
    const docsByEmp = new Map<string, HrmsEmployeeDocumentRecord[]>();
    const tasksByEmp = new Map<string, HrmsOnboardingTaskRecord[]>();

    employees.slice(0, 40).forEach((emp) => {
      unsubs.push(
        onSnapshot(
          query(collection(db, paths.employeeDocuments(emp.id)), limit(25)),
          (snap) => {
            if (!active) return;
            docsByEmp.set(
              emp.id,
              snap.docs.map((d) => ({ ...(d.data() as HrmsEmployeeDocumentRecord), id: d.id }))
            );
            setAllDocuments(Array.from(docsByEmp.values()).flat());
          },
          () => {}
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, paths.employeeOnboarding(emp.id)), limit(30)),
          (snap) => {
            if (!active) return;
            tasksByEmp.set(
              emp.id,
              snap.docs.map((d) => ({ ...(d.data() as HrmsOnboardingTaskRecord), id: d.id }))
            );
            setAllOnboardingTasks(Array.from(tasksByEmp.values()).flat());
          },
          () => {}
        )
      );
    });

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [activeTab, employees, paths]);

  // Load split manager ratings for People & Ops Reports (HR/Admin only)
  useEffect(() => {
    if (activeTab !== 'people_reports' || (!isAdmin && !hasPermission(claims, 'hrms.performance.manage'))) return;
    let active = true;
    const load = async () => {
      const results: HrmsReviewManagerRatingRecord[] = [];
      for (const r of reviews.slice(0, 60)) {
        try {
          const snap = await getDoc(doc(db, paths.reviewManagerRatingDoc(r.id)));
          if (snap.exists()) results.push(snap.data() as HrmsReviewManagerRatingRecord);
        } catch {
          // ignore
        }
      }
      if (active) setManagerRatings(results);
    };
    load();
    return () => { active = false; };
  }, [activeTab, reviews, isAdmin, claims, paths]);

  // Seed default HRMS settings & industry-pack checklist templates ONLY (zero demo employee data)
  useEffect(() => {
    if (seededRef.current || readOnly) return;
    if (!isAdmin && !hasPermission(claims, 'hrms.onboarding.manage')) return;
    seededRef.current = true;
    const defaults = getHrmsDefaultsForIndustryPack(company.industryPackId || 'other');
    const now = new Date().toISOString();

    if (!settings) {
      setDoc(
        doc(db, paths.settingsDoc),
        {
          id: 'default',
          companyId,
          employeeIdPrefix: 'EMP',
          employeeIdPadDigits: 4,
          nextEmployeeSeq: 1,
          defaultProbationDays: defaults.defaultProbationDays,
          birthdayRemindersEnabled: true,
          anniversaryRemindersEnabled: true,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
    }

    if (!templates.some((t) => t.kind === 'onboarding')) {
      setDoc(
        doc(db, paths.checklistTemplateDoc('onboarding_default')),
        {
          id: 'onboarding_default',
          companyId,
          kind: 'onboarding',
          name: 'Default Onboarding Checklist',
          welcomeNote: defaults.welcomeNote,
          tasks: defaults.onboardingTasks.map((t, i) => ({ id: `onb_${i + 1}`, ...t })),
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
    }

    if (!templates.some((t) => t.kind === 'offboarding')) {
      setDoc(
        doc(db, paths.checklistTemplateDoc('offboarding_default')),
        {
          id: 'offboarding_default',
          companyId,
          kind: 'offboarding',
          name: 'Default Offboarding Checklist',
          tasks: defaults.offboardingTasks.map((t, i) => ({ id: `off_${i + 1}`, ...t })),
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
    }
  }, [companyId, company.industryPackId, claims, isAdmin, paths, readOnly, settings, templates]);

  // Seed editable Phase 3B Indian defaults ONLY (shifts, leave policies, holidays — zero demo records)
  useEffect(() => {
    if (seeded3bRef.current || readOnly) return;
    if (!isAdmin && !hasPermission(claims, 'hrms.leave.manage_policies') && !hasPermission(claims, 'hrms.shifts.manage')) return;
    seeded3bRef.current = true;
    const defaults3b = getHrmsPhase3bDefaultsForPack(company.industryPackId || 'other');
    const now = new Date().toISOString();

    if (shifts.length === 0) {
      defaults3b.shifts.forEach((s) => {
        setDoc(doc(db, paths.shiftDoc(s.id)), { ...s, companyId, createdAt: now, updatedAt: now }, { merge: true }).catch(() => {});
      });
    }
    if (leavePolicies.length === 0) {
      defaults3b.leavePolicies.forEach((p) => {
        setDoc(doc(db, paths.leavePolicyDoc(p.id)), { ...p, companyId, createdAt: now, updatedAt: now }, { merge: true }).catch(() => {});
      });
    }
    if (holidays.length === 0) {
      defaults3b.holidays.forEach((h) => {
        setDoc(doc(db, paths.holidayDoc(h.id)), { ...h, companyId, createdAt: now }, { merge: true }).catch(() => {});
      });
    }
  }, [companyId, company.industryPackId, claims, isAdmin, paths, readOnly, shifts.length, leavePolicies.length, holidays.length]);

  // Seed editable Phase 3C defaults ONLY (performance template, expense policies, catalogue — zero demo records)
  useEffect(() => {
    if (seeded3cRef.current || readOnly || !isAdmin) return;
    seeded3cRef.current = true;
    const defaults3c = getPhase3cDefaults(company.industryPackId || 'other');
    const now = new Date().toISOString();

    if (perfTemplates.length === 0) {
      setDoc(
        doc(db, paths.performanceTemplateDoc('ptpl_default')),
        {
          id: 'ptpl_default',
          companyId,
          name: 'Default Performance Template',
          cycleType: 'annual',
          ratingScaleMax: defaults3c.perf.ratingScaleMax,
          ratingLabels: defaults3c.perf.ratingLabels,
          competencies: defaults3c.perf.competencies,
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
    }
    if (expensePolicies.length === 0) {
      defaults3c.expensePolicies.forEach((p) => {
        setDoc(doc(db, paths.expensePolicyDoc(p.id)), { ...p, companyId, createdAt: now, updatedAt: now }, { merge: true }).catch(() => {});
      });
    }
    if (catalogueItems.length === 0) {
      defaults3c.catalogueItems.forEach((c) => {
        setDoc(doc(db, paths.catalogueItemDoc(c.id)), { ...c, companyId, createdAt: now }, { merge: true }).catch(() => {});
      });
    }
  }, [companyId, company.industryPackId, isAdmin, paths, readOnly, perfTemplates.length, expensePolicies.length, catalogueItems.length]);

  // Seed Phase 3D editable component names & OFF-by-default statutory config ONLY (zero demo salary data)
  useEffect(() => {
    if (seeded3dRef.current || readOnly) return;
    if (!isAdmin && !hasPermission(claims, 'hrms.payroll.manage')) return;
    seeded3dRef.current = true;
    const now = new Date().toISOString();
    if (payrollComponents.length === 0) {
      getDefaultPayrollComponents().forEach((c) => {
        setDoc(doc(db, paths.payrollComponentDoc(c.id)), { ...c, companyId, createdAt: now, updatedAt: now }, { merge: true }).catch(() => {});
      });
    }
    if (!statutoryConfig) {
      setDoc(
        doc(db, paths.statutoryConfigDoc),
        getDefaultStatutoryConfig(companyId, currentUser.uid),
        { merge: true }
      ).catch(() => {});
    }
  }, [companyId, claims, currentUser.uid, isAdmin, paths, readOnly, payrollComponents.length, statutoryConfig]);

  const onboardingTemplate = useMemo(
    () => templates.find((t) => t.kind === 'onboarding') || null,
    [templates]
  );
  const offboardingTemplate = useMemo(
    () => templates.find((t) => t.kind === 'offboarding') || null,
    [templates]
  );

  const canSeeTimesheetsTab =
    Boolean(settings?.timesheetsEnabled) || isAdmin || hasPermission(claims, 'hrms.attendance.manage');

  const tabs: { id: HrmsTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'directory', label: 'Employees', icon: Users },
    { id: 'organisation', label: 'Organisation', icon: GitBranch },
    { id: 'onboarding', label: 'Onboarding & Exit', icon: ClipboardList },
    { id: 'attendance', label: 'Attendance', icon: Clock },
    { id: 'shifts', label: 'Shifts & Roster', icon: CalendarDays },
    { id: 'leave', label: 'Leave & Holidays', icon: Plane },
    ...(canSeeTimesheetsTab ? [{ id: 'timesheets' as HrmsTabId, label: 'Timesheets', icon: Timer }] : []),
    { id: 'performance', label: 'Performance', icon: Target },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'helpdesk', label: 'Helpdesk', icon: HelpCircle },
    { id: 'assets', label: 'Assets', icon: Laptop },
    { id: 'learning', label: 'Learning', icon: GraduationCap },
    { id: 'pulse', label: 'Pulse & Kudos', icon: Smile },
    { id: 'announcements', label: 'Announcements & Policies', icon: Megaphone },
    ...(canViewReports ? [{ id: 'reports' as HrmsTabId, label: 'Reports', icon: BarChart3 }] : []),
    ...(canViewReports ? [{ id: 'time_reports' as HrmsTabId, label: 'Time & Leave Reports', icon: BarChart3 }] : []),
    ...(canViewReports ? [{ id: 'people_reports' as HrmsTabId, label: 'People & Ops Reports', icon: BarChart3 }] : []),
    ...(canAccessPayroll ? [{ id: 'payroll' as HrmsTabId, label: 'Payroll (Draft)', icon: Wallet }] : []),
    { id: 'my_payslips', label: 'My Payslips', icon: Wallet },
  ];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            HRMS Core
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Employees, organisation hierarchy, onboarding, offboarding, and policies for {company.name}.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'directory' && (
        <HrmsDirectoryView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          departments={departments}
          designations={designations}
          branches={branches}
          costCentres={costCentres}
          companyUsers={companyUsers}
          customFields={customFields}
          settings={settings}
          onboardingTemplate={onboardingTemplate}
          offboardingTemplate={offboardingTemplate}
          changeRequests={changeRequests}
          hirePrefill={hirePrefill}
          onConsumeHirePrefill={onConsumeHirePrefill}
        />
      )}

      {activeTab === 'organisation' && (
        <HrmsOrgView
          companyId={companyId}
          claims={claims}
          readOnly={readOnly}
          employees={employees}
          departments={departments}
          designations={designations}
          branches={branches}
          costCentres={costCentres}
          settings={settings}
          onSelectEmployee={setSidebarEmp}
        />
      )}

      {activeTab === 'onboarding' && (
        <HrmsOnboardingView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          documents={allDocuments}
          templates={templates}
          offboardings={offboardings}
          settings={settings}
          onSelectEmployee={setSidebarEmp}
        />
      )}

      {activeTab === 'announcements' && (
        <HrmsAnnouncementsPoliciesView
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          announcements={announcements}
          policies={policies}
          departments={departments}
          branches={branches}
        />
      )}

      {activeTab === 'reports' && canViewReports && (
        <HrmsReportsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          employees={employees}
          documents={allDocuments}
          onboardingTasks={allOnboardingTasks}
        />
      )}

      {activeTab === 'attendance' && (
        <HrmsAttendanceView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          settings={settings}
          employees={employees}
          shifts={shifts}
          shiftAssignments={shiftAssignments}
          attendance={attendance}
          regularisations={regularisations}
        />
      )}

      {activeTab === 'shifts' && (
        <HrmsShiftsView
          company={company}
          claims={claims}
          readOnly={readOnly}
          departments={departments}
          employees={employees}
          shifts={shifts}
          shiftAssignments={shiftAssignments}
        />
      )}

      {activeTab === 'leave' && (
        <HrmsLeaveView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          settings={settings}
          employees={employees}
          shifts={shifts}
          holidays={holidays}
          leavePolicies={leavePolicies}
          leaveBalances={leaveBalances}
          leaveLedger={leaveLedger}
          leaveRequests={leaveRequests}
        />
      )}

      {activeTab === 'timesheets' && canSeeTimesheetsTab && (
        <HrmsTimesheetsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          settings={settings}
          employees={employees}
          projects={projects}
          timesheets={timesheets}
          timesheetLocks={timesheetLocks}
        />
      )}

      {activeTab === 'time_reports' && canViewReports && (
        <HrmsPhase3bReportsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          attendance={attendance}
          leaveBalances={leaveBalances}
          leaveRequests={leaveRequests}
          timesheets={timesheets}
        />
      )}

      {activeTab === 'performance' && (
        <HrmsPerformanceView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          departments={departments}
          goals={goals}
          templates={perfTemplates}
          cycles={reviewCycles}
          reviews={reviews}
          oneOnOnes={oneOnOnes}
          feedbackRequests={feedbackRequests}
          pips={pips}
        />
      )}

      {activeTab === 'expenses' && (
        <HrmsExpensesView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          policies={expensePolicies}
          expenseClaims={expenseClaims}
          advances={expenseAdvances}
        />
      )}

      {activeTab === 'helpdesk' && (
        <HrmsHelpdeskView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          tickets={helpdeskTickets}
          kbArticles={kbArticles}
          catalogueItems={catalogueItems}
        />
      )}

      {activeTab === 'assets' && (
        <HrmsAssetsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          assets={assets}
          offboardings={offboardings}
        />
      )}

      {activeTab === 'learning' && (
        <HrmsLearningView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          departments={departments}
          courses={courses}
          assignments={courseAssignments}
          skills={employeeSkills}
        />
      )}

      {activeTab === 'pulse' && (
        <HrmsPulseView
          company={company}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employees={employees}
          surveys={surveys}
          surveyResponses={surveyResponses}
          kudos={kudos}
        />
      )}

      {activeTab === 'people_reports' && canViewReports && (
        <HrmsPhase3cReportsView
          company={company}
          claims={claims}
          currentUser={currentUser}
          goals={goals}
          reviews={reviews}
          managerRatings={managerRatings}
          expenses={expenseClaims}
          tickets={helpdeskTickets}
          assets={assets}
          courseAssignments={courseAssignments}
        />
      )}

      {activeTab === 'payroll' && canAccessPayroll && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'runs' as const, label: 'Payroll Runs & Payslips' },
              { id: 'config' as const, label: 'Salary Structures & Statutory' },
              { id: 'reports' as const, label: 'Payroll Reports & Audit' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setPayrollSubTab(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  payrollSubTab === s.id
                    ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-sky-600 dark:border-sky-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {payrollSubTab === 'runs' && (
            <HrmsPayrollRunView
              company={company}
              claims={claims}
              currentUser={currentUser}
              readOnly={readOnly}
              employees={employees}
              attendance={attendance}
              leaveRequests={leaveRequests}
              expenseClaims={expenseClaims}
              assignments={salaryAssignments}
              statutoryConfig={statutoryConfig}
              adjustments={payrollAdjustments}
              runs={payrollRuns}
              payslips={payslips}
            />
          )}
          {payrollSubTab === 'config' && (
            <HrmsPayrollConfigView
              company={company}
              claims={claims}
              currentUser={currentUser}
              readOnly={readOnly}
              employees={employees}
              designations={designations}
              components={payrollComponents}
              templates={salaryTemplates}
              assignments={salaryAssignments}
              statutoryConfig={statutoryConfig}
            />
          )}
          {payrollSubTab === 'reports' && (
            <HrmsPayrollReportsView
              company={company}
              claims={claims}
              currentUser={currentUser}
              runs={payrollRuns}
              auditLogs={payrollAuditLogs}
            />
          )}
        </div>
      )}

      {activeTab === 'my_payslips' && (
        <HrmsMyPayslipsView
          company={company}
          payslips={payslips}
          currentUid={currentUser.uid}
        />
      )}

      {sidebarEmp && (
        <HrmsEmployeeSidebar
          companyId={companyId}
          claims={claims}
          currentUser={currentUser}
          readOnly={readOnly}
          employee={sidebarEmp}
          allEmployees={employees}
          departments={departments}
          designations={designations}
          branches={branches}
          costCentres={costCentres}
          companyUsers={companyUsers}
          customFields={customFields}
          offboardingTemplate={offboardingTemplate}
          onClose={() => setSidebarEmp(null)}
        />
      )}
    </div>
  );
};

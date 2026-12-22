import type { PlatformModuleKey } from '../config/brand';
import type {
  AccountRole,
  CompanyStatus,
  DesignationTemplate,
  VisibilityScope,
} from '../types/vakya';

export interface PermissionDefinition {
  key: string;
  module: PlatformModuleKey | 'shared' | 'sensitive';
  label: string;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Shared platform permissions
  { key: 'shared.tasks.view', module: 'shared', label: 'View tasks', description: 'View tasks within assigned visibility scope.' },
  { key: 'shared.tasks.create', module: 'shared', label: 'Create tasks', description: 'Create and assign tasks and reminders.' },
  { key: 'shared.tasks.edit', module: 'shared', label: 'Edit tasks', description: 'Update task status, priority, and due dates.' },
  { key: 'shared.documents.view', module: 'shared', label: 'View documents', description: 'Preview and download original documents within scope.' },
  { key: 'shared.documents.upload', module: 'shared', label: 'Upload documents', description: 'Upload new documents and versions.' },
  { key: 'shared.approvals.request_user_changes', module: 'shared', label: 'Request user changes', description: 'Submit new-user or user-removal requests to the Admin Approvals inbox.' },
  { key: 'shared.reports.view', module: 'shared', label: 'View reports', description: 'View dashboard analytics and standard reports.' },
  { key: 'shared.import.run', module: 'shared', label: 'Import records', description: 'Upload CSV or Excel sheets using the import engine.' },

  // ATS module permissions (Phase 2A Core)
  { key: 'ats.clients.view', module: 'ats', label: 'View ATS clients', description: 'View clients and end clients.' },
  { key: 'ats.clients.manage', module: 'ats', label: 'Manage ATS clients', description: 'Create, edit, deactivate, and import clients and end clients.' },
  { key: 'ats.requirements.view', module: 'ats', label: 'View job requirements', description: 'Access job openings within visibility scope.' },
  { key: 'ats.requirements.create', module: 'ats', label: 'Create job requirements', description: 'Open and publish job requisitions.' },
  { key: 'ats.requirements.edit', module: 'ats', label: 'Edit job requirements', description: 'Edit job requirement details and assignments.' },
  { key: 'ats.requirements.close', module: 'ats', label: 'Close / hold requirements', description: 'Change requirement status (Open, On Hold, Closed).' },
  { key: 'ats.requirements.delete', module: 'ats', label: 'Delete requirements', description: 'Delete job requirements with confirmation.' },
  { key: 'ats.candidates.view', module: 'ats', label: 'View candidates', description: 'View candidates within assigned visibility scope.' },
  { key: 'ats.candidates.create', module: 'ats', label: 'Create candidates', description: 'Add individual candidate profiles.' },
  { key: 'ats.candidates.edit', module: 'ats', label: 'Edit candidates', description: 'Edit candidate details and notes.' },
  { key: 'ats.candidates.upload', module: 'ats', label: 'Upload resumes', description: 'Bulk upload resumes (PDF, DOC, DOCX, ZIP).' },
  { key: 'ats.candidates.import', module: 'ats', label: 'Import candidates (Excel)', description: 'Import candidates from Excel or CSV spreadsheets.' },
  { key: 'ats.candidates.search', module: 'ats', label: 'Search resumes', description: 'Run full-text skill and keyword search across permitted resumes.' },
  { key: 'ats.candidates.export', module: 'ats', label: 'Export candidates', description: 'Export candidate tables to Excel or CSV (audit logged).' },
  { key: 'ats.candidates.delete', module: 'ats', label: 'Delete candidates', description: 'Soft-delete candidate profiles (30-day retention).' },
  { key: 'ats.documents.view_sensitive', module: 'sensitive', label: 'View candidate PAN & Aadhaar', description: 'View and download sensitive PAN/Aadhaar candidate documents.' },
  { key: 'ats.salary.view', module: 'sensitive', label: 'View candidate salary', description: 'View current and expected CTC/salary on candidate profiles, submissions, and placements.' },

  // ATS module permissions (Phase 2B Submissions, Pipeline, Interviews & Placements)
  { key: 'ats.submissions.view', module: 'ats', label: 'View submissions & pipeline', description: 'View candidate submissions, pipeline stages, interviews, and placements within visibility scope.' },
  { key: 'ats.submissions.create', module: 'ats', label: 'Submit candidates', description: 'Submit candidates to Open job requirements.' },
  { key: 'ats.submissions.edit', module: 'ats', label: 'Edit submissions', description: 'Update submission details, notes, and attached documents.' },
  { key: 'ats.submissions.delete', module: 'ats', label: 'Delete submissions', description: 'Delete submissions and their pipeline history without removing the candidate.' },
  { key: 'ats.pipeline.move', module: 'ats', label: 'Move pipeline stages', description: 'Move submissions across hiring pipeline stages and add stage comments.' },
  { key: 'ats.interviews.manage', module: 'ats', label: 'Manage interviews', description: 'Schedule, reschedule, cancel, and record outcomes for candidate interviews.' },
  { key: 'ats.placements.manage', module: 'ats', label: 'Manage placements', description: 'Create and manage offer, joining, and guarantee tracking records.' },
  { key: 'ats.placements.view_fees', module: 'sensitive', label: 'View placement fees', description: 'View and edit client placement fee percentages, fixed fees, and fee totals.' },

  // ATS module permissions (Phase 2C Vendors, AI Screening & Reports)
  { key: 'ats.vendorsubmissions.review', module: 'ats', label: 'Review vendor submissions', description: 'View and process candidate submissions received from approved vendors.' },
  { key: 'ats.screening.view', module: 'ats', label: 'View AI screening reports', description: 'View AI screening scores, skill tables, and recommendations for visible submissions.' },
  { key: 'ats.screening.run', module: 'ats', label: 'Run AI screening', description: 'Trigger manual or bulk AI resume screening against job requirements.' },
  { key: 'ats.reports.view', module: 'ats', label: 'View ATS reports', description: 'Access ATS KPI cards, funnel charts, and scoped performance analytics.' },
  { key: 'ats.reports.export', module: 'ats', label: 'Export ATS reports', description: 'Export scoped ATS report tables to Excel (audit logged).' },

  // HRMS module permissions (Phase 3A Core)
  { key: 'hrms.employees.view', module: 'hrms', label: 'View employees', description: 'View employee profiles within visibility scope (Own, Team, or All).' },
  { key: 'hrms.employees.create', module: 'hrms', label: 'Create employees', description: 'Add new employee records and import employees from Excel.' },
  { key: 'hrms.employees.edit', module: 'hrms', label: 'Edit employees', description: 'Edit employee details, career history, transfers, and profile change approvals.' },
  { key: 'hrms.employees.delete', module: 'hrms', label: 'Delete employees', description: 'Remove unused employee records (exit workflow recommended for active staff).' },
  { key: 'hrms.sensitive.view', module: 'sensitive', label: 'View sensitive HR details', description: 'Access date of birth, PAN, Aadhaar, UAN, bank account, and IFSC.' },
  { key: 'hrms.documents.manage', module: 'hrms', label: 'Manage HR documents', description: 'Upload, inspect, and remove employee HR documents and policies.' },
  { key: 'hrms.onboarding.manage', module: 'hrms', label: 'Manage onboarding & offboarding', description: 'Configure checklist templates, assign tasks, and run exit clearances.' },
  { key: 'hrms.announcements.manage', module: 'hrms', label: 'Manage announcements & policies', description: 'Publish company announcements, policies, and track acknowledgements.' },
  { key: 'hrms.reports.view', module: 'hrms', label: 'View HRMS reports', description: 'Access headcount, attrition, tenure, probation, and onboarding reports.' },
  { key: 'hrms.export', module: 'hrms', label: 'Export HRMS data', description: 'Export employee directory and HRMS reports to Excel (audit logged).' },
  // HRMS Phase 3B permissions
  { key: 'hrms.attendance.view', module: 'hrms', label: 'View attendance', description: 'View daily, weekly, and monthly attendance within visibility scope.' },
  { key: 'hrms.attendance.manage', module: 'hrms', label: 'Manage attendance', description: 'Manage attendance logs, biometric CSV imports, and geo/IP rules.' },
  { key: 'hrms.attendance.approve', module: 'hrms', label: 'Approve attendance regularisation', description: 'Approve or reject reportees attendance correction requests.' },
  { key: 'hrms.leave.apply', module: 'hrms', label: 'Apply for leave', description: 'Apply for own leave and view own leave balance (enabled by default).' },
  { key: 'hrms.leave.approve', module: 'hrms', label: 'Approve leave', description: 'Approve or reject team leave requests.' },
  { key: 'hrms.leave.manage_policies', module: 'hrms', label: 'Manage leave policies & holidays', description: 'Configure leave types, accrual policies, balances, and holiday calendar.' },
  { key: 'hrms.shifts.manage', module: 'hrms', label: 'Manage shifts & rosters', description: 'Configure shift templates, rotations, overtime rules, and rosters.' },
  { key: 'hrms.timesheets.view', module: 'hrms', label: 'View timesheets', description: 'Log and view timesheets within visibility scope.' },
  { key: 'hrms.timesheets.approve', module: 'hrms', label: 'Approve & lock timesheets', description: 'Approve submitted timesheets, manage projects, and lock periods.' },
  // HRMS Phase 3C permissions
  { key: 'hrms.performance.view', module: 'hrms', label: 'View performance & goals', description: 'View own or team goals, OKRs, and reviews.' },
  { key: 'hrms.performance.manage', module: 'hrms', label: 'Manage performance cycles', description: 'Create review cycles, calibrate ratings, publish cycles, and manage PIPs.' },
  { key: 'hrms.expenses.submit', module: 'hrms', label: 'Submit expense claims', description: 'Submit personal reimbursement claims and view own claims.' },
  { key: 'hrms.expenses.approve_manager', module: 'hrms', label: 'Approve team expenses', description: 'Approve or reject direct reportees expense claims.' },
  { key: 'hrms.expenses.approve_finance', module: 'hrms', label: 'Finance expense approval & payout', description: 'Second-level finance approval, policy limits, and payout marking.' },
  { key: 'hrms.helpdesk.view', module: 'hrms', label: 'Use HR/IT helpdesk', description: 'Raise tickets, search FAQs, and request catalogue items.' },
  { key: 'hrms.helpdesk.manage', module: 'hrms', label: 'Manage helpdesk & KB', description: 'Assign/resolve tickets, manage SLA, FAQs, and request catalogue.' },
  { key: 'hrms.assets.view', module: 'hrms', label: 'View assigned assets', description: 'View and acknowledge issued company assets.' },
  { key: 'hrms.assets.manage', module: 'hrms', label: 'Manage asset register', description: 'Add, issue, return, and sync assets to offboarding checklists.' },
  { key: 'hrms.learning.view', module: 'hrms', label: 'Access learning & skills', description: 'Complete assigned courses, upload certificates, and view skills.' },
  { key: 'hrms.learning.manage', module: 'hrms', label: 'Manage learning programmes', description: 'Create courses, assign training, and manage skills matrix.' },
  { key: 'hrms.engagement.manage', module: 'hrms', label: 'Manage pulse surveys', description: 'Create pulse surveys and view anonymized aggregate results.' },
  // HRMS Phase 3D Payroll permissions (high risk — strictly restricted)
  { key: 'hrms.payroll.view', module: 'sensitive', label: 'View payroll runs & registers', description: 'View payroll previews, registers, variance, and headcount cost reports.' },
  { key: 'hrms.payroll.manage', module: 'sensitive', label: 'Prepare payroll & salary structures', description: 'Configure components, salary templates, assignments, statutory placeholders, and prepare monthly runs.' },
  { key: 'hrms.payroll.approve', module: 'sensitive', label: 'Approve & lock payroll runs', description: 'Maker-checker approval and locking of payroll runs prepared by another user.' },
  { key: 'hrms.salary.view', module: 'sensitive', label: 'View employee salary & payslips', description: 'Most restricted: access employee CTC, salary structures, and other employees payslips.' },

  // BD module permissions (Phase 4)
  { key: 'bd.leads.view', module: 'bd', label: 'View BD leads', description: 'View outbound lead lists within visibility scope (Own, Team, or All).' },
  { key: 'bd.leads.work', module: 'bd', label: 'Work BD leads & log calls', description: 'Call leads via dialer/WhatsApp/email, log call attempts, and schedule follow-ups.' },
  { key: 'bd.leads.manage', module: 'bd', label: 'Manage calls & follow-ups', description: 'Log calls and schedule follow-up reminders.' },
  { key: 'bd.leads.upload', module: 'bd', label: 'Upload BD leads (Excel)', description: 'Upload lead batches via Excel/CSV and run round-robin assignment.' },
  { key: 'bd.leads.reassign', module: 'bd', label: 'Reassign BD leads', description: 'Reassign leads singly or in bulk with assignment history.' },
  { key: 'bd.leads.export', module: 'bd', label: 'Export BD leads', description: 'Export BD lead lists and unmasked phone numbers (audit logged).' },
  { key: 'bd.leads.delete', module: 'bd', label: 'Delete BD leads', description: 'Delete BD lead records with confirmation.' },
  { key: 'bd.team.view', module: 'bd', label: 'View BD team dashboard', description: 'Access team KPI cards, call breakdowns, charts, and member drill-downs.' },
  { key: 'bd.targets.manage', module: 'bd', label: 'Manage BD call targets', description: 'Set daily call targets per team member.' },

  // CRM module permissions (Phase 5)
  { key: 'crm.leads.view', module: 'crm', label: 'View CRM leads', description: 'View sales leads within visibility scope.' },
  { key: 'crm.leads.create', module: 'crm', label: 'Create CRM leads', description: 'Capture leads manually or by import.' },
  { key: 'crm.leads.edit', module: 'crm', label: 'Edit CRM leads', description: 'Edit, qualify, assign, and convert leads.' },
  { key: 'crm.leads.delete', module: 'crm', label: 'Delete CRM leads', description: 'Delete CRM leads.' },
  { key: 'crm.contacts.view', module: 'crm', label: 'View contacts', description: 'View customer contacts within visibility scope.' },
  { key: 'crm.contacts.create', module: 'crm', label: 'Create contacts', description: 'Add and import customer contacts.' },
  { key: 'crm.contacts.edit', module: 'crm', label: 'Edit contacts', description: 'Edit and merge contacts.' },
  { key: 'crm.contacts.delete', module: 'crm', label: 'Delete contacts', description: 'Delete contacts.' },
  { key: 'crm.accounts.view', module: 'crm', label: 'View accounts', description: 'View customer accounts within visibility scope.' },
  { key: 'crm.accounts.create', module: 'crm', label: 'Create accounts', description: 'Create and import customer accounts.' },
  { key: 'crm.accounts.edit', module: 'crm', label: 'Edit accounts', description: 'Edit and merge customer accounts.' },
  { key: 'crm.accounts.delete', module: 'crm', label: 'Delete accounts', description: 'Delete customer accounts.' },
  { key: 'crm.deals.view', module: 'crm', label: 'View deals & pipeline', description: 'View deals and pipelines within visibility scope.' },
  { key: 'crm.deals.create', module: 'crm', label: 'Create deals', description: 'Create sales opportunities.' },
  { key: 'crm.deals.edit', module: 'crm', label: 'Edit deals', description: 'Move stages, update forecasts, and close deals.' },
  { key: 'crm.deals.delete', module: 'crm', label: 'Delete deals', description: 'Delete deals.' },
  { key: 'crm.quotes.view', module: 'crm', label: 'View quotes & orders', description: 'View quotations and sales orders within scope.' },
  { key: 'crm.quotes.create', module: 'crm', label: 'Create quotes', description: 'Draft quotations and convert accepted quotes to orders.' },
  { key: 'crm.quotes.edit', module: 'crm', label: 'Edit quotes & orders', description: 'Edit quotes, create versions, and manage orders.' },
  { key: 'crm.quotes.delete', module: 'crm', label: 'Delete quotes', description: 'Delete draft quotations.' },
  { key: 'crm.invoices.view', module: 'crm', label: 'View invoices', description: 'View basic CRM invoices and receivables ageing.' },
  { key: 'crm.invoices.create', module: 'crm', label: 'Create invoices', description: 'Generate invoices from sales orders.' },
  { key: 'crm.invoices.edit', module: 'crm', label: 'Edit invoices & payments', description: 'Record manual payments and update invoice status.' },
  { key: 'crm.invoices.delete', module: 'crm', label: 'Delete invoices', description: 'Delete unpaid draft invoices.' },
  { key: 'crm.products.manage', module: 'crm', label: 'Manage products & price lists', description: 'Create and edit products, GST rates, discount limits, and price lists.' },
  { key: 'crm.targets.manage', module: 'crm', label: 'Manage sales targets', description: 'Set monthly and quarterly targets for reps, teams, and company.' },
  { key: 'crm.reports.view', module: 'crm', label: 'View CRM reports', description: 'Access pipeline, forecast, revenue, and ageing dashboards.' },
  { key: 'crm.export', module: 'crm', label: 'Export CRM data', description: 'Export CRM tables and reports to Excel (audit logged).' },
  { key: 'crm.discount.approve', module: 'crm', label: 'Approve quote discounts', description: 'Approve quotations with discounts above the configured limit.' },
  { key: 'crm.deals.view_all', module: 'crm', label: 'View sales pipeline', description: 'Legacy alias: inspect accounts, opportunities, and quotations.' },
  { key: 'crm.deals.manage', module: 'crm', label: 'Manage opportunities', description: 'Legacy alias: create deals and update forecast stages.' },
  { key: 'crm.quotations.approve', module: 'crm', label: 'Approve quotations', description: 'Legacy alias: approve customer discounts and quotes.' },

  // Digital Marketing permissions (Phase 6)
  { key: 'marketing.leads.view', module: 'marketing', label: 'View marketing leads', description: 'View captured marketing leads within visibility scope.' },
  { key: 'marketing.leads.create', module: 'marketing', label: 'Create marketing leads', description: 'Add leads manually or import from Meta, Google, Excel, or CSV.' },
  { key: 'marketing.leads.edit', module: 'marketing', label: 'Edit marketing leads', description: 'Update stages, tags, activities, merge duplicates, and push leads to CRM/BD.' },
  { key: 'marketing.leads.delete', module: 'marketing', label: 'Delete marketing leads', description: 'Delete marketing lead records.' },
  { key: 'marketing.forms.manage', module: 'marketing', label: 'Manage lead capture forms', description: 'Build web forms, manage form keys, DPDP consent, and webhooks.' },
  { key: 'marketing.campaigns.view', module: 'marketing', label: 'View campaigns', description: 'Track marketing campaigns and attribution.' },
  { key: 'marketing.campaigns.manage', module: 'marketing', label: 'Manage campaigns', description: 'Create campaigns, scoring rules, and auto-assignment rules.' },
  { key: 'marketing.sequences.manage', module: 'marketing', label: 'Manage email sequences & segments', description: 'Create email templates, drip sequences, segments, and suppression lists.' },
  { key: 'marketing.content.manage', module: 'marketing', label: 'Manage social content calendar', description: 'Plan, approve, schedule, and mark social posts published.' },
  { key: 'marketing.reports.view', module: 'marketing', label: 'View marketing reports', description: 'Access funnel, CPL, CPQL, ROI/ROAS, SLA, and form performance reports.' },
  { key: 'marketing.export', module: 'marketing', label: 'Export marketing data', description: 'Export marketing leads and reports to Excel (audit logged).' },
  { key: 'marketing.spend.manage', module: 'marketing', label: 'Manage campaign spend', description: 'Log or import marketing spend entries across channels.' },

  // Sensitive permissions (enforced in DB rules & UI masking)
  { key: 'sensitive.view_salary', module: 'sensitive', label: 'View salary data', description: 'Access compensation and CTC fields.' },
  { key: 'sensitive.view_id_docs', module: 'sensitive', label: 'View personal ID documents', description: 'Access PAN, Aadhaar, and KYC documents.' },
  { key: 'sensitive.export_data', module: 'sensitive', label: 'Export data', description: 'Download CSV/Excel exports (logged in Audit Log).' },
  { key: 'sensitive.delete_records', module: 'sensitive', label: 'Delete records', description: 'Permanently delete company records.' },
] as const;

export const DESIGNATION_TEMPLATES: Record<
  Exclude<DesignationTemplate, 'Custom'>,
  { visibilityScope: VisibilityScope; permissions: string[]; sensitivePermissions: string[] }
> = {
  Manager: {
    visibilityScope: 'department',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'shared.approvals.request_user_changes',
      'shared.reports.view',
      'shared.import.run',
      'ats.clients.view',
      'ats.clients.manage',
      'ats.requirements.view',
      'ats.requirements.create',
      'ats.requirements.edit',
      'ats.requirements.close',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.import',
      'ats.candidates.search',
      'ats.candidates.export',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'ats.placements.manage',
      'ats.vendorsubmissions.review',
      'ats.screening.view',
      'ats.screening.run',
      'ats.reports.view',
      'ats.reports.export',
      'hrms.employees.view',
      'hrms.employees.create',
      'hrms.employees.edit',
      'hrms.documents.manage',
      'hrms.onboarding.manage',
      'hrms.announcements.manage',
      'hrms.reports.view',
      'hrms.export',
      'hrms.attendance.view',
      'hrms.attendance.approve',
      'hrms.leave.apply',
      'hrms.leave.approve',
      'hrms.timesheets.view',
      'hrms.timesheets.approve',
      'hrms.performance.view',
      'hrms.expenses.submit',
      'hrms.expenses.approve_manager',
      'hrms.helpdesk.view',
      'hrms.assets.view',
      'hrms.learning.view',
      'bd.leads.view',
      'bd.leads.work',
      'bd.leads.manage',
      'bd.leads.upload',
      'bd.leads.reassign',
      'bd.leads.export',
      'bd.team.view',
      'bd.targets.manage',
      'crm.leads.view',
      'crm.leads.create',
      'crm.leads.edit',
      'crm.contacts.view',
      'crm.contacts.create',
      'crm.contacts.edit',
      'crm.accounts.view',
      'crm.accounts.create',
      'crm.accounts.edit',
      'crm.deals.view',
      'crm.deals.create',
      'crm.deals.edit',
      'crm.quotes.view',
      'crm.quotes.create',
      'crm.quotes.edit',
      'crm.invoices.view',
      'crm.invoices.create',
      'crm.invoices.edit',
      'crm.products.manage',
      'crm.targets.manage',
      'crm.reports.view',
      'crm.export',
      'crm.discount.approve',
      'crm.deals.view_all',
      'crm.deals.manage',
      'crm.quotations.approve',
      'marketing.leads.view',
      'marketing.leads.create',
      'marketing.leads.edit',
      'marketing.forms.manage',
      'marketing.campaigns.view',
      'marketing.campaigns.manage',
      'marketing.sequences.manage',
      'marketing.content.manage',
      'marketing.reports.view',
      'marketing.export',
      'marketing.spend.manage',
    ],
    sensitivePermissions: ['sensitive.export_data', 'ats.salary.view'],
  },
  'Team Lead': {
    visibilityScope: 'team',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'shared.approvals.request_user_changes',
      'shared.reports.view',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.requirements.create',
      'ats.requirements.edit',
      'ats.requirements.close',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.import',
      'ats.candidates.search',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'ats.placements.manage',
      'ats.screening.view',
      'ats.screening.run',
      'ats.reports.view',
      'hrms.employees.view',
      'hrms.reports.view',
      'hrms.attendance.view',
      'hrms.attendance.approve',
      'hrms.leave.apply',
      'hrms.leave.approve',
      'hrms.timesheets.view',
      'hrms.timesheets.approve',
      'hrms.performance.view',
      'hrms.expenses.submit',
      'hrms.expenses.approve_manager',
      'hrms.helpdesk.view',
      'hrms.assets.view',
      'hrms.learning.view',
      'bd.leads.view',
      'bd.leads.work',
      'bd.leads.manage',
      'bd.leads.upload',
      'bd.leads.reassign',
      'bd.team.view',
      'crm.leads.view',
      'crm.leads.create',
      'crm.leads.edit',
      'crm.contacts.view',
      'crm.contacts.create',
      'crm.contacts.edit',
      'crm.accounts.view',
      'crm.accounts.create',
      'crm.accounts.edit',
      'crm.deals.view',
      'crm.deals.create',
      'crm.deals.edit',
      'crm.quotes.view',
      'crm.quotes.create',
      'crm.quotes.edit',
      'crm.invoices.view',
      'crm.reports.view',
      'crm.deals.manage',
      'marketing.leads.view',
      'marketing.leads.create',
      'marketing.leads.edit',
      'marketing.campaigns.view',
      'marketing.content.manage',
      'marketing.reports.view',
    ],
    sensitivePermissions: [],
  },
  Executive: {
    visibilityScope: 'own',
    permissions: [
      'shared.tasks.view',
      'shared.tasks.create',
      'shared.tasks.edit',
      'shared.documents.view',
      'shared.documents.upload',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.candidates.view',
      'ats.candidates.create',
      'ats.candidates.edit',
      'ats.candidates.upload',
      'ats.candidates.search',
      'ats.submissions.view',
      'ats.submissions.create',
      'ats.submissions.edit',
      'ats.pipeline.move',
      'ats.interviews.manage',
      'ats.screening.view',
      'ats.screening.run',
      'hrms.employees.view',
      'hrms.attendance.view',
      'hrms.leave.apply',
      'hrms.timesheets.view',
      'hrms.performance.view',
      'hrms.expenses.submit',
      'hrms.helpdesk.view',
      'hrms.assets.view',
      'hrms.learning.view',
      'bd.leads.view',
      'bd.leads.work',
      'bd.leads.manage',
      'crm.leads.view',
      'crm.leads.create',
      'crm.leads.edit',
      'crm.contacts.view',
      'crm.contacts.create',
      'crm.contacts.edit',
      'crm.accounts.view',
      'crm.accounts.create',
      'crm.accounts.edit',
      'crm.deals.view',
      'crm.deals.create',
      'crm.deals.edit',
      'crm.quotes.view',
      'crm.quotes.create',
      'crm.quotes.edit',
      'crm.invoices.view',
      'marketing.leads.view',
      'marketing.leads.create',
      'marketing.leads.edit',
      'marketing.campaigns.view',
      'marketing.content.manage',
    ],
    sensitivePermissions: [],
  },
  Viewer: {
    visibilityScope: 'own',
    permissions: [
      'shared.tasks.view',
      'shared.documents.view',
      'shared.reports.view',
      'ats.clients.view',
      'ats.requirements.view',
      'ats.candidates.view',
      'ats.submissions.view',
      'hrms.employees.view',
      'hrms.attendance.view',
      'hrms.leave.apply',
      'hrms.timesheets.view',
      'hrms.performance.view',
      'hrms.helpdesk.view',
      'hrms.assets.view',
      'hrms.learning.view',
    ],
    sensitivePermissions: [],
  },
};

export function hasPermission(
  actor: { role?: AccountRole; permissions?: string[]; sensitivePermissions?: string[] } | null | undefined,
  permissionKey: string
): boolean {
  if (!actor) return false;
  if (actor.role === 'company_admin') return true;
  if (actor.role === 'super_admin') return false;
  return Boolean(
    actor.permissions?.includes(permissionKey) ||
      actor.sensitivePermissions?.includes(permissionKey)
  );
}

export interface ScopeActor {
  uid: string;
  role: AccountRole;
  companyId?: string;
  status: string;
  visibilityScope?: VisibilityScope;
  teamId?: string;
  departmentId?: string;
  vendorId?: string;
  permissions?: string[];
  sensitivePermissions?: string[];
}

export interface ScopedEntity {
  companyId: string;
  ownerId?: string;
  assigneeId?: string;
  teamId?: string;
  departmentId?: string;
  sharedWithVendorId?: string;
}

export function canAccessModule(
  companyEnabledModules: readonly PlatformModuleKey[],
  actor: ScopeActor,
  moduleKey: PlatformModuleKey
): boolean {
  if (actor.role === 'super_admin' || actor.status !== 'active' || !actor.companyId) {
    return false;
  }
  if (!companyEnabledModules.includes(moduleKey)) {
    return false;
  }
  if (actor.role === 'company_admin') {
    return true;
  }
  const perms = actor.permissions || [];
  return perms.some((p) => p.startsWith(`${moduleKey}.`));
}

export function canReadScopedRecord(actor: ScopeActor, record: ScopedEntity): boolean {
  if (actor.status !== 'active') return false;
  if (actor.role === 'super_admin') return false; // Super Admin NEVER sees company operational data
  if (!actor.companyId || actor.companyId !== record.companyId) return false;

  if (actor.role === 'company_admin') return true;

  if (actor.role === 'vendor_admin' || actor.role === 'vendor_user') {
    return Boolean(actor.vendorId && record.sharedWithVendorId && record.sharedWithVendorId === actor.vendorId);
  }

  const scope = actor.visibilityScope || 'own';
  if (scope === 'all_company') return true;
  if (scope === 'department' && actor.departmentId && record.departmentId === actor.departmentId) return true;
  if (scope === 'team' && actor.teamId && record.teamId === actor.teamId) return true;

  return record.ownerId === actor.uid || (Boolean(record.assigneeId) && record.assigneeId === actor.uid);
}

export function isCompanyWriteAllowed(status: CompanyStatus): boolean {
  return status === 'trial' || status === 'active';
}

export function isCompanyReadOnly(status: CompanyStatus): boolean {
  return status === 'expired';
}

export function getDaysRemaining(planEndDate?: string): number | null {
  if (!planEndDate) return null;
  const end = new Date(planEndDate);
  if (Number.isNaN(end.getTime())) return null;
  return Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

/**
 * Plain-language login and session error messages.
 * Never exposes Firebase error codes, project IDs, or database details.
 */
export function getFriendlyAuthError(codeOrReason: string): string {
  const c = String(codeOrReason || '').toLowerCase();
  if (c.includes('wrong-password') || c.includes('invalid-credential') || c.includes('invalid-login-credentials')) {
    return 'Incorrect email address or password. Please check your details and try again.';
  }
  if (c.includes('user-not-found')) {
    return 'No account was found with this email address. Check for typos or contact your Company Admin.';
  }
  if (c.includes('email-already-in-use')) {
    return 'This email address is already registered. Each email can belong to only one company.';
  }
  if (c.includes('too-many-requests') || c.includes('rate_limited') || c.includes('locked')) {
    return 'Too many unsuccessful sign-in attempts. Your sign-in is temporarily locked for 15 minutes for security.';
  }
  if (c.includes('email_not_verified')) {
    return 'Please verify your email address using the link sent to your inbox before signing in.';
  }
  if (c.includes('invitation_pending') || c.includes('invited')) {
    return 'Your invitation is still pending. Please open the invitation link in your email to set your password.';
  }
  if (c.includes('pending_approval')) {
    return 'Your company registration is currently awaiting approval from Jashwantech. You will receive an email once approved.';
  }
  if (c.includes('deactivated') || c.includes('user-disabled')) {
    return 'Your account has been deactivated by your Company Admin. Please contact your administrator for assistance.';
  }
  if (c.includes('company_suspended') || c.includes('suspended')) {
    return 'Your company workspace is currently suspended. Please contact your Company Admin or Jashwantech support.';
  }
  if (c.includes('soft_deleted') || c.includes('cancelled')) {
    return 'This company workspace is no longer active. Please contact Jashwantech support for assistance.';
  }
  if (c.includes('missing_claims')) {
    return 'Your workspace permissions could not be verified. Please sign in again or contact your Company Admin.';
  }
  if (c.includes('operation-not-allowed')) {
    return 'Email and password sign-in is not yet enabled on the authentication service. Ask your administrator to enable Email/Password sign-in.';
  }
  if (c.includes('network-request-failed')) {
    return 'Unable to reach Vakya right now. Please check your internet connection and try again.';
  }
  return 'We could not complete your request right now. Please try again in a moment.';
}

import type { IndustryPackTemplate } from '../types/vakya';

/**
 * Complete catalog of the 11 Industry Packs stored in Firestore `/industryPacks/{packId}`.
 * When a company is approved, its chosen pack is copied into `companies/{companyId}/...`
 * so the Admin can customize every department, designation, stage, and custom field independently.
 */
export const INDUSTRY_PACKS: readonly IndustryPackTemplate[] = [
  {
    packId: 'it_services_staffing',
    name: 'IT Services & Staffing',
    description: 'Pre-configured for recruitment agencies, IT staffing firms, and software consultancies.',
    departments: [
      { name: 'Recruitment & Talent Delivery', code: 'REC' },
      { name: 'Account Management & BD', code: 'BD' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Finance & Billing', code: 'FIN' },
      { name: 'Operations & IT', code: 'OPS' },
    ],
    designations: [
      { name: 'Delivery Manager', departmentName: 'Recruitment & Talent Delivery', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.tasks.edit', 'shared.documents.view', 'shared.documents.upload', 'shared.approvals.request_user_changes', 'shared.reports.view', 'ats.requirements.view', 'ats.requirements.create', 'ats.candidates.manage', 'ats.vendors.share'] },
      { name: 'Team Lead - Recruiting', departmentName: 'Recruitment & Talent Delivery', templateType: 'Team Lead', visibilityScope: 'team', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.tasks.edit', 'shared.documents.view', 'shared.documents.upload', 'ats.requirements.view', 'ats.candidates.manage'] },
      { name: 'Technical Recruiter', departmentName: 'Recruitment & Talent Delivery', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.documents.view', 'shared.documents.upload', 'ats.requirements.view', 'ats.candidates.manage'] },
      { name: 'Client Partner', departmentName: 'Account Management & BD', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.reports.view', 'bd.leads.view', 'bd.leads.manage', 'crm.deals.view_all', 'crm.deals.manage'] },
    ],
    modulePipelines: {
      ats: ['Sourced', 'Screening', 'Client Submission', 'L1 Interview', 'L2 Interview', 'Offer Released', 'Joined'],
      hrms: ['Onboarding', 'Probation', 'Confirmed', 'Notice Period', 'Exited'],
      bd: ['New Lead', 'Contacted', 'Requirement Discussed', 'MSA Sent', 'Empanelled'],
      crm: ['Qualified', 'Proposal Shared', 'Negotiation', 'Closed Won', 'Closed Lost'],
      marketing: ['Captured', 'MQL', 'SQL', 'Converted'],
    },
    suggestedCustomFields: [
      { moduleKey: 'ats', label: 'Notice Period (Days)', fieldKey: 'notice_period_days', fieldType: 'number', required: true },
      { moduleKey: 'ats', label: 'Primary Skill Stack', fieldKey: 'primary_skill_stack', fieldType: 'text', required: true },
      { moduleKey: 'shared', label: 'Client Location', fieldKey: 'client_location', fieldType: 'dropdown', options: ['Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Mumbai', 'Delhi NCR', 'Remote'], required: false },
    ],
    version: 1,
  },
  {
    packId: 'manufacturing',
    name: 'Manufacturing',
    description: 'Tailored for factory operations, plant HR, procurement, quality, and B2B industrial sales.',
    departments: [
      { name: 'Plant Operations', code: 'PLT' },
      { name: 'Quality Assurance', code: 'QA' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Sales & Distribution', code: 'SLS' },
      { name: 'Finance & Accounts', code: 'FIN' },
    ],
    designations: [
      { name: 'Plant Manager', departmentName: 'Plant Operations', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.tasks.edit', 'shared.documents.view', 'shared.reports.view', 'hrms.employees.view', 'hrms.leave.approve'] },
      { name: 'HR Executive', departmentName: 'Human Resources', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.documents.view', 'shared.documents.upload', 'hrms.employees.view', 'hrms.attendance.manage'] },
      { name: 'Regional Sales Officer', departmentName: 'Sales & Distribution', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'crm.deals.manage', 'bd.leads.view'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Trade Test', 'Plant Interview', 'Medical Check', 'Offer', 'Joined'],
      hrms: ['Shift Onboarding', 'Active', 'Transfer', 'Separated'],
      bd: ['Distributor Enquiry', 'Sample Sent', 'Plant Visit', 'Rate Finalized', 'Onboarded'],
      crm: ['RFQ Received', 'Quotation Sent', 'Negotiation', 'PO Received', 'Lost'],
      marketing: ['Trade Show Lead', 'Qualified', 'Dealer Assigned', 'Converted'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Plant Unit', fieldKey: 'plant_unit', fieldType: 'dropdown', options: ['Unit 1', 'Unit 2', 'Warehouse'], required: false },
      { moduleKey: 'crm', label: 'GST Applicable', fieldKey: 'gst_applicable', fieldType: 'checkbox', required: false },
    ],
    version: 1,
  },
  {
    packId: 'retail_ecommerce',
    name: 'Retail & E-Commerce',
    description: 'Built for multi-store retail chains, D2C brands, merchandising, and customer growth.',
    departments: [
      { name: 'Store Operations', code: 'STR' },
      { name: 'Merchandising & Supply', code: 'MRC' },
      { name: 'Digital Marketing', code: 'MKT' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Finance', code: 'FIN' },
    ],
    designations: [
      { name: 'Store Manager', departmentName: 'Store Operations', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.reports.view', 'hrms.leave.approve'] },
      { name: 'Growth Specialist', departmentName: 'Digital Marketing', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'marketing.campaigns.view', 'marketing.campaigns.manage'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Store Trial', 'Manager Interview', 'Offer', 'Joined'],
      hrms: ['Induction', 'Active', 'Seasonal', 'Exited'],
      bd: ['Brand Outreach', 'Catalog Shared', 'Commercials', 'Listed'],
      crm: ['Bulk Enquiry', 'Quote Sent', 'Confirmed', 'Delivered'],
      marketing: ['Ad Click', 'Lead Captured', 'Engaged', 'Order Placed'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Store Zone', fieldKey: 'store_zone', fieldType: 'dropdown', options: ['North', 'South', 'East', 'West'], required: false },
    ],
    version: 1,
  },
  {
    packId: 'healthcare',
    name: 'Healthcare',
    description: 'Designed for hospitals, clinics, diagnostics chains, and medical staffing providers.',
    departments: [
      { name: 'Clinical Administration', code: 'CLN' },
      { name: 'Nursing & Allied HR', code: 'HR' },
      { name: 'Corporate Tie-Ups', code: 'BD' },
      { name: 'Compliance & Quality', code: 'CMP' },
    ],
    designations: [
      { name: 'Hospital HR Manager', departmentName: 'Nursing & Allied HR', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.documents.view', 'hrms.employees.view', 'hrms.leave.approve', 'ats.requirements.create'] },
      { name: 'Credentialing Coordinator', departmentName: 'Compliance & Quality', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.documents.view', 'shared.documents.upload'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'License Verification', 'Clinical Panel', 'Offer', 'Credentialed'],
      hrms: ['Credentialing', 'Active Duty', 'On Leave', 'Relieved'],
      bd: ['Corporate Intro', 'Tariff Shared', 'TPA Approval', 'Empanelled'],
      crm: ['Enquiry', 'Package Quote', 'Approved', 'Closed'],
      marketing: ['Health Camp', 'Follow-up', 'Appointment Booked'],
    },
    suggestedCustomFields: [
      { moduleKey: 'ats', label: 'Medical Registration Number', fieldKey: 'medical_reg_no', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'banking_finance',
    name: 'Banking & Finance',
    description: 'Structured for NBFCs, fintechs, wealth advisories, and chartered accountancy practices.',
    departments: [
      { name: 'Advisory & Sales', code: 'ADV' },
      { name: 'Risk & Compliance', code: 'RSK' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Operations', code: 'OPS' },
    ],
    designations: [
      { name: 'Compliance Head', departmentName: 'Risk & Compliance', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.documents.view', 'shared.reports.view'] },
      { name: 'Relationship Manager', departmentName: 'Advisory & Sales', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'crm.deals.manage', 'bd.leads.manage'] },
    ],
    modulePipelines: {
      ats: ['Sourced', 'Aptitude Test', 'Panel Interview', 'BGV', 'Joined'],
      hrms: ['KYC Pending', 'Active', 'Compliance Review', 'Exited'],
      bd: ['Prospect', 'KYC Collected', 'Credit Review', 'Sanctioned'],
      crm: ['Lead', 'Proposal', 'Mandate Signed', 'Closed Won'],
      marketing: ['Inbound', 'Verified', 'Advisor Assigned', 'Client'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Compliance Category', fieldKey: 'compliance_category', fieldType: 'dropdown', options: ['RBI', 'SEBI', 'IRDAI', 'Internal'], required: false },
    ],
    version: 1,
  },
  {
    packId: 'education',
    name: 'Education',
    description: 'Configured for schools, universities, coaching institutes, and EdTech companies.',
    departments: [
      { name: 'Academics & Faculty', code: 'ACD' },
      { name: 'Admissions & Counselling', code: 'ADM' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Marketing', code: 'MKT' },
    ],
    designations: [
      { name: 'Admissions Head', departmentName: 'Admissions & Counselling', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.reports.view', 'bd.leads.view', 'crm.deals.view_all'] },
      { name: 'Academic Counsellor', departmentName: 'Admissions & Counselling', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'bd.leads.manage'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Demo Lecture', 'Principal Interview', 'Offer', 'Joined'],
      hrms: ['Onboarding', 'Active Term', 'Sabbatical', 'Relieved'],
      bd: ['Enquiry', 'Counselling Done', 'Demo Attended', 'Enrolled'],
      crm: ['School Outreach', 'Proposal', 'Pilot', 'Signed'],
      marketing: ['Webinar', 'Lead', 'Counselled', 'Admitted'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Academic Session', fieldKey: 'academic_session', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'real_estate',
    name: 'Real Estate',
    description: 'Built for developers, property brokerages, channel partners, and facility management.',
    departments: [
      { name: 'Property Sales', code: 'SLS' },
      { name: 'Channel Partners', code: 'CHP' },
      { name: 'Project Operations', code: 'PRJ' },
      { name: 'Marketing', code: 'MKT' },
    ],
    designations: [
      { name: 'Sales Director', departmentName: 'Property Sales', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.reports.view', 'crm.deals.view_all', 'crm.quotations.approve'] },
      { name: 'Site Sales Executive', departmentName: 'Property Sales', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'bd.leads.manage', 'crm.deals.manage'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Interview', 'Offer', 'Joined'],
      hrms: ['Induction', 'Active', 'Exited'],
      bd: ['Enquiry', 'Site Visit Scheduled', 'Site Visited', 'Token Paid'],
      crm: ['Qualified Buyer', 'Cost Sheet Shared', 'Booking Done', 'Registered'],
      marketing: ['Portal Lead', 'Verified', 'Site Visit', 'Booked'],
    },
    suggestedCustomFields: [
      { moduleKey: 'crm', label: 'RERA Project ID', fieldKey: 'rera_project_id', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'logistics',
    name: 'Logistics',
    description: 'Organized for 3PL operators, freight forwarders, fleet management, and warehousing.',
    departments: [
      { name: 'Fleet & Dispatch', code: 'FLT' },
      { name: 'Warehouse Operations', code: 'WHS' },
      { name: 'Key Accounts & BD', code: 'BD' },
      { name: 'Human Resources', code: 'HR' },
    ],
    designations: [
      { name: 'Hub Manager', departmentName: 'Warehouse Operations', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.reports.view', 'hrms.leave.approve'] },
      { name: 'Dispatch Coordinator', departmentName: 'Fleet & Dispatch', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.edit', 'shared.documents.upload'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Verification', 'Interview', 'Joined'],
      hrms: ['Onboarding', 'Active', 'Exited'],
      bd: ['RFQ', 'Lane Pricing', 'Trial Run', 'Contract Signed'],
      crm: ['Lead', 'Rate Card Sent', 'Negotiation', 'Active Client'],
      marketing: ['Inbound', 'Qualified', 'Quoted', 'Converted'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Hub City', fieldKey: 'hub_city', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'hospitality',
    name: 'Hospitality',
    description: 'Crafted for hotels, resorts, QSR chains, travel agencies, and event venues.',
    departments: [
      { name: 'Front Office & Guest Ops', code: 'OPS' },
      { name: 'Food & Beverage', code: 'FNB' },
      { name: 'Corporate Sales & Events', code: 'SLS' },
      { name: 'Human Resources', code: 'HR' },
    ],
    designations: [
      { name: 'Property Manager', departmentName: 'Front Office & Guest Ops', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.reports.view', 'hrms.leave.approve'] },
      { name: 'Events Coordinator', departmentName: 'Corporate Sales & Events', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'crm.deals.manage'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Trial Shift', 'GM Interview', 'Joined'],
      hrms: ['Induction', 'Active', 'Exited'],
      bd: ['Corporate Enquiry', 'Venue Tour', 'Proposal', 'Booked'],
      crm: ['Event Lead', 'Banquet Quote', 'Advance Paid', 'Completed'],
      marketing: ['Campaign', 'Enquiry', 'Confirmed Booking'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Property Location', fieldKey: 'property_location', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'professional_services',
    name: 'Professional Services',
    description: 'Ideal for legal firms, consulting practices, architecture studios, and creative agencies.',
    departments: [
      { name: 'Client Delivery', code: 'DLV' },
      { name: 'Business Development', code: 'BD' },
      { name: 'People & Culture', code: 'HR' },
      { name: 'Finance & Legal', code: 'FIN' },
    ],
    designations: [
      { name: 'Practice Lead', departmentName: 'Client Delivery', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.documents.view', 'shared.reports.view'] },
      { name: 'Consultant', departmentName: 'Client Delivery', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.edit', 'shared.documents.upload'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Case Study', 'Partner Interview', 'Offer', 'Joined'],
      hrms: ['Onboarding', 'Active', 'Alumni'],
      bd: ['Intro Call', 'Scoping', 'Proposal', 'Engagement Signed'],
      crm: ['Discovery', 'Proposal Sent', 'SOW Review', 'Retainer Won'],
      marketing: ['Content Lead', 'Consultation', 'Client'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Practice Area', fieldKey: 'practice_area', fieldType: 'text', required: false },
    ],
    version: 1,
  },
  {
    packId: 'other',
    name: 'Other / General Business',
    description: 'Clean general-purpose starter structure ready to customize for any industry.',
    departments: [
      { name: 'Operations', code: 'OPS' },
      { name: 'Human Resources', code: 'HR' },
      { name: 'Sales & Marketing', code: 'SLS' },
      { name: 'Finance & Admin', code: 'FIN' },
    ],
    designations: [
      { name: 'Department Manager', departmentName: 'Operations', templateType: 'Manager', visibilityScope: 'department', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.tasks.edit', 'shared.documents.view', 'shared.reports.view'] },
      { name: 'Team Member', departmentName: 'Operations', templateType: 'Executive', visibilityScope: 'own', permissions: ['shared.tasks.view', 'shared.tasks.create', 'shared.documents.view'] },
    ],
    modulePipelines: {
      ats: ['Applied', 'Screening', 'Interview', 'Offer', 'Joined'],
      hrms: ['Onboarding', 'Active', 'Exited'],
      bd: ['New', 'Contacted', 'Qualified', 'Converted'],
      crm: ['Lead', 'Proposal', 'Negotiation', 'Won', 'Lost'],
      marketing: ['Captured', 'Engaged', 'Qualified', 'Converted'],
    },
    suggestedCustomFields: [
      { moduleKey: 'shared', label: 'Branch / Office', fieldKey: 'branch_office', fieldType: 'text', required: false },
    ],
    version: 1,
  },
];

export function getIndustryPackById(packId: string): IndustryPackTemplate {
  return INDUSTRY_PACKS.find((p) => p.packId === packId) || INDUSTRY_PACKS[INDUSTRY_PACKS.length - 1];
}

export function getAtsDefaultsForIndustryPack(packId: string): {
  requirementTypes: ('IT' | 'Non-IT')[];
  defaultRequirementType: 'IT' | 'Non-IT';
  priorities: ('High' | 'Medium' | 'Low')[];
  statuses: ('Open' | 'On Hold' | 'Closed')[];
  engagementTypes: ('Full-Time' | 'Contract' | 'Contract-to-Hire' | 'Part-Time')[];
} {
  const isItPrimary = packId === 'it_services_staffing' || packId === 'banking_finance';
  return {
    requirementTypes: ['IT', 'Non-IT'],
    defaultRequirementType: isItPrimary ? 'IT' : 'Non-IT',
    priorities: ['High', 'Medium', 'Low'],
    statuses: ['Open', 'On Hold', 'Closed'],
    engagementTypes: ['Full-Time', 'Contract', 'Contract-to-Hire', 'Part-Time'],
  };
}

export const DEFAULT_ATS_PIPELINE_STAGES: readonly string[] = [
  'Submitted',
  'Client Review',
  'Shortlisted',
  'Interview Scheduled',
  'Interview Round 1',
  'Interview Round 2',
  'Final Round',
  'Selected',
  'Offer Released',
  'Offer Accepted',
  'Joined',
];

export const ATS_OUTCOME_STAGES: readonly string[] = [
  'Rejected',
  'On Hold',
  'Dropped Out',
];

export function getDefaultAtsPipelineStages(_packId?: string): {
  pipelineStages: string[];
  outcomeStages: string[];
} {
  return {
    pipelineStages: [...DEFAULT_ATS_PIPELINE_STAGES],
    outcomeStages: [...ATS_OUTCOME_STAGES],
  };
}

export function getHrmsDefaultsForIndustryPack(packId: string): {
  defaultProbationDays: number;
  defaultBranchName: string;
  onboardingTasks: { title: string; ownerRole: 'HR' | 'IT' | 'Admin' | 'Manager' | 'Employee'; dueOffsetDays: number }[];
  offboardingTasks: { title: string; ownerRole: 'HR' | 'IT' | 'Admin' | 'Manager' | 'Employee'; dueOffsetDays: number }[];
  welcomeNote: string;
} {
  const isIt = packId === 'it_services_staffing' || packId === 'banking_finance';
  const isMfg = packId === 'manufacturing' || packId === 'logistics';
  const isHealth = packId === 'healthcare';

  return {
    defaultProbationDays: isIt ? 90 : isMfg ? 180 : 90,
    defaultBranchName: isMfg ? 'Head Office / Plant 1' : isHealth ? 'Main Facility' : 'Head Office',
    onboardingTasks: [
      { title: 'Submit ID proof, education, and bank/PAN details', ownerRole: 'Employee', dueOffsetDays: 2 },
      { title: 'Verify KYC documents and issue employee ID', ownerRole: 'HR', dueOffsetDays: 3 },
      { title: isIt ? 'Provision email, laptop, and workspace tools' : 'Provision work email and access badge', ownerRole: 'IT', dueOffsetDays: 1 },
      { title: isMfg ? 'Complete plant safety & shift induction' : isHealth ? 'Verify clinical credentials & compliance' : 'Complete company policy orientation', ownerRole: 'HR', dueOffsetDays: 5 },
      { title: 'Seat allocation and ID card handover', ownerRole: 'Admin', dueOffsetDays: 2 },
      { title: 'Assign reporting goals and first-week check-in', ownerRole: 'Manager', dueOffsetDays: 7 },
    ],
    offboardingTasks: [
      { title: 'Knowledge transfer and active task handover', ownerRole: 'Manager', dueOffsetDays: -3 },
      { title: 'Revoke email, SSO, and application access', ownerRole: 'IT', dueOffsetDays: 0 },
      { title: 'Collect laptop, access card, and company assets', ownerRole: 'Admin', dueOffsetDays: 0 },
      { title: 'Complete exit interview feedback form', ownerRole: 'Employee', dueOffsetDays: -1 },
      { title: 'Final settlement & relieving letter approval', ownerRole: 'HR', dueOffsetDays: 7 },
    ],
    welcomeNote: 'Welcome to the team! Please complete your checklist tasks and upload required joining documents within your first week.',
  };
}

export function getBdDefaultsForIndustryPack(_packId?: string): {
  designations: {
    name: string;
    departmentName: string;
    templateType: 'Executive' | 'Team Lead' | 'Manager';
    visibilityScope: 'own' | 'team' | 'department';
    permissions: string[];
  }[];
  defaultDailyCallTarget: number;
} {
  return {
    defaultDailyCallTarget: 40,
    designations: [
      {
        name: 'BD Executive',
        departmentName: 'Business Development',
        templateType: 'Executive',
        visibilityScope: 'own',
        permissions: ['bd.leads.view', 'bd.leads.work', 'bd.leads.manage'],
      },
      {
        name: 'BD Team Lead',
        departmentName: 'Business Development',
        templateType: 'Team Lead',
        visibilityScope: 'team',
        permissions: [
          'bd.leads.view',
          'bd.leads.work',
          'bd.leads.manage',
          'bd.leads.upload',
          'bd.leads.reassign',
          'bd.team.view',
        ],
      },
      {
        name: 'BD Manager',
        departmentName: 'Business Development',
        templateType: 'Manager',
        visibilityScope: 'department',
        permissions: [
          'bd.leads.view',
          'bd.leads.work',
          'bd.leads.manage',
          'bd.leads.upload',
          'bd.leads.reassign',
          'bd.leads.export',
          'bd.team.view',
          'bd.targets.manage',
        ],
      },
    ],
  };
}

export function getCrmDefaultsForIndustryPack(packId: string): {
  pipelines: { name: string; isDefault: boolean; stages: { name: string; probabilityPct: number; isWon?: boolean; isLost?: boolean }[] }[];
  lostReasons: string[];
  territories: string[];
  defaultMaxDiscountPct: number;
  designations: {
    name: string;
    departmentName: string;
    templateType: 'Executive' | 'Team Lead' | 'Manager';
    visibilityScope: 'own' | 'team' | 'department';
    permissions: string[];
  }[];
} {
  const pack = getIndustryPackById(packId);
  const packStages = pack.modulePipelines?.crm?.length
    ? pack.modulePipelines.crm
    : ['Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost'];

  const normalizedStages = packStages.map((name, idx) => {
    const low = name.toLowerCase();
    const isWon = low.includes('won') || low.includes('closed won') || low.includes('completed') || low.includes('paid') || low.includes('booked');
    const isLost = low.includes('lost');
    if (isWon) return { name, probabilityPct: 100, isWon: true };
    if (isLost) return { name, probabilityPct: 0, isLost: true };
    const stepPct = Math.min(85, Math.max(10, Math.round(((idx + 1) / Math.max(1, packStages.length - 1)) * 85)));
    return { name, probabilityPct: stepPct };
  });

  if (!normalizedStages.some((s) => s.isWon)) {
    normalizedStages.push({ name: 'Closed Won', probabilityPct: 100, isWon: true });
  }
  if (!normalizedStages.some((s) => s.isLost)) {
    normalizedStages.push({ name: 'Closed Lost', probabilityPct: 0, isLost: true });
  }

  return {
    defaultMaxDiscountPct: 10,
    lostReasons: [
      'Price / Budget too high',
      'Chose competitor',
      'Requirement postponed',
      'No decision / Unresponsive',
      'Product or scope mismatch',
      'Other',
    ],
    territories: ['North India', 'South India', 'West India', 'East India'],
    pipelines: [
      {
        name: 'New Business',
        isDefault: true,
        stages: normalizedStages,
      },
      {
        name: 'Renewals & Expansion',
        isDefault: false,
        stages: [
          { name: 'Upcoming Renewal', probabilityPct: 30 },
          { name: 'Review & Quote', probabilityPct: 60 },
          { name: 'Negotiation', probabilityPct: 80 },
          { name: 'Renewed (Won)', probabilityPct: 100, isWon: true },
          { name: 'Churned (Lost)', probabilityPct: 0, isLost: true },
        ],
      },
    ],
    designations: [
      {
        name: 'Sales Representative',
        departmentName: 'Sales & Marketing',
        templateType: 'Executive',
        visibilityScope: 'own',
        permissions: [
          'crm.leads.view', 'crm.leads.create', 'crm.leads.edit',
          'crm.contacts.view', 'crm.contacts.create', 'crm.contacts.edit',
          'crm.accounts.view', 'crm.accounts.create', 'crm.accounts.edit',
          'crm.deals.view', 'crm.deals.create', 'crm.deals.edit',
          'crm.quotes.view', 'crm.quotes.create', 'crm.quotes.edit',
          'crm.invoices.view',
        ],
      },
      {
        name: 'Sales Team Lead',
        departmentName: 'Sales & Marketing',
        templateType: 'Team Lead',
        visibilityScope: 'team',
        permissions: [
          'crm.leads.view', 'crm.leads.create', 'crm.leads.edit',
          'crm.contacts.view', 'crm.contacts.create', 'crm.contacts.edit',
          'crm.accounts.view', 'crm.accounts.create', 'crm.accounts.edit',
          'crm.deals.view', 'crm.deals.create', 'crm.deals.edit',
          'crm.quotes.view', 'crm.quotes.create', 'crm.quotes.edit',
          'crm.invoices.view', 'crm.reports.view',
        ],
      },
      {
        name: 'Sales Manager',
        departmentName: 'Sales & Marketing',
        templateType: 'Manager',
        visibilityScope: 'department',
        permissions: [
          'crm.leads.view', 'crm.leads.create', 'crm.leads.edit',
          'crm.contacts.view', 'crm.contacts.create', 'crm.contacts.edit',
          'crm.accounts.view', 'crm.accounts.create', 'crm.accounts.edit',
          'crm.deals.view', 'crm.deals.create', 'crm.deals.edit',
          'crm.quotes.view', 'crm.quotes.create', 'crm.quotes.edit',
          'crm.invoices.view', 'crm.invoices.create', 'crm.invoices.edit',
          'crm.products.manage', 'crm.targets.manage', 'crm.reports.view',
          'crm.export', 'crm.discount.approve',
        ],
      },
    ],
  };
}

/**
 * Phase 6 Digital Marketing defaults generated from the company's selected industry pack.
 * Seeds lifecycle stages, starter lead scoring rules, and Marketing designations (never demo leads).
 */
export function getMarketingDefaultsForIndustryPack(packId?: string) {
  const pack = INDUSTRY_PACKS.find((p) => p.packId === packId) || INDUSTRY_PACKS[0];
  return {
    packName: pack.name,
    lifecycleStages: [
      'New',
      'Contacted',
      'Engaged',
      'Marketing Qualified',
      'Sales Qualified',
      'Converted',
      'Lost',
    ] as const,
    hotLeadScoreThreshold: 60,
    firstResponseSlaMinutes: 60,
    starterScoringRules: [
      { name: 'Business / decision-maker title', category: 'profile_fit' as const, field: 'designation', operator: 'contains' as const, value: 'head', points: 25 },
      { name: 'Company name provided', category: 'profile_fit' as const, field: 'companyName', operator: 'exists' as const, value: 'true', points: 15 },
      { name: 'DPDP consent granted', category: 'profile_fit' as const, field: 'dpdpConsentGranted', operator: 'equals' as const, value: 'true', points: 10 },
      { name: 'Opened 2+ emails', category: 'engagement' as const, field: 'emailOpenedCount', operator: 'gte' as const, value: '2', points: 15 },
      { name: 'Clicked an email link', category: 'engagement' as const, field: 'emailClickedCount', operator: 'gte' as const, value: '1', points: 25 },
      { name: 'Inactive for 14+ days', category: 'inactivity' as const, field: 'daysInactive', operator: 'gte' as const, value: '14', points: -15 },
    ],
    designations: [
      {
        name: 'Marketing Executive',
        departmentName: 'Sales & Marketing',
        templateType: 'Executive' as const,
        visibilityScope: 'own' as const,
        permissions: [
          'marketing.leads.view',
          'marketing.leads.create',
          'marketing.leads.edit',
          'marketing.campaigns.view',
          'marketing.content.manage',
        ],
      },
      {
        name: 'Marketing Manager',
        departmentName: 'Sales & Marketing',
        templateType: 'Manager' as const,
        visibilityScope: 'department' as const,
        permissions: [
          'marketing.leads.view',
          'marketing.leads.create',
          'marketing.leads.edit',
          'marketing.leads.delete',
          'marketing.forms.manage',
          'marketing.campaigns.view',
          'marketing.campaigns.manage',
          'marketing.sequences.manage',
          'marketing.content.manage',
          'marketing.reports.view',
          'marketing.export',
          'marketing.spend.manage',
        ],
      },
    ],
  };
}

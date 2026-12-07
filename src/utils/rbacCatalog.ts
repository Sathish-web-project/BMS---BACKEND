export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'export'
  | 'assign'
  | 'manage';

export const ALL_PERMISSION_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'assign',
  'manage',
];

export type ModuleSection =
  | 'BMS & CRM'
  | 'Work Management'
  | 'Finance'
  | 'Intelligence'
  | 'Analytics'
  | 'System Administration';

export interface ModuleCatalogItem {
  id: string;
  section: ModuleSection;
  description: string;
  applicableActions: PermissionAction[];
  sensitive?: boolean;
}

export const BMS_MODULE_CATALOG: ModuleCatalogItem[] = [
  // BMS & CRM
  {
    id: 'Client Management',
    section: 'BMS & CRM',
    description: 'Manage client accounts, profiles, contracts, and billing entities',
    applicableActions: ['view', 'create', 'edit', 'delete', 'export', 'assign', 'manage'],
  },
  {
    id: 'Leads',
    section: 'BMS & CRM',
    description: 'Capture, qualify, score, and convert sales leads and enquiries',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage'],
  },
  {
    id: 'Contacts',
    section: 'BMS & CRM',
    description: 'Manage stakeholder contacts, communication logs, and imports',
    applicableActions: ['view', 'create', 'edit', 'delete', 'export', 'assign', 'manage'],
  },
  {
    id: 'Meetings',
    section: 'BMS & CRM',
    description: 'Schedule meetings, invite attendees, record notes, and convert tasks',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage'],
  },
  {
    id: 'Services',
    section: 'BMS & CRM',
    description: 'Configure offered services, packages, and client service proposals',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
  },
  {
    id: 'Portfolio',
    section: 'BMS & CRM',
    description: 'Curate public case studies, project media, and showcase publishing',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
  },
  // Work Management
  {
    id: 'Tasks',
    section: 'Work Management',
    description: 'Create, assign, track, and complete operational and sprint tasks',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage'],
  },
  {
    id: 'Projects',
    section: 'Work Management',
    description: 'Plan delivery timelines, project phases, budgets, and teams',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage'],
  },
  {
    id: 'Project Milestones',
    section: 'Work Management',
    description: 'Manage project phases, sprint deliverables, and sign-off gates',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'assign', 'manage'],
  },
  {
    id: 'Project Documents',
    section: 'Work Management',
    description: 'Upload, review, download, and manage project attachments and specs',
    applicableActions: ['view', 'create', 'edit', 'delete', 'export', 'manage'],
  },
  // Finance
  {
    id: 'Expenses',
    section: 'Finance',
    description: 'Submit expenses, review receipts, and approve reimbursements',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    sensitive: true,
  },
  {
    id: 'Invoice',
    section: 'Finance',
    description: 'Draft, issue, approve, send, and manage customer invoices',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    sensitive: true,
  },
  {
    id: 'Payment',
    section: 'Finance',
    description: 'Record collections, verify payments, and authorize refunds',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    sensitive: true,
  },
  {
    id: 'Receipts',
    section: 'Finance',
    description: 'Generate, inspect, and export official payment receipts',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    sensitive: true,
  },
  {
    id: 'Financial Reports',
    section: 'Finance',
    description: 'Access P&L, cash flow, GST summaries, and financial statements',
    applicableActions: ['view', 'export', 'manage'],
    sensitive: true,
  },
  // Intelligence
  {
    id: 'AI Assistant',
    section: 'Intelligence',
    description: 'Query NEXORA AI workspace intelligence and trigger permitted automations',
    applicableActions: ['view', 'create', 'manage'],
  },
  {
    id: 'Notifications',
    section: 'Intelligence',
    description: 'View deadline alerts, system digests, and notification preferences',
    applicableActions: ['view', 'create', 'edit', 'delete', 'manage'],
  },
  // Analytics
  {
    id: 'Analytics Dashboard',
    section: 'Analytics',
    description: 'Inspect cross-module KPI dashboards and operational insights',
    applicableActions: ['view', 'export', 'manage'],
  },
  {
    id: 'Business Reports',
    section: 'Analytics',
    description: 'Build and export custom revenue, pipeline, and sales reports',
    applicableActions: ['view', 'create', 'export', 'manage'],
  },
  {
    id: 'Performance Reports',
    section: 'Analytics',
    description: 'Review team utilization, SLA velocity, and KPI scorecards',
    applicableActions: ['view', 'export', 'manage'],
  },
  // System Administration
  {
    id: 'Team Management',
    section: 'System Administration',
    description: 'Manage employee directory, attendance, leave, and sensitive HR records',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage'],
    sensitive: true,
  },
  {
    id: 'Designation',
    section: 'System Administration',
    description: 'Define organizational job titles, reporting lines, and department levels',
    applicableActions: ['view', 'create', 'edit', 'delete', 'manage'],
  },
  {
    id: 'Roles & Permission',
    section: 'System Administration',
    description: 'Configure RBAC roles, permission matrices, assignments, and policies',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'assign', 'manage'],
    sensitive: true,
  },
  {
    id: 'Users',
    section: 'System Administration',
    description: 'Provision login accounts, reset credentials, and manage user status',
    applicableActions: ['view', 'create', 'edit', 'delete', 'approve', 'assign', 'manage'],
    sensitive: true,
  },
  {
    id: 'Settings',
    section: 'System Administration',
    description: 'Configure company branding, integrations, billing, and API keys',
    applicableActions: ['view', 'edit', 'manage'],
    sensitive: true,
  },
  {
    id: 'Audit Logs',
    section: 'System Administration',
    description: 'Read-only immutable security, RBAC, and authorization audit trail',
    applicableActions: ['view', 'export'],
    sensitive: true,
  },
];

export type FinancialPermissionKey =
  | 'viewFinancialInfo'
  | 'createExpenses'
  | 'editExpenses'
  | 'approveExpenses'
  | 'viewInvoices'
  | 'createInvoices'
  | 'editInvoices'
  | 'approveInvoices'
  | 'recordPayments'
  | 'verifyPayments'
  | 'manageReceipts'
  | 'exportFinancialReports'
  | 'viewSalaryInfo'
  | 'managePayroll';

export interface FinancialPermissionDef {
  key: FinancialPermissionKey;
  label: string;
  group: 'Overview & Reporting' | 'Expenses' | 'Invoices' | 'Payments & Receipts' | 'Compensation & Payroll';
  description: string;
  restricted: boolean;
}

export const FINANCIAL_PERMISSION_DEFS: FinancialPermissionDef[] = [
  { key: 'viewFinancialInfo', label: 'View Financial Information', group: 'Overview & Reporting', description: 'View revenue summaries, payables, receivables, and financial totals', restricted: false },
  { key: 'exportFinancialReports', label: 'Export Financial Reports', group: 'Overview & Reporting', description: 'Export GST, P&L, cash flow, and ledger datasets to CSV/PDF', restricted: true },
  { key: 'createExpenses', label: 'Create Expenses', group: 'Expenses', description: 'Submit new expense claims and upload receipts', restricted: false },
  { key: 'editExpenses', label: 'Edit Expenses', group: 'Expenses', description: 'Modify pending or draft expense items', restricted: false },
  { key: 'approveExpenses', label: 'Approve Expenses', group: 'Expenses', description: 'Approve or reject submitted expense claims (separated from creator)', restricted: true },
  { key: 'viewInvoices', label: 'View Invoices', group: 'Invoices', description: 'View client invoices, tax breakups, and balance due', restricted: false },
  { key: 'createInvoices', label: 'Create Invoices', group: 'Invoices', description: 'Generate draft client invoices and line items', restricted: false },
  { key: 'editInvoices', label: 'Edit Invoices', group: 'Invoices', description: 'Update invoice line items, terms, and tax details', restricted: false },
  { key: 'approveInvoices', label: 'Approve Invoices', group: 'Invoices', description: 'Authorize final invoice issuance and credit notes', restricted: true },
  { key: 'recordPayments', label: 'Record Payments', group: 'Payments & Receipts', description: 'Log incoming client payments and settlement references', restricted: false },
  { key: 'verifyPayments', label: 'Verify Payments', group: 'Payments & Receipts', description: 'Reconcile bank entries, mark verified, or process refunds', restricted: true },
  { key: 'manageReceipts', label: 'Manage Receipts', group: 'Payments & Receipts', description: 'Issue, regenerate, and manage official receipts', restricted: false },
  { key: 'viewSalaryInfo', label: 'View Salary Information', group: 'Compensation & Payroll', description: 'View employee compensation and CTC structures (Restricted)', restricted: true },
  { key: 'managePayroll', label: 'Manage Payroll', group: 'Compensation & Payroll', description: 'Modify salaries, approve payroll runs, and export compensation (Restricted)', restricted: true },
];

export type RolePermissionMatrix = Record<string, Record<PermissionAction, boolean>>;
export type FinancialPermissionMap = Record<FinancialPermissionKey, boolean>;

export function buildEmptyPermissions(defaultVal = false): RolePermissionMatrix {
  const matrix: RolePermissionMatrix = {};
  for (const mod of BMS_MODULE_CATALOG) {
    const row: Record<PermissionAction, boolean> = {
      view: false,
      create: false,
      edit: false,
      delete: false,
      approve: false,
      export: false,
      assign: false,
      manage: false,
    };
    if (defaultVal) {
      for (const act of mod.applicableActions) {
        row[act] = true;
      }
    }
    matrix[mod.id] = row;
  }
  return matrix;
}

export function buildEmptyFinancialPermissions(defaultVal = false): FinancialPermissionMap {
  return {
    viewFinancialInfo: defaultVal,
    createExpenses: defaultVal,
    editExpenses: defaultVal,
    approveExpenses: defaultVal,
    viewInvoices: defaultVal,
    createInvoices: defaultVal,
    editInvoices: defaultVal,
    approveInvoices: defaultVal,
    recordPayments: defaultVal,
    verifyPayments: defaultVal,
    manageReceipts: defaultVal,
    exportFinancialReports: defaultVal,
    viewSalaryInfo: defaultVal,
    managePayroll: defaultVal,
  };
}

function allowMods(
  modules: string[],
  actions: PermissionAction[],
  base?: RolePermissionMatrix
): RolePermissionMatrix {
  const m = base ? JSON.parse(JSON.stringify(base)) : buildEmptyPermissions(false);
  for (const modName of modules) {
    const def = BMS_MODULE_CATALOG.find((x) => x.id === modName);
    if (!def) continue;
    if (!m[modName]) {
      m[modName] = { view: false, create: false, edit: false, delete: false, approve: false, export: false, assign: false, manage: false };
    }
    for (const act of actions) {
      if (def.applicableActions.includes(act)) {
        m[modName][act] = true;
      }
    }
  }
  return m;
}

export interface RoleTemplateDef {
  id: string;
  name: string;
  category: 'Executive & Administration' | 'Management' | 'Department Roles' | 'Standard Access';
  description: string;
  reportingLevel: string;
  permissions: RolePermissionMatrix;
  financialPermissions: FinancialPermissionMap;
}

const ALL_CRM = ['Client Management', 'Leads', 'Contacts', 'Meetings', 'Services', 'Portfolio'];
const ALL_WORK = ['Tasks', 'Projects', 'Project Milestones', 'Project Documents'];
const ALL_FINANCE = ['Expenses', 'Invoice', 'Payment', 'Receipts', 'Financial Reports'];
const ALL_INTEL_ANALYTICS = ['AI Assistant', 'Notifications', 'Analytics Dashboard', 'Business Reports', 'Performance Reports'];
const ALL_ADMIN = ['Team Management', 'Designation', 'Roles & Permission', 'Users', 'Settings', 'Audit Logs'];

export const ROLE_TEMPLATES: RoleTemplateDef[] = [
  {
    id: 'tpl-super-admin',
    name: 'Super Admin Access',
    category: 'Executive & Administration',
    description: 'Full unrestricted platform, financial, salary, security, and RBAC control',
    reportingLevel: 'Executive',
    permissions: buildEmptyPermissions(true),
    financialPermissions: buildEmptyFinancialPermissions(true),
  },
  {
    id: 'tpl-admin',
    name: 'Administrator Access',
    category: 'Executive & Administration',
    description: 'Full operational administration across CRM, work, HR, and finance with RBAC controls',
    reportingLevel: 'Executive',
    permissions: (() => {
      let m = buildEmptyPermissions(true);
      // Admin can manage operational modules while Super Admin retains ultimate RBAC delete/critical locks
      m['Roles & Permission'].delete = false;
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(true),
      managePayroll: true,
    },
  },
  {
    id: 'tpl-hr',
    name: 'HR Management Access',
    category: 'Management',
    description: 'Manage team directory, designations, user onboarding, attendance, leave, and salary policies',
    reportingLevel: 'Department Head',
    permissions: (() => {
      let m = allowMods(['Team Management', 'Designation', 'Users'], ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage']);
      m = allowMods(['Meetings', 'Tasks', 'Notifications', 'Performance Reports', 'AI Assistant'], ['view', 'create', 'edit', 'export'], m);
      m = allowMods(['Expenses', 'Roles & Permission', 'Audit Logs'], ['view', 'approve'], m);
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(false),
      viewFinancialInfo: true,
      createExpenses: true,
      approveExpenses: true,
      viewSalaryInfo: true,
      managePayroll: true,
    },
  },
  {
    id: 'tpl-finance',
    name: 'Finance Management Access',
    category: 'Management',
    description: 'Full financial lifecycle access: expenses, invoices, payments, receipts, and financial reports',
    reportingLevel: 'Department Head',
    permissions: (() => {
      let m = allowMods(ALL_FINANCE, ['view', 'create', 'edit', 'approve', 'export', 'manage']);
      m = allowMods(['Client Management', 'Contacts', 'Projects', 'Analytics Dashboard', 'Business Reports', 'Notifications', 'AI Assistant'], ['view', 'export'], m);
      m = allowMods(['Team Management'], ['view'], m);
      return m;
    })(),
    financialPermissions: {
      viewFinancialInfo: true,
      createExpenses: true,
      editExpenses: true,
      approveExpenses: true,
      viewInvoices: true,
      createInvoices: true,
      editInvoices: true,
      approveInvoices: true,
      recordPayments: true,
      verifyPayments: true,
      manageReceipts: true,
      exportFinancialReports: true,
      viewSalaryInfo: true,
      managePayroll: false,
    },
  },
  {
    id: 'tpl-project',
    name: 'Project Management Access',
    category: 'Management',
    description: 'Lead delivery teams, milestones, project documents, client comms, and task assignments',
    reportingLevel: 'Department Head',
    permissions: (() => {
      let m = allowMods(ALL_WORK, ['view', 'create', 'edit', 'delete', 'approve', 'export', 'assign', 'manage']);
      m = allowMods(['Client Management', 'Contacts', 'Meetings', 'Services', 'Portfolio'], ['view', 'create', 'edit', 'export', 'assign'], m);
      m = allowMods(['Leads', 'Team Management', 'Designation', 'Analytics Dashboard', 'Performance Reports', 'Notifications', 'AI Assistant'], ['view', 'export'], m);
      m = allowMods(['Expenses', 'Invoice'], ['view', 'create'], m);
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(false),
      viewFinancialInfo: false,
      createExpenses: true,
      editExpenses: true,
      viewInvoices: true,
      createInvoices: true,
    },
  },
  {
    id: 'tpl-sales',
    name: 'Sales Management Access',
    category: 'Management',
    description: 'Manage leads, pipeline deals, client onboarding, meetings, proposals, and sales analytics',
    reportingLevel: 'Department Head',
    permissions: (() => {
      let m = allowMods(['Client Management', 'Leads', 'Contacts', 'Meetings', 'Services'], ['view', 'create', 'edit', 'approve', 'export', 'assign', 'manage']);
      m = allowMods(['Portfolio', 'Tasks', 'Projects', 'Business Reports', 'Analytics Dashboard', 'Notifications', 'AI Assistant'], ['view', 'create', 'export'], m);
      m = allowMods(['Invoice', 'Expenses'], ['view', 'create'], m);
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(false),
      viewFinancialInfo: false,
      createExpenses: true,
      viewInvoices: true,
      createInvoices: true,
    },
  },
  {
    id: 'tpl-developer',
    name: 'Developer Access',
    category: 'Department Roles',
    description: 'Access assigned projects, tasks, milestones, technical documentation, and personal claims',
    reportingLevel: 'Specialist',
    permissions: (() => {
      let m = allowMods(['Tasks', 'Project Milestones', 'Project Documents'], ['view', 'create', 'edit'], buildEmptyPermissions(false));
      m = allowMods(['Projects', 'Meetings', 'Notifications', 'AI Assistant'], ['view', 'edit'], m);
      m = allowMods(['Team Management', 'Designation', 'Portfolio', 'Services'], ['view'], m);
      m = allowMods(['Expenses'], ['view', 'create'], m);
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(false),
      createExpenses: true,
    },
  },
  {
    id: 'tpl-employee',
    name: 'Employee Standard Access',
    category: 'Standard Access',
    description: 'Standard staff access to assigned tasks, meetings, directory, and expense submissions',
    reportingLevel: 'Standard',
    permissions: (() => {
      let m = allowMods(['Tasks', 'Meetings'], ['view', 'create', 'edit']);
      m = allowMods(['Projects', 'Project Documents', 'Contacts', 'Notifications', 'Team Management', 'Designation'], ['view'], m);
      m = allowMods(['Expenses'], ['view', 'create'], m);
      return m;
    })(),
    financialPermissions: {
      ...buildEmptyFinancialPermissions(false),
      createExpenses: true,
    },
  },
  {
    id: 'tpl-readonly',
    name: 'Read Only Access',
    category: 'Standard Access',
    description: 'Restricted guest / auditor view-only access to non-sensitive operational records',
    reportingLevel: 'Guest',
    permissions: allowMods(['Projects', 'Services', 'Portfolio', 'Notifications', 'Analytics Dashboard'], ['view']),
    financialPermissions: buildEmptyFinancialPermissions(false),
  },
];

export interface PredefinedSystemRoleSeed {
  roleCode: string;
  name: string;
  description: string;
  category: 'Executive & Administration' | 'Management' | 'Department Roles' | 'Standard Access';
  roleType: 'System';
  priority: number;
  department: string;
  reportingLevel: string;
  templateId: string;
  status: 'Active';
  permissions: RolePermissionMatrix;
  financialPermissions: FinancialPermissionMap;
}

function fromTemplate(tplId: string, modifier?: (m: RolePermissionMatrix, f: FinancialPermissionMap) => void) {
  const tpl = ROLE_TEMPLATES.find((t) => t.id === tplId) || ROLE_TEMPLATES[ROLE_TEMPLATES.length - 1];
  const permissions: RolePermissionMatrix = JSON.parse(JSON.stringify(tpl.permissions));
  const financialPermissions: FinancialPermissionMap = { ...tpl.financialPermissions };
  if (modifier) modifier(permissions, financialPermissions);
  return { permissions, financialPermissions };
}

export const PREDEFINED_SYSTEM_ROLES: PredefinedSystemRoleSeed[] = [
  // Executive & Administration
  {
    roleCode: 'ROLE-001',
    name: 'Super Admin',
    description: 'Complete unrestricted platform authority across all BMS, Finance, HR, Audit & RBAC controls',
    category: 'Executive & Administration',
    roleType: 'System',
    priority: 100,
    department: 'Management',
    reportingLevel: 'Executive',
    templateId: 'tpl-super-admin',
    status: 'Active',
    ...fromTemplate('tpl-super-admin'),
  },
  {
    roleCode: 'ROLE-002',
    name: 'Admin',
    description: 'Enterprise administration across CRM, work, HR, user provisioning, and finance approvals',
    category: 'Executive & Administration',
    roleType: 'System',
    priority: 95,
    department: 'Management',
    reportingLevel: 'Executive',
    templateId: 'tpl-admin',
    status: 'Active',
    ...fromTemplate('tpl-admin'),
  },
  {
    roleCode: 'ROLE-003',
    name: 'Director',
    description: 'Executive oversight across analytics, approvals, strategic clients, and financial reports',
    category: 'Executive & Administration',
    roleType: 'System',
    priority: 90,
    department: 'Management',
    reportingLevel: 'Executive',
    templateId: 'tpl-admin',
    status: 'Active',
    ...fromTemplate('tpl-admin', (m, f) => {
      m['Roles & Permission'] = { view: true, create: false, edit: false, delete: false, approve: true, export: false, assign: false, manage: false };
      m['Settings'] = { view: true, create: false, edit: false, delete: false, approve: false, export: false, assign: false, manage: false };
      f.managePayroll = false;
    }),
  },
  {
    roleCode: 'ROLE-004',
    name: 'General Manager',
    description: 'Cross-departmental operational leadership, resource allocation, and milestone sign-off',
    category: 'Executive & Administration',
    roleType: 'System',
    priority: 85,
    department: 'Operations',
    reportingLevel: 'Executive',
    templateId: 'tpl-project',
    status: 'Active',
    ...fromTemplate('tpl-project', (m, f) => {
      Object.assign(m, allowMods([...ALL_CRM, ...ALL_WORK, ...ALL_INTEL_ANALYTICS], ['view', 'create', 'edit', 'approve', 'export', 'assign', 'manage'], m));
      m['Expenses'].approve = true;
      m['Team Management'].approve = true;
      m['Audit Logs'].view = true;
      f.viewFinancialInfo = true;
      f.approveExpenses = true;
      f.exportFinancialReports = true;
    }),
  },

  // Management
  {
    roleCode: 'ROLE-005',
    name: 'HR Manager',
    description: 'Manage employee profiles, designations, attendance, leave approvals, and payroll access',
    category: 'Management',
    roleType: 'System',
    priority: 80,
    department: 'HR',
    reportingLevel: 'Department Head',
    templateId: 'tpl-hr',
    status: 'Active',
    ...fromTemplate('tpl-hr'),
  },
  {
    roleCode: 'ROLE-006',
    name: 'Finance Manager',
    description: 'Manage expenses, invoices, payments, receipts, tax compliance, and financial approvals',
    category: 'Management',
    roleType: 'System',
    priority: 80,
    department: 'Finance',
    reportingLevel: 'Department Head',
    templateId: 'tpl-finance',
    status: 'Active',
    ...fromTemplate('tpl-finance'),
  },
  {
    roleCode: 'ROLE-007',
    name: 'Project Manager',
    description: 'Plan and oversee projects, milestones, delivery teams, documents, and client engagements',
    category: 'Management',
    roleType: 'System',
    priority: 78,
    department: 'Management',
    reportingLevel: 'Department Head',
    templateId: 'tpl-project',
    status: 'Active',
    ...fromTemplate('tpl-project'),
  },
  {
    roleCode: 'ROLE-008',
    name: 'Sales Manager',
    description: 'Lead acquisition targets, lead assignment, client proposals, and pipeline forecasting',
    category: 'Management',
    roleType: 'System',
    priority: 78,
    department: 'Sales',
    reportingLevel: 'Department Head',
    templateId: 'tpl-sales',
    status: 'Active',
    ...fromTemplate('tpl-sales'),
  },
  {
    roleCode: 'ROLE-009',
    name: 'Operations Manager',
    description: 'Coordinate workflows, cross-team SLA performance, vendor expenses, and operations reporting',
    category: 'Management',
    roleType: 'System',
    priority: 76,
    department: 'Operations',
    reportingLevel: 'Department Head',
    templateId: 'tpl-project',
    status: 'Active',
    ...fromTemplate('tpl-project', (m, f) => {
      m['Expenses'].approve = true;
      m['Settings'].view = true;
      f.viewFinancialInfo = true;
      f.approveExpenses = true;
    }),
  },
  {
    roleCode: 'ROLE-010',
    name: 'Team Leader',
    description: 'Lead delivery pods, assign sprint tasks, verify milestones, and review deliverables',
    category: 'Management',
    roleType: 'System',
    priority: 70,
    department: 'Development',
    reportingLevel: 'Team Lead',
    templateId: 'tpl-project',
    status: 'Active',
    ...fromTemplate('tpl-developer', (m) => {
      Object.assign(m, allowMods(['Tasks', 'Project Milestones', 'Project Documents', 'Projects'], ['view', 'create', 'edit', 'approve', 'assign'], m));
      m['Meetings'].create = true;
      m['Performance Reports'].view = true;
    }),
  },

  // Department Roles
  {
    roleCode: 'ROLE-011',
    name: 'HR Executive',
    description: 'Coordinate onboarding, employee records, attendance tracking, and interview meetings',
    category: 'Department Roles',
    roleType: 'System',
    priority: 58,
    department: 'HR',
    reportingLevel: 'Specialist',
    templateId: 'tpl-hr',
    status: 'Active',
    ...fromTemplate('tpl-employee', (m, f) => {
      Object.assign(m, allowMods(['Team Management', 'Designation', 'Meetings'], ['view', 'create', 'edit'], m));
      f.viewSalaryInfo = false;
      f.managePayroll = false;
    }),
  },
  {
    roleCode: 'ROLE-012',
    name: 'Accountant',
    description: 'Prepare invoices, record expenses & payments, generate receipts, and maintain ledgers',
    category: 'Department Roles',
    roleType: 'System',
    priority: 60,
    department: 'Finance',
    reportingLevel: 'Specialist',
    templateId: 'tpl-finance',
    status: 'Active',
    ...fromTemplate('tpl-finance', (m, f) => {
      // Accountant prepares entries; approvals reserved for Finance Manager / Admin unless explicitly granted
      m['Expenses'].approve = false;
      m['Invoice'].approve = false;
      m['Payment'].approve = false;
      f.approveExpenses = false;
      f.approveInvoices = false;
      f.verifyPayments = true;
      f.viewSalaryInfo = true;
    }),
  },
  {
    roleCode: 'ROLE-013',
    name: 'Sales Executive',
    description: 'Manage assigned leads, client contacts, discovery meetings, and proposal drafts',
    category: 'Department Roles',
    roleType: 'System',
    priority: 56,
    department: 'Sales',
    reportingLevel: 'Specialist',
    templateId: 'tpl-sales',
    status: 'Active',
    ...fromTemplate('tpl-employee', (m, f) => {
      Object.assign(m, allowMods(['Leads', 'Contacts', 'Client Management', 'Meetings', 'Services'], ['view', 'create', 'edit', 'export'], m));
      m['Invoice'].view = true;
      f.viewInvoices = true;
    }),
  },
  {
    roleCode: 'ROLE-014',
    name: 'Developer',
    description: 'Work on assigned engineering tasks, project milestones, and technical documentation',
    category: 'Department Roles',
    roleType: 'System',
    priority: 52,
    department: 'Development',
    reportingLevel: 'Specialist',
    templateId: 'tpl-developer',
    status: 'Active',
    ...fromTemplate('tpl-developer'),
  },
  {
    roleCode: 'ROLE-015',
    name: 'Designer',
    description: 'Collaborate on UI/UX tasks, project media, portfolio showcases, and client reviews',
    category: 'Department Roles',
    roleType: 'System',
    priority: 52,
    department: 'Design',
    reportingLevel: 'Specialist',
    templateId: 'tpl-developer',
    status: 'Active',
    ...fromTemplate('tpl-developer', (m) => {
      Object.assign(m, allowMods(['Portfolio', 'Services', 'Project Documents'], ['view', 'create', 'edit'], m));
    }),
  },
  {
    roleCode: 'ROLE-016',
    name: 'Project Coordinator',
    description: 'Track project schedules, update milestones, schedule client meetings, and organize files',
    category: 'Department Roles',
    roleType: 'System',
    priority: 55,
    department: 'Management',
    reportingLevel: 'Specialist',
    templateId: 'tpl-project',
    status: 'Active',
    ...fromTemplate('tpl-employee', (m) => {
      Object.assign(m, allowMods(['Projects', 'Project Milestones', 'Project Documents', 'Tasks', 'Meetings', 'Contacts'], ['view', 'create', 'edit', 'assign'], m));
    }),
  },
  {
    roleCode: 'ROLE-017',
    name: 'Customer Support Executive',
    description: 'Handle client queries, service follow-up meetings, contact updates, and support tasks',
    category: 'Department Roles',
    roleType: 'System',
    priority: 50,
    department: 'Operations',
    reportingLevel: 'Specialist',
    templateId: 'tpl-employee',
    status: 'Active',
    ...fromTemplate('tpl-employee', (m) => {
      Object.assign(m, allowMods(['Client Management', 'Contacts', 'Meetings', 'Tasks', 'Services'], ['view', 'create', 'edit'], m));
    }),
  },
  {
    roleCode: 'ROLE-018',
    name: 'Marketing Executive',
    description: 'Manage campaigns, portfolio showcase content, lead sources, and growth analytics',
    category: 'Department Roles',
    roleType: 'System',
    priority: 50,
    department: 'Marketing',
    reportingLevel: 'Specialist',
    templateId: 'tpl-employee',
    status: 'Active',
    ...fromTemplate('tpl-employee', (m) => {
      Object.assign(m, allowMods(['Leads', 'Portfolio', 'Services', 'Analytics Dashboard', 'Business Reports'], ['view', 'create', 'edit', 'export'], m));
    }),
  },

  // Standard Access
  {
    roleCode: 'ROLE-019',
    name: 'Employee',
    description: 'Standard staff portal access for assigned tasks, meetings, directory, and expense claims',
    category: 'Standard Access',
    roleType: 'System',
    priority: 30,
    department: 'Operations',
    reportingLevel: 'Standard',
    templateId: 'tpl-employee',
    status: 'Active',
    ...fromTemplate('tpl-employee'),
  },
  {
    roleCode: 'ROLE-020',
    name: 'Guest / Read Only',
    description: 'Strict view-only guest access with zero write, export, financial, or admin rights',
    category: 'Standard Access',
    roleType: 'System',
    priority: 10,
    department: 'Operations',
    reportingLevel: 'Guest',
    templateId: 'tpl-readonly',
    status: 'Active',
    ...fromTemplate('tpl-readonly'),
  },
];

// Backward-compatible enrichment helper for legacy seeded role names (e.g. "Manager", "HR")
export const LEGACY_ROLE_FALLBACKS: Record<string, Partial<PredefinedSystemRoleSeed>> = {
  Manager: {
    roleCode: 'ROLE-021',
    category: 'Management',
    priority: 75,
    department: 'Management',
    reportingLevel: 'Department Head',
    templateId: 'tpl-project',
    ...fromTemplate('tpl-project'),
  },
  HR: {
    roleCode: 'ROLE-022',
    category: 'Management',
    priority: 75,
    department: 'HR',
    reportingLevel: 'Department Head',
    templateId: 'tpl-hr',
    ...fromTemplate('tpl-hr'),
  },
};

export function normalizeModuleMatrix(rawPerms: any): RolePermissionMatrix {
  const empty = buildEmptyPermissions(false);
  if (!rawPerms || typeof rawPerms !== 'object') return empty;
  for (const mod of BMS_MODULE_CATALOG) {
    const existing = rawPerms[mod.id] || {};
    for (const act of mod.applicableActions) {
      empty[mod.id][act] = Boolean(existing[act]);
    }
  }
  return empty;
}

export function normalizeFinancialPerms(rawFin: any, roleName?: string, perms?: RolePermissionMatrix): FinancialPermissionMap {
  if (rawFin && typeof rawFin === 'object') {
    return {
      viewFinancialInfo: Boolean(rawFin.viewFinancialInfo),
      createExpenses: Boolean(rawFin.createExpenses),
      editExpenses: Boolean(rawFin.editExpenses),
      approveExpenses: Boolean(rawFin.approveExpenses),
      viewInvoices: Boolean(rawFin.viewInvoices),
      createInvoices: Boolean(rawFin.createInvoices),
      editInvoices: Boolean(rawFin.editInvoices),
      approveInvoices: Boolean(rawFin.approveInvoices),
      recordPayments: Boolean(rawFin.recordPayments),
      verifyPayments: Boolean(rawFin.verifyPayments),
      manageReceipts: Boolean(rawFin.manageReceipts),
      exportFinancialReports: Boolean(rawFin.exportFinancialReports),
      viewSalaryInfo: Boolean(rawFin.viewSalaryInfo),
      managePayroll: Boolean(rawFin.managePayroll),
    };
  }
  const seed = PREDEFINED_SYSTEM_ROLES.find((r) => r.name.toLowerCase() === String(roleName || '').toLowerCase());
  if (seed) return { ...seed.financialPermissions };
  const legacy = LEGACY_ROLE_FALLBACKS[String(roleName || '')];
  if (legacy?.financialPermissions) return { ...legacy.financialPermissions };
  // Infer from existing module permissions if migrating an older custom role
  return {
    viewFinancialInfo: Boolean(perms?.Expenses?.view || perms?.Invoice?.view || perms?.Payment?.view),
    createExpenses: Boolean(perms?.Expenses?.create),
    editExpenses: Boolean(perms?.Expenses?.edit),
    approveExpenses: Boolean(perms?.Expenses?.approve),
    viewInvoices: Boolean(perms?.Invoice?.view),
    createInvoices: Boolean(perms?.Invoice?.create),
    editInvoices: Boolean(perms?.Invoice?.edit),
    approveInvoices: Boolean(perms?.Invoice?.approve),
    recordPayments: Boolean(perms?.Payment?.create),
    verifyPayments: Boolean(perms?.Payment?.approve),
    manageReceipts: Boolean(perms?.Payment?.manage || perms?.Payment?.edit),
    exportFinancialReports: Boolean(perms?.['Financial Reports']?.export),
    viewSalaryInfo: false,
    managePayroll: false,
  };
}

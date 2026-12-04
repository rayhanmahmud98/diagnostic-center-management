export const PERMISSIONS = {
  // Dashboard & Search
  DASHBOARD_VIEW: 'dashboard.view',
  SEARCH_GLOBAL: 'search.global',

  // Patients
  PATIENTS_VIEW: 'patients.view',
  PATIENTS_CREATE: 'patients.create',
  PATIENTS_EDIT: 'patients.edit',

  // Doctors & Referrers
  DOCTORS_VIEW: 'doctors.view',
  DOCTORS_MANAGE: 'doctors.manage',

  // Test Catalog & Packages
  CATALOG_VIEW: 'catalog.view',
  CATALOG_MANAGE: 'catalog.manage',

  // Appointments & Visits
  APPOINTMENTS_VIEW: 'appointments.view',
  APPOINTMENTS_MANAGE: 'appointments.manage',
  VISITS_VIEW: 'visits.view',
  VISITS_MANAGE: 'visits.manage',

  // Test Orders
  ORDERS_VIEW: 'orders.view',
  ORDERS_CREATE: 'orders.create',
  ORDERS_CANCEL: 'orders.cancel',
  ORDERS_OVERRIDE_WORKFLOW: 'orders.override_workflow',

  // Billing, Payments & Refunds
  BILLING_VIEW: 'billing.view',
  BILLING_INVOICE: 'billing.invoice',
  BILLING_COLLECT: 'billing.collect',
  BILLING_DISCOUNT: 'billing.discount',
  BILLING_REFUND: 'billing.refund',

  // Samples & Lab Workflow
  SAMPLES_VIEW: 'samples.view',
  SAMPLES_COLLECT: 'samples.collect',
  SAMPLES_RECEIVE: 'samples.receive',
  SAMPLES_REJECT: 'samples.reject',
  LAB_VIEW: 'lab.view',
  LAB_ASSIGN: 'lab.assign',
  LAB_PROCESS: 'lab.process',

  // Results, Verification & Reports
  RESULTS_VIEW: 'results.view',
  RESULTS_ENTER: 'results.enter',
  RESULTS_SUBMIT: 'results.submit',
  RESULTS_VERIFY: 'results.verify',
  RESULTS_AMEND: 'results.amend',
  REPORTS_VIEW: 'reports.view',
  REPORTS_APPROVE: 'reports.approve',
  REPORTS_RELEASE: 'reports.release',
  REPORTS_DELIVER: 'reports.deliver',

  // Inventory & Suppliers
  INVENTORY_VIEW: 'inventory.view',
  INVENTORY_MANAGE: 'inventory.manage',
  INVENTORY_ADJUST: 'inventory.adjust',
  SUPPLIERS_VIEW: 'suppliers.view',
  SUPPLIERS_MANAGE: 'suppliers.manage',

  // Expenses & Financial Reporting
  EXPENSES_VIEW: 'expenses.view',
  EXPENSES_MANAGE: 'expenses.manage',
  FINANCE_VIEW: 'finance.view',
  FINANCE_EXPORT: 'finance.export',

  // Administration, RBAC, Audit, Settings & Operations
  STAFF_VIEW: 'staff.view',
  STAFF_MANAGE: 'staff.manage',
  USERS_MANAGE: 'users.manage',
  ROLES_MANAGE: 'roles.manage',
  SETTINGS_VIEW: 'settings.view',
  SETTINGS_MANAGE: 'settings.manage',
  AUDIT_VIEW: 'audit.view',
  BACKUPS_VIEW: 'backups.view',
  BACKUPS_MANAGE: 'backups.manage',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionDefinition {
  code: PermissionCode;
  module: string;
  description: string;
}

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  { code: PERMISSIONS.DASHBOARD_VIEW, module: 'Dashboard', description: 'View operational and role-aware dashboard metrics' },
  { code: PERMISSIONS.SEARCH_GLOBAL, module: 'Search', description: 'Use global permission-aware search' },
  { code: PERMISSIONS.PATIENTS_VIEW, module: 'Patients', description: 'View patient profiles and clinical history' },
  { code: PERMISSIONS.PATIENTS_CREATE, module: 'Patients', description: 'Register new patients' },
  { code: PERMISSIONS.PATIENTS_EDIT, module: 'Patients', description: 'Update patient demographic and clinical notes' },
  { code: PERMISSIONS.DOCTORS_VIEW, module: 'Doctors', description: 'View doctors and referrers' },
  { code: PERMISSIONS.DOCTORS_MANAGE, module: 'Doctors', description: 'Create and update doctors/referrers' },
  { code: PERMISSIONS.CATALOG_VIEW, module: 'Catalog', description: 'View diagnostic tests, categories, and packages' },
  { code: PERMISSIONS.CATALOG_MANAGE, module: 'Catalog', description: 'Create and configure diagnostic tests and packages' },
  { code: PERMISSIONS.APPOINTMENTS_VIEW, module: 'Appointments', description: 'View scheduled appointments' },
  { code: PERMISSIONS.APPOINTMENTS_MANAGE, module: 'Appointments', description: 'Book, reschedule, and cancel appointments' },
  { code: PERMISSIONS.VISITS_VIEW, module: 'Visits', description: 'View daily patient visits and queue tokens' },
  { code: PERMISSIONS.VISITS_MANAGE, module: 'Visits', description: 'Check in patients and update visit queue status' },
  { code: PERMISSIONS.ORDERS_VIEW, module: 'Orders', description: 'View test orders and status timelines' },
  { code: PERMISSIONS.ORDERS_CREATE, module: 'Orders', description: 'Create test orders for patients' },
  { code: PERMISSIONS.ORDERS_CANCEL, module: 'Orders', description: 'Cancel eligible test orders' },
  { code: PERMISSIONS.ORDERS_OVERRIDE_WORKFLOW, module: 'Orders', description: 'Perform reasoned workflow status overrides' },
  { code: PERMISSIONS.BILLING_VIEW, module: 'Billing', description: 'View invoices, payments, and dues' },
  { code: PERMISSIONS.BILLING_INVOICE, module: 'Billing', description: 'Issue invoices and apply additional charges' },
  { code: PERMISSIONS.BILLING_COLLECT, module: 'Billing', description: 'Post full or partial payments and print receipts' },
  { code: PERMISSIONS.BILLING_DISCOUNT, module: 'Billing', description: 'Apply billing discounts on invoices' },
  { code: PERMISSIONS.BILLING_REFUND, module: 'Billing', description: 'Authorize and process patient refunds' },
  { code: PERMISSIONS.SAMPLES_VIEW, module: 'Samples', description: 'View sample collection queue and tracking logs' },
  { code: PERMISSIONS.SAMPLES_COLLECT, module: 'Samples', description: 'Collect samples and generate specimen labels' },
  { code: PERMISSIONS.SAMPLES_RECEIVE, module: 'Samples', description: 'Receive collected samples into laboratory' },
  { code: PERMISSIONS.SAMPLES_REJECT, module: 'Samples', description: 'Reject samples and trigger recollection' },
  { code: PERMISSIONS.LAB_VIEW, module: 'Laboratory', description: 'View laboratory work queues' },
  { code: PERMISSIONS.LAB_ASSIGN, module: 'Laboratory', description: 'Assign lab tests to technicians' },
  { code: PERMISSIONS.LAB_PROCESS, module: 'Laboratory', description: 'Start and update laboratory processing' },
  { code: PERMISSIONS.RESULTS_VIEW, module: 'Results', description: 'View entered and verified diagnostic results' },
  { code: PERMISSIONS.RESULTS_ENTER, module: 'Results', description: 'Enter draft diagnostic test results' },
  { code: PERMISSIONS.RESULTS_SUBMIT, module: 'Results', description: 'Submit draft results for verification' },
  { code: PERMISSIONS.RESULTS_VERIFY, module: 'Results', description: 'Verify or reject submitted results' },
  { code: PERMISSIONS.RESULTS_AMEND, module: 'Results', description: 'Amend approved/released results with audit trail' },
  { code: PERMISSIONS.REPORTS_VIEW, module: 'Reports', description: 'View diagnostic reports and version history' },
  { code: PERMISSIONS.REPORTS_APPROVE, module: 'Reports', description: 'Approve verified reports for release' },
  { code: PERMISSIONS.REPORTS_RELEASE, module: 'Reports', description: 'Release approved reports' },
  { code: PERMISSIONS.REPORTS_DELIVER, module: 'Reports', description: 'Record report printing, download, and delivery' },
  { code: PERMISSIONS.INVENTORY_VIEW, module: 'Inventory', description: 'View stock items, batches, and alerts' },
  { code: PERMISSIONS.INVENTORY_MANAGE, module: 'Inventory', description: 'Create items and record stock in/out' },
  { code: PERMISSIONS.INVENTORY_ADJUST, module: 'Inventory', description: 'Perform reasoned stock adjustments' },
  { code: PERMISSIONS.SUPPLIERS_VIEW, module: 'Suppliers', description: 'View supplier directory and purchase history' },
  { code: PERMISSIONS.SUPPLIERS_MANAGE, module: 'Suppliers', description: 'Create and update suppliers' },
  { code: PERMISSIONS.EXPENSES_VIEW, module: 'Expenses', description: 'View expense ledger and receipts' },
  { code: PERMISSIONS.EXPENSES_MANAGE, module: 'Expenses', description: 'Record expenses and upload receipts' },
  { code: PERMISSIONS.FINANCE_VIEW, module: 'Finance', description: 'View financial and revenue reports' },
  { code: PERMISSIONS.FINANCE_EXPORT, module: 'Finance', description: 'Export financial and operational reports to Excel/CSV' },
  { code: PERMISSIONS.STAFF_VIEW, module: 'Staff', description: 'View staff profiles and assignments' },
  { code: PERMISSIONS.STAFF_MANAGE, module: 'Staff', description: 'Register and edit staff profiles' },
  { code: PERMISSIONS.USERS_MANAGE, module: 'Users', description: 'Create, activate/deactivate user accounts and reset passwords' },
  { code: PERMISSIONS.ROLES_MANAGE, module: 'RBAC', description: 'Manage roles and granular permission assignments' },
  { code: PERMISSIONS.SETTINGS_VIEW, module: 'Settings', description: 'View diagnostic center configuration' },
  { code: PERMISSIONS.SETTINGS_MANAGE, module: 'Settings', description: 'Update diagnostic center configuration' },
  { code: PERMISSIONS.AUDIT_VIEW, module: 'Audit', description: 'View immutable audit logs' },
  { code: PERMISSIONS.BACKUPS_VIEW, module: 'Operations', description: 'View database backup logs and system health' },
  { code: PERMISSIONS.BACKUPS_MANAGE, module: 'Operations', description: 'Trigger backups and manage retention' },
];

export const ALL_PERMISSION_CODES: PermissionCode[] = PERMISSION_DEFINITIONS.map((p) => p.code);

export const DEFAULT_ROLE_DEFINITIONS: Array<{
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: PermissionCode[];
}> = [
  {
    code: 'super_admin',
    name: 'Super Admin',
    description: 'Full unrestricted administrative and clinical governance access',
    isSystem: true,
    permissions: ALL_PERMISSION_CODES,
  },
  {
    code: 'admin',
    name: 'Admin',
    description: 'Center administration excluding low-level backup/restore overrides unless granted',
    isSystem: true,
    permissions: ALL_PERMISSION_CODES.filter((p) => p !== PERMISSIONS.BACKUPS_MANAGE),
  },
  {
    code: 'manager',
    name: 'Manager',
    description: 'Operational supervision across front desk, lab, inventory, and finance',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.PATIENTS_CREATE, PERMISSIONS.PATIENTS_EDIT,
      PERMISSIONS.DOCTORS_VIEW, PERMISSIONS.DOCTORS_MANAGE,
      PERMISSIONS.CATALOG_VIEW, PERMISSIONS.CATALOG_MANAGE,
      PERMISSIONS.APPOINTMENTS_VIEW, PERMISSIONS.APPOINTMENTS_MANAGE,
      PERMISSIONS.VISITS_VIEW, PERMISSIONS.VISITS_MANAGE,
      PERMISSIONS.ORDERS_VIEW, PERMISSIONS.ORDERS_CREATE, PERMISSIONS.ORDERS_CANCEL,
      PERMISSIONS.BILLING_VIEW, PERMISSIONS.BILLING_INVOICE, PERMISSIONS.BILLING_DISCOUNT, PERMISSIONS.BILLING_REFUND,
      PERMISSIONS.SAMPLES_VIEW, PERMISSIONS.LAB_VIEW, PERMISSIONS.RESULTS_VIEW, PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.SUPPLIERS_VIEW,
      PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.EXPENSES_MANAGE,
      PERMISSIONS.FINANCE_VIEW, PERMISSIONS.FINANCE_EXPORT,
      PERMISSIONS.STAFF_VIEW, PERMISSIONS.AUDIT_VIEW, PERMISSIONS.SETTINGS_VIEW,
    ],
  },
  {
    code: 'receptionist',
    name: 'Receptionist',
    description: 'Patient registration, appointments, visit queue, test orders, and report delivery',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.PATIENTS_CREATE, PERMISSIONS.PATIENTS_EDIT,
      PERMISSIONS.DOCTORS_VIEW, PERMISSIONS.CATALOG_VIEW,
      PERMISSIONS.APPOINTMENTS_VIEW, PERMISSIONS.APPOINTMENTS_MANAGE,
      PERMISSIONS.VISITS_VIEW, PERMISSIONS.VISITS_MANAGE,
      PERMISSIONS.ORDERS_VIEW, PERMISSIONS.ORDERS_CREATE,
      PERMISSIONS.BILLING_VIEW, PERMISSIONS.BILLING_INVOICE,
      PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_DELIVER,
    ],
  },
  {
    code: 'cashier',
    name: 'Cashier',
    description: 'Invoice issuance, payment collection, receipts, and refunds',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.BILLING_VIEW, PERMISSIONS.BILLING_INVOICE, PERMISSIONS.BILLING_COLLECT, PERMISSIONS.BILLING_DISCOUNT, PERMISSIONS.BILLING_REFUND,
      PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.FINANCE_VIEW,
    ],
  },
  {
    code: 'doctor',
    name: 'Doctor',
    description: 'Clinical review of patient history, test results, and verification/approval',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.DOCTORS_VIEW, PERMISSIONS.CATALOG_VIEW,
      PERMISSIONS.ORDERS_VIEW, PERMISSIONS.RESULTS_VIEW, PERMISSIONS.RESULTS_VERIFY,
      PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_APPROVE, PERMISSIONS.REPORTS_RELEASE,
    ],
  },
  {
    code: 'lab_technician',
    name: 'Lab Technician',
    description: 'Sample collection, reception, lab processing, and result entry/submission',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.CATALOG_VIEW, PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.SAMPLES_VIEW, PERMISSIONS.SAMPLES_COLLECT, PERMISSIONS.SAMPLES_RECEIVE, PERMISSIONS.SAMPLES_REJECT,
      PERMISSIONS.LAB_VIEW, PERMISSIONS.LAB_PROCESS,
      PERMISSIONS.RESULTS_VIEW, PERMISSIONS.RESULTS_ENTER, PERMISSIONS.RESULTS_SUBMIT,
      PERMISSIONS.INVENTORY_VIEW,
    ],
  },
  {
    code: 'lab_manager',
    name: 'Lab Manager',
    description: 'Laboratory queue governance, technician assignment, verification, and amendments',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.CATALOG_VIEW, PERMISSIONS.CATALOG_MANAGE,
      PERMISSIONS.ORDERS_VIEW, PERMISSIONS.ORDERS_OVERRIDE_WORKFLOW,
      PERMISSIONS.SAMPLES_VIEW, PERMISSIONS.SAMPLES_COLLECT, PERMISSIONS.SAMPLES_RECEIVE, PERMISSIONS.SAMPLES_REJECT,
      PERMISSIONS.LAB_VIEW, PERMISSIONS.LAB_ASSIGN, PERMISSIONS.LAB_PROCESS,
      PERMISSIONS.RESULTS_VIEW, PERMISSIONS.RESULTS_ENTER, PERMISSIONS.RESULTS_SUBMIT, PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.RESULTS_AMEND,
      PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_APPROVE, PERMISSIONS.REPORTS_RELEASE,
      PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.STAFF_VIEW,
    ],
  },
  {
    code: 'report_verifier',
    name: 'Report Verifier',
    description: 'Result verification, report approval, release, and reasoned amendments',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.RESULTS_VIEW, PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.RESULTS_AMEND,
      PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_APPROVE, PERMISSIONS.REPORTS_RELEASE, PERMISSIONS.REPORTS_DELIVER,
    ],
  },
  {
    code: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Stock items, batch/expiry tracking, stock movements, and suppliers',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.INVENTORY_MANAGE, PERMISSIONS.INVENTORY_ADJUST,
      PERMISSIONS.SUPPLIERS_VIEW, PERMISSIONS.SUPPLIERS_MANAGE,
    ],
  },
  {
    code: 'accountant',
    name: 'Accountant',
    description: 'Financial reporting, billing reconciliation, expenses, and exports',
    isSystem: true,
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.SEARCH_GLOBAL,
      PERMISSIONS.PATIENTS_VIEW, PERMISSIONS.DOCTORS_VIEW,
      PERMISSIONS.BILLING_VIEW, PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.EXPENSES_MANAGE,
      PERMISSIONS.FINANCE_VIEW, PERMISSIONS.FINANCE_EXPORT, PERMISSIONS.AUDIT_VIEW,
    ],
  },
];

export function hasPermission(userPermissions: readonly string[], required: PermissionCode | PermissionCode[]): boolean {
  if (!userPermissions || userPermissions.length === 0) return false;
  if (Array.isArray(required)) {
    return required.some((code) => userPermissions.includes(code));
  }
  return userPermissions.includes(required);
}

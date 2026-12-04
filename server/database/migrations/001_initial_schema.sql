-- Meridian DCMS Initial PostgreSQL 15+ Schema
-- Normalized schema with foreign keys, check constraints, unique constraints, and indexes

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Migration & Sequence Infrastructure
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS id_sequences (
  seq_key TEXT PRIMARY KEY,
  last_value BIGINT NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);

-- 2. RBAC, Users, Staff & Sessions
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS staff_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  employee_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  department TEXT NOT NULL,
  designation TEXT NOT NULL,
  employment_status TEXT NOT NULL DEFAULT 'active'
    CHECK (employment_status IN ('active', 'on_leave', 'resigned', 'terminated')),
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  identifier TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_lookup ON login_attempts(identifier, ip_address, attempted_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_username TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  ip_address TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backup_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename TEXT NOT NULL,
  file_path TEXT NOT NULL,
  size_bytes BIGINT,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'scheduled')),
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- 3. Patients, Doctors & Diagnostic Catalog
CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other', 'undisclosed')),
  date_of_birth DATE,
  age_years INTEGER CHECK (age_years IS NULL OR (age_years >= 0 AND age_years <= 150)),
  phone TEXT NOT NULL,
  email TEXT,
  address TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  blood_group TEXT,
  medical_history TEXT,
  allergies TEXT,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(LOWER(full_name));
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients(phone);
CREATE INDEX IF NOT EXISTS idx_patients_created ON patients(created_at DESC);

CREATE TABLE IF NOT EXISTS doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  license_number TEXT,
  specialization TEXT,
  phone TEXT,
  email TEXT,
  chamber_info TEXT,
  referral_notes TEXT,
  commission_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  commission_type TEXT CHECK (commission_type IN ('percentage', 'fixed') OR commission_type IS NULL),
  commission_value NUMERIC(12, 2) CHECK (commission_value IS NULL OR commission_value >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_doctors_name ON doctors(LOWER(full_name));

CREATE TABLE IF NOT EXISTS test_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS diagnostic_tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES test_categories(id) ON DELETE RESTRICT,
  test_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  specimen_type TEXT NOT NULL,
  preparation_instructions TEXT,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  turnaround_hours INTEGER NOT NULL DEFAULT 24 CHECK (turnaround_hours > 0),
  result_type TEXT NOT NULL CHECK (result_type IN ('numeric', 'text', 'qualitative', 'positive_negative')),
  unit TEXT,
  ref_range_low NUMERIC(12, 4),
  ref_range_high NUMERIC(12, 4),
  ref_range_text TEXT,
  critical_low NUMERIC(12, 4),
  critical_high NUMERIC(12, 4),
  qualitative_options JSONB NOT NULL DEFAULT '[]'::jsonb,
  report_template TEXT NOT NULL DEFAULT 'standard',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_tests_category ON diagnostic_tests(category_id);

CREATE TABLE IF NOT EXISTS test_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  package_price NUMERIC(12, 2) NOT NULL CHECK (package_price >= 0),
  discount_rule_note TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_package_items (
  package_id UUID NOT NULL REFERENCES test_packages(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  PRIMARY KEY (package_id, test_id)
);

-- 4. Appointments, Visits & Test Orders
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_code TEXT NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes > 0 AND duration_minutes <= 480),
  service_summary TEXT,
  requested_test_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_package_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'checked_in', 'completed', 'cancelled', 'no_show')),
  cancellation_reason TEXT,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_scheduled ON appointments(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_code TEXT NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  appointment_id UUID UNIQUE REFERENCES appointments(id) ON DELETE SET NULL,
  visit_type TEXT NOT NULL CHECK (visit_type IN ('appointment', 'walk_in')),
  visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
  token_number INTEGER NOT NULL CHECK (token_number > 0),
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'in_progress', 'completed', 'cancelled')),
  notes TEXT,
  checked_in_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (visit_date, token_number)
);

CREATE INDEX IF NOT EXISTS idx_visits_date_status ON visits(visit_date, status);

CREATE TABLE IF NOT EXISTS test_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  visit_id UUID REFERENCES visits(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent', 'stat')),
  status TEXT NOT NULL DEFAULT 'ordered'
    CHECK (status IN ('ordered', 'sample_collected', 'in_lab', 'processing', 'result_entered', 'verified', 'approved', 'released', 'cancelled')),
  clinical_notes TEXT,
  ordered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ordered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_test_orders_patient ON test_orders(patient_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_orders_status ON test_orders(status, ordered_at DESC);

CREATE TABLE IF NOT EXISTS test_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES test_orders(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES test_packages(id) ON DELETE SET NULL,
  test_name_snapshot TEXT NOT NULL,
  specimen_type_snapshot TEXT NOT NULL,
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  assigned_technician_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  workflow_status TEXT NOT NULL DEFAULT 'sample_waiting'
    CHECK (workflow_status IN (
      'ordered', 'sample_waiting', 'sample_collected', 'sample_received',
      'processing', 'result_entered', 'result_submitted', 'verified',
      'approved', 'released', 'rejected', 'cancelled'
    )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON test_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_workflow ON test_order_items(workflow_status);

CREATE TABLE IF NOT EXISTS order_status_history (
  id BIGSERIAL PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES test_orders(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES test_order_items(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Billing, Invoices, Payments & Refunds
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL UNIQUE REFERENCES test_orders(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  subtotal_amount NUMERIC(12, 2) NOT NULL CHECK (subtotal_amount >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  discount_reason TEXT,
  additional_charges NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (additional_charges >= 0),
  additional_charges_note TEXT,
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  refunded_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  due_amount NUMERIC(12, 2) NOT NULL CHECK (due_amount >= 0),
  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid', 'refunded', 'partially_refunded', 'void')),
  issued_by UUID REFERENCES users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_patient ON invoices(patient_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(payment_status, issued_at DESC);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('test', 'package')),
  test_id UUID REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES test_packages(id) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL,
  reference_number TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at DESC);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_number TEXT NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  refund_method TEXT NOT NULL,
  reason TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  authorized_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  processed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refunds_invoice ON refunds(invoice_id, refunded_at DESC);

-- 6. Sample Collection, Lab Results & Reports
CREATE TABLE IF NOT EXISTS samples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_code TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES test_orders(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  specimen_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'collected', 'received_by_lab', 'rejected', 'recollection_required')),
  collected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  collected_at TIMESTAMPTZ,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  parent_sample_id UUID REFERENCES samples(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_samples_order ON samples(order_id);
CREATE INDEX IF NOT EXISTS idx_samples_status ON samples(status, created_at DESC);

CREATE TABLE IF NOT EXISTS sample_order_items (
  sample_id UUID NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES test_order_items(id) ON DELETE CASCADE,
  PRIMARY KEY (sample_id, order_item_id)
);

CREATE TABLE IF NOT EXISTS sample_events (
  id BIGSERIAL PRIMARY KEY,
  sample_id UUID NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL UNIQUE REFERENCES test_order_items(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES test_orders(id) ON DELETE RESTRICT,
  test_id UUID NOT NULL REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  result_type TEXT NOT NULL CHECK (result_type IN ('numeric', 'text', 'qualitative', 'positive_negative')),
  numeric_value NUMERIC(14, 4),
  text_value TEXT,
  unit_snapshot TEXT,
  ref_range_snapshot TEXT,
  flag TEXT NOT NULL DEFAULT 'normal'
    CHECK (flag IN ('normal', 'low', 'high', 'critical', 'positive', 'negative', 'abnormal')),
  is_critical BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'verified', 'rejected', 'approved', 'amended')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  entered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  entered_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_test_results_order ON test_results(order_id);
CREATE INDEX IF NOT EXISTS idx_test_results_status ON test_results(status);

CREATE TABLE IF NOT EXISTS result_amendments (
  id BIGSERIAL PRIMARY KEY,
  test_result_id UUID NOT NULL REFERENCES test_results(id) ON DELETE RESTRICT,
  version_from INTEGER NOT NULL,
  version_to INTEGER NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  previous_flag TEXT,
  new_flag TEXT,
  reason TEXT NOT NULL,
  amended_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amended_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_number TEXT NOT NULL,
  order_id UUID NOT NULL REFERENCES test_orders(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_amended BOOLEAN NOT NULL DEFAULT FALSE,
  amendment_reason TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'released', 'superseded')),
  snapshot_payload JSONB NOT NULL,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  released_by UUID REFERENCES users(id) ON DELETE SET NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (report_number, version)
);

CREATE INDEX IF NOT EXISTS idx_reports_order ON reports(order_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_reports_patient ON reports(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS report_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES reports(id) ON DELETE RESTRICT,
  delivery_method TEXT NOT NULL
    CHECK (delivery_method IN ('printed', 'downloaded', 'patient_portal', 'email', 'hand_delivered', 'other')),
  status TEXT NOT NULL CHECK (status IN ('attempted', 'confirmed', 'failed')),
  recipient_info TEXT,
  notes TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Suppliers, Inventory & Expenses
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_code TEXT NOT NULL UNIQUE,
  company_name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  products_supplied TEXT,
  outstanding_payable NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (outstanding_payable >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (current_quantity >= 0),
  minimum_stock_level NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (minimum_stock_level >= 0),
  default_supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  expiry_date DATE,
  purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  quantity_received NUMERIC(12, 2) NOT NULL CHECK (quantity_received >= 0),
  quantity_remaining NUMERIC(12, 2) NOT NULL CHECK (quantity_remaining >= 0),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (item_id, batch_number)
);

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  batch_id UUID REFERENCES inventory_batches(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('stock_in', 'stock_out', 'adjustment_in', 'adjustment_out')),
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12, 2) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  reason TEXT NOT NULL,
  reference_note TEXT,
  performed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_tx_item ON inventory_transactions(item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_number TEXT NOT NULL UNIQUE,
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  expense_date DATE NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL,
  description TEXT NOT NULL,
  responsible_staff_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  receipt_original_name TEXT,
  receipt_stored_path TEXT,
  receipt_mime_type TEXT,
  receipt_size_bytes INTEGER CHECK (receipt_size_bytes IS NULL OR receipt_size_bytes >= 0),
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);

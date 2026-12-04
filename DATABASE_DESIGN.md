# Meridian DCMS — PostgreSQL Database Design

## 1. Migration & Schema Strategy
- Engine: **PostgreSQL 15+** via native `pg` driver (`server/database/migrate.ts`).
- Migrations live in `server/database/migrations/` (`001_initial_schema.sql`) and are tracked in `schema_migrations`.
- All monetary columns use `NUMERIC(14, 2)` (never floating point).
- All timestamps use `TIMESTAMPTZ`.

## 2. Sequence & Locking Strategy
- `id_sequences` generates human-readable gap-resistant business codes (`PAT-YYYY-NNNNN`, `ORD-YYYY-NNNNN`, `INV-YYYY-NNNNN`, `SMP-YYYY-NNNNN`, `RPT-YYYY-NNNNN`, `EXP-YYYY-NNNNN`, `PAY-...`, `REF-...`) inside transactions via `INSERT ... ON CONFLICT DO UPDATE`.
- Concurrent invoice payments, refunds, and FEFO batch deductions acquire row-level `FOR UPDATE` locks inside `withTransaction()`.
- Concurrent appointment bookings acquire transaction-scoped `pg_advisory_xact_lock()`.

## 3. Normalized Schema Overview (41 Tables)

### Access Control, Sessions & Governance
- `roles`, `permissions`, `role_permissions`
- `users`, `user_roles`, `staff_profiles`
- `sessions` (HMAC-hashed token ID, CSRF token, expiry, revocation timestamp)
- `login_attempts` (brute-force tracking by username + IP)
- `audit_logs` (append-only actor/action/entity/before/after JSONB log)
- `system_settings`, `backup_runs`, `id_sequences`, `schema_migrations`

### Clinical Directory & Scheduling
- `patients` (unique `patient_code`, demographics, medical notes)
- `doctors` (unique `doctor_code`, specialization, commission/referral metadata)
- `test_categories`, `diagnostic_tests` (numeric/qualitative/text/panel definitions, specimen type, TAT, critical ranges), `test_packages`, `test_package_items`
- `appointments` (slot timestamps, status)
- `visits` (daily walk-in / checked-in queue tokens)

### Orders, Billing, Samples & Reporting
- `test_orders`, `test_order_items`, `order_status_history`
- `invoices`, `invoice_items`, `payments` (unique idempotency key support), `refunds`
- `samples` (specimen barcode/code grouped by specimen type), `sample_order_items`, `sample_events`
- `test_results` (versioned per order item, numeric/text/qualitative/panel JSONB values, auto flags), `result_amendments`
- `reports` (immutable JSONB snapshot + version number + superseding link), `report_deliveries`

### Inventory & Expenses
- `suppliers`, `inventory_items`, `inventory_batches` (lot number, expiry date, quantity remaining), `inventory_transactions`
- `expense_categories`, `expenses` (receipt path stored relative to `DCMS_DATA_DIR/uploads`)

# Meridian DCMS — Local Windows + PostgreSQL 15+ Verification Checklist

Execute these checks in order on your Windows 10/11 Pro or Windows Server host after installing Node.js 22.18+ and PostgreSQL 15+. Do not mark a box `[x]` unless you actually observed the expected outcome.

---

## A. Database Setup & Bootstrap Verification

- [ ] **1. PostgreSQL Service & Connection**
  - **Command (PowerShell)**:
    ```powershell
    Get-Service -Name "*postgresql*"
    $env:PGPASSWORD = "<your_dcms_user_password>"
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U dcms_user -h 127.0.0.1 -p 5432 -d dcms -c "SELECT current_database(), current_user, version();"
    Remove-Item Env:\PGPASSWORD
    ```
  - **Expected Outcome**: Service status is `Running`; `psql.exe` returns `dcms`, `dcms_user`, and PostgreSQL 15+ version string.

- [ ] **2. Database Migration & Idempotency**
  - **Command (PowerShell)**:
    ```powershell
    npm run db:migrate
    npm run db:migrate
    ```
  - **Expected Outcome**: First run prints `Migrations complete: { applied: [ '001_initial_schema.sql' ], skipped: [] }`. Second run prints `applied: []`, `skipped: [ '001_initial_schema.sql' ]` with exit code `0`.

- [ ] **3. Database Seeding & Repeatability**
  - **Command (PowerShell)**:
    ```powershell
    npm run db:seed
    npm run db:seed
    ```
  - **Expected Outcome**: Both runs print `System configuration, permissions, roles, and categories seeded successfully.` with zero duplicate role, permission, or category errors.

- [ ] **4. Admin Account Creation**
  - **Command (PowerShell)**:
    ```powershell
    npm run admin:create -- --username sysadmin --full-name "System Administrator" --email admin@center.local --password "StrongPassword123!"
    ```
  - **Expected Outcome**: Prints `Super Admin "sysadmin" created successfully.` (Running a second time with the same username cleanly rejects with `User "sysadmin" already exists.`)

- [ ] **5. Automated Pre-Flight Checks & Application Startup**
  - **Command (PowerShell)**:
    ```powershell
    npm test
    npm run lint
    npm run build
    npm start
    ```
  - **Expected Outcome**: `npm test` passes 100%, `npm run lint` exits `0`, `npm run build` produces `dist/`, and `npm start` logs `[dcms] Connected to PostgreSQL 127.0.0.1:5432/dcms`. Navigating to `http://localhost:3000/api/v1/ready` returns `{"ok":true,"data":{"ready":true}}`.

---

## B. Authentication, Session & RBAC Verification

- [ ] **6. Login**
  - **Action**: Open `http://localhost:3000`, enter `sysadmin` + password, click **Sign In**.
  - **Expected Outcome**: Redirects to Dashboard; browser DevTools shows `dcms_sid` `HttpOnly` cookie set; `audit_logs` records login event.

- [ ] **7. Session Persistence Across Page Reload**
  - **Action**: Press `F5` / refresh browser on Dashboard and any sub-page.
  - **Expected Outcome**: User remains signed in without redirecting to Sign In.

- [ ] **8. RBAC Permission Enforcement**
  - **Action**: In **Staff & RBAC**, create two restricted staff users: e.g., `cashier1` (`Cashier` role) and `labtech1` (`Lab Technician` role). Sign in as `labtech1`.
  - **Expected Outcome**:
    - Navigation hides Billing, Staff & RBAC, Audit Logs, and Settings & Backups.
    - Calling `Invoke-WebRequest http://localhost:3000/api/v1/admin/settings` with `labtech1`'s session cookie returns HTTP `403`.
    - `labtech1` can enter lab results (`RESULTS_ENTER`) without hitting `403` when `RESULTS_SUBMIT` is disabled, and cannot approve reports (`RESULTS_VERIFY`).

- [ ] **9. Logout & Session Revocation**
  - **Action**: Click **Sign Out** in the sidebar/header, then try reloading or reusing the old `dcms_sid` cookie against `/api/v1/patients`.
  - **Expected Outcome**: Redirects to Sign In; `sessions.revoked_at` is populated in PostgreSQL; old cookie receives HTTP `401`.

---

## C. End-to-End Clinical & Financial Workflow Verification

*(Sign back in as `sysadmin` or appropriately permitted clinical staff.)*

- [ ] **10. Patient Creation**
  - **Action**: Open **Patients -> Register Patient**, fill required fields, submit, and refresh (`F5`).
  - **Expected Outcome**: Patient persists in PostgreSQL with generated `PAT-...` patient code and appears in patient search and history drawer.

- [ ] **11. Appointment Creation & Check-In**
  - **Action**: Open **Doctors** (add/verify an active doctor), then **Appointments -> Book Appointment** for the patient, then click **Check In**.
  - **Expected Outcome**: Appointment moves to `checked_in`, creates a `visits` record for today (`CURRENT_DATE`), and assigns an incrementing daily token number.

- [ ] **12. Test Order Creation**
  - **Action**: Open **Catalog** (ensure at least 2 diagnostic tests exist with reference ranges, e.g. Hemoglobin and Glucose), then open **Test Orders -> New Test Order**, select the patient and 2 tests, and submit.
  - **Expected Outcome**: Order created (`ORD-...`) with 2 `test_order_items`, accurate item prices, and an initial unpaid invoice linked to the order.

- [ ] **13. Invoice & Discount Verification**
  - **Action**: Open **Billing**, locate the generated invoice, apply an eligible discount, and verify subtotal, discount, and net total.
  - **Expected Outcome**: Invoice totals match exact decimal math; `due_amount` equals net payable.

- [ ] **14. Partial Payment**
  - **Action**: Record a payment for 50% of the invoice total and print/view receipt.
  - **Expected Outcome**: `payment_status` changes to `partial`, `paid_amount` reflects 50%, `due_amount` equals remaining 50%, payment receipt renders cleanly.

- [ ] **15. Refund Processing**
  - **Action**: On a paid/partially paid invoice, record a refund smaller than or equal to `paid_amount - refunded_amount` with a reason; also test attempting a refund larger than collected.
  - **Expected Outcome**: Valid refund succeeds, updates `refunded_amount` and `payment_status`; over-refund is rejected with HTTP `400`/`422`; refunded history stays immutable.

- [ ] **16. Sample Collection**
  - **Action**: Open **Samples**, locate pending items for the order, assign/collect sample.
  - **Expected Outcome**: Specimen code (`SMP-...` from `system_settings`) assigned, status moves `waiting -> collected -> received_by_lab`.

- [ ] **17. Specimen Rejection & Recollection**
  - **Action**: Reject one collected sample with a rejection reason (e.g., hemolyzed), then trigger recollection and mark recollected.
  - **Expected Outcome**: Original specimen records `rejected` + reason; new recollection sample record created (`recollection_required` -> `collected` -> `received_by_lab`) using configured `sample_prefix`; history preserved.

- [ ] **18. Laboratory Result Entry**
  - **Action**: Open **Laboratory**, enter out-of-range numeric result (e.g., abnormal/critical value) and normal/text values for the order items, and submit for verification.
  - **Expected Outcome**: Abnormal/critical flags (`high`, `low`, `critical_high`, `critical_low`) evaluate accurately against configured reference ranges; status transitions to `result_submitted`.

- [ ] **19. Result Verification & Amendment**
  - **Action**: Open **Reports**, approve/verify the submitted results as an authorized verifier (`RESULTS_VERIFY`), then verify amending a verified result requires a reason and preserves prior history.
  - **Expected Outcome**: Results transition to `approved`; amendment updates active value with reason logged in `order_status_history` and `audit_logs`.

- [ ] **20. Report Generation & Printing**
  - **Action**: Generate/open final diagnostic report for the completed order and trigger **Print Report** (`Ctrl+P` / Print Preview).
  - **Expected Outcome**: Displays patient demographics, order/sample codes, test names, units, reference ranges, abnormal flags, verifier/doctor signature block, and center footer cleanly in print layout.

---

## D. Operations, Inventory, Finance & Audit Verification

- [ ] **21. Inventory Stock-In**
  - **Action**: Open **Inventory**, create a supplier & reagent item, and record **Stock In** with batch number, expiry date, quantity (`10`), and unit cost.
  - **Expected Outcome**: Batch created in `inventory_batches`; item `current_quantity` increases by `10`; `inventory_transactions` logs `stock_in`.

- [ ] **22. Inventory FEFO Stock-Out**
  - **Action**: Add a second batch with an earlier expiry date (quantity `5`), then record **Stock Out** of quantity `7`. Also verify attempting stock-out exceeding total stock fails cleanly.
  - **Expected Outcome**: Earlier-expiring batch deducts all `5` first, newer batch deducts `2` (FEFO order); over-deduction throws error atomically without partial deduction.

- [ ] **23. Expenses & Receipt Upload**
  - **Action**: Open **Expenses**, record an expense under a seeded category with a PDF/PNG/JPEG receipt attachment, then click **View Receipt**.
  - **Expected Outcome**: Expense created (`EXP-...`); file saved inside `<DCMS_DATA_DIR>\uploads\`; clicking View Receipt streams the uploaded file inline.

- [ ] **24. Financial Reconciliation**
  - **Action**: Open **Finance** for today's date range and export Excel/CSV report.
  - **Expected Outcome**: Total billed, collected cash, refunds, outstanding due, expenses, and net operating balance reconcile exactly with Billing payments/refunds and Expenses created above; `.xlsx` downloads cleanly.

- [ ] **25. Audit Logs**
  - **Action**: Open **Audit Logs** and filter/search for recent actions (`patient.`, `payment.`, `backup.`, `expense.`).
  - **Expected Outcome**: Immutable audit entries exist with actor username, action, entity type/ID, timestamp, and metadata.

---

## E. Backup & Restore Verification

- [ ] **26. Manual In-App Backup (`pg_dump.exe`)**
  - **Action**: Open **Settings & Backups** -> click **Run pg_dump Backup**.
  - **Expected Outcome**: Status shows `succeeded`, non-zero file size appears in `<DCMS_DATA_DIR>\backups\dcms-backup-*.dump`, and row appears in `backup_runs` table.

- [ ] **27. Automated Windows Scheduled Backup Task**
  - **Command (Administrator PowerShell)**:
    ```powershell
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\register-backup-task.ps1 -BackupTime "02:00" -RetentionDays 30
    Start-ScheduledTask -TaskName "MeridianDCMS-NightlyBackup"
    Start-Sleep -Seconds 5
    Get-ScheduledTaskInfo -TaskName "MeridianDCMS-NightlyBackup" | Select-Object LastRunTime, LastTaskResult
    Get-Content "C:\MeridianDCMS\data\logs\scheduled-backup.log" -Tail 20
    ```
  - **Expected Outcome**: `LastTaskResult` is `0`; `scheduled-backup.log` shows `[INFO] Scheduled Meridian DCMS backup completed successfully.`; new `.dump` file appears in `backups\`; Settings & Backups table shows a `scheduled` `succeeded` run.

- [ ] **28. Restore Into Separate Test Database (`pg_restore.exe`)**
  - **Command (PowerShell — replace `<latest_backup.dump>` with filename from step 26/27)**:
    ```powershell
    $env:PGPASSWORD = "<your_dcms_user_password>"
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "DROP DATABASE IF EXISTS dcms_restore_test;"
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "CREATE DATABASE dcms_restore_test OWNER dcms_user;"
    & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U dcms_user -d dcms_restore_test --no-owner "C:\MeridianDCMS\data\backups\<latest_backup.dump>"
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U dcms_user -h 127.0.0.1 -p 5432 -d dcms_restore_test -c "SELECT (SELECT COUNT(*) FROM patients) AS patients, (SELECT COUNT(*) FROM invoices) AS invoices, (SELECT COUNT(*) FROM test_orders) AS orders, (SELECT COUNT(*) FROM audit_logs) AS audits;"
    Remove-Item Env:\PGPASSWORD
    ```
  - **Expected Outcome**: `pg_restore.exe` completes with exit code `0` and row counts in `dcms_restore_test` match live `dcms` database. Clean up test DB afterwards (`DROP DATABASE dcms_restore_test;`) when satisfied.

# LID Heart Center Management System — Backup & Restore Operations Guide

## 1. Architecture & Integrity Controls

All manual, CLI, and scheduled backups invoke the unified runner (`server/utils/backupRunner.ts`):

- **Archive Format**: PostgreSQL custom compressed format (`pg_dump -Fc`), written to `<DCMS_DATA_DIR>/backups/dcms-backup-<timestamp>.dump`.
- **Pre-Flight Checks**: Ensures `<DCMS_DATA_DIR>/backups` exists, verifies free disk space exceeds `MIN_BACKUP_FREE_BYTES` (default 32 MB), and blocks overlapping concurrent backups.
- **Automatic Archive Verification**: Immediately after `pg_dump` completes, `verifyBackupArchive()` validates non-zero file size and runs `pg_restore --list <file>` to ensure the custom archive header and TOC entries are readable before marking the run `succeeded`. Incomplete or corrupt archives are deleted automatically.
- **Auditability**: Every run logs a record in `backup_runs` and an immutable entry in `audit_logs` (`backup.succeeded` / `backup.failed`), with passwords redacted from error messages.
- **Retention Pruning**: `pruneOldBackups()` removes `dcms-backup-*.dump` archives older than `BACKUP_RETENTION_DAYS` while always keeping at least the newest valid `.dump` archive.

> **Important:** `pg_dump` backs up the **PostgreSQL database only**. Uploaded expense receipts stored in `<DCMS_DATA_DIR>/uploads/` must also be backed up regularly via filesystem snapshot, `rsync`, or Windows backup.

---

## 2. Triggering Backups

### A. In-App Manual Backup
Sign in with `backups.manage` permission -> **Settings & Backups** -> click **Run pg_dump Backup**.

### B. CLI Backup (Windows PowerShell or Ubuntu Bash)
```bash
npm run db:backup -- --trigger=manual
```

### C. OS-Level Automated Scheduling (Recommended for Production)
- **Windows Server / Windows 10/11 Pro**:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\windows\register-backup-task.ps1 -BackupTime "02:00" -RetentionDays 30
  ```
- **Hostinger Ubuntu 24.04 VPS**: Use the `lid-dcms-backup.timer` systemd unit documented in [`HOSTINGER_VPS_DEPLOYMENT.md`](./HOSTINGER_VPS_DEPLOYMENT.md).

### D. Optional In-Process Scheduler (`AUTO_BACKUP_ENABLED=true`)
For single-process deployments without OS Task Scheduler/cron access, set `AUTO_BACKUP_ENABLED=true` and `AUTO_BACKUP_HOUR=2` (0..23 local server hour) in `.env`. The server checks every 15 minutes while running and executes one daily `scheduled` backup once the target hour is reached. Note that an OS-level scheduler remains more reliable across process restarts.

---

## 3. Non-Destructive Restore Verification (Staging / Test Database)

Always test backup readability by restoring into a separate test database first.

### Ubuntu / Linux
```bash
sudo -u postgres psql -c "DROP DATABASE IF EXISTS dcms_restore_test;"
sudo -u postgres psql -c "CREATE DATABASE dcms_restore_test OWNER dcms_user;"
PGPASSWORD='<db_password>' pg_restore \
  -h 127.0.0.1 -p 5432 -U dcms_user \
  -d dcms_restore_test --no-owner \
  /var/lib/lid-dcms/data/backups/<backup-file.dump>

PGPASSWORD='<db_password>' psql -h 127.0.0.1 -U dcms_user -d dcms_restore_test \
  -c "SELECT (SELECT COUNT(*) FROM patients) AS patients, (SELECT COUNT(*) FROM test_orders) AS orders, (SELECT COUNT(*) FROM invoices) AS invoices, (SELECT COUNT(*) FROM audit_logs) AS audits;"
```

### Windows PowerShell
```powershell
$env:PGPASSWORD = "<db_password>"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "DROP DATABASE IF EXISTS dcms_restore_test;"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "CREATE DATABASE dcms_restore_test OWNER dcms_user;"
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U dcms_user -d dcms_restore_test --no-owner "C:\MeridianDCMS\data\backups\<backup-file.dump>"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U dcms_user -h 127.0.0.1 -p 5432 -d dcms_restore_test -c "SELECT (SELECT COUNT(*) FROM patients) AS patients, (SELECT COUNT(*) FROM test_orders) AS orders, (SELECT COUNT(*) FROM invoices) AS invoices, (SELECT COUNT(*) FROM audit_logs) AS audits;"
Remove-Item Env:\PGPASSWORD
```

Clean up `dcms_restore_test` once verified (`DROP DATABASE dcms_restore_test;`).

---

## 4. Full Production Disaster Recovery

1. **Stop the application server** so no writes occur during restoration:
   - Ubuntu: `sudo systemctl stop lid-dcms`
   - Windows: `nssm stop MeridianDCMS`
2. **Take a safety snapshot** of the current database/data directory if anything is still recoverable.
3. **Restore PostgreSQL**:
   ```bash
   PGPASSWORD='<db_password>' pg_restore \
     -h 127.0.0.1 -p 5432 -U dcms_user -d dcms \
     --clean --if-exists \
     /var/lib/lid-dcms/data/backups/<backup-file.dump>
   ```
   *(On Windows, use `pg_restore.exe` with the same flags.)*
4. **Restore uploaded files** into `<DCMS_DATA_DIR>/uploads/` with proper ownership/permissions.
5. **Run migrations** in case the application binary is newer than the archive (`npm run db:migrate`).
6. **Start the application server** and confirm `/api/v1/ready` returns `{"ok":true,"data":{"ready":true}}`, then verify login, recent patient records, and receipt attachments.

# Meridian Diagnostic Center Management System (DCMS)

A full-stack, locally deployable Diagnostic Center Management System built with React 19, TypeScript, Express, and PostgreSQL 15+.

---

## Windows 10/11 Pro & Windows Server Deployment Guide

All commands below use **Windows PowerShell**. Do not use Linux shell syntax on Windows hosts.

### 1. Required Software Installation

Install on the target Windows host:
- **Node.js 22.18+ LTS** (`v22.x` recommended)
  ```powershell
  winget install OpenJS.NodeJS.LTS
  ```
  Verify in a new PowerShell window:
  ```powershell
  node -v
  npm -v
  ```
- **PostgreSQL 15+ (16 or 17 recommended)** — see Step 2.
- *(Optional for Production Windows Service & LAN HTTPS)*:
  - **NSSM** (`winget install NSSM.NSSM`) for running Meridian DCMS as an auto-restarting Windows service.
  - **Caddy** (`winget install CaddyServer.Caddy`) or **IIS + ARR** for LAN TLS (`https://`) termination.

### 2. PostgreSQL Installation & Service Verification

1. Install PostgreSQL 15+ (e.g., PostgreSQL 16 via official EnterpriseDB Windows installer or `winget`):
   ```powershell
   winget install PostgreSQL.PostgreSQL.16
   ```
   During setup, set a strong `postgres` superuser password and keep port `5432`.
2. Confirm the PostgreSQL Windows service is running:
   ```powershell
   Get-Service -Name "*postgresql*" | Select-Object Name, Status, StartType
   ```
   If stopped, start it from an elevated PowerShell prompt:
   ```powershell
   Start-Service -Name "postgresql-x64-16"
   ```
3. Verify the PostgreSQL client binaries folder (for example `C:\Program Files\PostgreSQL\16\bin`):
   ```powershell
   Test-Path "C:\Program Files\PostgreSQL\16\bin\psql.exe"
   Test-Path "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe"
   Test-Path "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe"
   ```

### 3. Database User Creation

Open PowerShell and run `psql.exe` as `postgres` (replace `YourStrongDbPassword!` with your actual password):

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "CREATE USER dcms_user WITH PASSWORD 'YourStrongDbPassword!';"
```

### 4. Database Creation

Create the `dcms` database owned by `dcms_user`:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "CREATE DATABASE dcms OWNER dcms_user ENCODING 'UTF8';"
```

Verify `dcms_user` can connect:

```powershell
$env:PGPASSWORD = "YourStrongDbPassword!"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U dcms_user -h 127.0.0.1 -p 5432 -d dcms -c "SELECT version();"
Remove-Item Env:\PGPASSWORD
```

### 5. Environment Configuration (`.env`)

1. Create an external data folder outside the application source tree:
   ```powershell
   New-Item -ItemType Directory -Path "C:\MeridianDCMS\data" -Force | Out-Null
   ```
2. Copy `.env.example` to `.env` inside the project directory:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Generate a 48-byte hex `SESSION_SECRET`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
4. Edit `.env` (leave Windows paths **unquoted** so `dotenv` never interprets backslash escape characters):
   ```ini
   NODE_ENV=development
   PORT=3000
   BIND_HOST=0.0.0.0
   FRONTEND_URL=http://localhost:3000
   TRUST_PROXY=false
   COOKIE_SECURE=false

   SESSION_SECRET=<paste_generated_96_char_hex_secret>

   PGHOST=127.0.0.1
   PGPORT=5432
   PGDATABASE=dcms
   PGUSER=dcms_user
   PGPASSWORD=YourStrongDbPassword!
   PGSSL=disable
   PGPOOL_MAX=20

   DCMS_DATA_DIR=C:\MeridianDCMS\data
   AUTO_BACKUP_ENABLED=false
   AUTO_BACKUP_HOUR=2
   BACKUP_RETENTION_DAYS=30
   MIN_BACKUP_FREE_BYTES=33554432
   PG_BIN_DIR=C:\Program Files\PostgreSQL\16\bin
   ```

> **Important for LAN HTTP vs HTTPS:** Keep `COOKIE_SECURE=false` when accessing over plain HTTP on a local LAN (`http://<server-ip>:3000`). Set `COOKIE_SECURE=true` and `TRUST_PROXY=true` only when serving behind HTTPS (`https://`).

### 6. Dependency Installation

```powershell
npm install
```

### 7. Database Migration

Apply SQL migrations (`server/database/migrations/001_initial_schema.sql`):

```powershell
npm run db:migrate
```

Running `npm run db:migrate` again is safe and idempotent; already-applied migrations are checksum-verified and skipped.

### 8. Database Seeding

Seed the 56 permissions, 11 preset roles, default diagnostic test categories, expense categories, and default system settings:

```powershell
npm run db:seed
```

Running `npm run db:seed` multiple times is safe (`ON CONFLICT DO NOTHING` / `ON CONFLICT DO UPDATE`) and does not duplicate records or overwrite customized settings/permissions.

### 9. Admin Account Creation

Create the initial Super Administrator account non-interactively in PowerShell (or interactively by omitting flags):

```powershell
npm run admin:create -- --username sysadmin --full-name "System Administrator" --email admin@center.local --password "StrongPassword123!"
```

Alternatively, launch the app and complete the **Initial Super Admin Setup** screen in the browser when `users` is empty.

### 10. Development Startup

Start Express + Vite middleware in development mode:

```powershell
npm run dev
```

Open `http://localhost:3000` and verify `/api/v1/ready` returns `{"ok":true,"data":{"ready":true}}`.

### 11. Production Build

Build the frontend production assets into `dist/` and verify TypeScript:

```powershell
npm run lint
npm run build
```

### 12. Production Startup & Windows Service

1. Update `.env` for production:
   ```ini
   NODE_ENV=production
   ```
   *(Ensure `SESSION_SECRET` is at least 32 characters; production mode rejects missing/short secrets.)*
2. Test foreground startup in PowerShell:
   ```powershell
   npm start
   ```
3. Register as an auto-restarting Windows Service using **NSSM** (run PowerShell as Administrator; replace paths if different):
   ```powershell
   nssm install MeridianDCMS "C:\Program Files\nodejs\node.exe" "--import tsx server.ts"
   nssm set MeridianDCMS AppDirectory "C:\MeridianDCMS\app"
   nssm set MeridianDCMS AppStdout "C:\MeridianDCMS\data\logs\service-stdout.log"
   nssm set MeridianDCMS AppStderr "C:\MeridianDCMS\data\logs\service-stderr.log"
   nssm set MeridianDCMS AppRotateFiles 1
   nssm set MeridianDCMS AppRotateBytes 10485760
   nssm start MeridianDCMS
   ```
4. Allow inbound LAN clients through Windows Defender Firewall (Administrator PowerShell):
   ```powershell
   New-NetFirewallRule -DisplayName "Meridian DCMS (TCP 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
   ```

### 13. Manual & Automated Nightly Backup (`pg_dump.exe`)

Meridian DCMS uses one unified PostgreSQL backup runner (`server/utils/backupRunner.ts`) producing `pg_dump -Fc` custom-format archives in `<DCMS_DATA_DIR>\backups\dcms-backup-<timestamp>.dump` and recording status/audit rows in `backup_runs` and `audit_logs`.

- **In-App Manual Backup**: Sign in with `backups.manage` permission -> **Settings & Backups** -> click **Run pg_dump Backup**.
- **CLI Manual Backup**:
  ```powershell
  npm run db:backup -- --trigger=manual
  ```
- **Automated Nightly Backup via Windows Task Scheduler**:
  The PowerShell runner `scripts\windows\backup-dcms.ps1` invokes `server/database/backup.ts` (`--trigger=scheduled`) without requiring an interactive user logon:
  - Validates disk space against `MIN_BACKUP_FREE_BYTES`.
  - Executes `pg_dump.exe -Fc` using `.env` database settings and `PG_BIN_DIR`.
  - Records `scheduled` run metadata in `backup_runs` + `audit_logs`.
  - Enforces age retention (`BACKUP_RETENTION_DAYS`, default `30`) while always preserving at least the newest valid `.dump` archive.
  - Logs all runs/errors to `<DCMS_DATA_DIR>\logs\scheduled-backup.log` and exits non-zero (`1`) on any failure.

  Register the daily Windows Task Scheduler job (Administrator PowerShell):
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\windows\register-backup-task.ps1 -BackupTime "02:00" -RetentionDays 30
  ```
  Test immediately without waiting until 02:00:
  ```powershell
  Start-ScheduledTask -TaskName "MeridianDCMS-NightlyBackup"
  Get-ScheduledTaskInfo -TaskName "MeridianDCMS-NightlyBackup" | Select-Object LastRunTime, LastTaskResult
  Get-Content "C:\MeridianDCMS\data\logs\scheduled-backup.log" -Tail 25
  ```
  (`LastTaskResult : 0` confirms success; non-zero indicates failure logged in `scheduled-backup.log`.)

### 14. Restore Verification & Disaster Recovery (`pg_restore.exe`)

#### Verify a Backup by Restoring into a Separate Test Database (Safe / Non-Destructive)

```powershell
$env:PGPASSWORD = "YourStrongDbPassword!"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -c "CREATE DATABASE dcms_restore_test OWNER dcms_user;"
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U dcms_user -d dcms_restore_test --no-owner "C:\MeridianDCMS\data\backups\<backup-file.dump>"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U dcms_user -h 127.0.0.1 -p 5432 -d dcms_restore_test -c "SELECT COUNT(*) AS tables FROM information_schema.tables WHERE table_schema='public';"
Remove-Item Env:\PGPASSWORD
```

#### Full Production Restore

1. Stop the Meridian DCMS service (`nssm stop MeridianDCMS` or `Stop-Service MeridianDCMS`).
2. Restore the PostgreSQL archive:
   ```powershell
   $env:PGPASSWORD = "YourStrongDbPassword!"
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U dcms_user -d dcms --clean --if-exists "C:\MeridianDCMS\data\backups\<backup-file.dump>"
   Remove-Item Env:\PGPASSWORD
   ```
3. Restore uploaded receipt files into `<DCMS_DATA_DIR>\uploads\`.
4. Start Meridian DCMS (`nssm start MeridianDCMS`) and verify `http://localhost:3000/api/v1/ready`.

### 15. Windows Troubleshooting

| Symptom | Likely Cause | Resolution |
| :--- | :--- | :--- |
| Sign-in shows **PostgreSQL database connection unavailable** (`/api/v1/ready` returns `503`) | PostgreSQL service stopped, wrong `PGPASSWORD`, or database `dcms` not created | Check `Get-Service *postgresql*`, verify `.env` credentials with `psql.exe`, run `npm run db:migrate` & `npm run db:seed`, then click **Retry Connection**. |
| Backup fails with `ENOENT` / `pg_dump.exe` not found | PostgreSQL `bin` directory not in Windows `PATH` and `PG_BIN_DIR` unset/wrong | Set unquoted `PG_BIN_DIR=C:\Program Files\PostgreSQL\16\bin` in `.env` and restart the app. |
| Server exits immediately in production (`NODE_ENV=production`) | `SESSION_SECRET` missing or shorter than 32 characters | Generate a 96-char hex secret (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) and set `SESSION_SECRET=` in `.env`. |
| Users logged out / session rejected over LAN HTTP (`http://192.168.x.x:3000`) | `COOKIE_SECURE=true` enabled without HTTPS | Set `COOKIE_SECURE=false` in `.env` for plain LAN HTTP, or deploy Caddy/IIS HTTPS in front with `COOKIE_SECURE=true` and `TRUST_PROXY=true`. |
| Scheduled backup Task Scheduler returns non-zero (`0x1`) | Insufficient free disk space, stopped PostgreSQL service, or missing `.env` / `node.exe` | Inspect `C:\MeridianDCMS\data\logs\scheduled-backup.log` and `backup_runs` table for the exact error message. |
| LAN workstations cannot reach `http://<server-ip>:3000` | Windows Firewall blocking port `3000` or `BIND_HOST=127.0.0.1` | Set `BIND_HOST=0.0.0.0` in `.env` and add the inbound TCP `3000` firewall rule. |

---

## Deployment, Security & Operations Guides

- Hostinger Ubuntu 24.04 VPS production deployment (Node 22, PostgreSQL, Nginx HTTPS, UFW, PM2/systemd, cron backup): see [`HOSTINGER_VPS_DEPLOYMENT.md`](./HOSTINGER_VPS_DEPLOYMENT.md).
- Backup verification & disaster recovery (`pg_dump` / `pg_restore`): see [`BACKUP_RESTORE_GUIDE.md`](./BACKUP_RESTORE_GUIDE.md).
- Security review & hardening posture: see [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md).
- Production readiness scorecard & sign-off checklist: see [`PRODUCTION_READINESS_REPORT.md`](./PRODUCTION_READINESS_REPORT.md).
- Automated test suite, typecheck, and build report: see [`TESTING.md`](./TESTING.md).
- Step-by-step live Windows + PostgreSQL verification checklist: see [`LOCAL_POSTGRESQL_VERIFICATION.md`](./LOCAL_POSTGRESQL_VERIFICATION.md).
- Known environment constraints: see [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md).


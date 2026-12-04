# Changelog

## 1.1.0 — Technical Stabilization, Security Hardening & Hostinger VPS Readiness
- **Dependency & Vite Bundle Stabilization**: Upgraded `esbuild` to `^0.28.2` (`npm ls esbuild` exits `0` with no peer dependency conflict against `vite@8.4.0` / `tsx`), replaced `__dirname` in `vite.config.ts` with ESM `import.meta.dirname` (eliminating Vite configLoader warning), added Rolldown manual `codeSplitting` groups, and lazy-loaded all 16 authenticated page routes in `src/App.tsx` (reducing initial `index-*.js` from `1,027.72 kB` to `70.84 kB`).
- **Environment, CORS, CSRF & Session Cookie Hardening**:
  - Updated `server/config/env.ts` and `.env.example` with `CORS_ORIGINS`, `PGSSL` (`disable|require|verify-ca|verify-full`), `PGSSL_CA_PATH`, `ALLOW_EMPTY_PGPASSWORD`, strict numeric range checks, URL validation, placeholder `SESSION_SECRET` rejection, and production `PGPASSWORD` requirement.
  - Updated `server/middleware/auth.ts` (`resolveEffectiveRequestOrigin`, `isOriginAllowed`, `buildClearSessionCookieOptions`) so CSRF checks compare full `scheme://host`, only trust `X-Forwarded-*` when `TRUST_PROXY=true`, and clear cookies with matching flags on logout.
  - Added strict origin-allowlist CORS middleware (`Vary: Origin`, never `*`) and additional security headers (`X-Permitted-Cross-Domain-Policies`, `Permissions-Policy`) in `server/app.ts`.
- **Mandatory Password Change & RBAC/SQL Integrity Fixes**:
  - Enforced non-dismissible password update prompt in `src/components/layout/AppShell.tsx` (calling `refetchSession()`) and blocked mutating clinical requests in `requirePermission` while `mustChangePassword=true`.
  - Fixed PostgreSQL `$4::text` parameter binding in `server/database/create-admin.ts`, switched dynamic SQL intervals in `auth.routes.ts` and `appointments.routes.ts` to `make_interval(...)`, validated patient existence before sequence increments on booking/walk-in, validated role/permission UUIDs in `staff.routes.ts`, and blocked removal of `roles.manage`/`users.manage` from `super_admin`.
- **Upload Magic-Byte Validation & Backup Archive Verification**:
  - Added `verifyUploadMagicBytes` / `assertSafeUploadContent` in `server/utils/fileSafety.ts` and hardened `expenses.routes.ts` download headers (`X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`).
  - Added `verifyBackupArchive` (`pg_restore --list` TOC check), `sanitizeBackupError`, concurrent backup lock (`isBackupRunning()`), and optional in-process daily scheduler (`AUTO_BACKUP_ENABLED`) in `server/utils/backupRunner.ts` and `server.ts`.
- **Tests & Operational Documentation**: Added `server/tests/stabilization-regressions.test.ts` (36 passing tests total) plus `HOSTINGER_VPS_DEPLOYMENT.md`, `BACKUP_RESTORE_GUIDE.md`, `SECURITY_AUDIT.md`, and `PRODUCTION_READINESS_REPORT.md`.

## 1.0.2 — Windows Local Deployment & PostgreSQL Backup Integration
- Fixed Windows CLI entrypoint detection (`server/utils/cliEntry.ts`) for `migrate.ts`, `seed.ts`, and `create-admin.ts` so drive-letter casing differences (`c:\` vs `C:\`) never cause `npm run db:migrate`, `db:seed`, or `admin:create` to exit without executing; made `create-admin.ts` non-TTY safe.
- Fixed Windows `npm run clean` script in `package.json` (replaced POSIX `rm -rf` with cross-platform Node `fs.rmSync`) and added `npm run db:backup`.
- Added `server/utils/pgTools.ts` for `pg_dump.exe` / `pg_restore.exe` resolution across quoted/unquoted `PG_BIN_DIR` and standard `C:\Program Files\PostgreSQL\{18..15}\bin` installs.
- Extracted unified `server/utils/backupRunner.ts` + CLI `server/database/backup.ts` with incomplete archive cleanup and safe retention pruning (`BACKUP_RETENTION_DAYS`, always retaining the newest valid `.dump`).
- Added Windows Task Scheduler automation (`scripts/windows/backup-dcms.ps1` and `scripts/windows/register-backup-task.ps1`), graceful `SIGINT`/`SIGTERM` HTTP/pool shutdown in `server.ts`, complete Windows PowerShell setup guide in `README.md`, and `LOCAL_POSTGRESQL_VERIFICATION.md`.
- Added `server/tests/windows-deploy.test.ts` (25 passing tests total).

## 1.0.1 — Final Readiness & Integrity Audit Fixes
- Mapped PostgreSQL `22P02`, `23502`, and `22001` database errors cleanly to `400`/`422` JSON responses in `errorHandler.ts`.
- Synchronized appointment check-in and walk-in `visit_date` / sequence tokens with PostgreSQL `CURRENT_DATE::text` to prevent timezone-boundary token collisions.
- Scoped billing payment and refund `idempotencyKey` checks to the target invoice and blocked refunds against voided invoices.
- Replaced float comparisons in order cancellation with `decimal.js` and preserved `'refunded'` invoice status when cancelling already-refunded orders.
- Honored configured `sample_prefix` in `system_settings` during sample recollection, logged exact prior `workflow_status` in `order_status_history`, validated non-empty text on non-numeric amendments, cleaned up orphaned receipt uploads on transaction errors, enforced strict FEFO batch remainder validation on stock-out, added cross-platform `pg_dump.exe` resolution, added CLI flags to `create-admin.ts`, and guarded `submitForVerification` by `RESULTS_SUBMIT` permission in `LaboratoryPage.tsx`.
- Added `server/tests/audit-regressions.test.ts` (22 passing tests total) and aligned documentation with actual `.env` configuration.

## 1.0.0 — Initial Integrated Release
- Implemented PostgreSQL 15+ normalized schema (`001_initial_schema.sql`, 41 tables) with migration runner, idempotent seed script, and Super Admin CLI creator.
- Implemented shared domain modules (`shared/permissions.ts`, `shared/finance.ts`, `shared/workflow.ts`, `shared/types.ts`).
- Built 14 Express REST API modules under `/api/v1/*` with PostgreSQL-backed sessions, CSRF origin + token verification, granular RBAC (`requirePermission`), append-only audit logging, `decimal.js` financial integrity, FEFO inventory tracking, ExcelJS financial exports, and `pg_dump` backup support.
- Built 17 clinical, operational, financial, and administrative React 19 + Tailwind CSS v4 pages wired with React Router, TanStack Query, React Hook Form, Zod, and print-ready report/receipt layouts.
- Added automated unit and Express HTTP contract test suite (`server/tests/*.test.ts`) and repository documentation.

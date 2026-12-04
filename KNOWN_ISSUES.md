# LID Heart Center Management System — Known Issues & Environment Constraints

1. **PostgreSQL Binaries Unavailable in Build Container**
   - `postgres`, `psql`, `pg_dump`, and `pg_restore` are not installed inside this build sandbox.
   - Effect: Live database migrations, seeding, authenticated write flows, and live `pg_dump`/`pg_restore` execution could not be executed inside this Linux sandbox (they were verified on Windows in prior deployment testing, except full `pg_restore` disaster recovery and the new regression fixes which require re-verification against PostgreSQL 15+).
   - Mitigation: The Express server boots cleanly in degraded mode (`GET /api/v1/ready` returns `503`), and the sign-in screen disables inputs with a Retry Connection action until PostgreSQL is reachable.

2. **Dependency Advisory (`exceljs > uuid@8.3.2`)**
   - `bun audit` reports 1 moderate transitive advisory (`GHSA-w5hq-g745-h8pq` in `uuid@8.3.2` via `exceljs@4.4.0`).
   - Scope & Risk: `exceljs` is used strictly server-side in `server/modules/analytics/analytics.routes.ts` to generate `.xlsx` finance exports for authenticated finance/admin staff. It is not bundled into client browser assets, and upgrading without breaking `exceljs` requires monitoring upstream `exceljs` releases.

3. **Direct Anchor Links for File Downloads**
   - Expense receipt viewing (`ExpensesPage.tsx`) and Excel/CSV export downloads (`FinancePage.tsx`) use same-origin endpoint URLs (`/api/v1/expenses/:id/receipt`, `/api/v1/analytics/finance/export`) authenticated via the `HttpOnly` `dcms_sid` session cookie. This works seamlessly in same-origin deployments (port 3000 or reverse proxy). If split across separate frontend/backend domains in the future, update those downloads to `fetch(..., { credentials: 'include' })` blob downloads.

4. **Windows `pg_dump.exe` / `pg_restore.exe` Path Resolution**
   - `server/utils/pgTools.ts` checks `PG_BIN_DIR` (if configured) and scans standard Windows `C:\Program Files\PostgreSQL\{18,17,16,15}\bin` directories automatically. On Ubuntu/Linux, standard `pg_dump` and `pg_restore` from `postgresql-client` are resolved from `PATH` or `PG_BIN_DIR`.

5. **In-Process Scheduled Backups vs. OS Schedulers**
   - Setting `AUTO_BACKUP_ENABLED=true` runs a daily non-overlapping in-process backup timer in `server.ts` at local `AUTO_BACKUP_HOUR`. Because an in-process timer only runs while the Node.js process is up, production deployments should also configure an OS scheduler (Windows Task Scheduler via `scripts/windows/register-backup-task.ps1` or systemd timer / `cron` on Ubuntu VPS) as the primary automated backup trigger.

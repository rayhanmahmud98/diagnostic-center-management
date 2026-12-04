# LID Heart Center Management System — Security Audit & Hardening Summary

## 1. Security Posture Overview

This document summarizes the security controls verified and hardened across the LID Heart Center Management System backend and frontend.

### Controls Implemented & Verified

1. **Authentication & Password Hygiene**
   - Passwords are hashed with `bcryptjs` (cost factor 12) and never stored in plaintext or returned in API payloads.
   - Login rate-limiting checks failed attempts in `login_attempts` over a 15-minute sliding window per identifier/IP (`TooManyRequestsError` at 8+ failures).
   - Newly provisioned staff accounts and administrator-triggered password resets set `must_change_password = TRUE`.
   - **Hardened in v1.1.0**: Both the UI (`AppShell.tsx`) and server (`requirePermission`) enforce password rotation before clinical mutations can execute, and `handlePasswordChange` refreshes the active session state immediately upon completion. Changing a password revokes all other active sessions for that user.

2. **Session Cookies, CSRF & CORS**
   - Session tokens are random 32-byte values; PostgreSQL `sessions` stores only the HMAC-SHA256 digest (`hashSessionToken`), keyed by `SESSION_SECRET`.
   - Cookies are `HttpOnly`, with `SameSite`, `Secure`, and `Partitioned` flags dynamically matched on login and logout (`buildSessionCookieOptions` / `buildClearSessionCookieOptions`).
   - Mutating `/api/v1/*` requests (except `/auth/login` and `/auth/bootstrap-admin`) require a valid timing-safe `X-CSRF-Token` header tied to the active session.
   - **Hardened in v1.1.0**:
     - `verifyCsrf` and API CORS middleware use unified `isOriginAllowed(origin, req)` validating full `scheme://host` against `FRONTEND_URL`, `CORS_ORIGINS`, and the effective host.
     - `X-Forwarded-Host` and `X-Forwarded-Proto` are ignored unless `TRUST_PROXY=true` is explicitly configured for a reverse proxy deployment.
     - Disallowed cross-origin requests and preflights return HTTP `403` without reflecting or emitting wildcard (`*`) CORS headers.

3. **Environment & Secret Validation (`server/config/env.ts`)**
   - Production startup (`NODE_ENV=production`) fails fast if `SESSION_SECRET` is under 32 characters, lacks entropy/diversity, or matches common placeholder strings (`change_me`, `placeholder`, `example`, etc.).
   - Production TCP PostgreSQL connections require a non-empty `PGPASSWORD` (unless Unix sockets or explicit `ALLOW_EMPTY_PGPASSWORD=true` are used).
   - `PGSSL` supports `disable`, `require`, `verify-ca`, and `verify-full` with optional `PGSSL_CA_PATH`.
   - Numeric env vars (`PORT`, `PGPORT`, `AUTO_BACKUP_HOUR`, `SESSION_TTL_HOURS`, `PGPOOL_MAX`, `BACKUP_RETENTION_DAYS`) enforce strict bounds.

4. **Authorization (RBAC)**
   - Every clinical, financial, operational, and admin route sits behind `requireAuth` and explicit `requirePermission(...)` checks across 56 granular permissions and 11 seeded roles.
   - **Hardened in v1.1.0**: `staff.routes.ts` validates submitted role/permission UUID existence and blocks removing `roles.manage` or `users.manage` from `super_admin` to prevent irreversible admin lockout.

5. **Database, Transactions & Financial Integrity**
   - All SQL statements use parameterized bindings (`$1, $2...`)—including fixed `$4::text` audit binding in `create-admin.ts` and `make_interval(...)` in `auth.routes.ts` / `appointments.routes.ts`.
   - Financial calculations use `decimal.js` (`shared/finance.ts`) with PostgreSQL row-level `FOR UPDATE` locks and transaction isolation (`withTransaction`) for invoices, payments, refunds, and FEFO inventory stock-outs.
   - PostgreSQL constraint/syntax codes map cleanly to non-leaking `400`/`409`/`422`/`503` responses in `errorHandler.ts`.

6. **File Uploads & Backups**
   - Expense receipt uploads enforce 5 MB limits, MIME allowlist, randomized filenames (`generateSafeStorageFilename`), path confinement (`resolveConfinedPath`), and **magic-byte signature verification** (`verifyUploadMagicBytes` for PDF, PNG, JPEG, WebP).
   - Receipt downloads emit `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
   - `pg_dump` backups execute via `execFile` (no shell interpolation), verify non-empty readable TOC contents via `pg_restore --list`, guard against concurrent backup collisions, and redact credentials from stored/returned error text.

---

## 2. Known Residual Risks & Recommended Production Mitigations

1. **`exceljs > uuid@8.3.2` Advisory (`GHSA-w5hq-g745-h8pq`)**: Present only server-side for admin/finance Excel report export (`analytics.routes.ts`). Monitor upstream `exceljs` for a patched transitive `uuid` dependency.
2. **Public Internet Transport**: Always deploy behind HTTPS (Nginx + Certbot on Ubuntu VPS or Caddy/IIS on Windows) with `TRUST_PROXY=true` and `COOKIE_SECURE=true` so session cookies and credentials are encrypted in transit.
3. **Database Network Isolation**: Keep PostgreSQL listening on `127.0.0.1` (`pg_hba.conf` restricted) and block ports `3000` and `5432` in UFW / Windows Firewall when using a reverse proxy.
4. **Off-Server Backup Copies**: Copy `<DCMS_DATA_DIR>/backups/` and `<DCMS_DATA_DIR>/uploads/` off the host to encrypted remote storage on a daily schedule.

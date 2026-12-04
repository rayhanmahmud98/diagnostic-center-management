# LID Heart Center Management System — Testing & Verification Report

## Automated Test Suite (`npm test`)
Executed command: `npm test` (`tsx --test server/tests/*.test.ts`)

### Covered Suites (36 Tests across 7 Suites)
1. `server/tests/brand.test.ts` (2 tests):
   - Verifies official LID Heart Center brand identity metadata (`shared/brand.ts`), official logo/favicon assets under `public/brand/`, and default system settings.
2. `server/tests/finance.test.ts` (6 tests):
   - Half-up rounding via `decimal.js`
   - Invoice subtotal, discount, additional charges, paid, refunded, due, and status calculation
   - Rejection of invalid quantities, negative prices, discounts exceeding gross, and over-refunds
   - Payment boundary validation against outstanding due
   - Refund boundary validation against net collected funds
   - Net operating balance separating billed revenue from net collected cash minus expenses
3. `server/tests/security-and-api.test.ts` (4 tests):
   - Path-traversal confinement (`resolveConfinedPath`)
   - MIME-safe randomized upload filenames (`generateSafeStorageFilename`)
   - HMAC session token digest verification
   - Real Express HTTP server (`createApp()` over `node:http`): `GET /api/v1/health` (`200`), `GET /api/v1/ready` (`503` when DB unreachable), JSON `404` on unknown API routes, deny-by-default `401` across all 15 protected module endpoints, and `403` on cross-origin CSRF `Origin` mismatch.
4. `server/tests/stabilization-regressions.test.ts` (7 tests):
   - `loadEnvConfig` & `validateSessionSecret`: rejects short/placeholder/low-diversity production `SESSION_SECRET`, empty TCP `PGPASSWORD`, out-of-range numeric settings (`AUTO_BACKUP_HOUR=25`, `PGPORT=70000`), invalid `PGSSL`, and invalid `FRONTEND_URL`; validates `verify-full` SSL & `CORS_ORIGINS`.
   - `isOriginAllowed` & `verifyCsrf`: blocks spoofed `X-Forwarded-Host` / `X-Forwarded-Proto` when `TRUST_PROXY=false`, rejects HTTP/HTTPS scheme mismatches, and honors forwarded headers only when `TRUST_PROXY=true`.
   - `requirePermission` `mustChangePassword` guard: blocks mutating calls (`403`) until temporary password is updated while allowing read-only session checks.
   - Express HTTP CORS allowlist (`OPTIONS`/`GET`): rejects disallowed origins with `403`, reflects only allowlisted origins with `Access-Control-Allow-Credentials: true` (never `*`), and sets `X-Permitted-Cross-Domain-Policies: none` + `X-Content-Type-Options: nosniff`.
   - `verifyUploadMagicBytes` & `assertSafeUploadContent`: accepts genuine PDF, PNG, JPEG, and WebP file headers and rejects spoofed HTML/script uploads.
   - `verifyBackupArchive` & `sanitizeBackupError`: confirms `pg_restore --list` archive readability check and credential redaction.
   - `create-admin.ts` regression assertion confirming distinct `$4::text` SQL parameter binding for `audit_logs.entity_id`.
5. `server/tests/permissions.test.ts` (3 tests):
   - 56 unique permission definitions matching `PERMISSIONS` enum
   - 11 preset role integrity and least-privilege separation checks
   - `hasPermission` single and array-any evaluation
6. `server/tests/windows-deploy.test.ts` (3 tests):
   - Cross-platform `isMainModule` handling Windows drive-letter casing (`c:\...` vs `file:///C:/...`)
   - `resolvePgExecutable` handling `PG_BIN_DIR`, quoted paths, `pg_dump.exe`/`pg_restore.exe`, and `Program Files\PostgreSQL\*` auto-discovery
   - `pruneOldBackups` retention policy keeping newest valid archive and ignoring unrelated files
7. `server/tests/audit-regressions.test.ts` (4 tests):
   - `errorHandler` PostgreSQL error mapping (`22P02` -> 400, `23502`/`22001`/`23514` -> 422, `23505`/`23503` -> 409, `ECONNREFUSED` -> 503), `ZodError`, `AppError`, and sanitized 500 handling
   - `verifyCsrf` direct middleware tests
   - `requirePermission` direct middleware checks (`401`, `403`, and array-any match)
   - Express HTTP deny-by-default `401` verification across 16 mutating (`POST`/`PUT`) routes
8. `server/tests/workflow.test.ts` (5 tests — plus nested subtests totaling 36):
   - Specimen lifecycle state transitions, order item transitions, result verification/approval/amendment transitions, numeric critical/abnormal range boundaries, and aggregate order status derivation.

### Typecheck, Dependency Tree & Production Build
- `npm run lint` (`tsc --noEmit`): Passed with 0 errors across `shared/`, `server/`, and `src/`.
- `npm run build` (`vite build`): Passed with 0 warnings; entry chunk `index-*.js` reduced to ~70.8 kB (`15.88 kB` gzip) and all 16 authenticated routes lazy-loaded (`6.3 kB`–`61.2 kB`).
- `npm ls esbuild`: Exits `0` (`esbuild@0.28.2` deduped cleanly for `vite@8.4.0` and `tsx@4.23.15`).
- Live headless Chromium verification (`http://127.0.0.1:3000` at `1440x900` and `390x844`): Rendered cleanly with 0 console errors and 0 warnings.

## Requires Live PostgreSQL 15+ Execution
- End-to-end authenticated clinical & billing transactions against live PostgreSQL (`login`, `create-admin`, `appointments`, `orders`, `billing`, `samples`, `results`, `inventory`, `expenses` upload/receipt, `finance` export)
- Real `pg_dump` + `pg_restore` backup & disaster recovery verification into a test database (see `BACKUP_RESTORE_GUIDE.md` and `LOCAL_POSTGRESQL_VERIFICATION.md`).

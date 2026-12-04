# Meridian DCMS — System Architecture

## 1. Architectural Overview
Meridian Diagnostic Center Management System (DCMS) is a full-stack, locally deployable clinical and operational platform designed to run on a single host server inside a diagnostic center's local area network (LAN) or Windows Server environment.

```
[ Browser Clients (LAN Workstations) ]
                 │  HTTPS / HTTP + HttpOnly Session Cookie + X-CSRF-Token
                 ▼
[ Express 4.x Server (server.ts, Port 3000) ]
  ├── Security Middleware: Origin CSRF Check, Helmet-style headers, Cookie Session Auth, Granular RBAC
  ├── Static / Vite Layer: Vite dev middleware (dev) or dist/ SPA static bundle (prod)
  └── Modular REST API (/api/v1/*)
        ├── Shared Domain Layer (shared/): Permissions, Decimal.js Finance Rules, Workflow State Machines
        ├── Service/Route Modules (server/modules/*): 14 domain routers
        ├── Audit & File Safety Utilities (server/utils/*)
        └── Native pg Pool & Transactions (server/database/pool.ts)
                 │
                 ▼
[ PostgreSQL 15+ Database ]  +  [ Local Disk Storage (DCMS_DATA_DIR/uploads, backups) ]
```

## 2. Core Layers & Boundaries
- **Frontend (`src/`)**: React 19 + TypeScript SPA styled with Tailwind CSS v4. State synchronization uses `@tanstack/react-query`, form validation uses `react-hook-form` + `zod`, and navigation uses `react-router-dom`. Route guards (`PermissionRoute`) hide inaccessible pages cleanly, while the backend enforces every permission independently.
- **Shared Domain Logic (`shared/`)**:
  - `shared/permissions.ts`: Single source of truth for 56 granular `PERMISSIONS`, 11 preset role templates, and `hasPermission()`.
  - `shared/finance.ts`: `decimal.js`-backed calculations (`ROUND_HALF_UP`, precision 20) for invoice totals, payment/refund validation, and net operating balance (separating billed revenue from net collected cash).
  - `shared/workflow.ts`: Strict state transition validators (`canTransitionSampleStatus`, `canTransitionOrderItemStatus`, `canTransitionResultStatus`), numeric critical/abnormal range flagging, and aggregate order status derivation.
- **Backend API (`server/`)**:
  - `server/config/env.ts`: Validated environment configuration (`PORT`, `PG*`, `DCMS_DATA_DIR`, `SESSION_SECRET`, `BACKUP_PG_DUMP_PATH`).
  - `server/database/pool.ts`: Native `pg` connection pool with `withTransaction()`, atomic `nextSequenceValue()`, and non-crashing `checkDatabaseReadiness()` so the server starts in degraded mode when PostgreSQL is offline.
  - `server/middleware/auth.ts`: HMAC-SHA256 hashed session cookies (`dcms_sid`), sliding session lookup, `requireAuth`, `requirePermission`, and `verifyCsrf` (Origin + per-session CSRF token validation).
  - `server/utils/fileSafety.ts`: Path-traversal confinement (`resolveConfinedPath`) and MIME/size-constrained receipt storage.
  - `server/utils/audit.ts`: Append-only audit logger redacting secret keys (`password`, `token`, `secret`).

## 3. Security & Concurrency Guarantees
- **Authentication & Sessions**: `bcryptjs` (cost 12), account lockout / IP+username login throttling via `login_attempts`, first-run `LOCK TABLE users` atomic bootstrap admin creation, and password change session revocation.
- **CSRF Protection**: State-changing endpoints verify `Origin` against the active host and compare `X-CSRF-Token` via `crypto.timingSafeEqual` (excluding pre-auth `login` and `bootstrap-admin`).
- **Financial & Stock Integrity**: Invoice calculations occur server-side from authoritative DB prices; payments and refunds lock the invoice row (`SELECT ... FOR UPDATE`) and enforce idempotency keys; inventory stock-out uses FEFO batch allocation with row locks.
- **Appointment Conflict Prevention**: Appointment creation/rescheduling uses `pg_advisory_xact_lock` on slot keys to eliminate concurrent double-booking races.

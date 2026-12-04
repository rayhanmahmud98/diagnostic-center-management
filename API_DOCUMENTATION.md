# Meridian DCMS — REST API Documentation

All API endpoints are served under `/api/v1` and return JSON envelopes:
- Success: `{ "ok": true, "data": ... }` (paginated endpoints include `"meta": { "page", "limit", "total", "totalPages" }`)
- Error: `{ "ok": false, "error": { "code": "...", "message": "...", "details"?: ... } }`

State-changing endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) require an authenticated `dcms_sid` HttpOnly cookie, matching `Origin`, and matching `X-CSRF-Token` header (except `POST /auth/login` and `POST /auth/bootstrap-admin`).

## Health & Auth
- `GET /api/v1/health` — Public liveness/database status (`healthy` or `degraded`).
- `GET /api/v1/ready` — Returns `200` when PostgreSQL is reachable, `503` otherwise.
- `GET /api/v1/auth/session` — Returns active user session, DB status, `needsBootstrapAdmin`, and CSRF token.
- `POST /api/v1/auth/bootstrap-admin` — Creates initial Super Admin only when `users` table is empty.
- `POST /api/v1/auth/login` — Authenticates user and sets `dcms_sid` cookie.
- `POST /api/v1/auth/logout` — Revokes active session.
- `POST /api/v1/auth/change-password` — Updates password and revokes other sessions.

## Staff & RBAC (`/api/v1/staff`)
- `GET /`, `POST /`, `PUT /:id` (`staff.view`, `staff.manage`)
- `POST /:id/account`, `PATCH /users/:userId` (`users.manage`)
- `GET /roles`, `POST /roles`, `PUT /roles/:roleId/permissions` (`roles.manage`)

## Patients & Doctors
- `GET /api/v1/patients`, `POST /api/v1/patients`, `GET /api/v1/patients/:id`, `PUT /api/v1/patients/:id` (`patients.view`, `patients.create`, `patients.edit`)
- `GET /api/v1/doctors`, `POST /api/v1/doctors`, `PUT /api/v1/doctors/:id` (`doctors.view`, `doctors.manage`)

## Catalog (`/api/v1/catalog`)
- `GET /categories` (`catalog.view`)
- `GET /tests`, `POST /tests`, `PUT /tests/:id` (`catalog.view`, `catalog.manage`)
- `GET /packages`, `POST /packages`, `PUT /packages/:id` (`catalog.view`, `catalog.manage`)

## Appointments & Visits (`/api/v1/appointments`)
- `GET /`, `POST /`, `POST /:id/reschedule`, `POST /:id/cancel`, `POST /:id/check-in` (`appointments.view`, `appointments.manage`)
- `GET /visits`, `POST /visits/walk-in`, `PATCH /visits/:id/status` (`visits.view`, `visits.manage`)

## Test Orders (`/api/v1/orders`)
- `GET /`, `POST /`, `GET /:id` (`orders.view`, `orders.create`)
- `POST /:id/cancel` (`orders.cancel`)
- `POST /:id/override-workflow` (`orders.override_workflow`)

## Billing (`/api/v1/billing`)
- `GET /invoices`, `GET /invoices/:id` (`billing.view`)
- `PATCH /invoices/:id/adjust` (`billing.discount` / `billing.invoice`)
- `POST /invoices/:id/payments` (`billing.collect`)
- `POST /invoices/:id/refunds` (`billing.refund`)

## Samples & Laboratory (`/api/v1/samples`)
- `GET /`, `POST /:id/collect`, `POST /:id/receive`, `POST /:id/reject` (`samples.*`)
- `GET /lab-queue`, `POST /lab-items/:orderItemId/assign`, `POST /lab-items/:orderItemId/start-processing` (`lab.*`)

## Results & Reports (`/api/v1/results`)
- `POST /order-items/:orderItemId` (`results.enter`, `results.submit`)
- `GET /verification-queue`, `POST /:resultId/verify` (`results.verify`)
- `POST /:resultId/amend` (`results.amend`)
- `GET /reports`, `GET /reports/:reportId` (`reports.view`)
- `POST /reports/orders/:orderId/approve` (`reports.approve`)
- `POST /reports/:reportId/release` (`reports.release`)
- `POST /reports/:reportId/deliveries` (`reports.deliver`)

## Inventory, Expenses, Analytics & Admin
- `/api/v1/inventory`: `GET/POST/PUT /suppliers`, `GET/POST /items`, `POST /stock-in`, `POST /stock-out`, `POST /adjust`, `GET /transactions`
- `/api/v1/expenses`: `GET /categories`, `GET/POST /`, `GET /:id/receipt`
- `/api/v1/analytics`: `GET /dashboard`, `GET /finance/report`, `GET /finance/export` (`.xlsx`/`.csv`), `GET /search`
- `/api/v1/admin`: `GET /audit-logs`, `GET/PUT /settings`, `GET /backups`, `POST /backups/run`

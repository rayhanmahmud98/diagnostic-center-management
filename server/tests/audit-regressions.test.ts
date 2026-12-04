import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../shared/permissions';
import { createApp } from '../app';
import { requirePermission, verifyCsrf } from '../middleware/auth';
import { errorHandler } from '../middleware/errorHandler';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../utils/errors';

function createMockRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      state.body = payload;
      return this;
    },
  } as unknown as Response;
  return { res, state };
}

test('errorHandler maps PostgreSQL constraint & syntax codes cleanly without leaking internals', () => {
  const req = {} as Request;
  const next = (() => {}) as NextFunction;

  // 22P02 invalid UUID -> 400
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '22P02', message: 'invalid input syntax for type uuid: "bad"' }, req, res, next);
    assert.equal(state.statusCode, 400);
    assert.deepEqual(state.body, {
      ok: false,
      error: { code: 'INVALID_IDENTIFIER', message: 'Invalid identifier or parameter format.' },
    });
  }

  // 23502 NOT NULL violation -> 422
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '23502' }, req, res, next);
    assert.equal(state.statusCode, 422);
    assert.equal((state.body as { error: { code: string } }).error.code, 'MISSING_REQUIRED_FIELD');
  }

  // 22001 string too long -> 422
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '22001' }, req, res, next);
    assert.equal(state.statusCode, 422);
    assert.equal((state.body as { error: { code: string } }).error.code, 'VALUE_TOO_LONG');
  }

  // 23505 unique -> 409
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '23505' }, req, res, next);
    assert.equal(state.statusCode, 409);
    assert.equal((state.body as { error: { code: string } }).error.code, 'DUPLICATE_RECORD');
  }

  // 23503 foreign key -> 409
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '23503' }, req, res, next);
    assert.equal(state.statusCode, 409);
    assert.equal((state.body as { error: { code: string } }).error.code, 'REFERENCE_CONSTRAINT');
  }

  // 23514 check -> 422
  {
    const { res, state } = createMockRes();
    errorHandler({ code: '23514' }, req, res, next);
    assert.equal(state.statusCode, 422);
    assert.equal((state.body as { error: { code: string } }).error.code, 'CHECK_CONSTRAINT');
  }

  // ECONNREFUSED -> 503
  {
    const { res, state } = createMockRes();
    errorHandler({ code: 'ECONNREFUSED' }, req, res, next);
    assert.equal(state.statusCode, 503);
    assert.equal((state.body as { error: { code: string } }).error.code, 'DATABASE_UNAVAILABLE');
  }

  // ZodError -> 422
  {
    const parsed = z.object({ amount: z.number().positive() }).safeParse({ amount: -10 });
    assert.equal(parsed.success, false);
    const { res, state } = createMockRes();
    errorHandler(parsed.error, req, res, next);
    assert.equal(state.statusCode, 422);
    assert.equal((state.body as { error: { code: string } }).error.code, 'VALIDATION_ERROR');
  }

  // AppError -> explicit code
  {
    const { res, state } = createMockRes();
    errorHandler(new BadRequestError('Custom bad request'), req, res, next);
    assert.equal(state.statusCode, 400);
    assert.equal((state.body as { error: { message: string } }).error.message, 'Custom bad request');
  }

  // Unknown Error -> 500 without leaking raw message/stack
  {
    const { res, state } = createMockRes();
    const origError = console.error;
    console.error = () => {};
    try {
      errorHandler(new Error('SECRET_DB_PASSWORD_LEAK'), req, res, next);
    } finally {
      console.error = origError;
    }
    assert.equal(state.statusCode, 500);
    assert.equal((state.body as { error: { code: string } }).error.code, 'INTERNAL_ERROR');
    assert.equal(JSON.stringify(state.body).includes('SECRET_DB_PASSWORD_LEAK'), false);
  }
});

test('verifyCsrf enforces origin, exempt paths, auth presence, and timing-safe X-CSRF-Token', () => {
  const res = {} as Response;

  // Safe method GET passes without auth/token
  {
    let captured: unknown = null;
    verifyCsrf({ method: 'GET', headers: {}, baseUrl: '/api/v1', path: '/patients' } as Request, res, (err) => {
      captured = err ?? null;
    });
    assert.equal(captured, null);
  }

  // Exempt mounted login path (/api/v1/auth + /login) passes same-origin POST
  {
    let captured: unknown = null;
    verifyCsrf(
      {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
        baseUrl: '/api/v1/auth',
        path: '/login',
      } as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.equal(captured, null);
  }

  // Missing X-CSRF-Token on authenticated POST returns ForbiddenError
  {
    let captured: unknown = null;
    verifyCsrf(
      {
        method: 'POST',
        headers: { host: 'localhost:3000' },
        baseUrl: '/api/v1',
        path: '/patients',
        auth: {
          sessionIdHash: 'hash',
          csrfToken: 'valid-csrf-token-value',
          user: {
            id: 'u1',
            username: 'admin',
            email: null,
            fullName: 'Admin',
            employeeId: null,
            department: null,
            designation: null,
            roles: [],
            permissions: [],
            mustChangePassword: false,
          },
        },
      } as unknown as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.ok(captured instanceof ForbiddenError);
  }

  // Valid matching X-CSRF-Token passes
  {
    let captured: unknown = null;
    verifyCsrf(
      {
        method: 'POST',
        headers: { host: 'localhost:3000', 'x-csrf-token': 'valid-csrf-token-value' },
        baseUrl: '/api/v1',
        path: '/patients',
        auth: {
          sessionIdHash: 'hash',
          csrfToken: 'valid-csrf-token-value',
          user: {
            id: 'u1',
            username: 'admin',
            email: null,
            fullName: 'Admin',
            employeeId: null,
            department: null,
            designation: null,
            roles: [],
            permissions: [],
            mustChangePassword: false,
          },
        },
      } as unknown as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.equal(captured, null);
  }

  // Unauthenticated non-exempt POST returns UnauthorizedError
  {
    let captured: unknown = null;
    verifyCsrf(
      {
        method: 'POST',
        headers: { host: 'localhost:3000' },
        baseUrl: '/api/v1',
        path: '/patients',
      } as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.ok(captured instanceof UnauthorizedError);
  }
});

test('requirePermission rejects unauthenticated (401), unauthorized (403), and allows permitted requests', () => {
  const res = {} as Response;
  const middleware = requirePermission([PERMISSIONS.BILLING_COLLECT, PERMISSIONS.BILLING_REFUND]);

  // 1. No auth -> UnauthorizedError
  {
    let captured: unknown = null;
    middleware({} as Request, res, (err) => {
      captured = err ?? null;
    });
    assert.ok(captured instanceof UnauthorizedError);
  }

  // 2. Auth without required permission -> ForbiddenError
  {
    let captured: unknown = null;
    middleware(
      {
        auth: {
          sessionIdHash: 'h',
          csrfToken: 't',
          user: {
            id: 'u2',
            username: 'tech',
            email: null,
            fullName: 'Tech',
            employeeId: null,
            department: null,
            designation: null,
            roles: [],
            permissions: [PERMISSIONS.RESULTS_ENTER],
            mustChangePassword: false,
          },
        },
      } as unknown as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.ok(captured instanceof ForbiddenError);
  }

  // 3. Auth with one of required permissions -> passes
  {
    let captured: unknown = null;
    middleware(
      {
        auth: {
          sessionIdHash: 'h',
          csrfToken: 't',
          user: {
            id: 'u3',
            username: 'cashier',
            email: null,
            fullName: 'Cashier',
            employeeId: null,
            department: null,
            designation: null,
            roles: [],
            permissions: [PERMISSIONS.BILLING_COLLECT],
            mustChangePassword: false,
          },
        },
      } as unknown as Request,
      res,
      (err) => {
        captured = err ?? null;
      }
    );
    assert.equal(captured, null);
  }
});

test('Mutating API routes across all modules enforce deny-by-default 401 when unauthenticated', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const mutatingEndpoints: Array<{ method: string; path: string }> = [
      { method: 'POST', path: '/api/v1/patients' },
      { method: 'PUT', path: '/api/v1/patients/00000000-0000-0000-0000-000000000000' },
      { method: 'POST', path: '/api/v1/appointments' },
      { method: 'POST', path: '/api/v1/orders' },
      { method: 'POST', path: '/api/v1/orders/00000000-0000-0000-0000-000000000000/cancel' },
      { method: 'POST', path: '/api/v1/billing/invoices/00000000-0000-0000-0000-000000000000/payments' },
      { method: 'POST', path: '/api/v1/billing/invoices/00000000-0000-0000-0000-000000000000/refunds' },
      { method: 'POST', path: '/api/v1/samples/00000000-0000-0000-0000-000000000000/collect' },
      { method: 'POST', path: '/api/v1/results/order-items/00000000-0000-0000-0000-000000000000' },
      { method: 'POST', path: '/api/v1/results/00000000-0000-0000-0000-000000000000/verify' },
      { method: 'POST', path: '/api/v1/results/00000000-0000-0000-0000-000000000000/amend' },
      { method: 'POST', path: '/api/v1/inventory/stock-out' },
      { method: 'POST', path: '/api/v1/expenses' },
      { method: 'PUT', path: '/api/v1/staff/roles/00000000-0000-0000-0000-000000000000/permissions' },
      { method: 'PUT', path: '/api/v1/admin/settings' },
      { method: 'POST', path: '/api/v1/admin/backups/run' },
    ];

    for (const ep of mutatingEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.path}, got ${res.status}`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { createApp } from '../app';
import { hashSessionToken } from '../middleware/auth';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  generateSafeStorageFilename,
  resolveConfinedPath,
} from '../utils/fileSafety';

test('resolveConfinedPath blocks directory traversal attempts', () => {
  const base = path.resolve('/tmp/dcms-uploads');
  const safe = resolveConfinedPath(base, 'receipt-123.pdf');
  assert.equal(safe, path.join(base, 'receipt-123.pdf'));

  assert.throws(() => resolveConfinedPath(base, '../etc/passwd'));
  assert.throws(() => resolveConfinedPath(base, '../../secret.key'));
  assert.throws(() => resolveConfinedPath(base, '/etc/shadow'));
});

test('generateSafeStorageFilename maps allowed MIME types to safe randomized filenames', () => {
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('application/pdf'), true);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('text/html'), false);

  const generated = generateSafeStorageFilename('../../evil.exe', 'application/pdf');
  assert.match(generated, /^\d+-[a-f0-9]{24}\.pdf$/);
});

test('hashSessionToken produces deterministic SHA-256 HMAC digest distinct from raw token', () => {
  const raw = 'sample_raw_session_token_for_unit_test_123456';
  const h1 = hashSessionToken(raw);
  const h2 = hashSessionToken(raw);
  assert.equal(h1, h2);
  assert.notEqual(h1, raw);
  assert.equal(h1.length, 64);
});

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('Express HTTP contract: health, readiness, JSON 404, deny-by-default 401, and CSRF origin rejection', async () => {
  const srv = await startTestServer();
  try {
    // 1. Health endpoint responds 200 with structured status
    const healthRes = await fetch(`${srv.baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; data: { status: string; database: string } };
    assert.equal(healthJson.ok, true);
    assert.ok(['healthy', 'degraded'].includes(healthJson.data.status));

    // 2. Readiness endpoint returns 503 when PostgreSQL is unavailable (or 200 when connected)
    const readyRes = await fetch(`${srv.baseUrl}/api/v1/ready`);
    assert.ok([200, 503].includes(readyRes.status));
    const readyJson = (await readyRes.json()) as { ok: boolean };
    assert.equal(typeof readyJson.ok, 'boolean');

    // 3. Unknown API route returns JSON 404 (not HTML)
    const notFoundRes = await fetch(`${srv.baseUrl}/api/v1/non-existent-endpoint`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = (await notFoundRes.json()) as { ok: boolean; error: { code: string } };
    assert.equal(notFoundJson.ok, false);
    assert.equal(notFoundJson.error.code, 'NOT_FOUND');

    // 4. Protected module GET routes must deny unauthenticated access with 401
    const protectedEndpoints = [
      '/api/v1/patients',
      '/api/v1/doctors',
      '/api/v1/catalog/tests',
      '/api/v1/appointments',
      '/api/v1/orders',
      '/api/v1/billing/invoices',
      '/api/v1/samples',
      '/api/v1/results/reports',
      '/api/v1/inventory/items',
      '/api/v1/expenses',
      '/api/v1/analytics/dashboard',
      '/api/v1/analytics/finance/report',
      '/api/v1/staff',
      '/api/v1/admin/audit-logs',
      '/api/v1/admin/settings',
    ];

    for (const endpoint of protectedEndpoints) {
      const res = await fetch(`${srv.baseUrl}${endpoint}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated GET ${endpoint}, got ${res.status}`);
      const body = (await res.json()) as { ok: boolean; error: { code: string } };
      assert.equal(body.ok, false);
      assert.equal(body.error.code, 'UNAUTHORIZED');
    }

    // 5. Cross-origin POST must be rejected by CSRF origin check with 403
    const csrfOriginRes = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-attacker.example.com',
      },
      body: JSON.stringify({ username: 'admin', password: 'password123' }),
    });
    assert.equal(csrfOriginRes.status, 403);
    const csrfJson = (await csrfOriginRes.json()) as { ok: boolean; error: { code: string } };
    assert.equal(csrfJson.error.code, 'FORBIDDEN');

    // 6. State-changing endpoint without session returns 401
    const unauthPost = await fetch(`${srv.baseUrl}/api/v1/patients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Test Patient' }),
    });
    assert.equal(unauthPost.status, 401);
  } finally {
    await srv.close();
  }
});

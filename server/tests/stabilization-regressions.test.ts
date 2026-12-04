import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import { PERMISSIONS } from '../../shared/permissions';
import { createApp } from '../app';
import { loadEnvConfig, validateSessionSecret } from '../config/env';
import { isOriginAllowed, requirePermission, verifyCsrf } from '../middleware/auth';
import { sanitizeBackupError, verifyBackupArchive } from '../utils/backupRunner';
import { ForbiddenError } from '../utils/errors';
import { assertSafeUploadContent, verifyUploadMagicBytes } from '../utils/fileSafety';

test('loadEnvConfig enforces production secrets, PGPASSWORD, bounds, SSL modes, and origin URLs', () => {
  const validProdEnv = {
    NODE_ENV: 'production',
    SESSION_SECRET: 'A9x!mP2qR7vL4zK8wT1yB6nC3dF5gH0j',
    PGPASSWORD: 'StrongClinicDbPassword!2026',
    FRONTEND_URL: 'https://clinic.lidheart.org',
    CORS_ORIGINS: 'https://admin.lidheart.org, https://reports.lidheart.org/',
    PGSSL: 'verify-full',
    AUTO_BACKUP_HOUR: '2',
  };

  const cfg = loadEnvConfig(validProdEnv);
  assert.equal(cfg.isProd, true);
  assert.deepEqual(cfg.allowedOrigins, [
    'https://clinic.lidheart.org',
    'https://admin.lidheart.org',
    'https://reports.lidheart.org',
  ]);
  assert.deepEqual(cfg.pg.ssl, { rejectUnauthorized: true });
  assert.equal(cfg.autoBackupHour, 2);

  // Short, placeholder, or low-diversity production secrets rejected
  assert.throws(() => validateSessionSecret('short-secret', true), /at least 32 characters/);
  assert.throws(
    () => validateSessionSecret('change_me_to_a_long_random_32_byte_secret_hex_value', true),
    /placeholder or predictable/
  );
  assert.throws(() => validateSessionSecret('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true), /diversity/);

  // Empty PGPASSWORD over TCP in production rejected unless explicit opt-in or Unix socket
  assert.throws(
    () => loadEnvConfig({ ...validProdEnv, PGPASSWORD: '' }),
    /PGPASSWORD must be set in production/
  );
  assert.doesNotThrow(() =>
    loadEnvConfig({ ...validProdEnv, PGPASSWORD: '', PGHOST: '/var/run/postgresql' })
  );
  assert.doesNotThrow(() =>
    loadEnvConfig({ ...validProdEnv, PGPASSWORD: '', ALLOW_EMPTY_PGPASSWORD: 'true' })
  );

  // Invalid numeric bounds, SSL mode, or URL rejected
  assert.throws(() => loadEnvConfig({ ...validProdEnv, AUTO_BACKUP_HOUR: '25' }), /AUTO_BACKUP_HOUR/);
  assert.throws(() => loadEnvConfig({ ...validProdEnv, PGPORT: '70000' }), /PGPORT/);
  assert.throws(() => loadEnvConfig({ ...validProdEnv, PGSSL: 'bogus' }), /Invalid PGSSL mode/);
  assert.throws(() => loadEnvConfig({ ...validProdEnv, FRONTEND_URL: 'ftp://invalid.example' }), /FRONTEND_URL/);
});

test('isOriginAllowed and verifyCsrf block spoofed forwarded headers when trustProxy=false and enforce scheme+host', () => {
  const res = {} as Response;

  // Attacker injects X-Forwarded-Host: evil.com with matching Origin while TRUST_PROXY=false
  const spoofedReq = {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      'x-forwarded-host': 'evil.example.com',
      'x-forwarded-proto': 'https',
      origin: 'https://evil.example.com',
    },
    baseUrl: '/api/v1/auth',
    path: '/login',
    secure: false,
  } as unknown as Request;

  assert.equal(isOriginAllowed('https://evil.example.com', spoofedReq, { trustProxy: false, allowedOrigins: [] }), false);

  let csrfErr: unknown = null;
  verifyCsrf(spoofedReq, res, (err) => {
    csrfErr = err ?? null;
  });
  assert.ok(csrfErr instanceof ForbiddenError);

  // Scheme mismatch on same host rejected unless explicitly in allowedOrigins
  assert.equal(
    isOriginAllowed('https://localhost:3000', spoofedReq, { trustProxy: false, allowedOrigins: ['http://localhost:3000'] }),
    false
  );

  // Trusted reverse proxy honors X-Forwarded-Proto and X-Forwarded-Host
  assert.equal(isOriginAllowed('https://evil.example.com', spoofedReq, { trustProxy: true, allowedOrigins: [] }), true);

  // Explicit CORS_ORIGINS allowlist matches cleanly
  assert.equal(
    isOriginAllowed('https://clinic.lidheart.org', spoofedReq, {
      trustProxy: false,
      allowedOrigins: ['https://clinic.lidheart.org'],
    }),
    true
  );
});

test('requirePermission blocks mutating calls when mustChangePassword is true', () => {
  const res = {} as Response;
  const mw = requirePermission(PERMISSIONS.PATIENTS_CREATE);
  const authCtx = {
    sessionIdHash: 'h',
    csrfToken: 't',
    user: {
      id: 'u1',
      username: 'newstaff',
      email: null,
      fullName: 'New Staff',
      employeeId: null,
      department: null,
      designation: null,
      roles: [],
      permissions: [PERMISSIONS.PATIENTS_CREATE],
      mustChangePassword: true,
    },
  };

  let postErr: unknown = null;
  mw({ method: 'POST', auth: authCtx } as unknown as Request, res, (err) => {
    postErr = err ?? null;
  });
  assert.ok(postErr instanceof ForbiddenError);

  let getErr: unknown = null;
  mw({ method: 'GET', auth: authCtx } as unknown as Request, res, (err) => {
    getErr = err ?? null;
  });
  assert.equal(getErr, null);
});

test('Express API enforces strict CORS allowlist (never wildcard) and security headers', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Disallowed origin preflight -> 403
    const badPreflight = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil-cors.example.com' },
    });
    assert.equal(badPreflight.status, 403);
    assert.equal(badPreflight.headers.get('access-control-allow-origin'), null);

    // Disallowed origin GET -> 403
    const badGet = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: 'https://evil-cors.example.com' },
    });
    assert.equal(badGet.status, 403);

    // Allowed origin (FRONTEND_URL default http://localhost:3000) preflight -> 204 with reflected origin, not '*'
    const okPreflight = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(okPreflight.status, 204);
    assert.equal(okPreflight.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.equal(okPreflight.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(okPreflight.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okPreflight.headers.get('x-permitted-cross-domain-policies'), 'none');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('verifyUploadMagicBytes and assertSafeUploadContent accept genuine receipts and reject spoofed MIME payloads', () => {
  assert.equal(verifyUploadMagicBytes(Buffer.from('%PDF-1.7\n...'), 'application/pdf'), true);
  assert.equal(
    verifyUploadMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), 'image/png'),
    true
  );
  assert.equal(verifyUploadMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg'), true);
  assert.equal(verifyUploadMagicBytes(Buffer.from('RIFF1234WEBPVP8 '), 'image/webp'), true);

  // Spoofed HTML/script disguised as PNG or PDF
  assert.throws(
    () => assertSafeUploadContent(Buffer.from('<script>alert(1)</script>'), 'image/png'),
    /does not match/
  );
  assert.throws(
    () => assertSafeUploadContent(Buffer.from('<html>not a pdf</html>'), 'application/pdf'),
    /does not match/
  );
  assert.throws(() => assertSafeUploadContent(Buffer.alloc(0), 'image/jpeg'), /does not match/);
});

test('verifyBackupArchive validates non-empty pg_restore TOC and rejects corrupt/empty archives', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcms-verify-test-'));
  try {
    const validFile = path.join(tmpDir, 'dcms-backup-valid.dump');
    const emptyFile = path.join(tmpDir, 'dcms-backup-empty.dump');
    fs.writeFileSync(validFile, Buffer.from('PGDMP-placeholder-bytes'));
    fs.writeFileSync(emptyFile, Buffer.alloc(0));

    const okResult = await verifyBackupArchive(validFile, async (_bin, args) => {
      assert.equal(args[0], '--list');
      assert.equal(args[1], validFile);
      return {
        stdout: '; Archive created\n312; 1259 16400 TABLE public patients dcms_user\n313; 1259 16401 TABLE public users dcms_user\n',
        stderr: '',
      };
    });
    assert.deepEqual(okResult, { valid: true, itemCount: 2 });

    // Empty file fails before invoking pg_restore
    await assert.rejects(() => verifyBackupArchive(emptyFile, async () => ({ stdout: '', stderr: '' })), /empty/);

    // Comment-only TOC fails
    await assert.rejects(
      () => verifyBackupArchive(validFile, async () => ({ stdout: '; header only\n', stderr: '' })),
      /zero TOC entries/
    );

    // pg_restore error propagates
    await assert.rejects(
      () =>
        verifyBackupArchive(validFile, async () => {
          throw new Error('pg_restore: error: input file does not appear to be a valid archive');
        }),
      /valid archive/
    );

    // Error sanitizer redacts credentials
    assert.equal(
      sanitizeBackupError('failed PGPASSWORD=supersecret postgresql://admin:secret@db.local:5432/dcms'),
      'failed PGPASSWORD=*** postgresql://***@db.local:5432/dcms'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('create-admin CLI uses distinct parameter $4::text for audit entity_id (no $1 UUID/text conflict)', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'server/database/create-admin.ts'), 'utf8');
  assert.equal(src.includes("VALUES ($1, $2, 'admin.created_cli', 'user', $4::text, $3::jsonb)"), true);
  assert.equal(src.includes("[userId, username, JSON.stringify({ method: 'cli' }), userId]"), true);
});

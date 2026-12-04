import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pruneOldBackups } from '../utils/backupRunner';
import { isMainModule } from '../utils/cliEntry';
import { resolvePgExecutable } from '../utils/pgTools';

test('isMainModule handles Windows drive-letter case differences and non-matching imports', () => {
  assert.equal(
    isMainModule(
      'file:///C:/MeridianDCMS/server/database/migrate.ts',
      'c:\\MeridianDCMS\\server\\database\\migrate.ts',
      'win32',
      () => false,
      (p) => p
    ),
    true
  );

  assert.equal(
    isMainModule(
      'file:///C:/MeridianDCMS/server/database/migrate.ts',
      'C:\\MeridianDCMS\\server\\database\\seed.ts',
      'win32',
      () => false,
      (p) => p
    ),
    false
  );

  assert.equal(
    isMainModule('file:///srv/dcms/server/database/seed.ts', undefined, 'linux'),
    false
  );
});

test('resolvePgExecutable resolves Windows PG_BIN_DIR, quoted paths, and Program Files PostgreSQL installs', () => {
  assert.equal(
    resolvePgExecutable('pg_dump', {
      platform: 'win32',
      pgBinDir: '"C:\\Program Files\\PostgreSQL\\16\\bin\\"',
      existsFn: () => false,
    }),
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe'
  );

  assert.equal(
    resolvePgExecutable('pg_restore', {
      platform: 'win32',
      pgBinDir: 'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_restore.exe',
      existsFn: () => false,
    }),
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_restore.exe'
  );

  assert.equal(
    resolvePgExecutable('pg_dump', {
      platform: 'win32',
      pgBinDir: '',
      programFilesDir: 'C:\\Program Files',
      existsFn: (candidate) => candidate === 'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
    }),
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe'
  );

  assert.equal(
    resolvePgExecutable('pg_dump', {
      platform: 'linux',
      pgBinDir: '/usr/lib/postgresql/16/bin',
      existsFn: () => false,
    }),
    '/usr/lib/postgresql/16/bin/pg_dump'
  );

  assert.equal(
    resolvePgExecutable('pg_restore', {
      platform: 'win32',
      pgBinDir: '',
      existsFn: () => false,
    }),
    'pg_restore.exe'
  );
});

test('pruneOldBackups deletes expired archives while always retaining newest valid backup and ignoring other files', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcms-backup-prune-'));
  try {
    const now = new Date('2026-12-01T12:00:00Z').getTime();
    const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000);

    const oldFile1 = path.join(tempDir, 'dcms-backup-2026-10-01.dump');
    const oldFile2 = path.join(tempDir, 'dcms-backup-2026-10-15.dump');
    const recentFile = path.join(tempDir, 'dcms-backup-2026-11-28.dump');
    const unrelatedFile = path.join(tempDir, 'notes.txt');

    fs.writeFileSync(oldFile1, 'dump-1');
    fs.writeFileSync(oldFile2, 'dump-2');
    fs.writeFileSync(recentFile, 'dump-3');
    fs.writeFileSync(unrelatedFile, 'keep-me');

    fs.utimesSync(oldFile1, daysAgo(60), daysAgo(60));
    fs.utimesSync(oldFile2, daysAgo(45), daysAgo(45));
    fs.utimesSync(recentFile, daysAgo(3), daysAgo(3));
    fs.utimesSync(unrelatedFile, daysAgo(90), daysAgo(90));

    const res = pruneOldBackups(tempDir, 30, now);
    assert.equal(res.deleted.length, 2);
    assert.equal(fs.existsSync(oldFile1), false);
    assert.equal(fs.existsSync(oldFile2), false);
    assert.equal(fs.existsSync(recentFile), true);
    assert.equal(fs.existsSync(unrelatedFile), true);

    // Even if the single remaining backup is older than retentionDays, pruneOldBackups must keep it
    fs.utimesSync(recentFile, daysAgo(90), daysAgo(90));
    const resKeepNewest = pruneOldBackups(tempDir, 30, now);
    assert.equal(resKeepNewest.deleted.length, 0);
    assert.equal(fs.existsSync(recentFile), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pool, withTransaction } from './pool';
import { isMainModule } from '../utils/cliEntry';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'server', 'database', 'migrations');

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const file of files) {
    const fullPath = path.join(MIGRATIONS_DIR, file);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    const existing = await pool.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE version = $1',
      [file]
    );

    if (existing.rows.length > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${file}. Existing applied migrations must never be modified.`
        );
      }
      skipped.push(file);
      continue;
    }

    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [file, checksum]
      );
    });

    applied.push(file);
  }

  return { applied, skipped };
}

if (isMainModule(import.meta.url)) {
  runMigrations()
    .then((res) => {
      console.log('Migrations complete:', res);
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      try {
        await pool.end();
      } catch {
        // Ignore teardown error
      }
      process.exit(1);
    });
}

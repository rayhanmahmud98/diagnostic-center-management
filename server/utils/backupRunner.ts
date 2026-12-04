import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, ensureDataDirectories } from '../config/env';
import { pool } from '../database/pool';
import { recordAuditLog } from './audit';
import { BadRequestError, ConflictError } from './errors';
import { resolvePgExecutable } from './pgTools';

const execFileAsync = promisify(execFile);

export type ExecFileRunner = (
  file: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; timeout?: number }
) => Promise<{ stdout: string | Buffer; stderr: string | Buffer }>;

let backupInProgress = false;

export function isBackupRunning(): boolean {
  return backupInProgress;
}

export function sanitizeBackupError(raw: string): string {
  return raw
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://***@')
    .replace(/PGPASSWORD=[^\s]+/gi, 'PGPASSWORD=***')
    .slice(0, 500);
}

export async function verifyBackupArchive(
  filePath: string,
  execFn: ExecFileRunner = (file, args, options) => execFileAsync(file, args, { encoding: 'utf8', ...options })
): Promise<{ valid: boolean; itemCount: number }> {
  if (!fs.existsSync(filePath)) {
    throw new Error('Backup archive file was not created.');
  }
  const stat = fs.statSync(filePath);
  if (stat.size <= 0) {
    throw new Error('Backup archive file is empty.');
  }

  const pgRestoreBin = resolvePgExecutable('pg_restore', { pgBinDir: env.pgBinDir });
  const { stdout } = await execFn(pgRestoreBin, ['--list', filePath], { timeout: 60000 });
  const itemCount = String(stdout)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(';')).length;

  if (itemCount === 0) {
    throw new Error('Backup archive failed integrity verification: zero TOC entries found.');
  }

  return { valid: true, itemCount };
}

export interface RunBackupOptions {
  triggerType: 'manual' | 'scheduled';
  triggeredByUserId?: string | null;
  actorUsername?: string | null;
  ipAddress?: string | null;
  retentionDays?: number;
}

export interface BackupRunRecord {
  id: string;
  filename: string;
  file_path: string;
  size_bytes: string | null;
  status: string;
  trigger_type: string;
  triggered_by: string | null;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface PruneResult {
  deleted: string[];
  kept: number;
}

const BACKUP_FILE_PATTERN = /^dcms-backup-.+\.dump$/i;

/**
 * Removes `dcms-backup-*.dump` archives older than `retentionDays` while always retaining
 * at least the newest valid archive so a center is never left with zero backups.
 */
export function pruneOldBackups(
  backupsDir: string,
  retentionDays: number,
  nowMs: number = Date.now()
): PruneResult {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0 || !fs.existsSync(backupsDir)) {
    return { deleted: [], kept: 0 };
  }

  const cutoffMs = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const entries = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && BACKUP_FILE_PATTERN.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(backupsDir, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const deleted: string[] = [];
  let keptNewest = false;

  for (const file of entries) {
    if (!keptNewest && file.size > 0) {
      keptNewest = true;
      continue;
    }
    if (file.mtimeMs < cutoffMs) {
      fs.unlinkSync(file.fullPath);
      deleted.push(file.name);
    }
  }

  return { deleted, kept: entries.length - deleted.length };
}

export async function runPgBackup(options: RunBackupOptions): Promise<{
  run: BackupRunRecord;
  pruned: PruneResult;
}> {
  if (backupInProgress) {
    throw new ConflictError('A database backup is already in progress.');
  }

  backupInProgress = true;
  ensureDataDirectories();

  try {
    try {
      const stat = fs.statfsSync(env.backupsDir);
      const freeBytes = Number(stat.bavail) * Number(stat.bsize);
      if (freeBytes < env.minBackupFreeBytes) {
        throw new BadRequestError(
          `Insufficient disk space in backup directory (${freeBytes} bytes free, minimum required ${env.minBackupFreeBytes}).`
        );
      }
    } catch (err) {
      if (err instanceof BadRequestError) throw err;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `dcms-backup-${stamp}.dump`;
    const filePath = path.join(env.backupsDir, filename);

    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO backup_runs (filename, file_path, status, trigger_type, triggered_by)
       VALUES ($1, $2, 'running', $3, $4)
       RETURNING id`,
      [filename, filePath, options.triggerType, options.triggeredByUserId ?? null]
    );
    const runId = runRes.rows[0].id;

    const pgDumpBin = resolvePgExecutable('pg_dump', { pgBinDir: env.pgBinDir });

    try {
      await execFileAsync(
        pgDumpBin,
        [
          '-h', env.pg.host,
          '-p', String(env.pg.port),
          '-U', env.pg.user,
          '-Fc',
          '-f', filePath,
          env.pg.database,
        ],
        {
          env: { ...process.env, PGPASSWORD: env.pg.password },
          timeout: 300000,
        }
      );

      const stat = fs.statSync(filePath);
      const verification = await verifyBackupArchive(filePath);

      const updated = await pool.query<BackupRunRecord>(
        `UPDATE backup_runs
         SET status = 'succeeded', size_bytes = $1, completed_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [stat.size, runId]
      );

      await recordAuditLog(pool, {
        actorUserId: options.triggeredByUserId ?? null,
        actorUsername: options.actorUsername ?? options.triggerType,
        action: 'backup.succeeded',
        entityType: 'backup_run',
        entityId: runId,
        ipAddress: options.ipAddress ?? null,
        metadata: {
          filename,
          sizeBytes: stat.size,
          verifiedObjects: verification.itemCount,
          triggerType: options.triggerType,
        },
      });

      const retention = options.retentionDays ?? env.backupRetentionDays;
      const pruned = retention > 0 ? pruneOldBackups(env.backupsDir, retention) : { deleted: [], kept: 0 };

      return { run: updated.rows[0], pruned };
    } catch (err) {
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // Best-effort cleanup of incomplete or corrupt backup archive
        }
      }

      const rawMessage = err instanceof Error ? err.message : 'pg_dump failed';
      const message = sanitizeBackupError(rawMessage);
      await pool.query(
        `UPDATE backup_runs
         SET status = 'failed', error_message = $1, completed_at = NOW()
         WHERE id = $2`,
        [message, runId]
      );
      await recordAuditLog(pool, {
        actorUserId: options.triggeredByUserId ?? null,
        actorUsername: options.actorUsername ?? options.triggerType,
        action: 'backup.failed',
        entityType: 'backup_run',
        entityId: runId,
        ipAddress: options.ipAddress ?? null,
        metadata: { error: message, triggerType: options.triggerType },
      });
      throw new BadRequestError(`PostgreSQL backup failed: ${message}`);
    }
  } finally {
    backupInProgress = false;
  }
}

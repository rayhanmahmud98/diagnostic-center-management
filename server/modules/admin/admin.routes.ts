import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { env, ensureDataDirectories } from '../../config/env';
import { pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { runPgBackup } from '../../utils/backupRunner';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const adminRouter = Router();
adminRouter.use(requireAuth);

const settingsUpdateSchema = z.object({
  center_name: z.string().trim().min(2).max(160),
  center_tagline: z.string().trim().max(200),
  center_address: z.string().trim().max(300),
  center_phone: z.string().trim().max(60),
  center_email: z.string().trim().max(120),
  center_website: z.string().trim().max(160),
  report_footer_note: z.string().trim().max(400),
  invoice_footer_note: z.string().trim().max(400),
  patient_id_prefix: z.string().trim().min(2).max(10).toUpperCase(),
  invoice_prefix: z.string().trim().min(2).max(10).toUpperCase(),
  order_prefix: z.string().trim().min(2).max(10).toUpperCase(),
  sample_prefix: z.string().trim().min(2).max(10).toUpperCase(),
  currency_code: z.string().trim().min(3).max(6).toUpperCase(),
  currency_symbol: z.string().trim().min(1).max(6),
  timezone: z.string().trim().min(2).max(64),
  working_hours: z.string().trim().max(120),
  payment_methods: z.array(z.string().trim().min(1)).min(1),
  notifications_enabled: z.boolean(),
  low_stock_alert_enabled: z.boolean(),
  expiry_alert_days: z.coerce.number().int().min(1).max(365),
});

adminRouter.get(
  '/audit-logs',
  requirePermission(PERMISSIONS.AUDIT_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (entityType) {
      params.push(entityType);
      conds.push(`entity_type = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(COALESCE(actor_username,'') ILIKE $${params.length} OR action ILIKE $${params.length} OR COALESCE(entity_id,'') ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM audit_logs ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

adminRouter.get(
  '/settings',
  requirePermission([PERMISSIONS.SETTINGS_VIEW, PERMISSIONS.DASHBOARD_VIEW]),
  asyncHandler(async (_req, res) => {
    const rowsRes = await pool.query<{ key: string; value: unknown }>('SELECT key, value FROM system_settings');
    const map = Object.fromEntries(rowsRes.rows.map((r) => [r.key, r.value]));
    return ok(res, map);
  })
);

adminRouter.put(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateBody(settingsUpdateSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const payload = req.body;

    await withTransaction(async (client) => {
      for (const [key, value] of Object.entries(payload)) {
        await client.query(
          `INSERT INTO system_settings (key, value, updated_by, updated_at)
           VALUES ($1, $2::jsonb, $3, NOW())
           ON CONFLICT (key) DO UPDATE
             SET value = EXCLUDED.value,
                 updated_by = EXCLUDED.updated_by,
                 updated_at = NOW()`,
          [key, JSON.stringify(value), auth.user.id]
        );
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'settings.updated',
        entityType: 'system_settings',
        ipAddress: req.ip || null,
        metadata: { centerName: payload.center_name, currency: payload.currency_code },
      });
    });

    return ok(res, payload);
  })
);

adminRouter.get(
  '/backups',
  requirePermission(PERMISSIONS.BACKUPS_VIEW),
  asyncHandler(async (_req, res) => {
    ensureDataDirectories();
    let freeBytes: number | null = null;
    try {
      const stat = fs.statfsSync(env.backupsDir);
      freeBytes = Number(stat.bavail) * Number(stat.bsize);
    } catch {
      freeBytes = null;
    }

    const runsRes = await pool.query(
      `SELECT br.*, u.username AS triggered_by_username
       FROM backup_runs br
       LEFT JOIN users u ON u.id = br.triggered_by
       ORDER BY br.started_at DESC
       LIMIT 30`
    );

    const pgRestoreName = process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore';
    return ok(res, {
      backupsDir: env.backupsDir,
      autoBackupEnabled: env.autoBackupEnabled,
      autoBackupHour: env.autoBackupHour,
      backupRetentionDays: env.backupRetentionDays,
      minBackupFreeBytes: env.minBackupFreeBytes,
      freeBytes,
      runs: runsRes.rows,
      restoreCommandTemplate: `${pgRestoreName} -h ${env.pg.host} -p ${env.pg.port} -U ${env.pg.user} -d ${env.pg.database} --clean --if-exists <backup-file.dump>`,
    });
  })
);

adminRouter.post(
  '/backups/run',
  requirePermission(PERMISSIONS.BACKUPS_MANAGE),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const result = await runPgBackup({
      triggerType: 'manual',
      triggeredByUserId: auth.user.id,
      actorUsername: auth.user.username,
      ipAddress: req.ip || null,
    });
    return ok(res, result.run, undefined, 201);
  })
);

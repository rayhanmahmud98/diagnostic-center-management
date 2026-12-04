import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const doctorsRouter = Router();
doctorsRouter.use(requireAuth);

const doctorSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  licenseNumber: z.string().trim().max(80).optional().or(z.literal('')),
  specialization: z.string().trim().max(120).optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  email: z.string().trim().email().optional().or(z.literal('')),
  chamberInfo: z.string().trim().max(300).optional().or(z.literal('')),
  referralNotes: z.string().trim().max(500).optional().or(z.literal('')),
  commissionEnabled: z.boolean().default(false),
  commissionType: z.enum(['percentage', 'fixed']).nullable().optional(),
  commissionValue: z.coerce.number().min(0).max(100000).nullable().optional(),
  isActive: z.boolean().default(true),
});

doctorsRouter.get(
  '/',
  requirePermission(PERMISSIONS.DOCTORS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const activeOnly = req.query.activeOnly === 'true';
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(d.full_name ILIKE $${params.length} OR d.doctor_code ILIKE $${params.length} OR COALESCE(d.specialization,'') ILIKE $${params.length})`);
    }
    if (activeOnly) {
      conditions.push('d.is_active = TRUE');
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM doctors d ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT d.*,
              COUNT(DISTINCT o.id)::int AS referral_order_count,
              COALESCE(SUM(inv.total_amount), 0)::numeric(12,2)::text AS referred_billed_total
       FROM doctors d
       LEFT JOIN test_orders o ON o.doctor_id = d.id AND o.status <> 'cancelled'
       LEFT JOIN invoices inv ON inv.order_id = o.id AND inv.payment_status <> 'void'
       ${whereClause}
       GROUP BY d.id
       ORDER BY d.full_name ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

doctorsRouter.post(
  '/',
  requirePermission(PERMISSIONS.DOCTORS_MANAGE),
  validateBody(doctorSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;

    const doctor = await withTransaction(async (client) => {
      const seq = await nextSequenceValue(client, 'doctor_code');
      const doctorCode = `DOC-${String(seq).padStart(4, '0')}`;

      const insRes = await client.query(
        `INSERT INTO doctors (
           doctor_code, full_name, license_number, specialization, phone, email,
           chamber_info, referral_notes, commission_enabled, commission_type, commission_value, is_active
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          doctorCode,
          data.fullName,
          data.licenseNumber || null,
          data.specialization || null,
          data.phone || null,
          data.email || null,
          data.chamberInfo || null,
          data.referralNotes || null,
          data.commissionEnabled,
          data.commissionEnabled ? data.commissionType || 'percentage' : null,
          data.commissionEnabled ? data.commissionValue ?? 0 : null,
          data.isActive,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'doctor.created',
        entityType: 'doctor',
        entityId: insRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { doctorCode, fullName: data.fullName },
      });

      return insRes.rows[0];
    });

    return ok(res, doctor, undefined, 201);
  })
);

doctorsRouter.put(
  '/:id',
  requirePermission(PERMISSIONS.DOCTORS_MANAGE),
  validateBody(doctorSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const updRes = await client.query(
        `UPDATE doctors
         SET full_name = $1, license_number = $2, specialization = $3, phone = $4, email = $5,
             chamber_info = $6, referral_notes = $7, commission_enabled = $8, commission_type = $9,
             commission_value = $10, is_active = $11, updated_at = NOW()
         WHERE id = $12
         RETURNING *`,
        [
          data.fullName,
          data.licenseNumber || null,
          data.specialization || null,
          data.phone || null,
          data.email || null,
          data.chamberInfo || null,
          data.referralNotes || null,
          data.commissionEnabled,
          data.commissionEnabled ? data.commissionType || 'percentage' : null,
          data.commissionEnabled ? data.commissionValue ?? 0 : null,
          data.isActive,
          id,
        ]
      );
      if (updRes.rows.length === 0) throw new NotFoundError('Doctor/referrer not found.');

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'doctor.updated',
        entityType: 'doctor',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { fullName: data.fullName, isActive: data.isActive },
      });
      return updRes.rows[0];
    });

    return ok(res, updated);
  })
);

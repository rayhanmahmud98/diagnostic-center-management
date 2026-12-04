import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const appointmentsRouter = Router();
appointmentsRouter.use(requireAuth);

const createAppointmentSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid().optional().nullable(),
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().min(10)),
  durationMinutes: z.coerce.number().int().min(10).max(240).default(30),
  serviceSummary: z.string().trim().max(300).optional().or(z.literal('')),
  requestedTestIds: z.array(z.string().uuid()).default([]),
  requestedPackageIds: z.array(z.string().uuid()).default([]),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});

const rescheduleSchema = z.object({
  scheduledAt: z.string().min(10),
  durationMinutes: z.coerce.number().int().min(10).max(240).default(30),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});

const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
});

const walkInVisitSchema = z.object({
  patientId: z.string().uuid(),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

const updateVisitStatusSchema = z.object({
  status: z.enum(['waiting', 'in_progress', 'completed', 'cancelled']),
  notes: z.string().trim().max(500).optional(),
});

async function assertNoPatientScheduleConflict(
  client: import('pg').PoolClient,
  patientId: string,
  scheduledAtIso: string,
  durationMinutes: number,
  excludeAppointmentId?: string
) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [patientId]);
  const conflictRes = await client.query<{ appointment_code: string }>(
    `SELECT appointment_code
     FROM appointments
     WHERE patient_id = $1
       AND status IN ('scheduled', 'checked_in')
       AND ($4::uuid IS NULL OR id <> $4::uuid)
       AND scheduled_at < ($2::timestamptz + make_interval(mins => $3))
       AND (scheduled_at + make_interval(mins => duration_minutes)) > $2::timestamptz
     LIMIT 1`,
    [patientId, scheduledAtIso, durationMinutes, excludeAppointmentId ?? null]
  );
  if (conflictRes.rows.length > 0) {
    throw new ConflictError(
      `Patient already has an overlapping active appointment (${conflictRes.rows[0].appointment_code}) in this time slot.`
    );
  }
}

appointmentsRouter.get(
  '/',
  requirePermission(PERMISSIONS.APPOINTMENTS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (status) {
      params.push(status);
      conds.push(`a.status = $${params.length}`);
    }
    if (date) {
      params.push(date);
      conds.push(`DATE(a.scheduled_at AT TIME ZONE 'UTC') = $${params.length}::date`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(a.appointment_code ILIKE $${params.length} OR p.full_name ILIKE $${params.length} OR p.patient_code ILIKE $${params.length} OR p.phone ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT a.*, p.patient_code, p.full_name AS patient_name, p.phone AS patient_phone,
              d.full_name AS doctor_name, v.id AS visit_id, v.visit_code, v.token_number
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       LEFT JOIN doctors d ON d.id = a.doctor_id
       LEFT JOIN visits v ON v.appointment_id = a.id
       ${whereClause}
       ORDER BY a.scheduled_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

appointmentsRouter.post(
  '/',
  requirePermission(PERMISSIONS.APPOINTMENTS_MANAGE),
  validateBody(createAppointmentSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const scheduledDate = new Date(data.scheduledAt);
    if (Number.isNaN(scheduledDate.getTime())) {
      throw new BadRequestError('Invalid scheduled date/time.');
    }

    const appt = await withTransaction(async (client) => {
      const patientCheck = await client.query('SELECT id FROM patients WHERE id = $1', [data.patientId]);
      if (patientCheck.rows.length === 0) {
        throw new NotFoundError('Patient not found.');
      }

      await assertNoPatientScheduleConflict(
        client,
        data.patientId,
        scheduledDate.toISOString(),
        data.durationMinutes
      );

      const ym = scheduledDate.toISOString().slice(0, 7).replace('-', '');
      const seq = await nextSequenceValue(client, `appt_${ym}`);
      const appointmentCode = `APT-${ym}-${String(seq).padStart(4, '0')}`;

      const ins = await client.query(
        `INSERT INTO appointments (
           appointment_code, patient_id, doctor_id, scheduled_at, duration_minutes,
           service_summary, requested_test_ids, requested_package_ids, status, notes, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,'scheduled',$9,$10)
         RETURNING *`,
        [
          appointmentCode,
          data.patientId,
          data.doctorId || null,
          scheduledDate.toISOString(),
          data.durationMinutes,
          data.serviceSummary || null,
          JSON.stringify(data.requestedTestIds),
          JSON.stringify(data.requestedPackageIds),
          data.notes || null,
          auth.user.id,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'appointment.created',
        entityType: 'appointment',
        entityId: ins.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { appointmentCode, patientId: data.patientId, scheduledAt: scheduledDate.toISOString() },
      });
      return ins.rows[0];
    });

    return ok(res, appt, undefined, 201);
  })
);

appointmentsRouter.post(
  '/:id/reschedule',
  requirePermission(PERMISSIONS.APPOINTMENTS_MANAGE),
  validateBody(rescheduleSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;
    const scheduledDate = new Date(data.scheduledAt);
    if (Number.isNaN(scheduledDate.getTime())) {
      throw new BadRequestError('Invalid rescheduled date/time.');
    }

    const updated = await withTransaction(async (client) => {
      const existing = await client.query<{ id: string; patient_id: string; status: string }>(
        'SELECT id, patient_id, status FROM appointments WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (existing.rows.length === 0) throw new NotFoundError('Appointment not found.');
      if (existing.rows[0].status !== 'scheduled') {
        throw new BadRequestError(`Cannot reschedule an appointment with status "${existing.rows[0].status}".`);
      }

      await assertNoPatientScheduleConflict(
        client,
        existing.rows[0].patient_id,
        scheduledDate.toISOString(),
        data.durationMinutes,
        id
      );

      const upd = await client.query(
        `UPDATE appointments
         SET scheduled_at = $1, duration_minutes = $2, notes = COALESCE($3, notes), updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [scheduledDate.toISOString(), data.durationMinutes, data.notes || null, id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'appointment.rescheduled',
        entityType: 'appointment',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { scheduledAt: scheduledDate.toISOString() },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

appointmentsRouter.post(
  '/:id/cancel',
  requirePermission(PERMISSIONS.APPOINTMENTS_MANAGE),
  validateBody(cancelSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const existing = await client.query<{ status: string }>(
        'SELECT status FROM appointments WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (existing.rows.length === 0) throw new NotFoundError('Appointment not found.');
      if (!['scheduled', 'checked_in'].includes(existing.rows[0].status)) {
        throw new BadRequestError(`Cannot cancel appointment in "${existing.rows[0].status}" status.`);
      }

      const upd = await client.query(
        `UPDATE appointments
         SET status = 'cancelled', cancellation_reason = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [reason, id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'appointment.cancelled',
        entityType: 'appointment',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { reason },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

appointmentsRouter.post(
  '/:id/check-in',
  requirePermission(PERMISSIONS.VISITS_MANAGE),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const auth = req.auth!;

    const visit = await withTransaction(async (client) => {
      const apptRes = await client.query<{ id: string; patient_id: string; status: string }>(
        'SELECT id, patient_id, status FROM appointments WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (apptRes.rows.length === 0) throw new NotFoundError('Appointment not found.');
      if (apptRes.rows[0].status !== 'scheduled') {
        throw new ConflictError(`Appointment is already "${apptRes.rows[0].status}".`);
      }

      const dateRes = await client.query<{ db_date: string }>('SELECT CURRENT_DATE::text AS db_date');
      const dbDate = dateRes.rows[0].db_date;
      const todayStr = dbDate.replace(/-/g, '');
      const tokenNumber = await nextSequenceValue(client, `visit_token_${todayStr}`);
      const visitCode = `VIS-${todayStr}-${String(tokenNumber).padStart(4, '0')}`;

      const vRes = await client.query(
        `INSERT INTO visits (visit_code, patient_id, appointment_id, visit_type, visit_date, token_number, status, checked_in_by)
         VALUES ($1, $2, $3, 'appointment', $4::date, $5, 'waiting', $6)
         RETURNING *`,
        [visitCode, apptRes.rows[0].patient_id, id, dbDate, tokenNumber, auth.user.id]
      );

      await client.query(
        `UPDATE appointments SET status = 'checked_in', updated_at = NOW() WHERE id = $1`,
        [id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'visit.checked_in',
        entityType: 'visit',
        entityId: vRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { appointmentId: id, visitCode, tokenNumber },
      });
      return vRes.rows[0];
    });

    return ok(res, visit, undefined, 201);
  })
);

appointmentsRouter.get(
  '/visits',
  requirePermission(PERMISSIONS.VISITS_VIEW),
  asyncHandler(async (req, res) => {
    const dateParam = typeof req.query.date === 'string' && req.query.date.trim() ? req.query.date.trim() : null;
    const result = await pool.query(
      `SELECT v.*, p.patient_code, p.full_name AS patient_name, p.phone AS patient_phone,
              a.appointment_code
       FROM visits v
       JOIN patients p ON p.id = v.patient_id
       LEFT JOIN appointments a ON a.id = v.appointment_id
       WHERE v.visit_date = COALESCE($1::date, CURRENT_DATE)
       ORDER BY v.token_number ASC`,
      [dateParam]
    );
    return ok(res, result.rows);
  })
);

appointmentsRouter.post(
  '/visits/walk-in',
  requirePermission(PERMISSIONS.VISITS_MANAGE),
  validateBody(walkInVisitSchema),
  asyncHandler(async (req, res) => {
    const { patientId, notes } = req.body;
    const auth = req.auth!;

    const visit = await withTransaction(async (client) => {
      const patientCheck = await client.query('SELECT id FROM patients WHERE id = $1', [patientId]);
      if (patientCheck.rows.length === 0) {
        throw new NotFoundError('Patient not found.');
      }

      const dateRes = await client.query<{ db_date: string }>('SELECT CURRENT_DATE::text AS db_date');
      const dbDate = dateRes.rows[0].db_date;
      const todayStr = dbDate.replace(/-/g, '');
      const tokenNumber = await nextSequenceValue(client, `visit_token_${todayStr}`);
      const visitCode = `VIS-${todayStr}-${String(tokenNumber).padStart(4, '0')}`;

      const vRes = await client.query(
        `INSERT INTO visits (visit_code, patient_id, visit_type, visit_date, token_number, status, notes, checked_in_by)
         VALUES ($1, $2, 'walk_in', $3::date, $4, 'waiting', $5, $6)
         RETURNING *`,
        [visitCode, patientId, dbDate, tokenNumber, notes || null, auth.user.id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'visit.walk_in_created',
        entityType: 'visit',
        entityId: vRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { visitCode, tokenNumber, patientId },
      });
      return vRes.rows[0];
    });

    return ok(res, visit, undefined, 201);
  })
);

appointmentsRouter.patch(
  '/visits/:id/status',
  requirePermission(PERMISSIONS.VISITS_MANAGE),
  validateBody(updateVisitStatusSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status, notes } = req.body;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE visits
         SET status = $1, notes = COALESCE($2, notes), updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [status, notes ?? null, id]
      );
      if (upd.rows.length === 0) throw new NotFoundError('Visit not found.');

      if (status === 'completed' && upd.rows[0].appointment_id) {
        await client.query(
          `UPDATE appointments SET status = 'completed', updated_at = NOW() WHERE id = $1`,
          [upd.rows[0].appointment_id]
        );
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'visit.status_updated',
        entityType: 'visit',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { status },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

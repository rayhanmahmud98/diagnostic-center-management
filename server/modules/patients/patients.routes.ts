import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const patientsRouter = Router();
patientsRouter.use(requireAuth);

const patientSchema = z.object({
  fullName: z.string().trim().min(2, 'Patient name is required').max(150),
  gender: z.enum(['male', 'female', 'other', 'undisclosed']),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  ageYears: z.coerce.number().int().min(0).max(150).optional().nullable(),
  phone: z.string().trim().min(5, 'Phone number is required').max(40),
  email: z.string().trim().email().optional().or(z.literal('')),
  address: z.string().trim().max(300).optional().or(z.literal('')),
  emergencyContactName: z.string().trim().max(120).optional().or(z.literal('')),
  emergencyContactPhone: z.string().trim().max(40).optional().or(z.literal('')),
  bloodGroup: z.string().trim().max(10).optional().or(z.literal('')),
  medicalHistory: z.string().trim().max(2000).optional().or(z.literal('')),
  allergies: z.string().trim().max(1000).optional().or(z.literal('')),
  notes: z.string().trim().max(2000).optional().or(z.literal('')),
});

function computeAgeFromDob(dob: string | undefined, explicitAge: number | null | undefined): number | null {
  if (dob) {
    const birth = new Date(dob);
    if (!Number.isNaN(birth.getTime())) {
      const today = new Date();
      let age = today.getUTCFullYear() - birth.getUTCFullYear();
      const m = today.getUTCMonth() - birth.getUTCMonth();
      if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) {
        age--;
      }
      return Math.max(0, age);
    }
  }
  return explicitAge ?? null;
}

patientsRouter.get(
  '/',
  requirePermission(PERMISSIONS.PATIENTS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const params: unknown[] = [];
    let whereClause = '';
    if (search) {
      params.push(`%${search}%`);
      whereClause = `WHERE patient_code ILIKE $1 OR full_name ILIKE $1 OR phone ILIKE $1 OR COALESCE(email,'') ILIKE $1`;
    }

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM patients ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT * FROM patients
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

patientsRouter.post(
  '/',
  requirePermission(PERMISSIONS.PATIENTS_CREATE),
  validateBody(patientSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const computedAge = computeAgeFromDob(data.dateOfBirth || undefined, data.ageYears);

    const patient = await withTransaction(async (client) => {
      const prefixRes = await client.query<{ value: string }>(
        "SELECT value FROM system_settings WHERE key = 'patient_id_prefix'"
      );
      const prefix = typeof prefixRes.rows[0]?.value === 'string' ? prefixRes.rows[0].value : 'PAT';
      const year = new Date().getUTCFullYear();
      const seq = await nextSequenceValue(client, `patient_${year}`);
      const patientCode = `${prefix}-${year}-${String(seq).padStart(5, '0')}`;

      const insRes = await client.query(
        `INSERT INTO patients (
           patient_code, full_name, gender, date_of_birth, age_years, phone, email, address,
           emergency_contact_name, emergency_contact_phone, blood_group, medical_history, allergies, notes, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [
          patientCode,
          data.fullName,
          data.gender,
          data.dateOfBirth || null,
          computedAge,
          data.phone,
          data.email || null,
          data.address || null,
          data.emergencyContactName || null,
          data.emergencyContactPhone || null,
          data.bloodGroup || null,
          data.medicalHistory || null,
          data.allergies || null,
          data.notes || null,
          auth.user.id,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'patient.created',
        entityType: 'patient',
        entityId: insRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { patientCode, fullName: data.fullName },
      });

      return insRes.rows[0];
    });

    return ok(res, patient, undefined, 201);
  })
);

patientsRouter.get(
  '/:id',
  requirePermission(PERMISSIONS.PATIENTS_VIEW),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const patientRes = await pool.query('SELECT * FROM patients WHERE id = $1', [id]);
    if (patientRes.rows.length === 0) {
      throw new NotFoundError('Patient not found.');
    }

    const [visits, orders, invoices, payments, reports] = await Promise.all([
      pool.query(
        'SELECT * FROM visits WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 50',
        [id]
      ),
      pool.query(
        `SELECT o.*, d.full_name AS doctor_name
         FROM test_orders o
         LEFT JOIN doctors d ON d.id = o.doctor_id
         WHERE o.patient_id = $1
         ORDER BY o.ordered_at DESC LIMIT 50`,
        [id]
      ),
      pool.query(
        'SELECT * FROM invoices WHERE patient_id = $1 ORDER BY issued_at DESC LIMIT 50',
        [id]
      ),
      pool.query(
        `SELECT p.*, i.invoice_number
         FROM payments p
         JOIN invoices i ON i.id = p.invoice_id
         WHERE p.patient_id = $1
         ORDER BY p.paid_at DESC LIMIT 50`,
        [id]
      ),
      pool.query(
        `SELECT r.id, r.report_number, r.version, r.is_amended, r.status, r.released_at, r.created_at, o.order_number
         FROM reports r
         JOIN test_orders o ON o.id = r.order_id
         WHERE r.patient_id = $1
         ORDER BY r.created_at DESC LIMIT 50`,
        [id]
      ),
    ]);

    return ok(res, {
      patient: patientRes.rows[0],
      visits: visits.rows,
      orders: orders.rows,
      invoices: invoices.rows,
      payments: payments.rows,
      reports: reports.rows,
    });
  })
);

patientsRouter.put(
  '/:id',
  requirePermission(PERMISSIONS.PATIENTS_EDIT),
  validateBody(patientSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;
    const computedAge = computeAgeFromDob(data.dateOfBirth || undefined, data.ageYears);

    const updated = await withTransaction(async (client) => {
      const updRes = await client.query(
        `UPDATE patients
         SET full_name = $1, gender = $2, date_of_birth = $3, age_years = $4, phone = $5,
             email = $6, address = $7, emergency_contact_name = $8, emergency_contact_phone = $9,
             blood_group = $10, medical_history = $11, allergies = $12, notes = $13, updated_at = NOW()
         WHERE id = $14
         RETURNING *`,
        [
          data.fullName,
          data.gender,
          data.dateOfBirth || null,
          computedAge,
          data.phone,
          data.email || null,
          data.address || null,
          data.emergencyContactName || null,
          data.emergencyContactPhone || null,
          data.bloodGroup || null,
          data.medicalHistory || null,
          data.allergies || null,
          data.notes || null,
          id,
        ]
      );
      if (updRes.rows.length === 0) throw new NotFoundError('Patient not found.');

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'patient.updated',
        entityType: 'patient',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { patientCode: updRes.rows[0].patient_code, fullName: data.fullName },
      });
      return updRes.rows[0];
    });

    return ok(res, updated);
  })
);

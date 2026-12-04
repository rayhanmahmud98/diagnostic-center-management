import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import {
  OrderItemWorkflowStatus,
  SampleStatus,
  canTransitionSampleStatus,
  deriveOrderAggregateStatus,
} from '../../../shared/workflow';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { asyncHandler, ok } from '../../utils/http';

export const samplesRouter = Router();
samplesRouter.use(requireAuth);

const rejectSampleSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason is required').max(300),
  triggerRecollection: z.boolean().default(true),
});

const assignTechSchema = z.object({
  technicianId: z.string().uuid(),
});

async function syncOrderStatus(client: import('pg').PoolClient, orderId: string) {
  const res = await client.query<{ workflow_status: OrderItemWorkflowStatus }>(
    'SELECT workflow_status FROM test_order_items WHERE order_id = $1',
    [orderId]
  );
  const agg = deriveOrderAggregateStatus(res.rows.map((r) => r.workflow_status));
  await client.query('UPDATE test_orders SET status = $1, updated_at = NOW() WHERE id = $2', [agg, orderId]);
}

samplesRouter.get(
  '/',
  requirePermission([PERMISSIONS.SAMPLES_VIEW, PERMISSIONS.LAB_VIEW]),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (status) {
      params.push(status);
      conds.push(`s.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(s.sample_code ILIKE $${params.length} OR o.order_number ILIKE $${params.length} OR p.full_name ILIKE $${params.length} OR p.patient_code ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT s.*, o.order_number, o.priority,
              p.patient_code, p.full_name AS patient_name, p.gender, p.age_years,
              uc.username AS collected_by_username, ur.username AS received_by_username,
              COALESCE(
                (SELECT json_agg(json_build_object('id', toi.id, 'test_name', toi.test_name_snapshot, 'workflow_status', toi.workflow_status))
                 FROM sample_order_items soi
                 JOIN test_order_items toi ON toi.id = soi.order_item_id
                 WHERE soi.sample_id = s.id),
                '[]'::json
              ) AS tests
       FROM samples s
       JOIN test_orders o ON o.id = s.order_id
       JOIN patients p ON p.id = s.patient_id
       LEFT JOIN users uc ON uc.id = s.collected_by
       LEFT JOIN users ur ON ur.id = s.received_by
       ${whereClause}
       ORDER BY CASE WHEN o.priority = 'stat' THEN 0 WHEN o.priority = 'urgent' THEN 1 ELSE 2 END, s.created_at DESC
       LIMIT 200`,
      params
    );

    return ok(res, result.rows);
  })
);

samplesRouter.post(
  '/:id/collect',
  requirePermission(PERMISSIONS.SAMPLES_COLLECT),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const smpRes = await client.query<{ id: string; order_id: string; status: SampleStatus; sample_code: string }>(
        'SELECT id, order_id, status, sample_code FROM samples WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (smpRes.rows.length === 0) throw new NotFoundError('Sample not found.');
      const smp = smpRes.rows[0];
      if (!canTransitionSampleStatus(smp.status, 'collected')) {
        throw new BadRequestError(`Cannot collect sample currently in "${smp.status}" status.`);
      }

      const upd = await client.query(
        `UPDATE samples
         SET status = 'collected', collected_by = $1, collected_at = NOW(), updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [auth.user.id, id]
      );

      await client.query(
        `INSERT INTO sample_events (sample_id, from_status, to_status, note, actor_user_id)
         VALUES ($1, $2, 'collected', 'Sample collected from patient', $3)`,
        [id, smp.status, auth.user.id]
      );

      const linkedItems = await client.query<{ order_item_id: string; workflow_status: string }>(
        `SELECT toi.id AS order_item_id, toi.workflow_status
         FROM sample_order_items soi
         JOIN test_order_items toi ON toi.id = soi.order_item_id
         WHERE soi.sample_id = $1 FOR UPDATE`,
        [id]
      );

      for (const item of linkedItems.rows) {
        if (['sample_waiting', 'rejected', 'ordered'].includes(item.workflow_status)) {
          await client.query(
            `UPDATE test_order_items SET workflow_status = 'sample_collected', updated_at = NOW() WHERE id = $1`,
            [item.order_item_id]
          );
          await client.query(
            `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, changed_by)
             VALUES ($1, $2, $3, 'sample_collected', $4)`,
            [smp.order_id, item.order_item_id, item.workflow_status, auth.user.id]
          );
        }
      }

      await syncOrderStatus(client, smp.order_id);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'sample.collected',
        entityType: 'sample',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { sampleCode: smp.sample_code },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

samplesRouter.post(
  '/:id/receive',
  requirePermission(PERMISSIONS.SAMPLES_RECEIVE),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const smpRes = await client.query<{ id: string; order_id: string; status: SampleStatus; sample_code: string }>(
        'SELECT id, order_id, status, sample_code FROM samples WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (smpRes.rows.length === 0) throw new NotFoundError('Sample not found.');
      const smp = smpRes.rows[0];
      if (!canTransitionSampleStatus(smp.status, 'received_by_lab')) {
        throw new BadRequestError(`Sample must be collected before laboratory reception (current: "${smp.status}").`);
      }

      const upd = await client.query(
        `UPDATE samples
         SET status = 'received_by_lab', received_by = $1, received_at = NOW(), updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [auth.user.id, id]
      );

      await client.query(
        `INSERT INTO sample_events (sample_id, from_status, to_status, note, actor_user_id)
         VALUES ($1, $2, 'received_by_lab', 'Received in laboratory', $3)`,
        [id, smp.status, auth.user.id]
      );

      const linkedItems = await client.query<{ order_item_id: string; workflow_status: string }>(
        `SELECT toi.id AS order_item_id, toi.workflow_status
         FROM sample_order_items soi
         JOIN test_order_items toi ON toi.id = soi.order_item_id
         WHERE soi.sample_id = $1 FOR UPDATE`,
        [id]
      );

      for (const item of linkedItems.rows) {
        if (item.workflow_status === 'sample_collected') {
          await client.query(
            `UPDATE test_order_items SET workflow_status = 'sample_received', updated_at = NOW() WHERE id = $1`,
            [item.order_item_id]
          );
          await client.query(
            `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, changed_by)
             VALUES ($1, $2, 'sample_collected', 'sample_received', $3)`,
            [smp.order_id, item.order_item_id, auth.user.id]
          );
        }
      }

      await syncOrderStatus(client, smp.order_id);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'sample.received',
        entityType: 'sample',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { sampleCode: smp.sample_code },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

samplesRouter.post(
  '/:id/reject',
  requirePermission(PERMISSIONS.SAMPLES_REJECT),
  validateBody(rejectSampleSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { reason, triggerRecollection } = req.body;
    const auth = req.auth!;

    const result = await withTransaction(async (client) => {
      const smpRes = await client.query<{
        id: string;
        order_id: string;
        patient_id: string;
        specimen_type: string;
        status: SampleStatus;
        sample_code: string;
      }>('SELECT * FROM samples WHERE id = $1 FOR UPDATE', [id]);
      if (smpRes.rows.length === 0) throw new NotFoundError('Sample not found.');
      const smp = smpRes.rows[0];
      if (!canTransitionSampleStatus(smp.status, 'rejected')) {
        throw new BadRequestError(`Cannot reject sample in "${smp.status}" status.`);
      }

      await client.query(
        `UPDATE samples
         SET status = 'rejected', rejected_by = $1, rejected_at = NOW(), rejection_reason = $2, updated_at = NOW()
         WHERE id = $3`,
        [auth.user.id, reason, id]
      );

      await client.query(
        `INSERT INTO sample_events (sample_id, from_status, to_status, note, actor_user_id)
         VALUES ($1, $2, 'rejected', $3, $4)`,
        [id, smp.status, reason, auth.user.id]
      );

      const linkedItems = await client.query<{ order_item_id: string; workflow_status: string }>(
        `SELECT toi.id AS order_item_id, toi.workflow_status
         FROM sample_order_items soi
         JOIN test_order_items toi ON toi.id = soi.order_item_id
         WHERE soi.sample_id = $1 FOR UPDATE`,
        [id]
      );

      let recollectionSample = null;
      if (triggerRecollection) {
        const prefixRes = await client.query<{ value: unknown }>(
          "SELECT value FROM system_settings WHERE key = 'sample_prefix'"
        );
        const samplePrefix = typeof prefixRes.rows[0]?.value === 'string' && prefixRes.rows[0].value
          ? prefixRes.rows[0].value
          : 'SMP';
        const ym = new Date().toISOString().slice(0, 7).replace('-', '');
        const seq = await nextSequenceValue(client, `sample_${ym}`);
        const newCode = `${samplePrefix}-${ym}-${String(seq).padStart(5, '0')}`;
        const recRes = await client.query<{ id: string }>(
          `INSERT INTO samples (sample_code, order_id, patient_id, specimen_type, status, parent_sample_id, notes)
           VALUES ($1, $2, $3, $4, 'recollection_required', $5, $6)
           RETURNING *`,
          [newCode, smp.order_id, smp.patient_id, smp.specimen_type, id, `Recollection for rejected ${smp.sample_code}: ${reason}`]
        );
        recollectionSample = recRes.rows[0];
        for (const item of linkedItems.rows) {
          await client.query(
            'INSERT INTO sample_order_items (sample_id, order_item_id) VALUES ($1, $2)',
            [recollectionSample.id, item.order_item_id]
          );
        }
        await client.query(
          `INSERT INTO sample_events (sample_id, from_status, to_status, note, actor_user_id)
           VALUES ($1, NULL, 'recollection_required', $2, $3)`,
          [recollectionSample.id, reason, auth.user.id]
        );
      }

      for (const item of linkedItems.rows) {
        const nextItemStatus = triggerRecollection ? 'sample_waiting' : 'rejected';
        await client.query(
          `UPDATE test_order_items SET workflow_status = $1, updated_at = NOW() WHERE id = $2`,
          [nextItemStatus, item.order_item_id]
        );
        await client.query(
          `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, reason, changed_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [smp.order_id, item.order_item_id, item.workflow_status, nextItemStatus, reason, auth.user.id]
        );
      }

      await syncOrderStatus(client, smp.order_id);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'sample.rejected',
        entityType: 'sample',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { sampleCode: smp.sample_code, reason, triggerRecollection },
      });

      return { rejectedSampleId: id, recollectionSample };
    });

    return ok(res, result);
  })
);

samplesRouter.get(
  '/lab-queue',
  requirePermission(PERMISSIONS.LAB_VIEW),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const params: unknown[] = [];
    const conds: string[] = [`toi.workflow_status <> 'cancelled'`];
    if (status) {
      params.push(status);
      conds.push(`toi.workflow_status = $${params.length}`);
    }

    const result = await pool.query(
      `SELECT toi.*,
              o.order_number, o.priority, o.ordered_at,
              p.patient_code, p.full_name AS patient_name, p.gender, p.age_years,
              dt.test_code, dt.result_type, dt.unit, dt.ref_range_low::text, dt.ref_range_high::text,
              dt.ref_range_text, dt.critical_low::text, dt.critical_high::text, dt.qualitative_options,
              sp.full_name AS assigned_technician_name,
              tr.id AS result_id, tr.numeric_value::text, tr.text_value, tr.flag AS result_flag,
              tr.is_critical, tr.status AS result_status, tr.version AS result_version, tr.remarks AS result_remarks,
              tr.rejection_reason AS result_rejection_reason,
              (SELECT s.sample_code FROM sample_order_items soi JOIN samples s ON s.id = soi.sample_id
               WHERE soi.order_item_id = toi.id ORDER BY s.created_at DESC LIMIT 1) AS latest_sample_code,
              (SELECT s.status FROM sample_order_items soi JOIN samples s ON s.id = soi.sample_id
               WHERE soi.order_item_id = toi.id ORDER BY s.created_at DESC LIMIT 1) AS latest_sample_status
       FROM test_order_items toi
       JOIN test_orders o ON o.id = toi.order_id
       JOIN patients p ON p.id = o.patient_id
       JOIN diagnostic_tests dt ON dt.id = toi.test_id
       LEFT JOIN staff_profiles sp ON sp.id = toi.assigned_technician_id
       LEFT JOIN test_results tr ON tr.order_item_id = toi.id
       WHERE ${conds.join(' AND ')}
       ORDER BY CASE WHEN o.priority = 'stat' THEN 0 WHEN o.priority = 'urgent' THEN 1 ELSE 2 END, o.ordered_at ASC
       LIMIT 300`,
      params
    );

    return ok(res, result.rows);
  })
);

samplesRouter.post(
  '/lab-items/:orderItemId/assign',
  requirePermission(PERMISSIONS.LAB_ASSIGN),
  validateBody(assignTechSchema),
  asyncHandler(async (req, res) => {
    const { orderItemId } = req.params;
    const { technicianId } = req.body;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE test_order_items
         SET assigned_technician_id = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [technicianId, orderItemId]
      );
      if (upd.rows.length === 0) throw new NotFoundError('Order item not found.');

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'lab.technician_assigned',
        entityType: 'test_order_item',
        entityId: orderItemId,
        ipAddress: req.ip || null,
        metadata: { technicianId },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

samplesRouter.post(
  '/lab-items/:orderItemId/start-processing',
  requirePermission(PERMISSIONS.LAB_PROCESS),
  asyncHandler(async (req, res) => {
    const { orderItemId } = req.params;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const itemRes = await client.query<{ id: string; order_id: string; workflow_status: string }>(
        'SELECT id, order_id, workflow_status FROM test_order_items WHERE id = $1 FOR UPDATE',
        [orderItemId]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Order item not found.');
      const item = itemRes.rows[0];
      if (item.workflow_status !== 'sample_received') {
        throw new BadRequestError(`Sample must be received by the lab before processing can start (current: "${item.workflow_status}").`);
      }

      const upd = await client.query(
        `UPDATE test_order_items SET workflow_status = 'processing', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [orderItemId]
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, changed_by)
         VALUES ($1, $2, 'sample_received', 'processing', $3)`,
        [item.order_id, orderItemId, auth.user.id]
      );
      await syncOrderStatus(client, item.order_id);

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'lab.processing_started',
        entityType: 'test_order_item',
        entityId: orderItemId,
        ipAddress: req.ip || null,
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

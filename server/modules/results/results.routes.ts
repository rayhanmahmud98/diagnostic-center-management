import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import {
  OrderItemWorkflowStatus,
  ResultFlag,
  ResultStatus,
  deriveOrderAggregateStatus,
  evaluateNumericFlag,
} from '../../../shared/workflow';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const resultsRouter = Router();
resultsRouter.use(requireAuth);

const enterResultSchema = z.object({
  numericValue: z.coerce.number().finite().optional().nullable(),
  textValue: z.string().trim().max(2000).optional().nullable(),
  flag: z.enum(['normal', 'low', 'high', 'critical', 'positive', 'negative', 'abnormal']).optional(),
  isCritical: z.boolean().optional(),
  remarks: z.string().trim().max(1000).optional().or(z.literal('')),
  submitForVerification: z.boolean().default(false),
});

const verifyResultSchema = z.object({
  decision: z.enum(['verify', 'reject']),
  rejectionReason: z.string().trim().max(500).optional().or(z.literal('')),
});

const amendResultSchema = z.object({
  numericValue: z.coerce.number().finite().optional().nullable(),
  textValue: z.string().trim().max(2000).optional().nullable(),
  flag: z.enum(['normal', 'low', 'high', 'critical', 'positive', 'negative', 'abnormal']).optional(),
  isCritical: z.boolean().optional(),
  remarks: z.string().trim().max(1000).optional().or(z.literal('')),
  reason: z.string().trim().min(5, 'Amendment reason is mandatory').max(500),
});

const deliverySchema = z.object({
  deliveryMethod: z.enum(['printed', 'downloaded', 'patient_portal', 'email', 'hand_delivered', 'other']),
  status: z.enum(['attempted', 'confirmed', 'failed']),
  recipientInfo: z.string().trim().max(200).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

async function syncOrderAggregate(client: import('pg').PoolClient, orderId: string) {
  const res = await client.query<{ workflow_status: OrderItemWorkflowStatus }>(
    'SELECT workflow_status FROM test_order_items WHERE order_id = $1',
    [orderId]
  );
  const agg = deriveOrderAggregateStatus(res.rows.map((r) => r.workflow_status));
  await client.query('UPDATE test_orders SET status = $1, updated_at = NOW() WHERE id = $2', [agg, orderId]);
}

function buildRefRangeSnapshot(test: {
  ref_range_low: string | null;
  ref_range_high: string | null;
  ref_range_text: string | null;
}): string | null {
  if (test.ref_range_text) return test.ref_range_text;
  if (test.ref_range_low !== null && test.ref_range_high !== null) {
    return `${test.ref_range_low} – ${test.ref_range_high}`;
  }
  if (test.ref_range_low !== null) return `>= ${test.ref_range_low}`;
  if (test.ref_range_high !== null) return `<= ${test.ref_range_high}`;
  return null;
}

resultsRouter.post(
  '/order-items/:orderItemId',
  requirePermission(PERMISSIONS.RESULTS_ENTER),
  validateBody(enterResultSchema),
  asyncHandler(async (req, res) => {
    const { orderItemId } = req.params;
    const data = req.body;
    const auth = req.auth!;

    if (data.submitForVerification && !auth.user.permissions.includes(PERMISSIONS.RESULTS_SUBMIT)) {
      throw new ForbiddenError('You do not have permission to submit results for verification.');
    }

    const resultRow = await withTransaction(async (client) => {
      const itemRes = await client.query<{
        id: string;
        order_id: string;
        test_id: string;
        workflow_status: OrderItemWorkflowStatus;
        result_type: string;
        unit: string | null;
        ref_range_low: string | null;
        ref_range_high: string | null;
        ref_range_text: string | null;
        critical_low: string | null;
        critical_high: string | null;
      }>(
        `SELECT toi.id, toi.order_id, toi.test_id, toi.workflow_status,
                dt.result_type, dt.unit, dt.ref_range_low::text, dt.ref_range_high::text,
                dt.ref_range_text, dt.critical_low::text, dt.critical_high::text
         FROM test_order_items toi
         JOIN diagnostic_tests dt ON dt.id = toi.test_id
         WHERE toi.id = $1 FOR UPDATE OF toi`,
        [orderItemId]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Order item not found.');
      const item = itemRes.rows[0];

      const allowedStates: OrderItemWorkflowStatus[] = [
        'sample_received',
        'processing',
        'result_entered',
        'rejected',
      ];
      if (!allowedStates.includes(item.workflow_status)) {
        throw new BadRequestError(
          `Cannot enter results when item is in "${item.workflow_status}" state. Verify sample reception or use amendment workflow.`
        );
      }

      const existingRes = await client.query<{ id: string; status: ResultStatus }>(
        'SELECT id, status FROM test_results WHERE order_item_id = $1 FOR UPDATE',
        [orderItemId]
      );
      if (existingRes.rows.length > 0 && ['verified', 'approved', 'amended'].includes(existingRes.rows[0].status)) {
        throw new BadRequestError('Verified or approved results cannot be overwritten directly. Use the amendment workflow.');
      }

      let computedFlag: ResultFlag = data.flag || 'normal';
      let isCritical = Boolean(data.isCritical);

      if (item.result_type === 'numeric') {
        if (data.numericValue === undefined || data.numericValue === null) {
          throw new BadRequestError('Numeric result value is required for numeric tests.');
        }
        const evalRes = evaluateNumericFlag(data.numericValue, {
          refLow: item.ref_range_low !== null ? Number(item.ref_range_low) : null,
          refHigh: item.ref_range_high !== null ? Number(item.ref_range_high) : null,
          criticalLow: item.critical_low !== null ? Number(item.critical_low) : null,
          criticalHigh: item.critical_high !== null ? Number(item.critical_high) : null,
        });
        computedFlag = data.flag || evalRes.flag;
        isCritical = data.isCritical ?? evalRes.isCritical;
      } else {
        if (!data.textValue || data.textValue.trim().length === 0) {
          throw new BadRequestError('Result value text/selection is required.');
        }
        if (item.result_type === 'positive_negative' && !data.flag) {
          const lower = data.textValue.trim().toLowerCase();
          if (lower === 'positive') computedFlag = 'positive';
          else if (lower === 'negative') computedFlag = 'negative';
        }
      }

      const nextResultStatus: ResultStatus = data.submitForVerification ? 'submitted' : 'draft';
      const nextItemStatus: OrderItemWorkflowStatus = data.submitForVerification ? 'result_submitted' : 'result_entered';
      const refRangeSnapshot = buildRefRangeSnapshot(item);

      let saved;
      if (existingRes.rows.length === 0) {
        saved = (
          await client.query(
            `INSERT INTO test_results (
               order_item_id, order_id, test_id, result_type, numeric_value, text_value,
               unit_snapshot, ref_range_snapshot, flag, is_critical, remarks, status,
               entered_by, entered_at, submitted_at
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(), CASE WHEN $12 = 'submitted' THEN NOW() ELSE NULL END)
             RETURNING *, numeric_value::text`,
            [
              orderItemId,
              item.order_id,
              item.test_id,
              item.result_type,
              data.numericValue ?? null,
              data.textValue ?? null,
              item.unit,
              refRangeSnapshot,
              computedFlag,
              isCritical,
              data.remarks || null,
              nextResultStatus,
              auth.user.id,
            ]
          )
        ).rows[0];
      } else {
        saved = (
          await client.query(
            `UPDATE test_results
             SET numeric_value = $1, text_value = $2, unit_snapshot = $3, ref_range_snapshot = $4,
                 flag = $5, is_critical = $6, remarks = $7, status = $8, rejection_reason = NULL,
                 entered_by = $9, entered_at = NOW(),
                 submitted_at = CASE WHEN $8 = 'submitted' THEN NOW() ELSE submitted_at END,
                 updated_at = NOW()
             WHERE id = $10
             RETURNING *, numeric_value::text`,
            [
              data.numericValue ?? null,
              data.textValue ?? null,
              item.unit,
              refRangeSnapshot,
              computedFlag,
              isCritical,
              data.remarks || null,
              nextResultStatus,
              auth.user.id,
              existingRes.rows[0].id,
            ]
          )
        ).rows[0];
      }

      await client.query(
        'UPDATE test_order_items SET workflow_status = $1, updated_at = NOW() WHERE id = $2',
        [nextItemStatus, orderItemId]
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [item.order_id, orderItemId, item.workflow_status, nextItemStatus, auth.user.id]
      );

      await syncOrderAggregate(client, item.order_id);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: data.submitForVerification ? 'result.submitted' : 'result.entered',
        entityType: 'test_result',
        entityId: saved.id,
        ipAddress: req.ip || null,
        metadata: { orderItemId, flag: computedFlag, isCritical },
      });

      return saved;
    });

    return ok(res, resultRow);
  })
);

resultsRouter.get(
  '/verification-queue',
  requirePermission([PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.RESULTS_VIEW]),
  asyncHandler(async (_req, res) => {
    const result = await pool.query(
      `SELECT tr.*, tr.numeric_value::text,
              toi.test_name_snapshot, toi.workflow_status,
              dt.test_code, dt.unit,
              o.id AS order_id, o.order_number, o.priority, o.status AS order_status,
              p.patient_code, p.full_name AS patient_name, p.gender, p.age_years,
              ue.username AS entered_by_username,
              uv.username AS verified_by_username
       FROM test_results tr
       JOIN test_order_items toi ON toi.id = tr.order_item_id
       JOIN diagnostic_tests dt ON dt.id = tr.test_id
       JOIN test_orders o ON o.id = tr.order_id
       JOIN patients p ON p.id = o.patient_id
       LEFT JOIN users ue ON ue.id = tr.entered_by
       LEFT JOIN users uv ON uv.id = tr.verified_by
       WHERE tr.status IN ('submitted', 'verified', 'amended', 'rejected')
       ORDER BY CASE WHEN tr.is_critical THEN 0 ELSE 1 END,
                CASE WHEN tr.status = 'submitted' THEN 0 ELSE 1 END,
                tr.updated_at DESC
       LIMIT 300`
    );
    return ok(res, result.rows);
  })
);

resultsRouter.post(
  '/:resultId/verify',
  requirePermission(PERMISSIONS.RESULTS_VERIFY),
  validateBody(verifyResultSchema),
  asyncHandler(async (req, res) => {
    const { resultId } = req.params;
    const { decision, rejectionReason } = req.body;
    const auth = req.auth!;

    if (decision === 'reject' && (!rejectionReason || rejectionReason.trim().length < 3)) {
      throw new BadRequestError('Rejection reason is required when rejecting a result.');
    }

    const updated = await withTransaction(async (client) => {
      const rRes = await client.query<{
        id: string;
        order_id: string;
        order_item_id: string;
        status: ResultStatus;
        item_workflow_status: OrderItemWorkflowStatus;
      }>(
        `SELECT tr.id, tr.order_id, tr.order_item_id, tr.status, toi.workflow_status AS item_workflow_status
         FROM test_results tr
         JOIN test_order_items toi ON toi.id = tr.order_item_id
         WHERE tr.id = $1 FOR UPDATE OF tr`,
        [resultId]
      );
      if (rRes.rows.length === 0) throw new NotFoundError('Test result not found.');
      const r = rRes.rows[0];

      if (!['submitted', 'amended'].includes(r.status)) {
        throw new BadRequestError(`Result in "${r.status}" status cannot be verified or rejected.`);
      }

      const nextStatus: ResultStatus = decision === 'verify' ? 'verified' : 'rejected';
      const nextItemStatus: OrderItemWorkflowStatus = decision === 'verify' ? 'verified' : 'rejected';

      const upd = await client.query(
        `UPDATE test_results
         SET status = $1,
             verified_by = CASE WHEN $1 = 'verified' THEN $2 ELSE verified_by END,
             verified_at = CASE WHEN $1 = 'verified' THEN NOW() ELSE verified_at END,
             rejection_reason = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *, numeric_value::text`,
        [nextStatus, auth.user.id, decision === 'reject' ? rejectionReason : null, resultId]
      );

      await client.query(
        'UPDATE test_order_items SET workflow_status = $1, updated_at = NOW() WHERE id = $2',
        [nextItemStatus, r.order_item_id]
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, reason, changed_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [r.order_id, r.order_item_id, r.item_workflow_status, nextItemStatus, rejectionReason || null, auth.user.id]
      );
      await syncOrderAggregate(client, r.order_id);

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: decision === 'verify' ? 'result.verified' : 'result.rejected',
        entityType: 'test_result',
        entityId: resultId,
        ipAddress: req.ip || null,
        metadata: { rejectionReason: rejectionReason || null },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

resultsRouter.post(
  '/:resultId/amend',
  requirePermission(PERMISSIONS.RESULTS_AMEND),
  validateBody(amendResultSchema),
  asyncHandler(async (req, res) => {
    const { resultId } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const amended = await withTransaction(async (client) => {
      const rRes = await client.query<{
        id: string;
        order_id: string;
        order_item_id: string;
        result_type: string;
        numeric_value: string | null;
        text_value: string | null;
        flag: ResultFlag;
        status: ResultStatus;
        version: number;
        item_workflow_status: OrderItemWorkflowStatus;
        ref_range_low: string | null;
        ref_range_high: string | null;
        critical_low: string | null;
        critical_high: string | null;
      }>(
        `SELECT tr.*, tr.numeric_value::text, toi.workflow_status AS item_workflow_status,
                dt.ref_range_low::text, dt.ref_range_high::text, dt.critical_low::text, dt.critical_high::text
         FROM test_results tr
         JOIN test_order_items toi ON toi.id = tr.order_item_id
         JOIN diagnostic_tests dt ON dt.id = tr.test_id
         WHERE tr.id = $1 FOR UPDATE OF tr`,
        [resultId]
      );
      if (rRes.rows.length === 0) throw new NotFoundError('Test result not found.');
      const r = rRes.rows[0];
      if (!['verified', 'approved', 'amended'].includes(r.status)) {
        throw new BadRequestError('Only verified or approved results require formal amendment.');
      }

      const prevDisplay = r.result_type === 'numeric' ? r.numeric_value : r.text_value;
      const newDisplay = r.result_type === 'numeric' ? String(data.numericValue ?? '') : (data.textValue ?? '');

      let nextFlag: ResultFlag = data.flag || r.flag;
      let isCritical = data.isCritical ?? false;

      if (r.result_type === 'numeric') {
        if (data.numericValue === undefined || data.numericValue === null) {
          throw new BadRequestError('Numeric value is required.');
        }
        const evalRes = evaluateNumericFlag(data.numericValue, {
          refLow: r.ref_range_low !== null ? Number(r.ref_range_low) : null,
          refHigh: r.ref_range_high !== null ? Number(r.ref_range_high) : null,
          criticalLow: r.critical_low !== null ? Number(r.critical_low) : null,
          criticalHigh: r.critical_high !== null ? Number(r.critical_high) : null,
        });
        nextFlag = data.flag || evalRes.flag;
        isCritical = data.isCritical ?? evalRes.isCritical;
      } else {
        if (!data.textValue || data.textValue.trim().length === 0) {
          throw new BadRequestError('Corrected result text/value is required.');
        }
      }

      const nextVersion = r.version + 1;
      await client.query(
        `INSERT INTO result_amendments (
           test_result_id, version_from, version_to, previous_value, new_value,
           previous_flag, new_flag, reason, amended_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [resultId, r.version, nextVersion, prevDisplay, newDisplay, r.flag, nextFlag, data.reason, auth.user.id]
      );

      const upd = await client.query(
        `UPDATE test_results
         SET numeric_value = $1, text_value = $2, flag = $3, is_critical = $4,
             remarks = COALESCE($5, remarks), status = 'amended', version = $6,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *, numeric_value::text`,
        [data.numericValue ?? null, data.textValue ?? null, nextFlag, isCritical, data.remarks || null, nextVersion, resultId]
      );

      await client.query(
        `UPDATE test_order_items SET workflow_status = 'result_submitted', updated_at = NOW() WHERE id = $1`,
        [r.order_item_id]
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, reason, changed_by)
         VALUES ($1, $2, $3, 'result_submitted', $4, $5)`,
        [r.order_id, r.order_item_id, r.item_workflow_status, `Amended v${r.version}->v${nextVersion}: ${data.reason}`, auth.user.id]
      );
      await syncOrderAggregate(client, r.order_id);

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'result.amended',
        entityType: 'test_result',
        entityId: resultId,
        ipAddress: req.ip || null,
        metadata: { versionFrom: r.version, versionTo: nextVersion, reason: data.reason },
      });

      return upd.rows[0];
    });

    return ok(res, amended);
  })
);

resultsRouter.get(
  '/reports',
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (status) {
      params.push(status);
      conds.push(`r.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(r.report_number ILIKE $${params.length} OR o.order_number ILIKE $${params.length} OR p.full_name ILIKE $${params.length} OR p.patient_code ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM reports r
       JOIN test_orders o ON o.id = r.order_id
       JOIN patients p ON p.id = r.patient_id
       ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT r.id, r.report_number, r.order_id, r.patient_id, r.version, r.is_amended,
              r.amendment_reason, r.status, r.approved_at, r.released_at, r.created_at,
              o.order_number, p.patient_code, p.full_name AS patient_name,
              ua.username AS approved_by_username, ur.username AS released_by_username,
              (SELECT COUNT(*)::int FROM report_deliveries rd WHERE rd.report_id = r.id) AS delivery_count
       FROM reports r
       JOIN test_orders o ON o.id = r.order_id
       JOIN patients p ON p.id = r.patient_id
       LEFT JOIN users ua ON ua.id = r.approved_by
       LEFT JOIN users ur ON ur.id = r.released_by
       ${whereClause}
       ORDER BY r.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

resultsRouter.post(
  '/reports/orders/:orderId/approve',
  requirePermission(PERMISSIONS.REPORTS_APPROVE),
  validateBody(z.object({ amendmentReason: z.string().trim().max(500).optional().or(z.literal('')) })),
  asyncHandler(async (req, res) => {
    const { orderId } = req.params;
    const { amendmentReason } = req.body;
    const auth = req.auth!;

    const report = await withTransaction(async (client) => {
      const orderRes = await client.query<{
        id: string;
        order_number: string;
        patient_id: string;
        doctor_id: string | null;
        ordered_at: string;
        status: string;
      }>('SELECT * FROM test_orders WHERE id = $1 FOR UPDATE', [orderId]);
      if (orderRes.rows.length === 0) throw new NotFoundError('Test order not found.');
      const order = orderRes.rows[0];

      const itemsRes = await client.query<{
        order_item_id: string;
        test_name_snapshot: string;
        specimen_type_snapshot: string;
        workflow_status: OrderItemWorkflowStatus;
        test_code: string;
        category_name: string;
        result_id: string | null;
        result_type: string | null;
        numeric_value: string | null;
        text_value: string | null;
        unit_snapshot: string | null;
        ref_range_snapshot: string | null;
        flag: string | null;
        is_critical: boolean | null;
        remarks: string | null;
        result_status: string | null;
        result_version: number | null;
        verified_by_name: string | null;
        verified_at: string | null;
      }>(
        `SELECT toi.id AS order_item_id, toi.test_name_snapshot, toi.specimen_type_snapshot, toi.workflow_status,
                dt.test_code, tc.name AS category_name,
                tr.id AS result_id, tr.result_type, tr.numeric_value::text, tr.text_value,
                tr.unit_snapshot, tr.ref_range_snapshot, tr.flag, tr.is_critical, tr.remarks,
                tr.status AS result_status, tr.version AS result_version,
                COALESCE(spv.full_name, uv.username) AS verified_by_name, tr.verified_at
         FROM test_order_items toi
         JOIN diagnostic_tests dt ON dt.id = toi.test_id
         JOIN test_categories tc ON tc.id = dt.category_id
         LEFT JOIN test_results tr ON tr.order_item_id = toi.id
         LEFT JOIN users uv ON uv.id = tr.verified_by
         LEFT JOIN staff_profiles spv ON spv.user_id = uv.id
         WHERE toi.order_id = $1 AND toi.workflow_status <> 'cancelled'
         ORDER BY tc.sort_order ASC, toi.created_at ASC`,
        [orderId]
      );

      if (itemsRes.rows.length === 0) {
        throw new BadRequestError('No active test items found in this order.');
      }

      const unverified = itemsRes.rows.filter(
        (i) => !i.result_id || !['verified', 'approved'].includes(i.result_status || '')
      );
      if (unverified.length > 0) {
        throw new BadRequestError(
          `All active tests must be verified before report approval. Pending: ${unverified.map((u) => u.test_name_snapshot).join(', ')}`
        );
      }

      const patientRes = await client.query('SELECT * FROM patients WHERE id = $1', [order.patient_id]);
      const doctorRes = order.doctor_id
        ? await client.query('SELECT full_name, license_number, specialization FROM doctors WHERE id = $1', [order.doctor_id])
        : { rows: [] };
      const settingsRes = await client.query<{ key: string; value: unknown }>(
        `SELECT key, value FROM system_settings WHERE key IN ('center_name', 'center_tagline', 'center_address', 'center_phone', 'center_email', 'report_footer_note')`
      );
      const centerInfo = Object.fromEntries(settingsRes.rows.map((r) => [r.key, r.value]));

      const prevReports = await client.query<{ id: string; report_number: string; version: number }>(
        'SELECT id, report_number, version FROM reports WHERE order_id = $1 ORDER BY version DESC FOR UPDATE',
        [orderId]
      );

      let reportNumber: string;
      let nextVersion = 1;
      let isAmended = false;

      if (prevReports.rows.length > 0) {
        reportNumber = prevReports.rows[0].report_number;
        nextVersion = prevReports.rows[0].version + 1;
        isAmended = true;
        await client.query(
          `UPDATE reports SET status = 'superseded' WHERE order_id = $1 AND status IN ('approved', 'released')`,
          [orderId]
        );
      } else {
        const ym = new Date().toISOString().slice(0, 7).replace('-', '');
        const seq = await nextSequenceValue(client, `report_${ym}`);
        reportNumber = `RPT-${ym}-${String(seq).padStart(5, '0')}`;
      }

      const snapshotPayload = {
        center: centerInfo,
        reportNumber,
        version: nextVersion,
        isAmended,
        amendmentReason: isAmended ? amendmentReason || 'Amended clinical result reissue' : null,
        generatedAt: new Date().toISOString(),
        approvedBy: auth.user.fullName,
        order: {
          orderNumber: order.order_number,
          orderedAt: order.ordered_at,
        },
        patient: {
          patientCode: patientRes.rows[0].patient_code,
          fullName: patientRes.rows[0].full_name,
          gender: patientRes.rows[0].gender,
          ageYears: patientRes.rows[0].age_years,
          phone: patientRes.rows[0].phone,
        },
        doctor: doctorRes.rows[0] || null,
        items: itemsRes.rows.map((i) => ({
          testCode: i.test_code,
          testName: i.test_name_snapshot,
          category: i.category_name,
          specimenType: i.specimen_type_snapshot,
          resultType: i.result_type,
          value: i.result_type === 'numeric' ? i.numeric_value : i.text_value,
          unit: i.unit_snapshot,
          referenceRange: i.ref_range_snapshot,
          flag: i.flag,
          isCritical: i.is_critical,
          remarks: i.remarks,
          resultVersion: i.result_version,
          verifiedBy: i.verified_by_name,
          verifiedAt: i.verified_at,
        })),
      };

      const repRes = await client.query(
        `INSERT INTO reports (
           report_number, order_id, patient_id, version, is_amended, amendment_reason,
           status, snapshot_payload, approved_by, approved_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'approved', $7::jsonb, $8, NOW())
         RETURNING *`,
        [
          reportNumber,
          orderId,
          order.patient_id,
          nextVersion,
          isAmended,
          isAmended ? amendmentReason || 'Amended report reissue' : null,
          JSON.stringify(snapshotPayload),
          auth.user.id,
        ]
      );

      for (const item of itemsRes.rows) {
        await client.query(
          `UPDATE test_results SET status = 'approved', approved_by = $1, approved_at = NOW(), updated_at = NOW() WHERE id = $2`,
          [auth.user.id, item.result_id]
        );
        await client.query(
          `UPDATE test_order_items SET workflow_status = 'approved', updated_at = NOW() WHERE id = $1`,
          [item.order_item_id]
        );
      }

      await syncOrderAggregate(client, orderId);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'report.approved',
        entityType: 'report',
        entityId: repRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { reportNumber, version: nextVersion, isAmended },
      });

      return repRes.rows[0];
    });

    return ok(res, report, undefined, 201);
  })
);

resultsRouter.post(
  '/reports/:reportId/release',
  requirePermission(PERMISSIONS.REPORTS_RELEASE),
  asyncHandler(async (req, res) => {
    const { reportId } = req.params;
    const auth = req.auth!;

    const released = await withTransaction(async (client) => {
      const repRes = await client.query<{ id: string; order_id: string; status: string; report_number: string; version: number }>(
        'SELECT id, order_id, status, report_number, version FROM reports WHERE id = $1 FOR UPDATE',
        [reportId]
      );
      if (repRes.rows.length === 0) throw new NotFoundError('Report not found.');
      const rep = repRes.rows[0];
      if (rep.status !== 'approved') {
        throw new BadRequestError(`Report must be in "approved" state before release (current: "${rep.status}").`);
      }

      const upd = await client.query(
        `UPDATE reports
         SET status = 'released', released_by = $1, released_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [auth.user.id, reportId]
      );

      await client.query(
        `UPDATE test_order_items
         SET workflow_status = 'released', updated_at = NOW()
         WHERE order_id = $1 AND workflow_status = 'approved'`,
        [rep.order_id]
      );
      await syncOrderAggregate(client, rep.order_id);

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'report.released',
        entityType: 'report',
        entityId: reportId,
        ipAddress: req.ip || null,
        metadata: { reportNumber: rep.report_number, version: rep.version },
      });

      return upd.rows[0];
    });

    return ok(res, released);
  })
);

resultsRouter.get(
  '/reports/:reportId',
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  asyncHandler(async (req, res) => {
    const { reportId } = req.params;
    const repRes = await pool.query(
      `SELECT r.*, ua.username AS approved_by_username, ur.username AS released_by_username
       FROM reports r
       LEFT JOIN users ua ON ua.id = r.approved_by
       LEFT JOIN users ur ON ur.id = r.released_by
       WHERE r.id = $1`,
      [reportId]
    );
    if (repRes.rows.length === 0) throw new NotFoundError('Report not found.');

    const [deliveries, amendments, versions] = await Promise.all([
      pool.query(
        `SELECT rd.*, u.username AS recorded_by_username
         FROM report_deliveries rd
         LEFT JOIN users u ON u.id = rd.recorded_by
         WHERE rd.report_id = $1
         ORDER BY rd.delivered_at DESC`,
        [reportId]
      ),
      pool.query(
        `SELECT ra.*, u.username AS amended_by_username, tr.test_id, dt.name AS test_name
         FROM result_amendments ra
         JOIN test_results tr ON tr.id = ra.test_result_id
         JOIN diagnostic_tests dt ON dt.id = tr.test_id
         LEFT JOIN users u ON u.id = ra.amended_by
         WHERE tr.order_id = $1
         ORDER BY ra.amended_at DESC`,
        [repRes.rows[0].order_id]
      ),
      pool.query(
        `SELECT id, report_number, version, is_amended, status, approved_at, released_at, created_at
         FROM reports WHERE order_id = $1 ORDER BY version DESC`,
        [repRes.rows[0].order_id]
      ),
    ]);

    return ok(res, {
      report: repRes.rows[0],
      deliveries: deliveries.rows,
      amendments: amendments.rows,
      versions: versions.rows,
    });
  })
);

resultsRouter.post(
  '/reports/:reportId/deliveries',
  requirePermission(PERMISSIONS.REPORTS_DELIVER),
  validateBody(deliverySchema),
  asyncHandler(async (req, res) => {
    const { reportId } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const delivery = await withTransaction(async (client) => {
      const repRes = await client.query<{ status: string; report_number: string }>(
        'SELECT status, report_number FROM reports WHERE id = $1',
        [reportId]
      );
      if (repRes.rows.length === 0) throw new NotFoundError('Report not found.');
      if (!['released', 'superseded'].includes(repRes.rows[0].status)) {
        throw new BadRequestError('Only released reports can record external delivery.');
      }

      const ins = await client.query(
        `INSERT INTO report_deliveries (report_id, delivery_method, status, recipient_info, notes, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [reportId, data.deliveryMethod, data.status, data.recipientInfo || null, data.notes || null, auth.user.id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'report.delivery_recorded',
        entityType: 'report_delivery',
        entityId: ins.rows[0].id,
        ipAddress: req.ip || null,
        metadata: {
          reportId,
          reportNumber: repRes.rows[0].report_number,
          deliveryMethod: data.deliveryMethod,
          status: data.status,
        },
      });
      return ins.rows[0];
    });

    return ok(res, delivery, undefined, 201);
  })
);

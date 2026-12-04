import { Router } from 'express';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { calculateInvoiceTotals } from '../../../shared/finance';
import { PERMISSIONS, hasPermission } from '../../../shared/permissions';
import { OrderItemWorkflowStatus, canTransitionOrderItemStatus, deriveOrderAggregateStatus } from '../../../shared/workflow';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

const createOrderSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid().optional().nullable(),
  visitId: z.string().uuid().optional().nullable(),
  priority: z.enum(['routine', 'urgent', 'stat']).default('routine'),
  testIds: z.array(z.string().uuid()).default([]),
  packageIds: z.array(z.string().uuid()).default([]),
  discountAmount: z.coerce.number().min(0).default(0),
  discountReason: z.string().trim().max(250).optional().or(z.literal('')),
  additionalCharges: z.coerce.number().min(0).default(0),
  additionalChargesNote: z.string().trim().max(250).optional().or(z.literal('')),
  clinicalNotes: z.string().trim().max(1000).optional().or(z.literal('')),
});

const overrideWorkflowSchema = z.object({
  orderItemId: z.string().uuid(),
  toStatus: z.enum([
    'ordered', 'sample_waiting', 'sample_collected', 'sample_received',
    'processing', 'result_entered', 'result_submitted', 'verified',
    'approved', 'released', 'rejected', 'cancelled',
  ]),
  reason: z.string().trim().min(5, 'Override reason is mandatory').max(500),
});

ordersRouter.get(
  '/',
  requirePermission(PERMISSIONS.ORDERS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const priority = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (status) {
      params.push(status);
      conds.push(`o.status = $${params.length}`);
    }
    if (priority) {
      params.push(priority);
      conds.push(`o.priority = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(o.order_number ILIKE $${params.length} OR p.full_name ILIKE $${params.length} OR p.patient_code ILIKE $${params.length} OR p.phone ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM test_orders o
       JOIN patients p ON p.id = o.patient_id
       ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT o.*,
              p.patient_code, p.full_name AS patient_name, p.phone AS patient_phone,
              d.full_name AS doctor_name,
              inv.id AS invoice_id, inv.invoice_number,
              inv.total_amount::text, inv.paid_amount::text, inv.due_amount::text, inv.payment_status,
              (SELECT COUNT(*)::int FROM test_order_items toi WHERE toi.order_id = o.id) AS item_count
       FROM test_orders o
       JOIN patients p ON p.id = o.patient_id
       LEFT JOIN doctors d ON d.id = o.doctor_id
       LEFT JOIN invoices inv ON inv.order_id = o.id
       ${whereClause}
       ORDER BY o.ordered_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

ordersRouter.post(
  '/',
  requirePermission(PERMISSIONS.ORDERS_CREATE),
  validateBody(createOrderSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;

    const uniqueTestIds = [...new Set(data.testIds)];
    const uniquePackageIds = [...new Set(data.packageIds)];

    if (uniqueTestIds.length === 0 && uniquePackageIds.length === 0) {
      throw new BadRequestError('Select at least one diagnostic test or package.');
    }
    if (data.discountAmount > 0 && !hasPermission(auth.user.permissions, PERMISSIONS.BILLING_DISCOUNT)) {
      throw new ForbiddenError('You do not have permission to apply discounts.');
    }

    const created = await withTransaction(async (client) => {
      const patientCheck = await client.query('SELECT id, full_name FROM patients WHERE id = $1', [data.patientId]);
      if (patientCheck.rows.length === 0) throw new NotFoundError('Patient not found.');

      // Fetch authoritative test prices and package compositions from DB
      const standaloneTests = uniqueTestIds.length
        ? (
            await client.query<{
              id: string;
              name: string;
              specimen_type: string;
              price: string;
              is_active: boolean;
            }>(
              'SELECT id, name, specimen_type, price::text, is_active FROM diagnostic_tests WHERE id = ANY($1::uuid[])',
              [uniqueTestIds]
            )
          ).rows
        : [];

      if (standaloneTests.length !== uniqueTestIds.length) {
        throw new BadRequestError('One or more selected diagnostic tests do not exist.');
      }
      if (standaloneTests.some((t) => !t.is_active)) {
        throw new BadRequestError('Cannot order inactive diagnostic tests.');
      }

      const packages = uniquePackageIds.length
        ? (
            await client.query<{
              id: string;
              name: string;
              package_price: string;
              is_active: boolean;
            }>(
              'SELECT id, name, package_price::text, is_active FROM test_packages WHERE id = ANY($1::uuid[])',
              [uniquePackageIds]
            )
          ).rows
        : [];

      if (packages.length !== uniquePackageIds.length) {
        throw new BadRequestError('One or more selected test packages do not exist.');
      }
      if (packages.some((p) => !p.is_active)) {
        throw new BadRequestError('Cannot order inactive test packages.');
      }

      const packageTestsRes = uniquePackageIds.length
        ? await client.query<{
            package_id: string;
            test_id: string;
            name: string;
            specimen_type: string;
          }>(
            `SELECT tpi.package_id, dt.id AS test_id, dt.name, dt.specimen_type
             FROM test_package_items tpi
             JOIN diagnostic_tests dt ON dt.id = tpi.test_id
             WHERE tpi.package_id = ANY($1::uuid[])`,
            [uniquePackageIds]
          )
        : { rows: [] };

      // Build invoice line items from authoritative DB prices
      const invoiceLines: Array<{
        itemType: 'test' | 'package';
        testId: string | null;
        packageId: string | null;
        description: string;
        unitPrice: string;
      }> = [];

      for (const t of standaloneTests) {
        invoiceLines.push({
          itemType: 'test',
          testId: t.id,
          packageId: null,
          description: t.name,
          unitPrice: t.price,
        });
      }
      for (const p of packages) {
        invoiceLines.push({
          itemType: 'package',
          testId: null,
          packageId: p.id,
          description: `${p.name} (Package)`,
          unitPrice: p.package_price,
        });
      }

      const totals = calculateInvoiceTotals({
        items: invoiceLines.map((l) => ({ unitPrice: l.unitPrice, quantity: 1 })),
        discountAmount: data.discountAmount,
        additionalCharges: data.additionalCharges,
      });

      const prefixRes = await client.query<{ key: string; value: string }>(
        "SELECT key, value FROM system_settings WHERE key IN ('order_prefix', 'invoice_prefix', 'sample_prefix')"
      );
      const prefixes = new Map(prefixRes.rows.map((r) => [r.key, String(r.value)]));
      const ym = new Date().toISOString().slice(0, 7).replace('-', '');

      const orderSeq = await nextSequenceValue(client, `order_${ym}`);
      const orderNumber = `${prefixes.get('order_prefix') || 'ORD'}-${ym}-${String(orderSeq).padStart(5, '0')}`;

      const orderRes = await client.query<{ id: string }>(
        `INSERT INTO test_orders (order_number, patient_id, doctor_id, visit_id, priority, status, clinical_notes, ordered_by)
         VALUES ($1, $2, $3, $4, $5, 'ordered', $6, $7)
         RETURNING *`,
        [
          orderNumber,
          data.patientId,
          data.doctorId || null,
          data.visitId || null,
          data.priority,
          data.clinicalNotes || null,
          auth.user.id,
        ]
      );
      const orderId = orderRes.rows[0].id;

      // Build order items (deduplicated test entries if package+test overlap? Keep package items linked to packageId)
      const orderItemsToInsert: Array<{
        testId: string;
        packageId: string | null;
        name: string;
        specimenType: string;
        unitPrice: string;
      }> = [];

      for (const t of standaloneTests) {
        orderItemsToInsert.push({
          testId: t.id,
          packageId: null,
          name: t.name,
          specimenType: t.specimen_type,
          unitPrice: t.price,
        });
      }
      for (const pt of packageTestsRes.rows) {
        orderItemsToInsert.push({
          testId: pt.test_id,
          packageId: pt.package_id,
          name: pt.name,
          specimenType: pt.specimen_type,
          unitPrice: '0.00',
        });
      }

      // Group order items by specimen type to generate specimen-level samples
      const itemsBySpecimen = new Map<string, string[]>();

      for (const item of orderItemsToInsert) {
        const oiRes = await client.query<{ id: string }>(
          `INSERT INTO test_order_items (order_id, test_id, package_id, test_name_snapshot, specimen_type_snapshot, unit_price, workflow_status)
           VALUES ($1, $2, $3, $4, $5, $6, 'sample_waiting')
           RETURNING id`,
          [orderId, item.testId, item.packageId, item.name, item.specimenType, item.unitPrice]
        );
        const oiId = oiRes.rows[0].id;

        await client.query(
          `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, changed_by)
           VALUES ($1, $2, NULL, 'sample_waiting', $3)`,
          [orderId, oiId, auth.user.id]
        );

        const group = itemsBySpecimen.get(item.specimenType) || [];
        group.push(oiId);
        itemsBySpecimen.set(item.specimenType, group);
      }

      for (const [specimenType, itemIds] of itemsBySpecimen.entries()) {
        const smpSeq = await nextSequenceValue(client, `sample_${ym}`);
        const sampleCode = `${prefixes.get('sample_prefix') || 'SMP'}-${ym}-${String(smpSeq).padStart(5, '0')}`;
        const smpRes = await client.query<{ id: string }>(
          `INSERT INTO samples (sample_code, order_id, patient_id, specimen_type, status)
           VALUES ($1, $2, $3, $4, 'waiting')
           RETURNING id`,
          [sampleCode, orderId, data.patientId, specimenType]
        );
        const sampleId = smpRes.rows[0].id;
        for (const oiId of itemIds) {
          await client.query(
            'INSERT INTO sample_order_items (sample_id, order_item_id) VALUES ($1, $2)',
            [sampleId, oiId]
          );
        }
        await client.query(
          `INSERT INTO sample_events (sample_id, from_status, to_status, note, actor_user_id)
           VALUES ($1, NULL, 'waiting', 'Generated on test order creation', $2)`,
          [sampleId, auth.user.id]
        );
      }

      // Generate linked invoice inside the same transaction
      const invSeq = await nextSequenceValue(client, `invoice_${ym}`);
      const invoiceNumber = `${prefixes.get('invoice_prefix') || 'INV'}-${ym}-${String(invSeq).padStart(5, '0')}`;

      const invRes = await client.query<{ id: string }>(
        `INSERT INTO invoices (
           invoice_number, order_id, patient_id, subtotal_amount, discount_amount, discount_reason,
           additional_charges, additional_charges_note, total_amount, paid_amount, refunded_amount,
           due_amount, payment_status, issued_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,0,$10,$11,$12)
         RETURNING *`,
        [
          invoiceNumber,
          orderId,
          data.patientId,
          totals.subtotalAmount,
          totals.discountAmount,
          data.discountReason || null,
          totals.additionalCharges,
          data.additionalChargesNote || null,
          totals.totalAmount,
          totals.dueAmount,
          totals.paymentStatus,
          auth.user.id,
        ]
      );
      const invoiceId = invRes.rows[0].id;

      for (const line of invoiceLines) {
        await client.query(
          `INSERT INTO invoice_items (invoice_id, item_type, test_id, package_id, description, quantity, unit_price, line_total)
           VALUES ($1, $2, $3, $4, $5, 1, $6, $6)`,
          [invoiceId, line.itemType, line.testId, line.packageId, line.description, line.unitPrice]
        );
      }

      if (data.visitId) {
        await client.query(
          `UPDATE visits SET status = 'in_progress', updated_at = NOW() WHERE id = $1 AND status = 'waiting'`,
          [data.visitId]
        );
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'order.created',
        entityType: 'test_order',
        entityId: orderId,
        ipAddress: req.ip || null,
        metadata: {
          orderNumber,
          invoiceNumber,
          totalAmount: totals.totalAmount,
          testItemCount: orderItemsToInsert.length,
        },
      });

      return {
        order: orderRes.rows[0],
        invoice: invRes.rows[0],
      };
    });

    return ok(res, created, undefined, 201);
  })
);

ordersRouter.get(
  '/:id',
  requirePermission(PERMISSIONS.ORDERS_VIEW),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const orderRes = await pool.query(
      `SELECT o.*, p.patient_code, p.full_name AS patient_name, p.gender, p.age_years, p.phone AS patient_phone,
              d.full_name AS doctor_name, d.license_number AS doctor_license
       FROM test_orders o
       JOIN patients p ON p.id = o.patient_id
       LEFT JOIN doctors d ON d.id = o.doctor_id
       WHERE o.id = $1`,
      [id]
    );
    if (orderRes.rows.length === 0) throw new NotFoundError('Test order not found.');

    const [items, samples, invoice, history, reports] = await Promise.all([
      pool.query(
        `SELECT toi.*, dt.test_code, dt.result_type, dt.unit, dt.ref_range_low::text, dt.ref_range_high::text,
                dt.ref_range_text, dt.critical_low::text, dt.critical_high::text, dt.qualitative_options,
                sp.full_name AS assigned_technician_name,
                tr.id AS result_id, tr.numeric_value::text, tr.text_value, tr.flag AS result_flag,
                tr.is_critical, tr.status AS result_status, tr.version AS result_version, tr.remarks AS result_remarks
         FROM test_order_items toi
         JOIN diagnostic_tests dt ON dt.id = toi.test_id
         LEFT JOIN staff_profiles sp ON sp.id = toi.assigned_technician_id
         LEFT JOIN test_results tr ON tr.order_item_id = toi.id
         WHERE toi.order_id = $1
         ORDER BY toi.created_at ASC`,
        [id]
      ),
      pool.query('SELECT * FROM samples WHERE order_id = $1 ORDER BY created_at ASC', [id]),
      pool.query(
        `SELECT *, subtotal_amount::text, discount_amount::text, additional_charges::text,
                total_amount::text, paid_amount::text, refunded_amount::text, due_amount::text
         FROM invoices WHERE order_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT osh.*, u.username AS changed_by_username
         FROM order_status_history osh
         LEFT JOIN users u ON u.id = osh.changed_by
         WHERE osh.order_id = $1
         ORDER BY osh.changed_at DESC`,
        [id]
      ),
      pool.query(
        `SELECT id, report_number, version, is_amended, status, approved_at, released_at, created_at
         FROM reports WHERE order_id = $1 ORDER BY version DESC`,
        [id]
      ),
    ]);

    return ok(res, {
      order: orderRes.rows[0],
      items: items.rows,
      samples: samples.rows,
      invoice: invoice.rows[0] || null,
      history: history.rows,
      reports: reports.rows,
    });
  })
);

ordersRouter.post(
  '/:id/cancel',
  requirePermission(PERMISSIONS.ORDERS_CANCEL),
  validateBody(z.object({ reason: z.string().trim().min(3).max(300) })),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body;
    const auth = req.auth!;

    await withTransaction(async (client) => {
      const orderRes = await client.query<{ status: string }>(
        'SELECT status FROM test_orders WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (orderRes.rows.length === 0) throw new NotFoundError('Test order not found.');
      if (['verified', 'approved', 'released', 'cancelled'].includes(orderRes.rows[0].status)) {
        throw new BadRequestError(`Cannot cancel order in "${orderRes.rows[0].status}" status.`);
      }

      const invRes = await client.query<{ paid_amount: string; refunded_amount: string }>(
        'SELECT paid_amount::text, refunded_amount::text FROM invoices WHERE order_id = $1 FOR UPDATE',
        [id]
      );
      if (
        invRes.rows.length > 0 &&
        new Decimal(invRes.rows[0].paid_amount).gt(new Decimal(invRes.rows[0].refunded_amount))
      ) {
        throw new BadRequestError('Refund collected payments before cancelling this test order.');
      }

      await client.query(`UPDATE test_orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [id]);
      await client.query(
        `UPDATE test_order_items SET workflow_status = 'cancelled', updated_at = NOW() WHERE order_id = $1`,
        [id]
      );
      await client.query(
        `UPDATE invoices
         SET payment_status = CASE
               WHEN paid_amount > 0 AND refunded_amount >= paid_amount THEN 'refunded'
               ELSE 'void'
             END,
             due_amount = 0,
             updated_at = NOW()
         WHERE order_id = $1`,
        [id]
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, reason, changed_by)
         VALUES ($1, $2, 'cancelled', $3, $4)`,
        [id, orderRes.rows[0].status, reason, auth.user.id]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'order.cancelled',
        entityType: 'test_order',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { reason },
      });
    });

    return ok(res, { cancelled: true });
  })
);

ordersRouter.post(
  '/:id/override-workflow',
  requirePermission(PERMISSIONS.ORDERS_OVERRIDE_WORKFLOW),
  validateBody(overrideWorkflowSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { orderItemId, toStatus, reason } = req.body;
    const auth = req.auth!;

    await withTransaction(async (client) => {
      const itemRes = await client.query<{ workflow_status: OrderItemWorkflowStatus }>(
        'SELECT workflow_status FROM test_order_items WHERE id = $1 AND order_id = $2 FOR UPDATE',
        [orderItemId, id]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Order item not found.');
      const fromStatus = itemRes.rows[0].workflow_status;
      if (!canTransitionOrderItemStatus(fromStatus, toStatus, true)) {
        throw new BadRequestError(`Cannot override workflow from "${fromStatus}" to "${toStatus}".`);
      }

      await client.query(
        'UPDATE test_order_items SET workflow_status = $1, updated_at = NOW() WHERE id = $2',
        [toStatus, orderItemId]
      );
      const allItems = await client.query<{ workflow_status: OrderItemWorkflowStatus }>(
        'SELECT workflow_status FROM test_order_items WHERE order_id = $1',
        [id]
      );
      const aggStatus = deriveOrderAggregateStatus(allItems.rows.map((r) => r.workflow_status));
      await client.query('UPDATE test_orders SET status = $1, updated_at = NOW() WHERE id = $2', [aggStatus, id]);

      await client.query(
        `INSERT INTO order_status_history (order_id, order_item_id, from_status, to_status, reason, is_override, changed_by)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
        [id, orderItemId, fromStatus, toStatus, reason, auth.user.id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'order.workflow_overridden',
        entityType: 'test_order_item',
        entityId: orderItemId,
        ipAddress: req.ip || null,
        metadata: { orderId: id, fromStatus, toStatus, reason },
      });
    });

    return ok(res, { overridden: true });
  })
);

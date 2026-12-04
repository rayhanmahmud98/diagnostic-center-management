import { Router } from 'express';
import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  calculateInvoiceTotals,
  validatePaymentAgainstDue,
  validateRefundAgainstCollected,
} from '../../../shared/finance';
import { PERMISSIONS, hasPermission } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const billingRouter = Router();
billingRouter.use(requireAuth);

const adjustInvoiceSchema = z.object({
  discountAmount: z.coerce.number().min(0).optional(),
  discountReason: z.string().trim().max(250).optional().or(z.literal('')),
  additionalCharges: z.coerce.number().min(0).optional(),
  additionalChargesNote: z.string().trim().max(250).optional().or(z.literal('')),
});

const postPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero'),
  paymentMethod: z.string().trim().min(2).max(60),
  referenceNumber: z.string().trim().max(120).optional().or(z.literal('')),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

const postRefundSchema = z.object({
  amount: z.coerce.number().positive('Refund amount must be greater than zero'),
  refundMethod: z.string().trim().min(2).max(60),
  paymentId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().min(5, 'Refund reason is mandatory').max(500),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

billingRouter.get(
  '/invoices',
  requirePermission(PERMISSIONS.BILLING_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const dueOnly = req.query.dueOnly === 'true';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (status) {
      params.push(status);
      conds.push(`inv.payment_status = $${params.length}`);
    }
    if (dueOnly) {
      conds.push(`inv.due_amount > 0 AND inv.payment_status <> 'void'`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(inv.invoice_number ILIKE $${params.length} OR o.order_number ILIKE $${params.length} OR p.full_name ILIKE $${params.length} OR p.patient_code ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM invoices inv
       JOIN test_orders o ON o.id = inv.order_id
       JOIN patients p ON p.id = inv.patient_id
       ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT inv.*,
              inv.subtotal_amount::text, inv.discount_amount::text, inv.additional_charges::text,
              inv.total_amount::text, inv.paid_amount::text, inv.refunded_amount::text, inv.due_amount::text,
              o.order_number, p.patient_code, p.full_name AS patient_name, p.phone AS patient_phone
       FROM invoices inv
       JOIN test_orders o ON o.id = inv.order_id
       JOIN patients p ON p.id = inv.patient_id
       ${whereClause}
       ORDER BY inv.issued_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

billingRouter.get(
  '/invoices/:id',
  requirePermission(PERMISSIONS.BILLING_VIEW),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const invRes = await pool.query(
      `SELECT inv.*,
              inv.subtotal_amount::text, inv.discount_amount::text, inv.additional_charges::text,
              inv.total_amount::text, inv.paid_amount::text, inv.refunded_amount::text, inv.due_amount::text,
              o.order_number, p.patient_code, p.full_name AS patient_name, p.phone AS patient_phone, p.address AS patient_address
       FROM invoices inv
       JOIN test_orders o ON o.id = inv.order_id
       JOIN patients p ON p.id = inv.patient_id
       WHERE inv.id = $1`,
      [id]
    );
    if (invRes.rows.length === 0) throw new NotFoundError('Invoice not found.');

    const [items, payments, refunds] = await Promise.all([
      pool.query(
        `SELECT *, unit_price::text, line_total::text FROM invoice_items WHERE invoice_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT py.*, py.amount::text, u.username AS received_by_username
         FROM payments py
         LEFT JOIN users u ON u.id = py.received_by
         WHERE py.invoice_id = $1
         ORDER BY py.paid_at DESC`,
        [id]
      ),
      pool.query(
        `SELECT rf.*, rf.amount::text, u.username AS authorized_by_username
         FROM refunds rf
         LEFT JOIN users u ON u.id = rf.authorized_by
         WHERE rf.invoice_id = $1
         ORDER BY rf.refunded_at DESC`,
        [id]
      ),
    ]);

    return ok(res, {
      invoice: invRes.rows[0],
      items: items.rows,
      payments: payments.rows,
      refunds: refunds.rows,
    });
  })
);

billingRouter.patch(
  '/invoices/:id/adjust',
  requirePermission(PERMISSIONS.BILLING_INVOICE),
  validateBody(adjustInvoiceSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;

    if (data.discountAmount !== undefined && !hasPermission(auth.user.permissions, PERMISSIONS.BILLING_DISCOUNT)) {
      throw new ForbiddenError('You do not have permission to modify discounts.');
    }

    const updated = await withTransaction(async (client) => {
      const invRes = await client.query<{
        id: string;
        discount_amount: string;
        additional_charges: string;
        paid_amount: string;
        refunded_amount: string;
        payment_status: string;
      }>('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
      if (invRes.rows.length === 0) throw new NotFoundError('Invoice not found.');
      const inv = invRes.rows[0];
      if (inv.payment_status === 'void') {
        throw new BadRequestError('Cannot adjust a voided invoice.');
      }

      const itemsRes = await client.query<{ unit_price: string; quantity: number }>(
        'SELECT unit_price::text, quantity FROM invoice_items WHERE invoice_id = $1',
        [id]
      );

      const totals = calculateInvoiceTotals({
        items: itemsRes.rows.map((i) => ({ unitPrice: i.unit_price, quantity: i.quantity })),
        discountAmount: data.discountAmount ?? inv.discount_amount,
        additionalCharges: data.additionalCharges ?? inv.additional_charges,
        paidAmount: inv.paid_amount,
        refundedAmount: inv.refunded_amount,
      });

      if (new Decimal(totals.totalAmount).lt(new Decimal(inv.paid_amount))) {
        throw new BadRequestError('Adjusted invoice total cannot be lower than already collected amount. Process a refund first.');
      }

      const upd = await client.query(
        `UPDATE invoices
         SET discount_amount = $1,
             discount_reason = COALESCE($2, discount_reason),
             additional_charges = $3,
             additional_charges_note = COALESCE($4, additional_charges_note),
             total_amount = $5,
             due_amount = $6,
             payment_status = $7,
             updated_at = NOW()
         WHERE id = $8
         RETURNING *, subtotal_amount::text, discount_amount::text, additional_charges::text,
                   total_amount::text, paid_amount::text, refunded_amount::text, due_amount::text`,
        [
          totals.discountAmount,
          data.discountReason ?? null,
          totals.additionalCharges,
          data.additionalChargesNote ?? null,
          totals.totalAmount,
          totals.dueAmount,
          totals.paymentStatus,
          id,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'invoice.adjusted',
        entityType: 'invoice',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: {
          discountAmount: totals.discountAmount,
          additionalCharges: totals.additionalCharges,
          totalAmount: totals.totalAmount,
        },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

billingRouter.post(
  '/invoices/:id/payments',
  requirePermission(PERMISSIONS.BILLING_COLLECT),
  validateBody(postPaymentSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const result = await withTransaction(async (client) => {
      if (data.idempotencyKey) {
        const existing = await client.query(
          'SELECT *, amount::text FROM payments WHERE idempotency_key = $1',
          [data.idempotencyKey]
        );
        if (existing.rows.length > 0) {
          if (existing.rows[0].invoice_id !== id) {
            throw new ConflictError('Idempotency key has already been used for a different invoice.');
          }
          return { payment: existing.rows[0], deduplicated: true };
        }
      }

      const invRes = await client.query<{
        id: string;
        patient_id: string;
        subtotal_amount: string;
        discount_amount: string;
        additional_charges: string;
        total_amount: string;
        paid_amount: string;
        refunded_amount: string;
        due_amount: string;
        payment_status: string;
      }>('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
      if (invRes.rows.length === 0) throw new NotFoundError('Invoice not found.');
      const inv = invRes.rows[0];
      if (inv.payment_status === 'void') {
        throw new BadRequestError('Cannot collect payment for a voided invoice.');
      }

      const check = validatePaymentAgainstDue(data.amount, inv.due_amount);
      if (!check.valid) {
        throw new BadRequestError(check.reason || 'Invalid payment amount.');
      }

      const itemsRes = await client.query<{ unit_price: string; quantity: number }>(
        'SELECT unit_price::text, quantity FROM invoice_items WHERE invoice_id = $1',
        [id]
      );

      const newPaid = new Decimal(inv.paid_amount).plus(check.normalizedAmount).toFixed(2);
      const totals = calculateInvoiceTotals({
        items: itemsRes.rows.map((i) => ({ unitPrice: i.unit_price, quantity: i.quantity })),
        discountAmount: inv.discount_amount,
        additionalCharges: inv.additional_charges,
        paidAmount: newPaid,
        refundedAmount: inv.refunded_amount,
      });

      const ym = new Date().toISOString().slice(0, 7).replace('-', '');
      const seq = await nextSequenceValue(client, `receipt_${ym}`);
      const receiptNumber = `RCP-${ym}-${String(seq).padStart(5, '0')}`;

      const payRes = await client.query(
        `INSERT INTO payments (receipt_number, invoice_id, patient_id, amount, payment_method, reference_number, idempotency_key, notes, received_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *, amount::text`,
        [
          receiptNumber,
          id,
          inv.patient_id,
          check.normalizedAmount,
          data.paymentMethod,
          data.referenceNumber || null,
          data.idempotencyKey || null,
          data.notes || null,
          auth.user.id,
        ]
      );

      await client.query(
        `UPDATE invoices
         SET paid_amount = $1, due_amount = $2, payment_status = $3, updated_at = NOW()
         WHERE id = $4`,
        [totals.paidAmount, totals.dueAmount, totals.paymentStatus, id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'payment.posted',
        entityType: 'payment',
        entityId: payRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: {
          receiptNumber,
          invoiceId: id,
          amount: check.normalizedAmount,
          paymentMethod: data.paymentMethod,
          newStatus: totals.paymentStatus,
        },
      });

      return { payment: payRes.rows[0], deduplicated: false };
    });

    return ok(res, result, undefined, result.deduplicated ? 200 : 201);
  })
);

billingRouter.post(
  '/invoices/:id/refunds',
  requirePermission(PERMISSIONS.BILLING_REFUND),
  validateBody(postRefundSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const result = await withTransaction(async (client) => {
      if (data.idempotencyKey) {
        const existing = await client.query(
          'SELECT *, amount::text FROM refunds WHERE idempotency_key = $1',
          [data.idempotencyKey]
        );
        if (existing.rows.length > 0) {
          if (existing.rows[0].invoice_id !== id) {
            throw new ConflictError('Idempotency key has already been used for a different invoice.');
          }
          return { refund: existing.rows[0], deduplicated: true };
        }
      }

      const invRes = await client.query<{
        id: string;
        discount_amount: string;
        additional_charges: string;
        paid_amount: string;
        refunded_amount: string;
        payment_status: string;
      }>('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
      if (invRes.rows.length === 0) throw new NotFoundError('Invoice not found.');
      const inv = invRes.rows[0];
      if (inv.payment_status === 'void') {
        throw new BadRequestError('Cannot issue a refund against a voided invoice.');
      }

      const check = validateRefundAgainstCollected(data.amount, inv.paid_amount, inv.refunded_amount);
      if (!check.valid) {
        throw new BadRequestError(check.reason || 'Invalid refund amount.');
      }

      const itemsRes = await client.query<{ unit_price: string; quantity: number }>(
        'SELECT unit_price::text, quantity FROM invoice_items WHERE invoice_id = $1',
        [id]
      );

      const newRefunded = new Decimal(inv.refunded_amount).plus(check.normalizedAmount).toFixed(2);
      const totals = calculateInvoiceTotals({
        items: itemsRes.rows.map((i) => ({ unitPrice: i.unit_price, quantity: i.quantity })),
        discountAmount: inv.discount_amount,
        additionalCharges: inv.additional_charges,
        paidAmount: inv.paid_amount,
        refundedAmount: newRefunded,
      });

      const ym = new Date().toISOString().slice(0, 7).replace('-', '');
      const seq = await nextSequenceValue(client, `refund_${ym}`);
      const refundNumber = `RFN-${ym}-${String(seq).padStart(5, '0')}`;

      const refRes = await client.query(
        `INSERT INTO refunds (refund_number, invoice_id, payment_id, amount, refund_method, reason, idempotency_key, authorized_by, processed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING *, amount::text`,
        [
          refundNumber,
          id,
          data.paymentId || null,
          check.normalizedAmount,
          data.refundMethod,
          data.reason,
          data.idempotencyKey || null,
          auth.user.id,
        ]
      );

      await client.query(
        `UPDATE invoices
         SET refunded_amount = $1, payment_status = $2, updated_at = NOW()
         WHERE id = $3`,
        [totals.refundedAmount, totals.paymentStatus, id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'refund.processed',
        entityType: 'refund',
        entityId: refRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: {
          refundNumber,
          invoiceId: id,
          amount: check.normalizedAmount,
          reason: data.reason,
        },
      });

      return { refund: refRes.rows[0], deduplicated: false };
    });

    return ok(res, result, undefined, result.deduplicated ? 200 : 201);
  })
);

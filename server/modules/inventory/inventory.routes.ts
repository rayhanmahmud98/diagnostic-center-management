import { Router } from 'express';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { asyncHandler, ok } from '../../utils/http';

export const inventoryRouter = Router();
inventoryRouter.use(requireAuth);

const supplierSchema = z.object({
  companyName: z.string().trim().min(2).max(150),
  contactPerson: z.string().trim().max(120).optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  email: z.string().trim().email().optional().or(z.literal('')),
  address: z.string().trim().max(300).optional().or(z.literal('')),
  productsSupplied: z.string().trim().max(500).optional().or(z.literal('')),
  outstandingPayable: z.coerce.number().min(0).default(0),
  isActive: z.boolean().default(true),
});

const itemSchema = z.object({
  itemCode: z.string().trim().min(2).max(40).toUpperCase(),
  name: z.string().trim().min(2).max(150),
  category: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(40),
  minimumStockLevel: z.coerce.number().min(0).default(5),
  defaultSupplierId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().default(true),
});

const stockInSchema = z.object({
  itemId: z.string().uuid(),
  supplierId: z.string().uuid().optional().nullable(),
  batchNumber: z.string().trim().min(1).max(80),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  purchasePrice: z.coerce.number().min(0).default(0),
  quantity: z.coerce.number().positive('Quantity must be greater than zero'),
  reason: z.string().trim().min(2).max(250).default('Stock purchase / receipt'),
  referenceNote: z.string().trim().max(250).optional().or(z.literal('')),
});

const stockOutSchema = z.object({
  itemId: z.string().uuid(),
  batchId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be greater than zero'),
  reason: z.string().trim().min(2).max(250),
  referenceNote: z.string().trim().max(250).optional().or(z.literal('')),
});

const stockAdjustSchema = z.object({
  itemId: z.string().uuid(),
  batchId: z.string().uuid().optional().nullable(),
  direction: z.enum(['adjustment_in', 'adjustment_out']),
  quantity: z.coerce.number().positive(),
  reason: z.string().trim().min(5, 'Adjustment reason is mandatory').max(300),
});

inventoryRouter.get(
  '/suppliers',
  requirePermission([PERMISSIONS.SUPPLIERS_VIEW, PERMISSIONS.INVENTORY_VIEW]),
  asyncHandler(async (_req, res) => {
    const result = await pool.query(
      `SELECT s.*, s.outstanding_payable::text,
              COUNT(DISTINCT ib.id)::int AS batch_count,
              COALESCE(SUM(ib.quantity_received * ib.purchase_price), 0)::numeric(12,2)::text AS total_purchased_value
       FROM suppliers s
       LEFT JOIN inventory_batches ib ON ib.supplier_id = s.id
       GROUP BY s.id
       ORDER BY s.company_name ASC`
    );
    return ok(res, result.rows);
  })
);

inventoryRouter.post(
  '/suppliers',
  requirePermission(PERMISSIONS.SUPPLIERS_MANAGE),
  validateBody(supplierSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const created = await withTransaction(async (client) => {
      const seq = await nextSequenceValue(client, 'supplier_code');
      const code = `SUP-${String(seq).padStart(4, '0')}`;
      const ins = await client.query(
        `INSERT INTO suppliers (supplier_code, company_name, contact_person, phone, email, address, products_supplied, outstanding_payable, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *, outstanding_payable::text`,
        [
          code,
          data.companyName,
          data.contactPerson || null,
          data.phone || null,
          data.email || null,
          data.address || null,
          data.productsSupplied || null,
          data.outstandingPayable.toFixed(2),
          data.isActive,
        ]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: ins.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { supplierCode: code, companyName: data.companyName },
      });
      return ins.rows[0];
    });
    return ok(res, created, undefined, 201);
  })
);

inventoryRouter.put(
  '/suppliers/:id',
  requirePermission(PERMISSIONS.SUPPLIERS_MANAGE),
  validateBody(supplierSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;
    const updated = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE suppliers
         SET company_name = $1, contact_person = $2, phone = $3, email = $4, address = $5,
             products_supplied = $6, outstanding_payable = $7, is_active = $8, updated_at = NOW()
         WHERE id = $9
         RETURNING *, outstanding_payable::text`,
        [
          data.companyName,
          data.contactPerson || null,
          data.phone || null,
          data.email || null,
          data.address || null,
          data.productsSupplied || null,
          data.outstandingPayable.toFixed(2),
          data.isActive,
          id,
        ]
      );
      if (upd.rows.length === 0) throw new NotFoundError('Supplier not found.');
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'supplier.updated',
        entityType: 'supplier',
        entityId: id,
        ipAddress: req.ip || null,
      });
      return upd.rows[0];
    });
    return ok(res, updated);
  })
);

inventoryRouter.get(
  '/items',
  requirePermission(PERMISSIONS.INVENTORY_VIEW),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const params: unknown[] = [];
    let whereClause = '';
    if (search) {
      params.push(`%${search}%`);
      whereClause = `WHERE ii.item_code ILIKE $1 OR ii.name ILIKE $1 OR ii.category ILIKE $1`;
    }

    const items = await pool.query(
      `SELECT ii.*, ii.current_quantity::text, ii.minimum_stock_level::text,
              s.company_name AS default_supplier_name,
              (ii.current_quantity <= ii.minimum_stock_level) AS is_low_stock,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'id', ib.id, 'batch_number', ib.batch_number, 'expiry_date', ib.expiry_date,
                  'purchase_price', ib.purchase_price::text, 'quantity_remaining', ib.quantity_remaining::text,
                  'supplier_name', sup.company_name
                ) ORDER BY ib.expiry_date ASC NULLS LAST)
                 FROM inventory_batches ib
                 LEFT JOIN suppliers sup ON sup.id = ib.supplier_id
                 WHERE ib.item_id = ii.id AND ib.quantity_remaining > 0),
                '[]'::json
              ) AS active_batches
       FROM inventory_items ii
       LEFT JOIN suppliers s ON s.id = ii.default_supplier_id
       ${whereClause}
       ORDER BY ii.name ASC`,
      params
    );

    const expiryAlerts = await pool.query(
      `SELECT ib.id, ib.batch_number, ib.expiry_date, ib.quantity_remaining::text,
              ii.id AS item_id, ii.item_code, ii.name AS item_name, ii.unit,
              (ib.expiry_date <= CURRENT_DATE) AS is_expired
       FROM inventory_batches ib
       JOIN inventory_items ii ON ii.id = ib.item_id
       WHERE ib.quantity_remaining > 0
         AND ib.expiry_date IS NOT NULL
         AND ib.expiry_date <= CURRENT_DATE + INTERVAL '30 days'
       ORDER BY ib.expiry_date ASC`
    );

    return ok(res, { items: items.rows, expiryAlerts: expiryAlerts.rows });
  })
);

inventoryRouter.post(
  '/items',
  requirePermission(PERMISSIONS.INVENTORY_MANAGE),
  validateBody(itemSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const created = await withTransaction(async (client) => {
      const ins = await client.query(
        `INSERT INTO inventory_items (item_code, name, category, unit, minimum_stock_level, default_supplier_id, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *, current_quantity::text, minimum_stock_level::text`,
        [
          data.itemCode,
          data.name,
          data.category,
          data.unit,
          data.minimumStockLevel.toFixed(2),
          data.defaultSupplierId || null,
          data.isActive,
        ]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'inventory.item_created',
        entityType: 'inventory_item',
        entityId: ins.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { itemCode: data.itemCode, name: data.name },
      });
      return ins.rows[0];
    });
    return ok(res, created, undefined, 201);
  })
);

inventoryRouter.post(
  '/stock-in',
  requirePermission(PERMISSIONS.INVENTORY_MANAGE),
  validateBody(stockInSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const qtyStr = new Decimal(data.quantity).toFixed(2);

    const txResult = await withTransaction(async (client) => {
      const itemRes = await client.query<{ id: string; current_quantity: string; item_code: string }>(
        'SELECT id, current_quantity::text, item_code FROM inventory_items WHERE id = $1 FOR UPDATE',
        [data.itemId]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Inventory item not found.');

      const batchRes = await client.query<{ id: string }>(
        `INSERT INTO inventory_batches (item_id, supplier_id, batch_number, expiry_date, purchase_price, quantity_received, quantity_remaining)
         VALUES ($1, $2, $3, $4, $5, $6, $6)
         ON CONFLICT (item_id, batch_number) DO UPDATE
           SET quantity_received = inventory_batches.quantity_received + EXCLUDED.quantity_received,
               quantity_remaining = inventory_batches.quantity_remaining + EXCLUDED.quantity_remaining,
               purchase_price = EXCLUDED.purchase_price,
               expiry_date = COALESCE(EXCLUDED.expiry_date, inventory_batches.expiry_date)
         RETURNING id`,
        [
          data.itemId,
          data.supplierId || null,
          data.batchNumber,
          data.expiryDate || null,
          data.purchasePrice.toFixed(2),
          qtyStr,
        ]
      );

      const newQty = new Decimal(itemRes.rows[0].current_quantity).plus(qtyStr).toFixed(2);
      await client.query(
        'UPDATE inventory_items SET current_quantity = $1, updated_at = NOW() WHERE id = $2',
        [newQty, data.itemId]
      );

      const tx = await client.query(
        `INSERT INTO inventory_transactions (item_id, batch_id, supplier_id, tx_type, quantity, unit_cost, reason, reference_note, performed_by)
         VALUES ($1,$2,$3,'stock_in',$4,$5,$6,$7,$8)
         RETURNING *, quantity::text, unit_cost::text`,
        [
          data.itemId,
          batchRes.rows[0].id,
          data.supplierId || null,
          qtyStr,
          data.purchasePrice.toFixed(2),
          data.reason,
          data.referenceNote || null,
          auth.user.id,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'inventory.stock_in',
        entityType: 'inventory_item',
        entityId: data.itemId,
        ipAddress: req.ip || null,
        metadata: { itemCode: itemRes.rows[0].item_code, batchNumber: data.batchNumber, quantity: qtyStr },
      });
      return tx.rows[0];
    });

    return ok(res, txResult, undefined, 201);
  })
);

inventoryRouter.post(
  '/stock-out',
  requirePermission(PERMISSIONS.INVENTORY_MANAGE),
  validateBody(stockOutSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const qtyDec = new Decimal(data.quantity).toDecimalPlaces(2);

    const txResult = await withTransaction(async (client) => {
      const itemRes = await client.query<{ id: string; current_quantity: string; item_code: string }>(
        'SELECT id, current_quantity::text, item_code FROM inventory_items WHERE id = $1 FOR UPDATE',
        [data.itemId]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Inventory item not found.');

      const currentQty = new Decimal(itemRes.rows[0].current_quantity);
      if (qtyDec.gt(currentQty)) {
        throw new BadRequestError(`Insufficient stock. Available: ${currentQty.toFixed(2)}, requested: ${qtyDec.toFixed(2)}.`);
      }

      let targetBatchId: string | null = data.batchId || null;
      if (targetBatchId) {
        const batchRes = await client.query<{ quantity_remaining: string }>(
          'SELECT quantity_remaining::text FROM inventory_batches WHERE id = $1 AND item_id = $2 FOR UPDATE',
          [targetBatchId, data.itemId]
        );
        if (batchRes.rows.length === 0) throw new NotFoundError('Selected batch not found.');
        const batchAvail = new Decimal(batchRes.rows[0].quantity_remaining);
        if (qtyDec.gt(batchAvail)) {
          throw new BadRequestError(`Batch has only ${batchAvail.toFixed(2)} remaining.`);
        }
        await client.query(
          'UPDATE inventory_batches SET quantity_remaining = $1 WHERE id = $2',
          [batchAvail.minus(qtyDec).toFixed(2), targetBatchId]
        );
      } else {
        // Deduct FEFO (earliest expiry first) across active batches if present
        const batches = await client.query<{ id: string; quantity_remaining: string }>(
          `SELECT id, quantity_remaining::text
           FROM inventory_batches
           WHERE item_id = $1 AND quantity_remaining > 0
           ORDER BY expiry_date ASC NULLS LAST, received_at ASC
           FOR UPDATE`,
          [data.itemId]
        );
        let remainingToDeduct = qtyDec;
        for (const b of batches.rows) {
          if (remainingToDeduct.lte(0)) break;
          if (!targetBatchId) targetBatchId = b.id;
          const bAvail = new Decimal(b.quantity_remaining);
          const take = Decimal.min(bAvail, remainingToDeduct);
          await client.query('UPDATE inventory_batches SET quantity_remaining = $1 WHERE id = $2', [
            bAvail.minus(take).toFixed(2),
            b.id,
          ]);
          remainingToDeduct = remainingToDeduct.minus(take);
        }
        if (batches.rows.length > 0 && remainingToDeduct.gt(0)) {
          throw new BadRequestError(
            `Active batch quantities are insufficient to cover requested deduction (${remainingToDeduct.toFixed(2)} short). Reconcile batch quantities first.`
          );
        }
      }

      const newQty = currentQty.minus(qtyDec).toFixed(2);
      await client.query('UPDATE inventory_items SET current_quantity = $1, updated_at = NOW() WHERE id = $2', [
        newQty,
        data.itemId,
      ]);

      const tx = await client.query(
        `INSERT INTO inventory_transactions (item_id, batch_id, tx_type, quantity, reason, reference_note, performed_by)
         VALUES ($1,$2,'stock_out',$3,$4,$5,$6)
         RETURNING *, quantity::text`,
        [data.itemId, targetBatchId, qtyDec.toFixed(2), data.reason, data.referenceNote || null, auth.user.id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'inventory.stock_out',
        entityType: 'inventory_item',
        entityId: data.itemId,
        ipAddress: req.ip || null,
        metadata: { itemCode: itemRes.rows[0].item_code, quantity: qtyDec.toFixed(2), reason: data.reason },
      });

      return tx.rows[0];
    });

    return ok(res, txResult, undefined, 201);
  })
);

inventoryRouter.post(
  '/adjust',
  requirePermission(PERMISSIONS.INVENTORY_ADJUST),
  validateBody(stockAdjustSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const qtyDec = new Decimal(data.quantity).toDecimalPlaces(2);

    const txResult = await withTransaction(async (client) => {
      const itemRes = await client.query<{ id: string; current_quantity: string; item_code: string }>(
        'SELECT id, current_quantity::text, item_code FROM inventory_items WHERE id = $1 FOR UPDATE',
        [data.itemId]
      );
      if (itemRes.rows.length === 0) throw new NotFoundError('Inventory item not found.');

      const currentQty = new Decimal(itemRes.rows[0].current_quantity);
      const nextQty =
        data.direction === 'adjustment_in' ? currentQty.plus(qtyDec) : currentQty.minus(qtyDec);

      if (nextQty.isNegative()) {
        throw new BadRequestError('Adjustment would cause negative stock.');
      }

      if (data.batchId) {
        const bRes = await client.query<{ quantity_remaining: string }>(
          'SELECT quantity_remaining::text FROM inventory_batches WHERE id = $1 AND item_id = $2 FOR UPDATE',
          [data.batchId, data.itemId]
        );
        if (bRes.rows.length === 0) throw new NotFoundError('Batch not found.');
        const bNext =
          data.direction === 'adjustment_in'
            ? new Decimal(bRes.rows[0].quantity_remaining).plus(qtyDec)
            : new Decimal(bRes.rows[0].quantity_remaining).minus(qtyDec);
        if (bNext.isNegative()) throw new BadRequestError('Adjustment would cause negative batch stock.');
        await client.query('UPDATE inventory_batches SET quantity_remaining = $1 WHERE id = $2', [
          bNext.toFixed(2),
          data.batchId,
        ]);
      }

      await client.query('UPDATE inventory_items SET current_quantity = $1, updated_at = NOW() WHERE id = $2', [
        nextQty.toFixed(2),
        data.itemId,
      ]);

      const tx = await client.query(
        `INSERT INTO inventory_transactions (item_id, batch_id, tx_type, quantity, reason, performed_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *, quantity::text`,
        [data.itemId, data.batchId || null, data.direction, qtyDec.toFixed(2), data.reason, auth.user.id]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'inventory.adjusted',
        entityType: 'inventory_item',
        entityId: data.itemId,
        ipAddress: req.ip || null,
        metadata: {
          itemCode: itemRes.rows[0].item_code,
          direction: data.direction,
          quantity: qtyDec.toFixed(2),
          reason: data.reason,
        },
      });
      return tx.rows[0];
    });

    return ok(res, txResult, undefined, 201);
  })
);

inventoryRouter.get(
  '/transactions',
  requirePermission(PERMISSIONS.INVENTORY_VIEW),
  asyncHandler(async (_req, res) => {
    const result = await pool.query(
      `SELECT it.*, it.quantity::text, it.unit_cost::text,
              ii.item_code, ii.name AS item_name, ii.unit,
              ib.batch_number, sup.company_name AS supplier_name, u.username AS performed_by_username
       FROM inventory_transactions it
       JOIN inventory_items ii ON ii.id = it.item_id
       LEFT JOIN inventory_batches ib ON ib.id = it.batch_id
       LEFT JOIN suppliers sup ON sup.id = it.supplier_id
       LEFT JOIN users u ON u.id = it.performed_by
       ORDER BY it.created_at DESC
       LIMIT 200`
    );
    return ok(res, result.rows);
  })
);

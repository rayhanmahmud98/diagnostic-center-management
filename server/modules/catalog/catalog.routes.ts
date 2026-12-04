import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { asyncHandler, ok } from '../../utils/http';

export const catalogRouter = Router();
catalogRouter.use(requireAuth);

const categorySchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).optional().or(z.literal('')),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

const testSchema = z.object({
  categoryId: z.string().uuid(),
  testCode: z.string().trim().min(2).max(32).toUpperCase(),
  name: z.string().trim().min(2).max(150),
  specimenType: z.string().trim().min(2).max(80),
  preparationInstructions: z.string().trim().max(1000).optional().or(z.literal('')),
  price: z.coerce.number().min(0).max(1000000),
  turnaroundHours: z.coerce.number().int().min(1).max(720).default(24),
  resultType: z.enum(['numeric', 'text', 'qualitative', 'positive_negative']),
  unit: z.string().trim().max(40).optional().or(z.literal('')),
  refRangeLow: z.coerce.number().optional().nullable(),
  refRangeHigh: z.coerce.number().optional().nullable(),
  refRangeText: z.string().trim().max(300).optional().or(z.literal('')),
  criticalLow: z.coerce.number().optional().nullable(),
  criticalHigh: z.coerce.number().optional().nullable(),
  qualitativeOptions: z.array(z.string().trim().min(1)).default([]),
  reportTemplate: z.string().trim().max(60).default('standard'),
  isActive: z.boolean().default(true),
});

const packageSchema = z.object({
  packageCode: z.string().trim().min(2).max(32).toUpperCase(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  packagePrice: z.coerce.number().min(0).max(1000000),
  discountRuleNote: z.string().trim().max(300).optional().or(z.literal('')),
  testIds: z.array(z.string().uuid()).min(1, 'Select at least one test for the package'),
  isActive: z.boolean().default(true),
});

catalogRouter.get(
  '/categories',
  requirePermission(PERMISSIONS.CATALOG_VIEW),
  asyncHandler(async (_req, res) => {
    const result = await pool.query('SELECT * FROM test_categories ORDER BY sort_order ASC, name ASC');
    return ok(res, result.rows);
  })
);

catalogRouter.post(
  '/categories',
  requirePermission(PERMISSIONS.CATALOG_MANAGE),
  validateBody(categorySchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const created = await withTransaction(async (client) => {
      const resCat = await client.query(
        `INSERT INTO test_categories (code, name, description, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [data.code, data.name, data.description || null, data.sortOrder, data.isActive]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'catalog.category_created',
        entityType: 'test_category',
        entityId: resCat.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { code: data.code, name: data.name },
      });
      return resCat.rows[0];
    });
    return ok(res, created, undefined, 201);
  })
);

catalogRouter.get(
  '/tests',
  requirePermission(PERMISSIONS.CATALOG_VIEW),
  asyncHandler(async (req, res) => {
    const activeOnly = req.query.activeOnly === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (activeOnly) conds.push('dt.is_active = TRUE');
    if (categoryId) {
      params.push(categoryId);
      conds.push(`dt.category_id = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(dt.test_code ILIKE $${params.length} OR dt.name ILIKE $${params.length} OR dt.specimen_type ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT dt.*, dt.price::text AS price, tc.name AS category_name, tc.code AS category_code
       FROM diagnostic_tests dt
       JOIN test_categories tc ON tc.id = dt.category_id
       ${whereClause}
       ORDER BY tc.sort_order ASC, dt.name ASC`,
      params
    );
    return ok(res, result.rows);
  })
);

catalogRouter.post(
  '/tests',
  requirePermission(PERMISSIONS.CATALOG_MANAGE),
  validateBody(testSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    if (
      data.refRangeLow != null &&
      data.refRangeHigh != null &&
      data.refRangeLow > data.refRangeHigh
    ) {
      throw new BadRequestError('Reference range low cannot exceed reference range high.');
    }

    const created = await withTransaction(async (client) => {
      const ins = await client.query(
        `INSERT INTO diagnostic_tests (
           category_id, test_code, name, specimen_type, preparation_instructions,
           price, turnaround_hours, result_type, unit, ref_range_low, ref_range_high,
           ref_range_text, critical_low, critical_high, qualitative_options, report_template, is_active
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17)
         RETURNING *, price::text AS price`,
        [
          data.categoryId,
          data.testCode,
          data.name,
          data.specimenType,
          data.preparationInstructions || null,
          data.price.toFixed(2),
          data.turnaroundHours,
          data.resultType,
          data.unit || null,
          data.refRangeLow ?? null,
          data.refRangeHigh ?? null,
          data.refRangeText || null,
          data.criticalLow ?? null,
          data.criticalHigh ?? null,
          JSON.stringify(data.qualitativeOptions),
          data.reportTemplate,
          data.isActive,
        ]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'catalog.test_created',
        entityType: 'diagnostic_test',
        entityId: ins.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { testCode: data.testCode, name: data.name, price: data.price },
      });
      return ins.rows[0];
    });
    return ok(res, created, undefined, 201);
  })
);

catalogRouter.put(
  '/tests/:id',
  requirePermission(PERMISSIONS.CATALOG_MANAGE),
  validateBody(testSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;
    if (
      data.refRangeLow != null &&
      data.refRangeHigh != null &&
      data.refRangeLow > data.refRangeHigh
    ) {
      throw new BadRequestError('Reference range low cannot exceed reference range high.');
    }

    const updated = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE diagnostic_tests
         SET category_id = $1, test_code = $2, name = $3, specimen_type = $4,
             preparation_instructions = $5, price = $6, turnaround_hours = $7,
             result_type = $8, unit = $9, ref_range_low = $10, ref_range_high = $11,
             ref_range_text = $12, critical_low = $13, critical_high = $14,
             qualitative_options = $15::jsonb, report_template = $16, is_active = $17, updated_at = NOW()
         WHERE id = $18
         RETURNING *, price::text AS price`,
        [
          data.categoryId,
          data.testCode,
          data.name,
          data.specimenType,
          data.preparationInstructions || null,
          data.price.toFixed(2),
          data.turnaroundHours,
          data.resultType,
          data.unit || null,
          data.refRangeLow ?? null,
          data.refRangeHigh ?? null,
          data.refRangeText || null,
          data.criticalLow ?? null,
          data.criticalHigh ?? null,
          JSON.stringify(data.qualitativeOptions),
          data.reportTemplate,
          data.isActive,
          id,
        ]
      );
      if (upd.rows.length === 0) throw new NotFoundError('Diagnostic test not found.');

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'catalog.test_updated',
        entityType: 'diagnostic_test',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { testCode: data.testCode, price: data.price, isActive: data.isActive },
      });
      return upd.rows[0];
    });
    return ok(res, updated);
  })
);

catalogRouter.get(
  '/packages',
  requirePermission(PERMISSIONS.CATALOG_VIEW),
  asyncHandler(async (req, res) => {
    const activeOnly = req.query.activeOnly === 'true';
    const whereClause = activeOnly ? 'WHERE tp.is_active = TRUE' : '';
    const result = await pool.query(
      `SELECT tp.*, tp.package_price::text AS package_price,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'id', dt.id, 'test_code', dt.test_code, 'name', dt.name,
                  'specimen_type', dt.specimen_type, 'price', dt.price::text
                ) ORDER BY dt.name)
                 FROM test_package_items tpi
                 JOIN diagnostic_tests dt ON dt.id = tpi.test_id
                 WHERE tpi.package_id = tp.id),
                '[]'::json
              ) AS tests
       FROM test_packages tp
       ${whereClause}
       ORDER BY tp.name ASC`
    );
    return ok(res, result.rows);
  })
);

catalogRouter.post(
  '/packages',
  requirePermission(PERMISSIONS.CATALOG_MANAGE),
  validateBody(packageSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    const uniqueTestIds = [...new Set(data.testIds)];

    const created = await withTransaction(async (client) => {
      const pkgRes = await client.query(
        `INSERT INTO test_packages (package_code, name, description, package_price, discount_rule_note, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *, package_price::text AS package_price`,
        [
          data.packageCode,
          data.name,
          data.description || null,
          data.packagePrice.toFixed(2),
          data.discountRuleNote || null,
          data.isActive,
        ]
      );
      const pkgId = pkgRes.rows[0].id;
      for (const testId of uniqueTestIds) {
        await client.query(
          'INSERT INTO test_package_items (package_id, test_id) VALUES ($1, $2)',
          [pkgId, testId]
        );
      }
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'catalog.package_created',
        entityType: 'test_package',
        entityId: pkgId,
        ipAddress: req.ip || null,
        metadata: { packageCode: data.packageCode, packagePrice: data.packagePrice, testCount: uniqueTestIds.length },
      });
      return pkgRes.rows[0];
    });

    return ok(res, created, undefined, 201);
  })
);

catalogRouter.put(
  '/packages/:id',
  requirePermission(PERMISSIONS.CATALOG_MANAGE),
  validateBody(packageSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;
    const uniqueTestIds = [...new Set(data.testIds)];

    const updated = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE test_packages
         SET package_code = $1, name = $2, description = $3, package_price = $4,
             discount_rule_note = $5, is_active = $6, updated_at = NOW()
         WHERE id = $7
         RETURNING *, package_price::text AS package_price`,
        [
          data.packageCode,
          data.name,
          data.description || null,
          data.packagePrice.toFixed(2),
          data.discountRuleNote || null,
          data.isActive,
          id,
        ]
      );
      if (upd.rows.length === 0) throw new NotFoundError('Test package not found.');

      await client.query('DELETE FROM test_package_items WHERE package_id = $1', [id]);
      for (const testId of uniqueTestIds) {
        await client.query('INSERT INTO test_package_items (package_id, test_id) VALUES ($1, $2)', [id, testId]);
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'catalog.package_updated',
        entityType: 'test_package',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { packageCode: data.packageCode, packagePrice: data.packagePrice },
      });
      return upd.rows[0];
    });

    return ok(res, updated);
  })
);

import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { env, ensureDataDirectories } from '../../config/env';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_BYTES,
  assertSafeUploadContent,
  generateSafeStorageFilename,
  resolveConfinedPath,
} from '../../utils/fileSafety';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const expensesRouter = Router();
expensesRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RECEIPT_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_RECEIPT_MIME_TYPES.has(file.mimetype)) {
      cb(new BadRequestError('Receipt must be PDF, PNG, JPEG, or WebP.'));
      return;
    }
    cb(null, true);
  },
});

const createExpenseSchema = z.object({
  categoryId: z.string().uuid(),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.coerce.number().positive('Expense amount must be greater than zero'),
  paymentMethod: z.string().trim().min(2).max(60),
  description: z.string().trim().min(3).max(500),
  responsibleStaffId: z.string().uuid().optional().nullable().or(z.literal('')),
});

expensesRouter.get(
  '/categories',
  requirePermission(PERMISSIONS.EXPENSES_VIEW),
  asyncHandler(async (_req, res) => {
    const result = await pool.query('SELECT * FROM expense_categories ORDER BY name ASC');
    return ok(res, result.rows);
  })
);

expensesRouter.get(
  '/',
  requirePermission(PERMISSIONS.EXPENSES_VIEW),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const fromDate = typeof req.query.from === 'string' ? req.query.from : '';
    const toDate = typeof req.query.to === 'string' ? req.query.to : '';
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : '';

    const params: unknown[] = [];
    const conds: string[] = [];
    if (fromDate) {
      params.push(fromDate);
      conds.push(`e.expense_date >= $${params.length}::date`);
    }
    if (toDate) {
      params.push(toDate);
      conds.push(`e.expense_date <= $${params.length}::date`);
    }
    if (categoryId) {
      params.push(categoryId);
      conds.push(`e.category_id = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conds.push(`(e.expense_number ILIKE $${params.length} OR e.description ILIKE $${params.length})`);
    }
    const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const countRes = await pool.query<{ total: string; sum_amount: string }>(
      `SELECT COUNT(*)::text AS total, COALESCE(SUM(e.amount), 0)::numeric(12,2)::text AS sum_amount
       FROM expenses e ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT e.*, e.amount::text, ec.name AS category_name, ec.code AS category_code,
              sp.full_name AS responsible_staff_name, u.username AS recorded_by_username,
              (e.receipt_stored_path IS NOT NULL) AS has_receipt
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       LEFT JOIN staff_profiles sp ON sp.id = e.responsible_staff_id
       LEFT JOIN users u ON u.id = e.recorded_by
       ${whereClause}
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, { items: rowsRes.rows, totalAmount: countRes.rows[0].sum_amount }, buildPaginationMeta(page, pageSize, total));
  })
);

expensesRouter.post(
  '/',
  requirePermission(PERMISSIONS.EXPENSES_MANAGE),
  upload.single('receipt'),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const data = createExpenseSchema.parse(req.body);

    let storedFileName: string | null = null;
    let targetPath: string | null = null;
    if (req.file) {
      assertSafeUploadContent(req.file.buffer, req.file.mimetype);
      ensureDataDirectories();
      storedFileName = generateSafeStorageFilename(req.file.originalname, req.file.mimetype);
      targetPath = resolveConfinedPath(env.uploadsDir, storedFileName);
      fs.writeFileSync(targetPath, req.file.buffer);
    }

    try {
      const created = await withTransaction(async (client) => {
        const catCheck = await client.query('SELECT id FROM expense_categories WHERE id = $1', [data.categoryId]);
        if (catCheck.rows.length === 0) {
          throw new NotFoundError('Selected expense category does not exist.');
        }

        const ym = data.expenseDate.slice(0, 7).replace('-', '');
        const seq = await nextSequenceValue(client, `expense_${ym}`);
        const expenseNumber = `EXP-${ym}-${String(seq).padStart(5, '0')}`;

        const ins = await client.query(
          `INSERT INTO expenses (
             expense_number, category_id, expense_date, amount, payment_method, description,
             responsible_staff_id, receipt_original_name, receipt_stored_path, receipt_mime_type, receipt_size_bytes, recorded_by
           )
           VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           RETURNING *, amount::text`,
          [
            expenseNumber,
            data.categoryId,
            data.expenseDate,
            data.amount.toFixed(2),
            data.paymentMethod,
            data.description,
            data.responsibleStaffId || null,
            req.file?.originalname || null,
            storedFileName,
            req.file?.mimetype || null,
            req.file?.size ?? null,
            auth.user.id,
          ]
        );

        await recordAuditLog(client, {
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'expense.recorded',
          entityType: 'expense',
          entityId: ins.rows[0].id,
          ipAddress: req.ip || null,
          metadata: {
            expenseNumber,
            amount: data.amount.toFixed(2),
            hasReceipt: Boolean(storedFileName),
          },
        });
        return ins.rows[0];
      });

      return ok(res, created, undefined, 201);
    } catch (err) {
      if (targetPath && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // Best-effort cleanup
        }
      }
      throw err;
    }
  })
);

expensesRouter.get(
  '/:id/receipt',
  requirePermission(PERMISSIONS.EXPENSES_VIEW),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const expRes = await pool.query<{
      receipt_stored_path: string | null;
      receipt_original_name: string | null;
      receipt_mime_type: string | null;
    }>(
      'SELECT receipt_stored_path, receipt_original_name, receipt_mime_type FROM expenses WHERE id = $1',
      [id]
    );
    if (expRes.rows.length === 0 || !expRes.rows[0].receipt_stored_path) {
      throw new NotFoundError('Receipt attachment not found.');
    }

    const row = expRes.rows[0];
    const safePath = resolveConfinedPath(env.uploadsDir, row.receipt_stored_path!);
    if (!fs.existsSync(safePath)) {
      throw new NotFoundError('Receipt file is missing from storage.');
    }

    res.setHeader('Content-Type', row.receipt_mime_type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${(row.receipt_original_name || 'receipt').replace(/[^a-zA-Z0-9._-]/g, '_')}"`
    );
    return res.sendFile(safePath);
  })
);

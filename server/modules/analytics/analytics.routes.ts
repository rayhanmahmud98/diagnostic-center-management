import { Router } from 'express';
import ExcelJS from 'exceljs';
import { calculateNetOperatingBalance } from '../../../shared/finance';
import { PERMISSIONS, hasPermission } from '../../../shared/permissions';
import { pool } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { asyncHandler, ok } from '../../utils/http';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get(
  '/dashboard',
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  asyncHandler(async (req, res) => {
    const perms = req.auth!.user.permissions;
    const canSeeFinance = hasPermission(perms, [PERMISSIONS.FINANCE_VIEW, PERMISSIONS.BILLING_VIEW]);

    const [
      patientCounts,
      appointmentCounts,
      workflowCounts,
      inventoryAlerts,
      dailyPatientTrend,
      orderStatusDist,
      categoryDist,
      recentOrders,
    ] = await Promise.all([
      pool.query<{ total_patients: number; today_registrations: number }>(
        `SELECT COUNT(*)::int AS total_patients,
                COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)::int AS today_registrations
         FROM patients`
      ),
      pool.query<{ today_appointments: number; waiting_visits: number }>(
        `SELECT (SELECT COUNT(*)::int FROM appointments WHERE scheduled_at::date = CURRENT_DATE AND status <> 'cancelled') AS today_appointments,
                (SELECT COUNT(*)::int FROM visits WHERE visit_date = CURRENT_DATE AND status IN ('waiting', 'in_progress')) AS waiting_visits`
      ),
      pool.query<{
        active_orders: number;
        pending_samples: number;
        in_processing: number;
        pending_results: number;
        pending_verification: number;
        released_reports_today: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM test_orders WHERE status NOT IN ('released', 'cancelled')) AS active_orders,
           (SELECT COUNT(*)::int FROM samples WHERE status IN ('waiting', 'recollection_required')) AS pending_samples,
           (SELECT COUNT(*)::int FROM test_order_items WHERE workflow_status = 'processing') AS in_processing,
           (SELECT COUNT(*)::int FROM test_order_items WHERE workflow_status IN ('sample_received', 'processing', 'rejected')) AS pending_results,
           (SELECT COUNT(*)::int FROM test_results WHERE status IN ('submitted', 'amended')) AS pending_verification,
           (SELECT COUNT(*)::int FROM reports WHERE status = 'released' AND released_at::date = CURRENT_DATE) AS released_reports_today`
      ),
      pool.query<{ low_stock_count: number; expiring_soon_count: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM inventory_items WHERE is_active = TRUE AND current_quantity <= minimum_stock_level) AS low_stock_count,
           (SELECT COUNT(*)::int FROM inventory_batches WHERE quantity_remaining > 0 AND expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days') AS expiring_soon_count`
      ),
      pool.query<{ day: string; registrations: number }>(
        `SELECT d::date::text AS day, COUNT(p.id)::int AS registrations
         FROM generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d
         LEFT JOIN patients p ON p.created_at::date = d::date
         GROUP BY d
         ORDER BY d ASC`
      ),
      pool.query<{ status: string; count: number }>(
        `SELECT status, COUNT(*)::int AS count FROM test_orders GROUP BY status ORDER BY count DESC`
      ),
      pool.query<{ category: string; count: number }>(
        `SELECT tc.name AS category, COUNT(toi.id)::int AS count
         FROM test_order_items toi
         JOIN diagnostic_tests dt ON dt.id = toi.test_id
         JOIN test_categories tc ON tc.id = dt.category_id
         WHERE toi.workflow_status <> 'cancelled'
         GROUP BY tc.name
         ORDER BY count DESC
         LIMIT 8`
      ),
      pool.query(
        `SELECT o.id, o.order_number, o.priority, o.status, o.ordered_at,
                p.patient_code, p.full_name AS patient_name
         FROM test_orders o
         JOIN patients p ON p.id = o.patient_id
         ORDER BY o.ordered_at DESC
         LIMIT 8`
      ),
    ]);

    let finance = null;
    let revenueTrend: Array<{ day: string; billed: string; collected: string }> = [];
    let paymentDistribution: Array<{ payment_method: string; total: string }> = [];

    if (canSeeFinance) {
      const [finKpis, revTrendRes, payDistRes] = await Promise.all([
        pool.query<{
          today_billed: string;
          today_collected: string;
          outstanding_dues: string;
          month_expenses: string;
        }>(
          `SELECT
             COALESCE((SELECT SUM(total_amount) FROM invoices WHERE issued_at::date = CURRENT_DATE AND payment_status <> 'void'), 0)::numeric(12,2)::text AS today_billed,
             COALESCE((SELECT SUM(amount) FROM payments WHERE paid_at::date = CURRENT_DATE), 0)::numeric(12,2)::text AS today_collected,
             COALESCE((SELECT SUM(due_amount) FROM invoices WHERE payment_status <> 'void'), 0)::numeric(12,2)::text AS outstanding_dues,
             COALESCE((SELECT SUM(amount) FROM expenses WHERE DATE_TRUNC('month', expense_date) = DATE_TRUNC('month', CURRENT_DATE)), 0)::numeric(12,2)::text AS month_expenses`
        ),
        pool.query<{ day: string; billed: string; collected: string }>(
          `SELECT d::date::text AS day,
                  COALESCE((SELECT SUM(total_amount) FROM invoices WHERE issued_at::date = d::date AND payment_status <> 'void'), 0)::numeric(12,2)::text AS billed,
                  COALESCE((SELECT SUM(amount) FROM payments WHERE paid_at::date = d::date), 0)::numeric(12,2)::text AS collected
           FROM generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d
           ORDER BY d ASC`
        ),
        pool.query<{ payment_method: string; total: string }>(
          `SELECT payment_method, COALESCE(SUM(amount), 0)::numeric(12,2)::text AS total
           FROM payments
           WHERE paid_at >= CURRENT_DATE - INTERVAL '30 days'
           GROUP BY payment_method
           ORDER BY SUM(amount) DESC`
        ),
      ]);
      finance = finKpis.rows[0];
      revenueTrend = revTrendRes.rows;
      paymentDistribution = payDistRes.rows;
    }

    return ok(res, {
      patients: patientCounts.rows[0],
      appointments: appointmentCounts.rows[0],
      workflow: workflowCounts.rows[0],
      inventoryAlerts: inventoryAlerts.rows[0],
      finance,
      charts: {
        dailyPatientTrend: dailyPatientTrend.rows,
        revenueTrend,
        orderStatusDistribution: orderStatusDist.rows,
        categoryDistribution: categoryDist.rows,
        paymentDistribution,
      },
      recentOrders: recentOrders.rows,
    });
  })
);

function resolveDateRange(query: Record<string, unknown>) {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10);
  const from = typeof query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : thirtyDaysAgo;
  const to = typeof query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : today;
  return { from, to };
}

analyticsRouter.get(
  '/finance/report',
  requirePermission(PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req.query as Record<string, unknown>);

    const [totalsRes, duesRes, testWiseRes, doctorWiseRes, paymentMethodRes, expenseByCatRes] = await Promise.all([
      pool.query<{
        total_billed: string;
        total_collected: string;
        total_refunds: string;
        total_expenses: string;
      }>(
        `SELECT
           COALESCE((SELECT SUM(total_amount) FROM invoices WHERE payment_status <> 'void' AND issued_at::date BETWEEN $1::date AND $2::date), 0)::numeric(12,2)::text AS total_billed,
           COALESCE((SELECT SUM(amount) FROM payments WHERE paid_at::date BETWEEN $1::date AND $2::date), 0)::numeric(12,2)::text AS total_collected,
           COALESCE((SELECT SUM(amount) FROM refunds WHERE refunded_at::date BETWEEN $1::date AND $2::date), 0)::numeric(12,2)::text AS total_refunds,
           COALESCE((SELECT SUM(amount) FROM expenses WHERE expense_date BETWEEN $1::date AND $2::date), 0)::numeric(12,2)::text AS total_expenses`,
        [from, to]
      ),
      pool.query<{ outstanding_dues: string }>(
        `SELECT COALESCE(SUM(due_amount), 0)::numeric(12,2)::text AS outstanding_dues
         FROM invoices WHERE payment_status <> 'void' AND due_amount > 0`
      ),
      pool.query(
        `SELECT COALESCE(dt.test_code, tp.package_code) AS code,
                ii.description AS item_name,
                ii.item_type,
                SUM(ii.quantity)::int AS count,
                SUM(ii.line_total)::numeric(12,2)::text AS billed_amount
         FROM invoice_items ii
         JOIN invoices inv ON inv.id = ii.invoice_id
         LEFT JOIN diagnostic_tests dt ON dt.id = ii.test_id
         LEFT JOIN test_packages tp ON tp.id = ii.package_id
         WHERE inv.payment_status <> 'void'
           AND inv.issued_at::date BETWEEN $1::date AND $2::date
         GROUP BY code, ii.description, ii.item_type
         ORDER BY SUM(ii.line_total) DESC
         LIMIT 50`,
        [from, to]
      ),
      pool.query(
        `SELECT d.doctor_code, d.full_name, d.specialization,
                COUNT(DISTINCT o.id)::int AS order_count,
                COALESCE(SUM(inv.total_amount), 0)::numeric(12,2)::text AS billed_total,
                COALESCE(SUM(inv.paid_amount - inv.refunded_amount), 0)::numeric(12,2)::text AS net_collected_total
         FROM doctors d
         JOIN test_orders o ON o.doctor_id = d.id AND o.status <> 'cancelled'
         JOIN invoices inv ON inv.order_id = o.id AND inv.payment_status <> 'void'
         WHERE o.ordered_at::date BETWEEN $1::date AND $2::date
         GROUP BY d.id
         ORDER BY SUM(inv.total_amount) DESC`,
        [from, to]
      ),
      pool.query(
        `SELECT payment_method, COUNT(*)::int AS tx_count, COALESCE(SUM(amount), 0)::numeric(12,2)::text AS total_amount
         FROM payments
         WHERE paid_at::date BETWEEN $1::date AND $2::date
         GROUP BY payment_method
         ORDER BY SUM(amount) DESC`,
        [from, to]
      ),
      pool.query(
        `SELECT ec.name AS category_name, COUNT(e.id)::int AS count, COALESCE(SUM(e.amount), 0)::numeric(12,2)::text AS total_amount
         FROM expenses e
         JOIN expense_categories ec ON ec.id = e.category_id
         WHERE e.expense_date BETWEEN $1::date AND $2::date
         GROUP BY ec.name
         ORDER BY SUM(e.amount) DESC`,
        [from, to]
      ),
    ]);

    const t = totalsRes.rows[0];
    const summary = calculateNetOperatingBalance({
      totalBilled: t.total_billed,
      totalCollected: t.total_collected,
      totalRefunds: t.total_refunds,
      totalExpenses: t.total_expenses,
    });

    return ok(res, {
      period: { from, to },
      summary: {
        ...summary,
        outstandingDuesAllTime: duesRes.rows[0].outstanding_dues,
        definitionNote:
          'Net Collected Revenue = Cash/Payments Collected - Refunds. Net Operating Balance = Net Collected Revenue - Expenses. Unpaid billed invoices are tracked separately under Outstanding Dues and never counted as collected revenue.',
      },
      testWiseRevenue: testWiseRes.rows,
      doctorWiseReferrals: doctorWiseRes.rows,
      paymentMethods: paymentMethodRes.rows,
      expensesByCategory: expenseByCatRes.rows,
    });
  })
);

analyticsRouter.get(
  '/finance/export',
  requirePermission(PERMISSIONS.FINANCE_EXPORT),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req.query as Record<string, unknown>);
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';

    const invoicesRes = await pool.query<{
      invoice_number: string;
      issued_at: string;
      patient_code: string;
      patient_name: string;
      subtotal_amount: string;
      discount_amount: string;
      additional_charges: string;
      total_amount: string;
      paid_amount: string;
      refunded_amount: string;
      due_amount: string;
      payment_status: string;
    }>(
      `SELECT inv.invoice_number, inv.issued_at::text, p.patient_code, p.full_name AS patient_name,
              inv.subtotal_amount::text, inv.discount_amount::text, inv.additional_charges::text,
              inv.total_amount::text, inv.paid_amount::text, inv.refunded_amount::text,
              inv.due_amount::text, inv.payment_status
       FROM invoices inv
       JOIN patients p ON p.id = inv.patient_id
       WHERE inv.issued_at::date BETWEEN $1::date AND $2::date
       ORDER BY inv.issued_at DESC`,
      [from, to]
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Invoices & Collections');
    sheet.columns = [
      { header: 'Invoice #', key: 'invoice_number', width: 20 },
      { header: 'Issued At', key: 'issued_at', width: 24 },
      { header: 'Patient ID', key: 'patient_code', width: 16 },
      { header: 'Patient Name', key: 'patient_name', width: 26 },
      { header: 'Subtotal', key: 'subtotal_amount', width: 14 },
      { header: 'Discount', key: 'discount_amount', width: 14 },
      { header: 'Additional', key: 'additional_charges', width: 14 },
      { header: 'Total Billed', key: 'total_amount', width: 14 },
      { header: 'Paid', key: 'paid_amount', width: 14 },
      { header: 'Refunded', key: 'refunded_amount', width: 14 },
      { header: 'Due', key: 'due_amount', width: 14 },
      { header: 'Status', key: 'payment_status', width: 16 },
    ];
    for (const row of invoicesRes.rows) {
      sheet.addRow(row);
    }

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="dcms-finance-${from}-to-${to}.csv"`);
      const buffer = await workbook.csv.writeBuffer();
      return res.send(Buffer.from(buffer));
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="dcms-finance-${from}-to-${to}.xlsx"`);
    const buffer = await workbook.xlsx.writeBuffer();
    return res.send(Buffer.from(buffer));
  })
);

analyticsRouter.get(
  '/search',
  requirePermission(PERMISSIONS.SEARCH_GLOBAL),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      return ok(res, { patients: [], orders: [], invoices: [], reports: [], doctors: [] });
    }
    const pattern = `%${q}%`;
    const perms = req.auth!.user.permissions;

    const [patients, orders, invoices, reports, doctors] = await Promise.all([
      hasPermission(perms, PERMISSIONS.PATIENTS_VIEW)
        ? pool.query(
            `SELECT id, patient_code, full_name, phone, gender
             FROM patients
             WHERE patient_code ILIKE $1 OR full_name ILIKE $1 OR phone ILIKE $1
             ORDER BY created_at DESC LIMIT 8`,
            [pattern]
          )
        : Promise.resolve({ rows: [] }),
      hasPermission(perms, PERMISSIONS.ORDERS_VIEW)
        ? pool.query(
            `SELECT o.id, o.order_number, o.status, o.priority, p.full_name AS patient_name
             FROM test_orders o JOIN patients p ON p.id = o.patient_id
             WHERE o.order_number ILIKE $1 OR p.full_name ILIKE $1 OR p.patient_code ILIKE $1
             ORDER BY o.ordered_at DESC LIMIT 8`,
            [pattern]
          )
        : Promise.resolve({ rows: [] }),
      hasPermission(perms, PERMISSIONS.BILLING_VIEW)
        ? pool.query(
            `SELECT inv.id, inv.invoice_number, inv.payment_status, inv.total_amount::text, inv.due_amount::text, p.full_name AS patient_name
             FROM invoices inv JOIN patients p ON p.id = inv.patient_id
             WHERE inv.invoice_number ILIKE $1 OR p.full_name ILIKE $1 OR p.patient_code ILIKE $1
             ORDER BY inv.issued_at DESC LIMIT 8`,
            [pattern]
          )
        : Promise.resolve({ rows: [] }),
      hasPermission(perms, PERMISSIONS.REPORTS_VIEW)
        ? pool.query(
            `SELECT r.id, r.report_number, r.version, r.status, p.full_name AS patient_name
             FROM reports r JOIN patients p ON p.id = r.patient_id
             WHERE r.report_number ILIKE $1 OR p.full_name ILIKE $1 OR p.patient_code ILIKE $1
             ORDER BY r.created_at DESC LIMIT 8`,
            [pattern]
          )
        : Promise.resolve({ rows: [] }),
      hasPermission(perms, PERMISSIONS.DOCTORS_VIEW)
        ? pool.query(
            `SELECT id, doctor_code, full_name, specialization
             FROM doctors
             WHERE doctor_code ILIKE $1 OR full_name ILIKE $1 OR COALESCE(specialization,'') ILIKE $1
             ORDER BY full_name ASC LIMIT 8`,
            [pattern]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    return ok(res, {
      patients: patients.rows,
      orders: orders.rows,
      invoices: invoices.rows,
      reports: reports.rows,
      doctors: doctors.rows,
    });
  })
);

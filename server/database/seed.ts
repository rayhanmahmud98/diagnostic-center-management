import { BRAND_IDENTITY } from '../../shared/brand';
import { DEFAULT_ROLE_DEFINITIONS, PERMISSION_DEFINITIONS } from '../../shared/permissions';
import { SystemSettingsMap } from '../../shared/types';
import { pool, withTransaction, Queryable } from './pool';
import { isMainModule } from '../utils/cliEntry';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsMap = {
  center_name: BRAND_IDENTITY.businessName,
  center_tagline: `${BRAND_IDENTITY.businessType} · ${BRAND_IDENTITY.specializedService}`,
  center_address: BRAND_IDENTITY.address,
  center_phone: BRAND_IDENTITY.phone,
  center_email: BRAND_IDENTITY.email,
  center_website: BRAND_IDENTITY.website,
  report_footer_note: BRAND_IDENTITY.reportFooterNote,
  invoice_footer_note: BRAND_IDENTITY.invoiceFooterNote,
  patient_id_prefix: 'PAT',
  invoice_prefix: 'INV',
  order_prefix: 'ORD',
  sample_prefix: 'SMP',
  currency_code: 'BDT',
  currency_symbol: '৳',
  timezone: 'Asia/Dhaka',
  working_hours: '',
  payment_methods: ['Cash', 'Card', 'Mobile Financial Service', 'Bank Transfer'],
  notifications_enabled: true,
  low_stock_alert_enabled: true,
  expiry_alert_days: 30,
};

const DEFAULT_TEST_CATEGORIES = [
  { code: 'HEM', name: 'Hematology', description: 'Complete blood counts, ESR, coagulation studies', sortOrder: 1 },
  { code: 'BIO', name: 'Biochemistry', description: 'Lipid, renal, hepatic, and metabolic chemistry panels', sortOrder: 2 },
  { code: 'MIC', name: 'Microbiology', description: 'Cultures, sensitivity, and infectious serology', sortOrder: 3 },
  { code: 'IMM', name: 'Immunology & Hormones', description: 'Thyroid, fertility, and autoimmune assays', sortOrder: 4 },
  { code: 'URI', name: 'Clinical Pathology', description: 'Urinalysis, stool examination, and body fluids', sortOrder: 5 },
  { code: 'IMG', name: 'Radiology & Imaging', description: 'X-Ray, Ultrasound, ECG, and Echocardiography', sortOrder: 6 },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  { code: 'REAG', name: 'Reagents & Consumables', description: 'Laboratory reagents, kits, tubes, and slides' },
  { code: 'UTIL', name: 'Utilities & Facility', description: 'Electricity, water, internet, and biomedical waste' },
  { code: 'MAINT', name: 'Equipment Maintenance', description: 'Analyzer calibration and preventive servicing' },
  { code: 'SAL', name: 'Staff Payroll & Allowances', description: 'Salaries, overtime, and shift allowances' },
  { code: 'ADM', name: 'Administrative & Office', description: 'Stationery, printing paper, and courier fees' },
];

export async function seedSystemDefaults(client?: Queryable): Promise<void> {
  const exec = async (q: Queryable) => {
    for (const perm of PERMISSION_DEFINITIONS) {
      await q.query(
        `INSERT INTO permissions (code, module, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE
           SET module = EXCLUDED.module,
               description = EXCLUDED.description`,
        [perm.code, perm.module, perm.description]
      );
    }

    const permRows = await q.query<{ id: string; code: string }>('SELECT id, code FROM permissions');
    const permIdByCode = new Map(permRows.rows.map((r) => [r.code, r.id]));

    for (const roleDef of DEFAULT_ROLE_DEFINITIONS) {
      const roleRes = await q.query<{ id: string }>(
        `INSERT INTO roles (code, name, description, is_system)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE
           SET name = EXCLUDED.name,
               description = EXCLUDED.description
         RETURNING id`,
        [roleDef.code, roleDef.name, roleDef.description, roleDef.isSystem]
      );
      const roleId = roleRes.rows[0].id;

      // Only seed default permissions for a role if it currently has zero permissions assigned
      const existingCount = await q.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM role_permissions WHERE role_id = $1',
        [roleId]
      );
      if (Number.parseInt(existingCount.rows[0].count, 10) === 0) {
        for (const permCode of roleDef.permissions) {
          const permId = permIdByCode.get(permCode);
          if (permId) {
            await q.query(
              `INSERT INTO role_permissions (role_id, permission_id)
               VALUES ($1, $2)
               ON CONFLICT DO NOTHING`,
              [roleId, permId]
            );
          }
        }
      }
    }

    for (const [key, value] of Object.entries(DEFAULT_SYSTEM_SETTINGS)) {
      await q.query(
        `INSERT INTO system_settings (key, value)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO NOTHING`,
        [key, JSON.stringify(value)]
      );
    }

    for (const cat of DEFAULT_TEST_CATEGORIES) {
      await q.query(
        `INSERT INTO test_categories (code, name, description, sort_order)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING`,
        [cat.code, cat.name, cat.description, cat.sortOrder]
      );
    }

    for (const expCat of DEFAULT_EXPENSE_CATEGORIES) {
      await q.query(
        `INSERT INTO expense_categories (code, name, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [expCat.code, expCat.name, expCat.description]
      );
    }
  };

  if (client) {
    await exec(client);
  } else {
    await withTransaction(exec);
  }
}

if (isMainModule(import.meta.url)) {
  seedSystemDefaults()
    .then(() => {
      console.log('System configuration, permissions, roles, and categories seeded successfully.');
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      try {
        await pool.end();
      } catch {
        // Ignore teardown error
      }
      process.exit(1);
    });
}

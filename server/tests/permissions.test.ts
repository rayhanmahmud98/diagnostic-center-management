import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSION_CODES,
  DEFAULT_ROLE_DEFINITIONS,
  PERMISSION_DEFINITIONS,
  PERMISSIONS,
  hasPermission,
} from '../../shared/permissions';

test('permission catalog has unique codes and matches PERMISSIONS enum', () => {
  const unique = new Set(ALL_PERMISSION_CODES);
  assert.equal(unique.size, ALL_PERMISSION_CODES.length);
  assert.equal(PERMISSION_DEFINITIONS.length, Object.values(PERMISSIONS).length);
  for (const val of Object.values(PERMISSIONS)) {
    assert.equal(unique.has(val), true, `Missing definition for permission ${val}`);
  }
});

test('default role presets contain 11 distinct roles with valid permissions and least-privilege boundaries', () => {
  assert.equal(DEFAULT_ROLE_DEFINITIONS.length, 11);
  const validCodes = new Set<string>(ALL_PERMISSION_CODES);
  const roleCodes = new Set<string>();

  for (const role of DEFAULT_ROLE_DEFINITIONS) {
    assert.equal(roleCodes.has(role.code), false, `Duplicate role ${role.code}`);
    roleCodes.add(role.code);
    for (const perm of role.permissions) {
      assert.equal(validCodes.has(perm), true, `Invalid permission ${perm} in role ${role.code}`);
    }
  }

  const byCode = new Map(DEFAULT_ROLE_DEFINITIONS.map((r) => [r.code, r.permissions]));

  // Super Admin has all permissions
  assert.equal(byCode.get('super_admin')?.length, ALL_PERMISSION_CODES.length);

  // Least-privilege separation checks
  assert.equal(hasPermission(byCode.get('receptionist')!, PERMISSIONS.BILLING_REFUND), false);
  assert.equal(hasPermission(byCode.get('receptionist')!, PERMISSIONS.RESULTS_VERIFY), false);
  assert.equal(hasPermission(byCode.get('cashier')!, PERMISSIONS.RESULTS_ENTER), false);
  assert.equal(hasPermission(byCode.get('lab_technician')!, PERMISSIONS.REPORTS_APPROVE), false);
  assert.equal(hasPermission(byCode.get('lab_technician')!, PERMISSIONS.BILLING_COLLECT), false);
  assert.equal(hasPermission(byCode.get('inventory_manager')!, PERMISSIONS.PATIENTS_VIEW), false);
  assert.equal(hasPermission(byCode.get('accountant')!, PERMISSIONS.FINANCE_EXPORT), true);
  assert.equal(hasPermission(byCode.get('accountant')!, PERMISSIONS.RESULTS_AMEND), false);
});

test('hasPermission handles empty, single, and array-any checks correctly', () => {
  assert.equal(hasPermission([], PERMISSIONS.PATIENTS_VIEW), false);
  assert.equal(hasPermission([PERMISSIONS.PATIENTS_VIEW], PERMISSIONS.PATIENTS_VIEW), true);
  assert.equal(
    hasPermission([PERMISSIONS.PATIENTS_VIEW], [PERMISSIONS.ORDERS_CREATE, PERMISSIONS.PATIENTS_VIEW]),
    true
  );
  assert.equal(
    hasPermission([PERMISSIONS.PATIENTS_VIEW], [PERMISSIONS.ORDERS_CREATE, PERMISSIONS.BILLING_COLLECT]),
    false
  );
});

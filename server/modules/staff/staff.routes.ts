import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { PERMISSIONS } from '../../../shared/permissions';
import { nextSequenceValue, pool, withTransaction } from '../../database/pool';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { asyncHandler, buildPaginationMeta, ok, parsePagination } from '../../utils/http';

export const staffRouter = Router();
staffRouter.use(requireAuth);

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  email: z.string().trim().email().optional().or(z.literal('')),
  department: z.string().trim().min(2).max(80),
  designation: z.string().trim().min(2).max(80),
  employmentStatus: z.enum(['active', 'on_leave', 'resigned', 'terminated']).default('active'),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  createAccount: z.boolean().default(false),
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  password: z.string().min(10).max(200).optional(),
  roleIds: z.array(z.string().uuid()).optional(),
});

const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  email: z.string().trim().email().optional().or(z.literal('')),
  department: z.string().trim().min(2).max(80),
  designation: z.string().trim().min(2).max(80),
  employmentStatus: z.enum(['active', 'on_leave', 'resigned', 'terminated']),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

const createUserForStaffSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(10).max(200),
  roleIds: z.array(z.string().uuid()).min(1, 'At least one role is required'),
});

const updateUserRolesStatusSchema = z.object({
  isActive: z.boolean().optional(),
  roleIds: z.array(z.string().uuid()).min(1).optional(),
  resetPassword: z.string().min(10).max(200).optional(),
});

const createRoleSchema = z.object({
  code: z.string().trim().min(2).max(64).regex(/^[a-z0-9_]+$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().or(z.literal('')),
  permissionIds: z.array(z.string().uuid()).default([]),
});

const updateRolePermissionsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(300).optional().or(z.literal('')),
  permissionIds: z.array(z.string().uuid()),
});

async function assertRolesExist(client: import('pg').PoolClient, roleIds: string[]) {
  const uniqueIds = [...new Set(roleIds)];
  if (uniqueIds.length === 0) return;
  const res = await client.query<{ id: string }>(
    'SELECT id FROM roles WHERE id = ANY($1::uuid[])',
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new BadRequestError('One or more selected roles do not exist.');
  }
}

async function assertPermissionsExist(client: import('pg').PoolClient, permissionIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(permissionIds)];
  if (uniqueIds.length === 0) return [];
  const res = await client.query<{ id: string; code: string }>(
    'SELECT id, code FROM permissions WHERE id = ANY($1::uuid[])',
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new BadRequestError('One or more selected permissions do not exist.');
  }
  return res.rows.map((r) => r.code);
}

staffRouter.get(
  '/',
  requirePermission([PERMISSIONS.STAFF_VIEW, PERMISSIONS.LAB_ASSIGN, PERMISSIONS.EXPENSES_MANAGE]),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset, search } = parsePagination(req.query);
    const params: unknown[] = [];
    let whereClause = '';
    if (search) {
      params.push(`%${search}%`);
      whereClause = `WHERE sp.full_name ILIKE $1 OR sp.employee_id ILIKE $1 OR sp.department ILIKE $1 OR COALESCE(u.username,'') ILIKE $1`;
    }

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM staff_profiles sp
       LEFT JOIN users u ON u.id = sp.user_id
       ${whereClause}`,
      params
    );
    const total = Number.parseInt(countRes.rows[0].total, 10);

    const rowsRes = await pool.query(
      `SELECT sp.*, u.username, u.is_active AS user_is_active, u.last_login_at,
              COALESCE(
                (SELECT json_agg(json_build_object('id', r.id, 'code', r.code, 'name', r.name) ORDER BY r.name)
                 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                 WHERE ur.user_id = u.id),
                '[]'::json
              ) AS roles
       FROM staff_profiles sp
       LEFT JOIN users u ON u.id = sp.user_id
       ${whereClause}
       ORDER BY sp.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return ok(res, rowsRes.rows, buildPaginationMeta(page, pageSize, total));
  })
);

staffRouter.post(
  '/',
  requirePermission(PERMISSIONS.STAFF_MANAGE),
  validateBody(createStaffSchema),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const auth = req.auth!;
    if (data.createAccount && (!data.username || !data.password || !data.roleIds?.length)) {
      throw new BadRequestError('Username, password, and at least one role are required to create a login account.');
    }

    const created = await withTransaction(async (client) => {
      let userId: string | null = null;
      if (data.createAccount) {
        await assertRolesExist(client, data.roleIds!);
        const passwordHash = await bcrypt.hash(data.password!, 12);
        const userRes = await client.query<{ id: string }>(
          `INSERT INTO users (username, email, password_hash, is_active, must_change_password)
           VALUES ($1, $2, $3, TRUE, TRUE)
           RETURNING id`,
          [data.username!, data.email || null, passwordHash]
        );
        userId = userRes.rows[0].id;
        for (const roleId of [...new Set(data.roleIds!)]) {
          await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userId, roleId]);
        }
      }

      const seq = await nextSequenceValue(client, 'staff_emp');
      const employeeId = `EMP-${String(seq).padStart(4, '0')}`;

      const staffRes = await client.query(
        `INSERT INTO staff_profiles (user_id, employee_id, full_name, phone, email, department, designation, employment_status, joining_date, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE), $10)
         RETURNING *`,
        [
          userId,
          employeeId,
          data.fullName,
          data.phone || null,
          data.email || null,
          data.department,
          data.designation,
          data.employmentStatus,
          data.joiningDate || null,
          data.notes || null,
        ]
      );

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'staff.created',
        entityType: 'staff_profile',
        entityId: staffRes.rows[0].id,
        ipAddress: req.ip || null,
        metadata: { employeeId, fullName: data.fullName, hasAccount: data.createAccount },
      });

      return staffRes.rows[0];
    });

    return ok(res, created, undefined, 201);
  })
);

staffRouter.put(
  '/:id',
  requirePermission(PERMISSIONS.STAFF_MANAGE),
  validateBody(updateStaffSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const data = req.body;
    const auth = req.auth!;

    const updated = await withTransaction(async (client) => {
      const updRes = await client.query(
        `UPDATE staff_profiles
         SET full_name = $1, phone = $2, email = $3, department = $4, designation = $5,
             employment_status = $6, joining_date = COALESCE($7::date, joining_date), notes = $8, updated_at = NOW()
         WHERE id = $9
         RETURNING *`,
        [
          data.fullName,
          data.phone || null,
          data.email || null,
          data.department,
          data.designation,
          data.employmentStatus,
          data.joiningDate || null,
          data.notes || null,
          id,
        ]
      );
      if (updRes.rows.length === 0) {
        throw new NotFoundError('Staff profile not found.');
      }
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'staff.updated',
        entityType: 'staff_profile',
        entityId: id,
        ipAddress: req.ip || null,
        metadata: { employmentStatus: data.employmentStatus, department: data.department },
      });
      return updRes.rows[0];
    });

    return ok(res, updated);
  })
);

staffRouter.post(
  '/:id/account',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateBody(createUserForStaffSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { username, password, roleIds } = req.body;
    const auth = req.auth!;
    const passwordHash = await bcrypt.hash(password, 12);

    const userRecord = await withTransaction(async (client) => {
      const staffRes = await client.query<{ id: string; user_id: string | null; email: string | null }>(
        'SELECT id, user_id, email FROM staff_profiles WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (staffRes.rows.length === 0) throw new NotFoundError('Staff profile not found.');
      if (staffRes.rows[0].user_id) throw new ConflictError('Staff member already has a linked user account.');

      await assertRolesExist(client, roleIds);
      const userRes = await client.query<{ id: string; username: string }>(
        `INSERT INTO users (username, email, password_hash, is_active, must_change_password)
         VALUES ($1, $2, $3, TRUE, TRUE)
         RETURNING id, username`,
        [username, staffRes.rows[0].email, passwordHash]
      );
      const userId = userRes.rows[0].id;
      for (const roleId of [...new Set(roleIds)]) {
        await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userId, roleId]);
      }
      await client.query('UPDATE staff_profiles SET user_id = $1, updated_at = NOW() WHERE id = $2', [userId, id]);

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'user.created_for_staff',
        entityType: 'user',
        entityId: userId,
        ipAddress: req.ip || null,
        metadata: { staffId: id, username, roleIds },
      });
      return userRes.rows[0];
    });

    return ok(res, userRecord, undefined, 201);
  })
);

staffRouter.patch(
  '/users/:userId',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateBody(updateUserRolesStatusSchema),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const { isActive, roleIds, resetPassword } = req.body;
    const auth = req.auth!;

    if (userId === auth.user.id && isActive === false) {
      throw new BadRequestError('You cannot deactivate your own active administrator account.');
    }

    await withTransaction(async (client) => {
      const exists = await client.query<{ id: string }>('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (exists.rows.length === 0) throw new NotFoundError('User account not found.');

      if (isActive !== undefined) {
        await client.query('UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2', [isActive, userId]);
        if (!isActive) {
          await client.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
        }
      }

      if (roleIds !== undefined) {
        await assertRolesExist(client, roleIds);
        await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
        for (const roleId of [...new Set(roleIds)]) {
          await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userId, roleId]);
        }
      }

      if (resetPassword) {
        const hash = await bcrypt.hash(resetPassword, 12);
        await client.query(
          'UPDATE users SET password_hash = $1, must_change_password = TRUE, updated_at = NOW() WHERE id = $2',
          [hash, userId]
        );
        await client.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'user.updated',
        entityType: 'user',
        entityId: userId,
        ipAddress: req.ip || null,
        metadata: { isActive, roleIds, passwordReset: Boolean(resetPassword) },
      });
    });

    return ok(res, { updated: true });
  })
);

staffRouter.get(
  '/roles',
  requirePermission([PERMISSIONS.ROLES_MANAGE, PERMISSIONS.USERS_MANAGE, PERMISSIONS.STAFF_MANAGE]),
  asyncHandler(async (_req, res) => {
    const rolesRes = await pool.query(
      `SELECT r.*,
              COALESCE(
                (SELECT json_agg(p.id ORDER BY p.module, p.code)
                 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                 WHERE rp.role_id = r.id),
                '[]'::json
              ) AS permission_ids,
              COALESCE(
                (SELECT json_agg(p.code ORDER BY p.code)
                 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                 WHERE rp.role_id = r.id),
                '[]'::json
              ) AS permission_codes
       FROM roles r
       ORDER BY r.is_system DESC, r.name ASC`
    );
    const permsRes = await pool.query('SELECT * FROM permissions ORDER BY module ASC, code ASC');
    return ok(res, { roles: rolesRes.rows, permissions: permsRes.rows });
  })
);

staffRouter.post(
  '/roles',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  validateBody(createRoleSchema),
  asyncHandler(async (req, res) => {
    const { code, name, description, permissionIds } = req.body;
    const auth = req.auth!;

    const role = await withTransaction(async (client) => {
      await assertPermissionsExist(client, permissionIds);
      const rRes = await client.query<{ id: string }>(
        `INSERT INTO roles (code, name, description, is_system)
         VALUES ($1, $2, $3, FALSE)
         RETURNING *`,
        [code, name, description || null]
      );
      const roleId = rRes.rows[0].id;
      for (const permId of [...new Set(permissionIds)]) {
        await client.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [roleId, permId]);
      }
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'rbac.role_created',
        entityType: 'role',
        entityId: roleId,
        ipAddress: req.ip || null,
        metadata: { code, name, permissionCount: permissionIds.length },
      });
      return rRes.rows[0];
    });

    return ok(res, role, undefined, 201);
  })
);

staffRouter.put(
  '/roles/:roleId/permissions',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  validateBody(updateRolePermissionsSchema),
  asyncHandler(async (req, res) => {
    const { roleId } = req.params;
    const { name, description, permissionIds } = req.body;
    const auth = req.auth!;

    await withTransaction(async (client) => {
      const roleRes = await client.query<{ id: string; code: string }>(
        'SELECT id, code FROM roles WHERE id = $1 FOR UPDATE',
        [roleId]
      );
      if (roleRes.rows.length === 0) throw new NotFoundError('Role not found.');

      const grantedCodes = await assertPermissionsExist(client, permissionIds);
      if (roleRes.rows[0].code === 'super_admin') {
        const requiredCore = [PERMISSIONS.ROLES_MANAGE, PERMISSIONS.USERS_MANAGE];
        for (const coreCode of requiredCore) {
          if (!grantedCodes.includes(coreCode)) {
            throw new BadRequestError(
              'Cannot remove core administration permissions (roles.manage, users.manage) from super_admin.'
            );
          }
        }
      }

      if (name !== undefined) {
        await client.query('UPDATE roles SET name = $1, description = $2, updated_at = NOW() WHERE id = $3', [
          name,
          description || null,
          roleId,
        ]);
      }

      await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
      for (const permId of [...new Set(permissionIds)]) {
        await client.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [roleId, permId]);
      }

      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'rbac.role_permissions_updated',
        entityType: 'role',
        entityId: roleId,
        ipAddress: req.ip || null,
        metadata: { roleCode: roleRes.rows[0].code, permissionCount: permissionIds.length },
      });
    });

    return ok(res, { updated: true });
  })
);

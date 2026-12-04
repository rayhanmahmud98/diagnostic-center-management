import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../../config/env';
import { checkDatabaseReadiness, pool, withTransaction } from '../../database/pool';
import { seedSystemDefaults } from '../../database/seed';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieOptions,
  buildSessionCookieOptions,
  hashSessionToken,
  loadSessionContext,
  requireAuth,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../../utils/audit';
import {
  BadRequestError,
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../utils/errors';
import { asyncHandler, ok } from '../../utils/http';

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(120),
  password: z.string().min(1, 'Password is required').max(200),
});

const bootstrapAdminSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dots, underscores, and hyphens'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').optional().or(z.literal('')),
  password: z.string().min(10, 'Password must be at least 10 characters').max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(10, 'New password must be at least 10 characters').max(200),
});

authRouter.get(
  '/session',
  asyncHandler(async (req, res) => {
    const db = await checkDatabaseReadiness();
    if (!db.available) {
      return ok(res, {
        authenticated: false,
        user: null,
        csrfToken: null,
        needsBootstrapAdmin: false,
        dbAvailable: false,
        dbError: 'PostgreSQL connection unavailable. Verify PGHOST, PGPORT, PGDATABASE, PGUSER, and PGPASSWORD.',
      });
    }

    const usersCountRes = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    const needsBootstrapAdmin = Number.parseInt(usersCountRes.rows[0].count, 10) === 0;

    if (!req.auth) {
      return ok(res, {
        authenticated: false,
        user: null,
        csrfToken: null,
        needsBootstrapAdmin,
        dbAvailable: true,
      });
    }

    return ok(res, {
      authenticated: true,
      user: req.auth.user,
      csrfToken: req.auth.csrfToken,
      needsBootstrapAdmin: false,
      dbAvailable: true,
    });
  })
);

authRouter.post(
  '/bootstrap-admin',
  validateBody(bootstrapAdminSchema),
  asyncHandler(async (req, res) => {
    const { username, fullName, email, password } = req.body;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const passwordHash = await bcrypt.hash(password, 12);

    const rawToken = crypto.randomBytes(32).toString('hex');
    const sessionIdHash = hashSessionToken(rawToken);
    const csrfToken = crypto.randomBytes(24).toString('hex');

    await withTransaction(async (client) => {
      // Lock users table in exclusive mode to guarantee single initial admin creation
      await client.query('LOCK TABLE users IN EXCLUSIVE MODE');
      const existingCount = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
      if (Number.parseInt(existingCount.rows[0].count, 10) > 0) {
        throw new ConflictError('Initial administrator has already been created.');
      }

      await seedSystemDefaults(client);

      const roleRes = await client.query<{ id: string }>('SELECT id FROM roles WHERE code = $1', ['super_admin']);
      if (roleRes.rows.length === 0) {
        throw new Error('super_admin role missing');
      }

      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (username, email, password_hash, is_active, must_change_password)
         VALUES ($1, $2, $3, TRUE, FALSE)
         RETURNING id`,
        [username, email || null, passwordHash]
      );
      const userId = userRes.rows[0].id;

      await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
        userId,
        roleRes.rows[0].id,
      ]);

      await client.query(
        `INSERT INTO staff_profiles (user_id, employee_id, full_name, email, department, designation, employment_status)
         VALUES ($1, $2, $3, $4, 'Administration', 'Super Administrator', 'active')`,
        [userId, 'EMP-0001', fullName, email || null]
      );

      await client.query(
        `INSERT INTO sessions (id, user_id, csrf_token, ip_address, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(hours => $6))`,
        [sessionIdHash, userId, csrfToken, ip, req.headers['user-agent'] || null, env.sessionTtlHours]
      );

      await recordAuditLog(client, {
        actorUserId: userId,
        actorUsername: username,
        action: 'auth.bootstrap_admin',
        entityType: 'user',
        entityId: userId,
        ipAddress: ip,
        metadata: { fullName },
      });
    });

    const ctx = await loadSessionContext(rawToken);
    res.cookie(SESSION_COOKIE_NAME, rawToken, buildSessionCookieOptions(req));
    return ok(
      res,
      {
        authenticated: true,
        user: ctx?.user ?? null,
        csrfToken,
        needsBootstrapAdmin: false,
        dbAvailable: true,
      },
      undefined,
      201
    );
  })
);

authRouter.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { username, password } = req.body;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const identifier = username.toLowerCase();

    // Brute-force throttling: max 5 failed attempts in 15 minutes for username or IP
    const attemptsRes = await pool.query<{ failures: string }>(
      `SELECT COUNT(*)::text AS failures
       FROM login_attempts
       WHERE succeeded = FALSE
         AND attempted_at > NOW() - INTERVAL '15 minutes'
         AND (identifier = $1 OR ip_address = $2)`,
      [identifier, ip]
    );
    if (Number.parseInt(attemptsRes.rows[0].failures, 10) >= 8) {
      throw new TooManyRequestsError('Too many failed sign-in attempts. Wait 15 minutes before retrying.');
    }

    const userRes = await pool.query<{
      id: string;
      username: string;
      password_hash: string;
      is_active: boolean;
    }>(
      `SELECT id, username, password_hash, is_active
       FROM users
       WHERE LOWER(username) = $1 OR LOWER(email) = $1
       LIMIT 1`,
      [identifier]
    );

    const user = userRes.rows[0];
    const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;

    if (!user || !passwordMatches) {
      await pool.query(
        'INSERT INTO login_attempts (identifier, ip_address, succeeded) VALUES ($1, $2, FALSE)',
        [identifier, ip]
      );
      await recordAuditLog(pool, {
        actorUserId: user?.id ?? null,
        actorUsername: username,
        action: 'auth.login_failed',
        entityType: 'session',
        ipAddress: ip,
        metadata: { identifier },
      });
      throw new UnauthorizedError('Invalid username or password.');
    }

    if (!user.is_active) {
      await recordAuditLog(pool, {
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'auth.login_blocked_inactive',
        entityType: 'user',
        entityId: user.id,
        ipAddress: ip,
      });
      throw new UnauthorizedError('This account is deactivated. Contact an administrator.');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const sessionIdHash = hashSessionToken(rawToken);
    const csrfToken = crypto.randomBytes(24).toString('hex');

    await withTransaction(async (client) => {
      await client.query(
        'INSERT INTO login_attempts (identifier, ip_address, succeeded) VALUES ($1, $2, TRUE)',
        [identifier, ip]
      );
      await client.query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [user.id]);
      await client.query(
        `INSERT INTO sessions (id, user_id, csrf_token, ip_address, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(hours => $6))`,
        [sessionIdHash, user.id, csrfToken, ip, req.headers['user-agent'] || null, env.sessionTtlHours]
      );
      await recordAuditLog(client, {
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'auth.login',
        entityType: 'session',
        entityId: user.id,
        ipAddress: ip,
      });
    });

    const ctx = await loadSessionContext(rawToken);
    res.cookie(SESSION_COOKIE_NAME, rawToken, buildSessionCookieOptions(req));
    return ok(res, {
      authenticated: true,
      user: ctx?.user ?? null,
      csrfToken,
      needsBootstrapAdmin: false,
      dbAvailable: true,
    });
  })
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    await withTransaction(async (client) => {
      await client.query('UPDATE sessions SET revoked_at = NOW() WHERE id = $1', [auth.sessionIdHash]);
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'auth.logout',
        entityType: 'session',
        entityId: auth.user.id,
        ipAddress: req.ip || null,
      });
    });
    res.clearCookie(SESSION_COOKIE_NAME, buildClearSessionCookieOptions(req));
    return ok(res, { loggedOut: true });
  })
);

authRouter.post(
  '/change-password',
  requireAuth,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { currentPassword, newPassword } = req.body;
    if (currentPassword === newPassword) {
      throw new BadRequestError('New password must be different from your current password.');
    }

    const userRes = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [auth.user.id]
    );
    const matches = await bcrypt.compare(currentPassword, userRes.rows[0].password_hash);
    if (!matches) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await withTransaction(async (client) => {
      await client.query(
        'UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2',
        [newHash, auth.user.id]
      );
      await client.query(
        'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL',
        [auth.user.id, auth.sessionIdHash]
      );
      await recordAuditLog(client, {
        actorUserId: auth.user.id,
        actorUsername: auth.user.username,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: auth.user.id,
        ipAddress: req.ip || null,
      });
    });

    return ok(res, { passwordChanged: true });
  })
);

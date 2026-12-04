import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { PermissionCode, hasPermission } from '../../shared/permissions';
import { AuthenticatedUser } from '../../shared/types';
import { env } from '../config/env';
import { pool } from '../database/pool';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export const SESSION_COOKIE_NAME = 'dcms_sid';

export interface RequestSessionContext {
  sessionIdHash: string;
  csrfToken: string;
  user: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      auth?: RequestSessionContext;
    }
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.sessionSecret).update(rawToken).digest('hex');
}

export function resolveEffectiveRequestOrigin(
  req: Pick<Request, 'headers' | 'secure'>,
  trustProxy: boolean = env.trustProxy
): { protocol: 'http' | 'https'; host: string; origin: string | null } {
  const rawForwardedProto = trustProxy ? String(req.headers['x-forwarded-proto'] || '') : '';
  const forwardedProto = rawForwardedProto.split(',')[0]?.trim().toLowerCase();
  const protocol: 'http' | 'https' =
    forwardedProto === 'https' || req.secure ? 'https' : 'http';

  const rawForwardedHost = trustProxy ? String(req.headers['x-forwarded-host'] || '') : '';
  const host = (rawForwardedHost.split(',')[0]?.trim() || String(req.headers.host || '').trim()).toLowerCase();

  return {
    protocol,
    host,
    origin: host ? `${protocol}://${host}` : null,
  };
}

export function isOriginAllowed(
  originHeader: string,
  req: Pick<Request, 'headers' | 'secure'>,
  options?: { trustProxy?: boolean; allowedOrigins?: readonly string[] }
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const trustProxy = options?.trustProxy ?? env.trustProxy;
  const allowedOrigins = options?.allowedOrigins ?? env.allowedOrigins;
  const effective = resolveEffectiveRequestOrigin(req, trustProxy);

  if (effective.origin && parsed.origin.toLowerCase() === effective.origin) {
    return true;
  }

  return allowedOrigins.some((allowed) => allowed.toLowerCase() === parsed.origin.toLowerCase());
}

export function buildSessionCookieOptions(req: Request) {
  const effective = resolveEffectiveRequestOrigin(req, env.trustProxy);
  const isHttps = env.cookieSecure || effective.protocol === 'https';
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: env.sessionTtlHours * 60 * 60 * 1000,
  };
}

export function buildClearSessionCookieOptions(req: Request) {
  const { maxAge: _omit, ...rest } = buildSessionCookieOptions(req);
  return rest;
}

export async function loadSessionContext(rawToken: string): Promise<RequestSessionContext | null> {
  if (!rawToken || rawToken.length < 20) return null;
  const sessionIdHash = hashSessionToken(rawToken);

  const sessionRes = await pool.query<{
    user_id: string;
    csrf_token: string;
    username: string;
    email: string | null;
    is_active: boolean;
    must_change_password: boolean;
    full_name: string | null;
    employee_id: string | null;
    department: string | null;
    designation: string | null;
  }>(
    `SELECT s.user_id, s.csrf_token,
            u.username, u.email, u.is_active, u.must_change_password,
            sp.full_name, sp.employee_id, sp.department, sp.designation
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN staff_profiles sp ON sp.user_id = u.id
     WHERE s.id = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [sessionIdHash]
  );

  if (sessionRes.rows.length === 0) return null;
  const row = sessionRes.rows[0];
  if (!row.is_active) return null;

  const rolesRes = await pool.query<{ id: string; code: string; name: string }>(
    `SELECT r.id, r.code, r.name
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY r.name`,
    [row.user_id]
  );

  const permsRes = await pool.query<{ code: string }>(
    `SELECT DISTINCT p.code
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1
     ORDER BY p.code`,
    [row.user_id]
  );

  // Touch last_seen_at asynchronously without blocking request
  pool.query('UPDATE sessions SET last_seen_at = NOW() WHERE id = $1', [sessionIdHash]).catch(() => {});

  return {
    sessionIdHash,
    csrfToken: row.csrf_token,
    user: {
      id: row.user_id,
      username: row.username,
      email: row.email,
      fullName: row.full_name || row.username,
      employeeId: row.employee_id,
      department: row.department,
      designation: row.designation,
      roles: rolesRes.rows,
      permissions: permsRes.rows.map((p) => p.code),
      mustChangePassword: row.must_change_password,
    },
  };
}

export async function attachSessionIfPresent(req: Request, _res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawToken === 'string' && rawToken.length > 0) {
      const ctx = await loadSessionContext(rawToken);
      if (ctx) {
        req.auth = ctx;
      }
    }
    next();
  } catch {
    // Allow public endpoints (like /health or /auth/session) to handle DB unavailability gracefully
    next();
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required. Please sign in.'));
  }
  return next();
}

export function requirePermission(required: PermissionCode | PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required.'));
    }
    if (req.auth.user.mustChangePassword && !SAFE_METHODS.has(req.method)) {
      return next(new ForbiddenError('Password change is required before performing this operation.'));
    }
    if (!hasPermission(req.auth.user.permissions, required)) {
      return next(new ForbiddenError('Insufficient permissions for this operation.'));
    }
    return next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/bootstrap-admin',
]);

export function verifyCsrf(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      new URL(origin);
    } catch {
      return next(new ForbiddenError('Invalid Origin header.'));
    }
    if (!isOriginAllowed(origin, req)) {
      return next(new ForbiddenError('Cross-origin request rejected by CSRF origin policy.'));
    }
  }

  const fullPath = `${req.baseUrl}${req.path}`;
  if (CSRF_EXEMPT_PATHS.has(fullPath) || CSRF_EXEMPT_PATHS.has(req.path)) {
    return next();
  }

  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required.'));
  }

  const headerToken = String(req.headers['x-csrf-token'] || '');
  const expectedToken = req.auth.csrfToken;
  const headerBuf = Buffer.from(headerToken, 'utf8');
  const expectedBuf = Buffer.from(expectedToken, 'utf8');

  if (headerBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(headerBuf, expectedBuf)) {
    return next(new ForbiddenError('Invalid or missing CSRF token.'));
  }

  return next();
}

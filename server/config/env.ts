import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const WEAK_SECRET_SUBSTRINGS = [
  'change_me',
  'changeme',
  'replace_with',
  'your_secret',
  'supersecret',
  'example',
  'placeholder',
  'default_secret',
  '12345678',
];

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value.toLowerCase() === 'true' || value === '1';
}

function parseIntStrict(
  value: string | undefined,
  fallback: number,
  name: string,
  min = 0,
  max = Number.MAX_SAFE_INTEGER
): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || String(parsed) !== value.trim() || parsed < min || parsed > max) {
    throw new Error(`Invalid integer configuration for ${name}: "${value}" (expected ${min}..${max})`);
  }
  return parsed;
}

function cleanString(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function cleanPathEnv(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return fallback;
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim() || fallback;
  }
  return trimmed;
}

function parseOriginUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL configuration for ${label}: "${raw}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid URL protocol for ${label}: "${raw}" (must be http or https)`);
  }
  return parsed.origin;
}

function parseAllowedOrigins(frontendUrl: string, rawCorsOrigins: string | undefined): string[] {
  const set = new Set<string>();
  if (frontendUrl) {
    set.add(parseOriginUrl(frontendUrl, 'FRONTEND_URL'));
  }
  if (rawCorsOrigins) {
    for (const part of rawCorsOrigins.split(',')) {
      const trimmed = part.trim();
      if (trimmed) {
        set.add(parseOriginUrl(trimmed, 'CORS_ORIGINS'));
      }
    }
  }
  return [...set];
}

function parsePgSsl(rawSsl: string | undefined, rawCaPath: string | undefined) {
  const mode = (rawSsl?.trim() || 'disable').toLowerCase();
  if (mode === 'disable' || mode === 'false' || mode === '0') {
    return false as const;
  }
  const caPath = cleanPathEnv(rawCaPath, '');
  let ca: string | undefined;
  if (caPath) {
    if (!fs.existsSync(caPath)) {
      throw new Error(`PGSSL_CA_PATH file does not exist: "${caPath}"`);
    }
    ca = fs.readFileSync(caPath, 'utf8');
  }
  if (mode === 'require') {
    return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: false };
  }
  if (mode === 'verify-ca' || mode === 'verify-full') {
    return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
  }
  throw new Error(`Invalid PGSSL mode "${rawSsl}". Supported values: disable, require, verify-ca, verify-full.`);
}

export function validateSessionSecret(secret: string, isProd: boolean): void {
  if (!isProd) return;
  if (secret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters in production.');
  }
  const lower = secret.toLowerCase();
  if (WEAK_SECRET_SUBSTRINGS.some((token) => lower.includes(token))) {
    throw new Error('SESSION_SECRET must not use a placeholder or predictable value in production.');
  }
  if (new Set(secret).size < 8) {
    throw new Error('SESSION_SECRET lacks sufficient character diversity for production.');
  }
}

export function loadEnvConfig(rawEnv: Record<string, string | undefined>, baseDir = process.cwd()) {
  const nodeEnv = cleanString(rawEnv.NODE_ENV, 'development');
  const isProd = nodeEnv === 'production';
  const rawSessionSecret = rawEnv.SESSION_SECRET?.trim() ?? '';

  validateSessionSecret(rawSessionSecret, isProd);

  const pgHost = cleanString(rawEnv.PGHOST, '127.0.0.1');
  const pgPassword = rawEnv.PGPASSWORD ?? '';
  const allowEmptyPgPassword = parseBool(rawEnv.ALLOW_EMPTY_PGPASSWORD, false);
  if (isProd && !pgPassword && !pgHost.startsWith('/') && !allowEmptyPgPassword) {
    throw new Error('PGPASSWORD must be set in production when connecting to PostgreSQL over TCP.');
  }

  const frontendUrl = cleanString(rawEnv.FRONTEND_URL, 'http://localhost:3000');
  const allowedOrigins = parseAllowedOrigins(frontendUrl, rawEnv.CORS_ORIGINS);
  const dataRoot = path.resolve(baseDir, cleanPathEnv(rawEnv.DCMS_DATA_DIR, './data'));

  return {
    nodeEnv,
    isProd,
    port: parseIntStrict(rawEnv.PORT, 3000, 'PORT', 1, 65535),
    bindHost: cleanString(rawEnv.BIND_HOST, '0.0.0.0'),
    frontendUrl,
    allowedOrigins,
    trustProxy: parseBool(rawEnv.TRUST_PROXY, false),
    cookieSecure: parseBool(rawEnv.COOKIE_SECURE, false),
    sessionSecret: rawSessionSecret || crypto.randomBytes(32).toString('hex'),
    sessionTtlHours: parseIntStrict(rawEnv.SESSION_TTL_HOURS, 12, 'SESSION_TTL_HOURS', 1, 720),
    pg: {
      host: pgHost,
      port: parseIntStrict(rawEnv.PGPORT, 5432, 'PGPORT', 1, 65535),
      database: cleanString(rawEnv.PGDATABASE, 'dcms'),
      user: cleanString(rawEnv.PGUSER, 'dcms_user'),
      password: pgPassword,
      ssl: parsePgSsl(rawEnv.PGSSL, rawEnv.PGSSL_CA_PATH),
      max: parseIntStrict(rawEnv.PGPOOL_MAX, 20, 'PGPOOL_MAX', 1, 200),
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
    },
    dataDir: dataRoot,
    uploadsDir: path.join(dataRoot, 'uploads'),
    backupsDir: path.join(dataRoot, 'backups'),
    autoBackupEnabled: parseBool(rawEnv.AUTO_BACKUP_ENABLED, false),
    autoBackupHour: parseIntStrict(rawEnv.AUTO_BACKUP_HOUR, 2, 'AUTO_BACKUP_HOUR', 0, 23),
    backupRetentionDays: parseIntStrict(rawEnv.BACKUP_RETENTION_DAYS, 30, 'BACKUP_RETENTION_DAYS', 0, 3650),
    minBackupFreeBytes: parseIntStrict(rawEnv.MIN_BACKUP_FREE_BYTES, 33554432, 'MIN_BACKUP_FREE_BYTES', 0),
    pgBinDir: cleanPathEnv(rawEnv.PG_BIN_DIR, ''),
  };
}

export const env = loadEnvConfig(process.env);

export function ensureDataDirectories(): void {
  for (const dir of [env.dataDir, env.uploadsDir, env.backupsDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

import { Queryable } from '../database/pool';

export interface AuditEntry {
  actorUserId?: string | null;
  actorUsername?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set(['password', 'passwordHash', 'password_hash', 'token', 'sessionToken', 'csrfToken', 'secret']);

function sanitizeMetadata(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key)) {
      clean[key] = '[REDACTED]';
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeMetadata(val as Record<string, unknown>);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export async function recordAuditLog(db: Queryable, entry: AuditEntry): Promise<void> {
  const safeMeta = sanitizeMetadata(entry.metadata);
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, actor_username, action, entity_type, entity_id, ip_address, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      entry.actorUserId ?? null,
      entry.actorUsername ?? null,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.ipAddress ?? null,
      JSON.stringify(safeMeta),
    ]
  );
}

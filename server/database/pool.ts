import pg from 'pg';
import { env } from '../config/env';

const { Pool } = pg;

export type Queryable = pg.Pool | pg.PoolClient;

export const pool = new Pool({
  host: env.pg.host,
  port: env.pg.port,
  database: env.pg.database,
  user: env.pg.user,
  password: env.pg.password,
  ssl: env.pg.ssl,
  max: env.pg.max,
  connectionTimeoutMillis: env.pg.connectionTimeoutMillis,
  idleTimeoutMillis: env.pg.idleTimeoutMillis,
});

pool.on('error', (err) => {
  console.error('[pg-pool] Unexpected idle client error:', err.message);
});

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[pg-tx] Rollback failed:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function nextSequenceValue(client: Queryable, seqKey: string): Promise<number> {
  const res = await client.query<{ last_value: string }>(
    `INSERT INTO id_sequences (seq_key, last_value)
     VALUES ($1, 1)
     ON CONFLICT (seq_key) DO UPDATE
       SET last_value = id_sequences.last_value + 1
     RETURNING last_value`,
    [seqKey]
  );
  return Number.parseInt(res.rows[0].last_value, 10);
}

export async function checkDatabaseReadiness(): Promise<{ available: boolean; error?: string }> {
  try {
    await pool.query('SELECT 1');
    return { available: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database connection failed';
    return { available: false, error: message };
  }
}

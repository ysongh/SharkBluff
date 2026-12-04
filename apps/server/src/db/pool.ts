import pg from 'pg';
import type { DbConfig } from '../config.ts';

const INT8_OID = 20;

/**
 * BIGINT (int8) columns come back as bigint, so token units and tinybars never
 * pass through a JS number. Everything else keeps pg's default parsing.
 */
const getTypeParser = ((oid: number, format?: 'text' | 'binary') =>
  oid === INT8_OID && format !== 'binary'
    ? (value: string) => BigInt(value)
    : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser;

/**
 * The server's only path to Postgres. Connection fields are passed explicitly
 * (never as a connection string), so TLS options cannot be overridden by URL
 * parameters.
 */
export function createPool(cfg: DbConfig): pg.Pool {
  const pool = new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    ssl: cfg.ssl,
    max: cfg.poolMax,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: 'shark-bluff',
    types: { getTypeParser },
  });
  // An idle client can drop (e.g. the pooler restarts). Log it without connection details.
  pool.on('error', (err) => {
    console.error(`[db] idle client error: ${err.message}`);
  });
  return pool;
}

export type { Pool, PoolClient } from 'pg';

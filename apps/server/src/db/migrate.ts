import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';

/**
 * Minimal forward-only migration runner for supabase/migrations/.
 * - Applies pending files in version order, all in one transaction.
 * - Records each file's checksum and refuses to continue if an applied
 *   migration was edited or deleted (migrations are append-only).
 * - Never drops, resets or rewrites anything.
 * Use this OR `supabase db push`, not both: they track applied files separately.
 */

export interface MigrationFile {
  version: string;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

export interface MigrateResult {
  applied: string[];
  alreadyApplied: string[];
}

const FILE_NAME = /^(\d{14})_([a-z0-9_]+)\.sql$/;
/** Arbitrary constant: serializes concurrent runners via pg_advisory_xact_lock. */
const LOCK_KEY = 4_771_120_311;

export const MIGRATIONS_TABLE = 'sharkbluff.schema_migrations';

export function readMigrations(dir: string): MigrationFile[] {
  const files = readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
  return files.map((file) => {
    const match = FILE_NAME.exec(file);
    if (!match) throw new Error(`unexpected migration file name '${file}' (want <14-digit timestamp>_<name>.sql)`);
    const sql = readFileSync(path.join(dir, file), 'utf8');
    return {
      version: match[1]!,
      name: match[2]!,
      file,
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    };
  });
}

interface AppliedRow {
  version: string;
  name: string;
  checksum: string;
}

const ENSURE_BOOKKEEPING = `
  create schema if not exists sharkbluff;
  create table if not exists ${MIGRATIONS_TABLE} (
    version    text primary key,
    name       text not null,
    checksum   text not null,
    applied_at timestamptz not null default now()
  );`;

function checkConsistency(applied: AppliedRow[], files: MigrationFile[]): void {
  const byVersion = new Map(files.map((file) => [file.version, file]));
  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (!file) throw new Error(`migration ${row.version}_${row.name} is applied but missing locally`);
    if (file.checksum !== row.checksum) {
      throw new Error(`migration ${file.file} was edited after it was applied; add a new migration instead`);
    }
  }
}

export async function migrate(pool: Pool, files: MigrationFile[]): Promise<MigrateResult> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await client.query(ENSURE_BOOKKEEPING);
    const { rows } = await client.query<AppliedRow>(
      `select version, name, checksum from ${MIGRATIONS_TABLE} order by version`,
    );
    checkConsistency(rows, files);
    const done = new Set(rows.map((row) => row.version));
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file.version)) continue;
      await client.query(file.sql);
      await client.query(`insert into ${MIGRATIONS_TABLE} (version, name, checksum) values ($1, $2, $3)`, [
        file.version,
        file.name,
        file.checksum,
      ]);
      applied.push(file.file);
    }
    await client.query('commit');
    return { applied, alreadyApplied: files.filter((f) => done.has(f.version)).map((f) => f.file) };
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface MigrationStatus {
  pending: string[];
  problems: string[];
}

/** Read-only check used by db:check and (later) server boot. */
export async function migrationStatus(pool: Pool, files: MigrationFile[]): Promise<MigrationStatus> {
  const exists = await pool.query<{ table: string | null }>(`select to_regclass($1)::text as table`, [
    MIGRATIONS_TABLE,
  ]);
  if (!exists.rows[0]?.table) return { pending: files.map((f) => f.file), problems: [] };
  const { rows } = await pool.query<AppliedRow>(`select version, name, checksum from ${MIGRATIONS_TABLE}`);
  const problems: string[] = [];
  try {
    checkConsistency(rows, files);
  } catch (err) {
    problems.push((err as Error).message);
  }
  const done = new Set(rows.map((row) => row.version));
  return { pending: files.filter((f) => !done.has(f.version)).map((f) => f.file), problems };
}

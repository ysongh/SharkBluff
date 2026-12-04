// Database tests against a real PostgreSQL engine: PGlite (PostgreSQL compiled
// to WASM) served over the Postgres wire protocol on 127.0.0.1, reached through
// the real pg driver, pool factory and migration runner. This is a disposable,
// in-memory local database. It does NOT prove Supabase connectivity: that is
// `pnpm db:check` against DATABASE_URL.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import {
  MIGRATIONS_DIR,
  createPool,
  migrate,
  migrationStatus,
  parseDbConfig,
  readMigrations,
  type Pool,
} from '../src/db/index.ts';

let db: PGlite;
let server: PGLiteSocketServer;
let pool: Pool;
const files = readMigrations(MIGRATIONS_DIR);

before(async () => {
  db = await PGlite.create();
  // Recreate Supabase's Data API roles and a worst case: the schema already
  // exists and anon was granted access to it. The migration must revoke that.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema sharkbluff;
    grant usage on schema sharkbluff to anon, authenticated, service_role;
  `);
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  server = new PGLiteSocketServer({ db, host: '127.0.0.1', port });
  await server.start();
  pool = createPool(
    parseDbConfig({
      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
      DATABASE_SSL: 'disable',
      DATABASE_POOL_MAX: '1',
    }),
  );
});

after(async () => {
  await pool?.end();
  await server?.stop();
  await db?.close();
});

test('the repo has at least one well-formed migration', () => {
  assert.ok(files.length >= 1);
  for (const file of files) assert.match(file.file, /^\d{14}_[a-z0-9_]+\.sql$/);
});

test('pending migrations are reported before the first run', async () => {
  const status = await migrationStatus(pool, files);
  assert.deepEqual(status.pending, files.map((f) => f.file));
  assert.deepEqual(status.problems, []);
});

test('migrations apply in version order and are recorded', async () => {
  const result = await migrate(pool, files);
  assert.deepEqual(result.applied, files.map((f) => f.file));
  assert.deepEqual(result.alreadyApplied, []);
  const { rows } = await pool.query<{ version: string }>(
    'select version from sharkbluff.schema_migrations order by version',
  );
  assert.deepEqual(rows.map((r) => r.version), files.map((f) => f.version));
});

test('a second run applies nothing', async () => {
  const result = await migrate(pool, files);
  assert.deepEqual(result.applied, []);
  assert.deepEqual(result.alreadyApplied, files.map((f) => f.file));
  assert.deepEqual((await migrationStatus(pool, files)).pending, []);
});

test('Data API roles have no access to the private schema', async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const { rows } = await pool.query<{ usage: boolean }>(
      "select has_schema_privilege($1, 'sharkbluff', 'USAGE') as usage",
      [role],
    );
    assert.equal(rows[0]?.usage, false, `${role} must not have USAGE on sharkbluff`);
  }
});

test('an applied migration that was edited is refused, and nothing changes', async () => {
  const edited = files.map((f, i) => (i === 0 ? { ...f, sql: `${f.sql}\n-- edited`, checksum: 'edited' } : f));
  await assert.rejects(migrate(pool, edited), /was edited after it was applied/);
  const status = await migrationStatus(pool, edited);
  assert.equal(status.problems.length, 1);
  const { rows } = await pool.query<{ n: bigint }>('select count(*) as n from sharkbluff.schema_migrations');
  assert.equal(rows[0]?.n, BigInt(files.length));
});

test('BIGINT values round-trip exactly as bigint (beyond 2^53)', async () => {
  const { rows } = await pool.query<{ max: bigint; big: bigint; small: bigint }>(
    'select $1::bigint as max, 9007199254740993::bigint as big, 20::bigint as small',
    ['9223372036854775807'],
  );
  const row = rows[0]!;
  assert.equal(typeof row.max, 'bigint');
  assert.equal(row.max, 9_223_372_036_854_775_807n);
  assert.equal(row.big, 9_007_199_254_740_993n);
  assert.equal(row.small, 20n);
});

test('bigint parameters are sent without precision loss', async () => {
  const value = 9_223_372_036_854_775_806n;
  const { rows } = await pool.query<{ v: bigint }>('select ($1::bigint + 1) as v', [value]);
  assert.equal(rows[0]?.v, value + 1n);
});

test('Data API roles have no privileges on any app table (second barrier)', async () => {
  const { rows } = await pool.query<{ relname: string; role: string; granted: boolean }>(
    `select c.relname, r.role,
            has_table_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as granted
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
      where n.nspname = 'sharkbluff' and c.relkind = 'r'`,
  );
  const tables = new Set(rows.map((row) => row.relname));
  for (const table of ['players', 'rounds', 'positions', 'streaks', 'chain_ops', 'ledger']) {
    assert.ok(tables.has(table), `table sharkbluff.${table} exists`);
  }
  for (const row of rows) assert.equal(row.granted, false, `${row.role} must have no privilege on ${row.relname}`);
});

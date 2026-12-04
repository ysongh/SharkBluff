// A disposable PostgreSQL for tests: PGlite (PostgreSQL compiled to WASM)
// served over the wire protocol on 127.0.0.1 and reached through the real pg
// pool and migration runner. It does NOT prove Supabase connectivity.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { MIGRATIONS_DIR, createPool, migrate, parseDbConfig, readMigrations, type Pool } from '../../src/db/index.ts';

export interface TestDb {
  pool: Pool;
  stop(): Promise<void>;
}

export async function startTestDb(): Promise<TestDb> {
  const db = await PGlite.create();
  // Supabase's Data API roles, so the migrations' revokes run as they would there.
  await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin;');
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port });
  await server.start();
  const pool = createPool(
    parseDbConfig({
      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
      DATABASE_SSL: 'disable',
      DATABASE_POOL_MAX: '1',
    }),
  );
  await migrate(pool, readMigrations(MIGRATIONS_DIR));
  return {
    pool,
    async stop() {
      await pool.end();
      await server.stop();
      await db.close();
    },
  };
}

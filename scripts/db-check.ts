// Checks the server's database connection end to end, the way the server
// connects (same config parser and pool): connection mode, verified TLS,
// BIGINT precision, applied migrations, and that the private schema is closed
// to the Supabase Data API roles (and, optionally, to the Data API itself).
import { MIGRATIONS_DIR, createPool, describeDb, migrationStatus, readMigrations } from '@shark-bluff/server/db';
import { loadDbEnv, scrub } from './lib/db-env.ts';

const loaded = loadDbEnv();
if (!loaded.ok) {
  console.log(`${loaded.verdict}: ${loaded.problem}`);
  process.exit(loaded.verdict === 'BLOCKED' ? 2 : 1);
}
const { cfg } = loaded;
let failures = 0;
const result = (label: string, verdict: 'PASS' | 'FAIL' | 'WARN' | 'SKIP', detail = '') => {
  if (verdict === 'FAIL') failures += 1;
  console.log(`  ${verdict.padEnd(4)}  ${label}${detail ? ` (${detail})` : ''}`);
};

console.log(`target: ${describeDb(cfg)}`);
if (cfg.mode === 'supabase-transaction-pooler') {
  result('connection mode', 'WARN', 'transaction pooler (port 6543) is meant for serverless; use the session pooler (5432) or direct connection');
} else {
  result('connection mode', 'PASS', cfg.mode);
}

const pool = createPool(cfg);
try {
  const started = Date.now();
  const client = await pool.connect();
  try {
    result('connect', 'PASS', `${Date.now() - started} ms`);
    // Client-side TLS view (with a pooler, the server-side pg_stat_ssl describes the pooler's own link).
    const stream = (client as unknown as { connection?: { stream?: { encrypted?: boolean; authorized?: boolean; getProtocol?: () => string | null } } }).connection?.stream;
    if (cfg.ssl) {
      const verified = stream?.encrypted === true && stream?.authorized === true;
      result('TLS encrypted and certificate verified (verify-full)', verified ? 'PASS' : 'FAIL', stream?.getProtocol?.() ?? 'unknown protocol');
    } else {
      result('TLS', 'SKIP', 'disabled for a local database');
    }
    const version = await client.query<{ v: string }>("select current_setting('server_version') as v");
    result('server version', 'PASS', version.rows[0]?.v ?? '?');
    const big = await client.query<{ v: bigint }>('select $1::bigint as v', ['9223372036854775807']);
    const exact = typeof big.rows[0]?.v === 'bigint' && big.rows[0].v === 9_223_372_036_854_775_807n;
    result('BIGINT round-trips exactly as bigint', exact ? 'PASS' : 'FAIL');
  } finally {
    client.release();
  }

  const status = await migrationStatus(pool, readMigrations(MIGRATIONS_DIR));
  if (status.problems.length > 0) result('migrations', 'FAIL', status.problems.join('; '));
  else if (status.pending.length > 0) result('migrations', 'FAIL', `pending: ${status.pending.join(', ')} (run pnpm db:migrate)`);
  else result('migrations', 'PASS', 'all applied');

  for (const role of ['anon', 'authenticated', 'service_role']) {
    const { rows } = await pool.query<{ exists: boolean; usage: boolean | null }>(
      `select exists(select 1 from pg_roles where rolname = $1) as exists,
              case when exists(select 1 from pg_roles where rolname = $1)
                    and exists(select 1 from pg_namespace where nspname = 'sharkbluff')
                   then has_schema_privilege($1, 'sharkbluff', 'USAGE') end as usage`,
      [role],
    );
    const row = rows[0];
    if (!row?.exists) result(`${role} has no access to schema sharkbluff`, 'SKIP', 'role not present (not Supabase)');
    else result(`${role} has no access to schema sharkbluff`, row.usage === false ? 'PASS' : 'FAIL', row.usage == null ? 'schema missing' : '');
  }

  // Optional: confirm the Data API itself refuses the schema (needs the project URL and publishable/anon key).
  const apiUrl = process.env.SUPABASE_URL;
  const apiKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (apiUrl && apiKey) {
    const headers: Record<string, string> = { apikey: apiKey, 'accept-profile': 'sharkbluff' };
    if (apiKey.startsWith('eyJ')) headers.authorization = `Bearer ${apiKey}`;
    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/rest/v1/schema_migrations?select=version&limit=1`, { headers, signal: AbortSignal.timeout(10_000) });
    const body = await res.text();
    const refused = !res.ok;
    result('Data API refuses schema sharkbluff', refused ? 'PASS' : 'FAIL', `HTTP ${res.status}${body.includes('PGRST106') ? ', PGRST106 schema not exposed' : ''}`);
  } else {
    result('Data API refuses schema sharkbluff', 'SKIP', 'set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to check');
  }
} catch (err) {
  result('database check', 'FAIL', scrub((err as Error).message, cfg));
} finally {
  await pool.end();
}
console.log(failures === 0 ? 'PASS' : `FAIL: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);

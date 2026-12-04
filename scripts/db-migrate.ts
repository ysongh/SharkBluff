// Applies new SQL migrations from supabase/migrations/ to DATABASE_URL, forward
// only, in one transaction. Never drops or resets anything (AGENTS.md).
import { MIGRATIONS_DIR, createPool, describeDb, migrate, readMigrations } from '@shark-bluff/server/db';
import { loadDbEnv, scrub } from './lib/db-env.ts';

const loaded = loadDbEnv();
if (!loaded.ok) {
  console.log(`${loaded.verdict}: ${loaded.problem}`);
  process.exit(loaded.verdict === 'BLOCKED' ? 2 : 1);
}
const { cfg } = loaded;
console.log(`target: ${describeDb(cfg)}`);
const pool = createPool(cfg);
let exitCode = 0;
try {
  const result = await migrate(pool, readMigrations(MIGRATIONS_DIR));
  for (const file of result.alreadyApplied) console.log(`  already applied  ${file}`);
  for (const file of result.applied) console.log(`  applied          ${file}`);
  console.log(`PASS: ${result.applied.length} applied, ${result.alreadyApplied.length} already applied`);
} catch (err) {
  console.log(`FAIL: ${scrub((err as Error).message, cfg)}`);
  exitCode = 1;
} finally {
  await pool.end();
}
process.exit(exitCode);

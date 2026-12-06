import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { HederaGateway } from './chain/gateway.ts';
import { ConfigError, describeDb, parseServerConfig } from './config.ts';
import { MIGRATIONS_DIR, migrationStatus, readMigrations } from './db/index.ts';
import { createPool } from './db/pool.ts';
import { errorText } from './game/deps.ts';
import { assembleServer } from './server.ts';
import { createBrain } from './shark/llm/index.ts';
import { SepoliaEnsWriter } from './chain/ensJobs.ts';

const envFile = path.resolve(import.meta.dirname, '../../../.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);
// A relative DATABASE_CA_CERT path in .env.local is relative to the repository root, where
// the file lives, not to apps/server (the working directory under `pnpm dev`).
const caCert = process.env.DATABASE_CA_CERT;
if (caCert && !caCert.includes('-----BEGIN CERTIFICATE-----') && !path.isAbsolute(caCert)) {
  process.env.DATABASE_CA_CERT = path.resolve(path.dirname(envFile), caCert);
}

let config;
try {
  config = parseServerConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(`[config] ${err.message}`);
    process.exit(1);
  }
  throw err;
}

const pool = createPool(config.db);
const migrations = await migrationStatus(pool, readMigrations(MIGRATIONS_DIR));
if (migrations.problems.length > 0 || migrations.pending.length > 0) {
  console.error(
    `[db] ${[...migrations.problems, ...migrations.pending.map((f) => `pending migration ${f}`)].join('; ')}. Run \`pnpm db:migrate\`.`,
  );
  await pool.end();
  process.exit(1);
}

const chain = config.hedera.ok ? new HederaGateway(config.hedera.config) : null;

// The market needs HOUSE/POT balances from the mirror once at boot: retry briefly.
let parts;
for (let attempt = 1; ; attempt += 1) {
  try {
    parts = await assembleServer({
      pool,
      game: config.game,
      chain,
      chainProblem: config.hedera.ok ? null : config.hedera.reason,
      encryptionKey: config.encryptionKey,
      adminToken: config.adminToken,
      publicBaseUrl: config.publicBaseUrl,
      production: config.nodeEnv === 'production',
      trustProxy: config.trustProxy,
      joinLimits: config.joinLimits,
      ensParentName: config.ensParentName,
      brain: config.llm ? createBrain(config.llm) : null,
      ensWriter: config.ensWrites ? new SepoliaEnsWriter(config.ensWrites) : null,
    });
    break;
  } catch (err) {
    if (attempt >= 3) {
      console.error(`[boot] ${errorText(err)}`);
      process.exit(1);
    }
    await sleep(2_000);
  }
}

const { app } = parts;
app.log.info(`database: ${describeDb(config.db)}`);
if (!config.hedera.ok) app.log.warn(`Hedera not configured: ${config.hedera.reason}. Join and trades answer 503.`);
if (!config.adminToken) app.log.warn('ADMIN_TOKEN not set: admin routes (rounds, bots) are disabled.');
if (config.llm?.provider === 'anthropic' && !config.llm.apiKey && !process.env.ANTHROPIC_AUTH_TOKEN) {
  app.log.warn('SHARK_MODE=llm without ANTHROPIC_API_KEY: unless the SDK finds a stored profile, every decision fails and the Shark waits.');
}
if (config.ensParentName && !config.ensWrites) {
  app.log.warn('ENS_PARENT_NAME is set but SEPOLIA_RPC_URL or ENS_OWNER_PRIVATE_KEY is missing: ENS names stay pending.');
}
parts.startLoops();

const shutdown = async () => {
  await parts.close();
  chain?.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: config.host, port: config.port });

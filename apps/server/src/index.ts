import { existsSync } from 'node:fs';
import path from 'node:path';
import { buildApp } from './app.ts';
import { ConfigError, describeDb, parseServerConfig } from './config.ts';
import { createPool } from './db/pool.ts';

const envFile = path.resolve(import.meta.dirname, '../../../.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);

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

const pool = config.db ? createPool(config.db) : null;
const app = buildApp({ pool });

if (config.db) app.log.info(`database: ${describeDb(config.db)}`);
else app.log.warn('DATABASE_URL not set: running without a database (Phase 0 scaffold only)');

const shutdown = async () => {
  await app.close();
  await pool?.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: config.host, port: config.port });

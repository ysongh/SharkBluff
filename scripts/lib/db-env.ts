import { ConfigError, parseDbConfig, type DbConfig } from '@shark-bluff/server/db';
import { loadEnvLocal } from './env.ts';

export type DbEnvResult = { ok: true; cfg: DbConfig } | { ok: false; verdict: 'BLOCKED' | 'FAIL'; problem: string };

/** Loads the server-only database settings for scripts. Never prints the URL. */
export function loadDbEnv(): DbEnvResult {
  loadEnvLocal();
  if (!process.env.DATABASE_URL) {
    return {
      ok: false,
      verdict: 'BLOCKED',
      problem: 'DATABASE_URL is not set: add the Supabase connection string to .env.local (README: Supabase connection setup)',
    };
  }
  try {
    return { ok: true, cfg: parseDbConfig(process.env) };
  } catch (err) {
    if (err instanceof ConfigError) return { ok: false, verdict: 'FAIL', problem: err.message };
    throw err;
  }
}

/** Scrubs the user name and password from driver error text before printing. */
export function scrub(message: string, cfg: DbConfig): string {
  let out = message;
  for (const secret of [cfg.password, cfg.user]) if (secret) out = out.split(secret).join('***');
  return out;
}

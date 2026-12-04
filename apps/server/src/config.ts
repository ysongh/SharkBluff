import { readFileSync } from 'node:fs';
import { z } from 'zod';

export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

/** A copied .env.example has empty values: treat '' as unset. */
function cleanEnv(env: Env): Env {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ''));
}

/** zod issues as 'VAR: message'. Values are never included (they may be secrets). */
function describeIssues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

// ---------------------------------------------------------------- database

export type DbMode =
  | 'local'
  | 'supabase-direct'
  | 'supabase-session-pooler'
  | 'supabase-transaction-pooler'
  | 'other';

export interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  /** verify-full: certificate chain and hostname are checked. */
  ssl: false | { rejectUnauthorized: true; ca?: string };
  poolMax: number;
  mode: DbMode;
}

const DbEnv = z.object({
  DATABASE_URL: z.string(),
  DATABASE_SSL: z.enum(['verify-full', 'disable']).default('verify-full'),
  DATABASE_CA_CERT: z.string().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
});

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function detectDbMode(host: string, port: number): DbMode {
  if (LOCAL_HOSTS.has(host)) return 'local';
  if (/^db\.[a-z0-9]+\.supabase\.co$/.test(host)) return 'supabase-direct';
  if (host.endsWith('.pooler.supabase.com')) {
    return port === 6543 ? 'supabase-transaction-pooler' : 'supabase-session-pooler';
  }
  return 'other';
}

/**
 * Parses the server-only database settings. DATABASE_URL carries the database
 * password, so errors name the variable and never echo its value. TLS settings
 * come only from DATABASE_SSL / DATABASE_CA_CERT: query parameters in the URL
 * are refused, because pg lets URL TLS options silently replace the ones we pass.
 */
export function parseDbConfig(
  env: Env,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): DbConfig {
  const parsed = DbEnv.safeParse(cleanEnv(env));
  if (!parsed.success) throw new ConfigError(`database config: ${describeIssues(parsed.error)}`);
  const cfg = parsed.data;

  let url: URL;
  try {
    url = new URL(cfg.DATABASE_URL);
  } catch {
    throw new ConfigError('DATABASE_URL is not a valid URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new ConfigError('DATABASE_URL must start with postgresql:// or postgres://');
  }
  if (url.search) {
    throw new ConfigError(
      'DATABASE_URL must not include query parameters; set TLS with DATABASE_SSL and DATABASE_CA_CERT',
    );
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const port = url.port ? Number(url.port) : 5432;
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
  if (!host || !user) throw new ConfigError('DATABASE_URL must include a user and a host');
  const mode = detectDbMode(host, port);

  let ssl: DbConfig['ssl'];
  if (cfg.DATABASE_SSL === 'disable') {
    if (mode !== 'local') throw new ConfigError('DATABASE_SSL=disable is only allowed for a local database');
    ssl = false;
  } else {
    if (mode.startsWith('supabase') && !cfg.DATABASE_CA_CERT) {
      throw new ConfigError(
        "DATABASE_CA_CERT is required for Supabase: download the project's CA certificate " +
          '(Database settings > SSL configuration) and set its file path',
      );
    }
    let ca: string | undefined;
    if (cfg.DATABASE_CA_CERT) {
      try {
        ca = readFile(cfg.DATABASE_CA_CERT);
      } catch {
        throw new ConfigError('DATABASE_CA_CERT: file is not readable');
      }
      if (!ca.includes('BEGIN CERTIFICATE')) throw new ConfigError('DATABASE_CA_CERT: not a PEM certificate');
    }
    ssl = ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
  }

  return { host, port, user, password, database, ssl, poolMax: cfg.DATABASE_POOL_MAX, mode };
}

/** Log-safe description: no user name, no password. */
export function describeDb(cfg: DbConfig): string {
  const tls = cfg.ssl ? 'verify-full' : 'off';
  return `${cfg.mode} ${cfg.host}:${cfg.port}/${cfg.database} (tls ${tls}, pool max ${cfg.poolMax})`;
}

// ------------------------------------------------------------------ server

const ServerEnv = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});

export interface ServerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  /** Phase 0: optional so the scaffold boots without Supabase. Phase 1 makes it required. */
  db: DbConfig | null;
}

export function parseServerConfig(env: Env): ServerConfig {
  const parsed = ServerEnv.safeParse(cleanEnv(env));
  if (!parsed.success) throw new ConfigError(`server config: ${describeIssues(parsed.error)}`);
  const db = cleanEnv(env).DATABASE_URL ? parseDbConfig(env) : null;
  return { nodeEnv: parsed.data.NODE_ENV, host: parsed.data.HOST, port: parsed.data.PORT, db };
}

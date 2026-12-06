import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  curveParamsFromHbar,
  diamToUnits,
  hbarToTinybars,
  type CurveParams,
  type ForfeitMode,
  type Tax,
} from '@shark-bluff/core';
import { normalizeName } from '@shark-bluff/ens';
import { TESTNET_MIRROR_URL, parsePrivateKey, type Signer } from '@shark-bluff/hedera';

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
    if (cfg.DATABASE_CA_CERT?.includes('-----BEGIN CERTIFICATE-----')) {
      // Hosts without a file system for secrets (Railway, Render, Fly) take the PEM itself; some store "\n" escapes.
      ca = cfg.DATABASE_CA_CERT.replace(/\\n/g, '\n');
    } else if (cfg.DATABASE_CA_CERT) {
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

// -------------------------------------------------------------------- game

const DECIMAL = /^\d+(\.\d+)?$/;
const hbarAmount = z.string().regex(/^\d+(\.\d{1,8})?$/, 'must be an HBAR amount with at most 8 decimals');
const diamAmount = z.string().regex(/^\d+(\.\d{1,2})?$/, 'must be a DIAM amount with at most 2 decimals');

const GameEnv = z.object({
  ROUND_SECONDS: z.coerce.number().int().min(30).max(7 * 86_400).default(600),
  GAME_MODE: z.enum(['fast', 'live']).default('fast'),
  P0: z.string().regex(DECIMAL, 'must be a decimal HBAR price').default('0.01'),
  K: z.string().regex(DECIMAL, 'must be a decimal HBAR slope').default('0.0000002'),
  TAX_NUM: z.coerce.number().int().min(0).default(1),
  TAX_DEN: z.coerce.number().int().min(1).default(5),
  START_HBAR: hbarAmount.default('20'),
  MIN_HOLD: diamAmount.default('10'),
  FORFEIT_MODE: z.enum(['all', 'proportional']).default('all'),
  CASHOUT_BUFFER: z.coerce.number().int().min(0).default(60),
  CASHOUT_SECONDS: z.coerce.number().int().min(0).max(3_600).default(120),
  // Recipients per POT payout transfer: one debit + 9 credits fits a 10-entry list until S6 measures the limit.
  PAYOUT_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(9),
  PAYOUT_TO_BOTS: z.enum(['true', 'false']).default('true'),
  SNAPSHOT_COUNT: z.coerce.number().int().min(0).max(20).default(3),
  SNAPSHOT_BONUS_SECONDS: z.coerce.number().min(0).optional(),
  CRASH_DROP_PCT: z.coerce.number().gt(0).lt(100).default(8),
  CRASH_LOOKBACK_SECONDS: z.coerce.number().int().min(1).default(60),
  CRASH_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(90),
  SURVIVOR_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),
  SURVIVOR_BONUS_SECONDS: z.coerce.number().min(0).optional(),
  SHARK_START_TOKENS: diamAmount.default('20000'),
  SHARK_START_HBAR: hbarAmount.default('200'),
  SHARK_TICK_SECONDS: z.coerce.number().int().min(2).default(20),
  SHARK_MODE: z.enum(['scripted', 'llm']).default('scripted'),
  BOT_COUNT: z.coerce.number().int().min(0).max(50).default(8),
  BOT_TICK_SECONDS: z.coerce.number().int().min(2).default(15),
});

export interface GameConfig {
  roundSeconds: number;
  mode: 'fast' | 'live';
  curve: CurveParams;
  /** The env strings, kept for a round's params_json. */
  p0Hbar: string;
  kHbar: string;
  tax: Tax;
  startTinybars: bigint;
  minHoldUnits: bigint;
  forfeitMode: ForfeitMode;
  cashoutBufferSeconds: number;
  /** PRP §4.9: how long sells stay tax-free after a round ends. */
  cashoutSeconds: number;
  payoutBatchSize: number;
  /** false: bots keep their points but do not share the pot. */
  payoutToBots: boolean;
  snapshotCount: number;
  /** null: 5% of the round (PRP §13: 0.05 × ROUND_SECONDS). */
  snapshotBonusSeconds: number | null;
  crash: { dropPct: number; lookbackSeconds: number; cooldownSeconds: number; windowSeconds: number };
  survivorBonusSeconds: number | null;
  sharkStartUnits: bigint;
  sharkStartTinybars: bigint;
  sharkTickSeconds: number;
  sharkMode: 'scripted' | 'llm';
  botCount: number;
  botTickSeconds: number;
}

/** A bonus in ms for a round: the configured seconds, or 5% of the round (PRP §13). */
export const bonusMs = (configured: number | null, roundSeconds: number): number =>
  configured == null ? roundSeconds * 50 : Math.round(configured * 1000);

export function parseGameConfig(env: Env): GameConfig {
  const parsed = GameEnv.safeParse(cleanEnv(env));
  if (!parsed.success) throw new ConfigError(`game config: ${describeIssues(parsed.error)}`);
  const e = parsed.data;
  if (e.TAX_NUM >= e.TAX_DEN) throw new ConfigError('game config: TAX_NUM must be smaller than TAX_DEN');
  let curve: CurveParams;
  try {
    curve = curveParamsFromHbar(e.P0, e.K);
  } catch (err) {
    throw new ConfigError(`game config: ${(err as Error).message}`);
  }
  return {
    roundSeconds: e.ROUND_SECONDS,
    mode: e.GAME_MODE,
    curve,
    p0Hbar: e.P0,
    kHbar: e.K,
    tax: { num: BigInt(e.TAX_NUM), den: BigInt(e.TAX_DEN) },
    startTinybars: hbarToTinybars(e.START_HBAR),
    minHoldUnits: diamToUnits(e.MIN_HOLD),
    forfeitMode: e.FORFEIT_MODE,
    cashoutBufferSeconds: e.CASHOUT_BUFFER,
    cashoutSeconds: e.CASHOUT_SECONDS,
    payoutBatchSize: e.PAYOUT_BATCH_SIZE,
    payoutToBots: e.PAYOUT_TO_BOTS === 'true',
    snapshotCount: e.SNAPSHOT_COUNT,
    snapshotBonusSeconds: e.SNAPSHOT_BONUS_SECONDS ?? null,
    crash: {
      dropPct: e.CRASH_DROP_PCT,
      lookbackSeconds: e.CRASH_LOOKBACK_SECONDS,
      cooldownSeconds: e.CRASH_COOLDOWN_SECONDS,
      windowSeconds: e.SURVIVOR_WINDOW_SECONDS,
    },
    survivorBonusSeconds: e.SURVIVOR_BONUS_SECONDS ?? null,
    sharkStartUnits: diamToUnits(e.SHARK_START_TOKENS),
    sharkStartTinybars: hbarToTinybars(e.SHARK_START_HBAR),
    sharkTickSeconds: e.SHARK_TICK_SECONDS,
    sharkMode: e.SHARK_MODE,
    botCount: e.BOT_COUNT,
    botTickSeconds: e.BOT_TICK_SECONDS,
  };
}

// ------------------------------------------------------------------ hedera

const ACCOUNT_ID = /^0\.0\.\d+$/;
const HEDERA_VARS = [
  'OPERATOR_ID',
  'OPERATOR_KEY',
  'HOUSE_ID',
  'HOUSE_KEY',
  'POT_ID',
  'POT_KEY',
  'SHARK_ID',
  'SHARK_KEY',
  'DESK_ID',
  'TOKEN_ID',
  'HCS_TOPIC_ID',
] as const;

const HederaEnv = z.object({
  HEDERA_NETWORK: z.literal('testnet', { error: 'must be testnet (testnet only)' }).default('testnet'),
  OPERATOR_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  OPERATOR_KEY: z.string(),
  OPERATOR_KEY_TYPE: z.enum(['ed25519', 'ecdsa']).optional(),
  HOUSE_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  HOUSE_KEY: z.string(),
  POT_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  POT_KEY: z.string(),
  SHARK_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  SHARK_KEY: z.string(),
  DESK_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  TOKEN_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  HCS_TOPIC_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  MIRROR_URL: z.url().default(TESTNET_MIRROR_URL),
});

export interface HederaConfig {
  network: 'testnet';
  mirrorUrl: string;
  /** Pays for and funds custodial accounts at join. */
  operator: Signer;
  /** Treasury and market maker; pays network fees for player trades (PRP §5). */
  house: Signer;
  /** Fee collector; sends the round-end payouts and pays their fees (PRP §4.9). */
  pot: Signer;
  /** The agent: pays for its own trades and HCS messages (PRP §5). */
  shark: Signer;
  /**
   * The sell desk: sells and Shark dumps send their DIAM here, not to HOUSE.
   * Hedera exempts the treasury from custom fees (VERIFY S1), so only a transfer
   * to a non-exempt account pays the exit tax. Its DIAM counts as the house's
   * inventory. The server never signs for it, so it needs no key.
   */
  deskId: string;
  tokenId: string;
  topicId: string;
}

export type HederaSetting = { ok: true; config: HederaConfig } | { ok: false; reason: string };

/**
 * Hedera is optional at boot so the web app can be developed without testnet
 * credentials; join and trades then answer 503. Errors name variables only.
 */
export function parseHederaConfig(env: Env): HederaSetting {
  const clean = cleanEnv(env);
  const missing = HEDERA_VARS.filter((name) => !clean[name]);
  if (missing.length > 0) {
    return { ok: false, reason: `missing ${missing.join(', ')} (run \`pnpm run setup\` after filling OPERATOR_*)` };
  }
  const parsed = HederaEnv.safeParse(clean);
  if (!parsed.success) throw new ConfigError(`hedera config: ${describeIssues(parsed.error)}`);
  const e = parsed.data;
  const signer = (name: string, accountId: string, key: string, type?: 'ed25519' | 'ecdsa'): Signer => {
    try {
      return { accountId, privateKey: parsePrivateKey(key, type) };
    } catch (err) {
      throw new ConfigError(`hedera config: ${name}: ${(err as Error).message}`);
    }
  };
  return {
    ok: true,
    config: {
      network: 'testnet',
      mirrorUrl: e.MIRROR_URL,
      operator: signer('OPERATOR_KEY', e.OPERATOR_ID, e.OPERATOR_KEY, e.OPERATOR_KEY_TYPE),
      house: signer('HOUSE_KEY', e.HOUSE_ID, e.HOUSE_KEY),
      pot: signer('POT_KEY', e.POT_ID, e.POT_KEY),
      shark: signer('SHARK_KEY', e.SHARK_ID, e.SHARK_KEY),
      deskId: e.DESK_ID,
      tokenId: e.TOKEN_ID,
      topicId: e.HCS_TOPIC_ID,
    },
  };
}

// --------------------------------------------------------------------- llm

const LlmEnv = z.object({
  LLM_PROVIDER: z.enum(['anthropic', 'openai']).default('anthropic'),
  LLM_MODEL: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  LLM_TIMEOUT_SECONDS: z.coerce.number().int().min(3).max(120).default(15),
});

/** PRP §6 LLM mode. Keys stay in this object (server memory) and are never logged or served. */
export interface LlmConfig {
  provider: 'anthropic' | 'openai';
  model: string;
  /** null: the provider SDK resolves credentials itself (environment or a stored profile). */
  apiKey: string | null;
  timeoutMs: number;
}

/** Only parsed when SHARK_MODE=llm. Anthropic defaults to claude-opus-5-5; OpenAI needs LLM_MODEL. */
export function parseLlmConfig(env: Env): LlmConfig {
  const parsed = LlmEnv.safeParse(cleanEnv(env));
  if (!parsed.success) throw new ConfigError(`llm config: ${describeIssues(parsed.error)}`);
  const e = parsed.data;
  if (e.LLM_PROVIDER === 'openai') {
    if (!e.LLM_MODEL) throw new ConfigError('llm config: LLM_MODEL is required when LLM_PROVIDER=openai');
    if (!e.OPENAI_API_KEY) throw new ConfigError('llm config: OPENAI_API_KEY is required when LLM_PROVIDER=openai');
  }
  return {
    provider: e.LLM_PROVIDER,
    model: e.LLM_MODEL ?? 'claude-opus-5-5',
    apiKey: (e.LLM_PROVIDER === 'anthropic' ? e.ANTHROPIC_API_KEY : e.OPENAI_API_KEY) ?? null,
    timeoutMs: e.LLM_TIMEOUT_SECONDS * 1000,
  };
}

// ------------------------------------------------------------------ server

const ServerEnv = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters (32 bytes)').optional(),
  ADMIN_TOKEN: z.string().min(16, 'must be at least 16 characters').optional(),
  PUBLIC_BASE_URL: z.url().optional(),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  JOIN_LIMIT_PER_IP: z.coerce.number().int().min(1).default(5),
  JOIN_LIMIT_GLOBAL: z.coerce.number().int().min(1).default(60),
  JOIN_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(600),
  ENS_PARENT_NAME: z.string().optional(),
  SEPOLIA_RPC_URL: z.url().optional(),
  ENS_OWNER_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'must be 0x-prefixed 32-byte hex').optional(),
});

/** PRP §7: ENS writes on Sepolia need the parent name, an RPC URL and the parent owner's key (server-only). */
export interface EnsWriteConfig {
  parent: string;
  rpcUrl: string;
  ownerKey: `0x${string}`;
}

export interface ServerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  db: DbConfig;
  game: GameConfig;
  hedera: HederaSetting;
  /** Hex; required whenever Hedera is configured (custodial keys are sealed with it). */
  encryptionKey: string | null;
  adminToken: string | null;
  publicBaseUrl: string | null;
  trustProxy: boolean;
  joinLimits: { perIp: number; global: number; windowMs: number };
  ensParentName: string | null;
  /** Set when SHARK_MODE=llm. */
  llm: LlmConfig | null;
  /** Set when all ENS write settings are present; names are still shown (as pending) without it. */
  ensWrites: EnsWriteConfig | null;
}

export function parseServerConfig(env: Env): ServerConfig {
  const clean = cleanEnv(env);
  const parsed = ServerEnv.safeParse(clean);
  if (!parsed.success) throw new ConfigError(`server config: ${describeIssues(parsed.error)}`);
  const e = parsed.data;
  if (!clean.DATABASE_URL) {
    throw new ConfigError('DATABASE_URL is required (Supabase Postgres, or a local Postgres with DATABASE_SSL=disable)');
  }
  const hedera = parseHederaConfig(env);
  if (hedera.ok && !e.ENCRYPTION_KEY) {
    throw new ConfigError('ENCRYPTION_KEY is required when Hedera is configured (`pnpm run setup` generates one)');
  }
  let ensParentName: string | null = null;
  if (e.ENS_PARENT_NAME) {
    try {
      ensParentName = normalizeName(e.ENS_PARENT_NAME);
    } catch {
      throw new ConfigError('ENS_PARENT_NAME is not a valid ENS name');
    }
  }
  const game = parseGameConfig(env);
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    db: parseDbConfig(env),
    game,
    hedera,
    encryptionKey: e.ENCRYPTION_KEY ?? null,
    adminToken: e.ADMIN_TOKEN ?? null,
    publicBaseUrl: e.PUBLIC_BASE_URL ?? null,
    trustProxy: e.TRUST_PROXY === 'true',
    joinLimits: {
      perIp: e.JOIN_LIMIT_PER_IP,
      global: e.JOIN_LIMIT_GLOBAL,
      windowMs: e.JOIN_LIMIT_WINDOW_SECONDS * 1000,
    },
    ensParentName,
    llm: game.sharkMode === 'llm' ? parseLlmConfig(env) : null,
    ensWrites:
      ensParentName && e.SEPOLIA_RPC_URL && e.ENS_OWNER_PRIVATE_KEY
        ? { parent: ensParentName, rpcUrl: e.SEPOLIA_RPC_URL, ownerKey: e.ENS_OWNER_PRIVATE_KEY as `0x${string}` }
        : null,
  };
}

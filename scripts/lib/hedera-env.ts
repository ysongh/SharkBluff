import { z } from 'zod';
import { TESTNET_MIRROR_URL, parsePrivateKey, type Signer } from '@shark-bluff/hedera';
import { cleanEnv, loadEnvLocal, missingVars } from './env.ts';

export const OPERATOR_VARS = ['OPERATOR_ID', 'OPERATOR_KEY'] as const;
export const SYSTEM_VARS = ['HOUSE_ID', 'HOUSE_KEY', 'POT_ID', 'POT_KEY', 'SHARK_ID', 'SHARK_KEY', 'DESK_ID', 'DESK_KEY'] as const;

const ACCOUNT_ID = /^0\.0\.\d+$/;

const HederaEnvSchema = z.object({
  HEDERA_NETWORK: z.literal('testnet', { error: 'must be testnet (testnet only)' }).default('testnet'),
  OPERATOR_ID: z.string().regex(ACCOUNT_ID, 'must look like 0.0.12345'),
  OPERATOR_KEY: z.string(),
  OPERATOR_KEY_TYPE: z.enum(['ed25519', 'ecdsa']).optional(),
  MIRROR_URL: z.url().default(TESTNET_MIRROR_URL),
  TAX_NUM: z.coerce.number().int().positive().default(1),
  TAX_DEN: z.coerce.number().int().positive().default(5),
  START_HBAR: z.string().regex(/^\d+(\.\d{1,8})?$/).default('20'),
});

export interface HederaEnv {
  network: 'testnet';
  mirrorUrl: string;
  operator: Signer;
  house?: Signer;
  pot?: Signer;
  shark?: Signer;
  /** The sell desk: sells credit it, so the exit tax applies (the treasury is fee-exempt, VERIFY S1). */
  desk?: Signer;
  tax: { num: number; den: number };
  startHbar: string;
}

export type EnvResult = { ok: true; env: HederaEnv } | { ok: false; problem: string };

function systemSigner(role: 'HOUSE' | 'POT' | 'SHARK' | 'DESK'): Signer {
  const accountId = process.env[`${role}_ID`] ?? '';
  if (!ACCOUNT_ID.test(accountId)) throw new Error(`${role}_ID must look like 0.0.12345`);
  try {
    return { accountId, privateKey: parsePrivateKey(process.env[`${role}_KEY`] ?? '') };
  } catch (err) {
    throw new Error(`${role}_KEY: ${(err as Error).message}`);
  }
}

/**
 * Loads and validates Hedera settings from .env.local / the environment.
 * Problems name variables only; values (keys) are never echoed.
 */
export function loadHederaEnv(opts: { systemAccounts: boolean }): EnvResult {
  loadEnvLocal();
  const required = [...OPERATOR_VARS, ...(opts.systemAccounts ? SYSTEM_VARS : [])];
  const missing = missingVars(required);
  if (missing.length > 0) {
    const hint = opts.systemAccounts
      ? 'fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`'
      : 'fill OPERATOR_* in .env.local (see .env.example)';
    return { ok: false, problem: `missing ${missing.join(', ')}: ${hint}` };
  }
  const parsed = HederaEnvSchema.safeParse(cleanEnv());
  if (!parsed.success) {
    return {
      ok: false,
      problem: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  const e = parsed.data;
  let operator: Signer;
  try {
    operator = { accountId: e.OPERATOR_ID, privateKey: parsePrivateKey(e.OPERATOR_KEY, e.OPERATOR_KEY_TYPE) };
  } catch (err) {
    return { ok: false, problem: `OPERATOR_KEY: ${(err as Error).message}` };
  }
  try {
    const system = opts.systemAccounts
      ? { house: systemSigner('HOUSE'), pot: systemSigner('POT'), shark: systemSigner('SHARK'), desk: systemSigner('DESK') }
      : {};
    return {
      ok: true,
      env: {
        network: 'testnet',
        mirrorUrl: e.MIRROR_URL,
        operator,
        ...system,
        tax: { num: e.TAX_NUM, den: e.TAX_DEN },
        startHbar: e.START_HBAR,
      },
    };
  } catch (err) {
    return { ok: false, problem: (err as Error).message };
  }
}

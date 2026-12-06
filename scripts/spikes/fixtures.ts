import { hbarToTinybars } from '@shark-bluff/core';
import {
  assessedFees,
  buildDiamTokenCreate,
  buildTransfer,
  createAccount,
  createClient,
  exitTaxFees,
  generateEd25519Key,
  hashscan,
  submit,
  tokenDelta,
  type AssessedFee,
  type Client,
  type CustomFee,
  type PrivateKey,
  type Signer,
  type TransactionRecord,
} from '@shark-bluff/hedera';
import { loadHederaEnv, type HederaEnv } from '../lib/hedera-env.ts';
import type { Spike } from './harness.ts';

export interface SpikeContext {
  env: HederaEnv;
  op: Client;
  houseClient: Client;
  potClient: Client;
  sharkClient: Client;
  house: Signer;
  pot: Signer;
  shark: Signer;
  /** The sell desk: sells go here, so the exit tax applies (the treasury is fee-exempt). */
  desk: Signer;
}

/** Hedera spikes need OPERATOR plus the HOUSE/POT/SHARK accounts written by `pnpm run setup`. */
export function spikeContext(s: Spike): SpikeContext {
  const loaded = loadHederaEnv({ systemAccounts: true });
  if (!loaded.ok) s.blocked(loaded.problem);
  const { env } = loaded;
  const house = env.house!;
  const pot = env.pot!;
  const shark = env.shark!;
  const desk = env.desk!;
  return {
    env,
    op: s.track(createClient('testnet', env.operator)),
    houseClient: s.track(createClient('testnet', house)),
    potClient: s.track(createClient('testnet', pot)),
    sharkClient: s.track(createClient('testnet', shark)),
    house,
    pot,
    shark,
    desk,
  };
}

/** Production exit-tax config: TAX_NUM/TAX_DEN fractional fee to POT (PRP §4.2). */
export function productionFees(ctx: SpikeContext): CustomFee[] {
  return exitTaxFees({ collectorId: ctx.pot.accountId, numerator: ctx.env.tax.num, denominator: ctx.env.tax.den });
}

/**
 * A throwaway token with the production DIAM configuration, so spikes never
 * touch the game token (TOKEN_ID). OPERATOR pays; HOUSE (treasury, admin) and
 * POT (fee collector) sign.
 */
export async function createSpikeToken(s: Spike, ctx: SpikeContext, spikeId: string): Promise<string> {
  const tx = buildDiamTokenCreate({
    treasuryId: ctx.house.accountId,
    houseKey: ctx.house.privateKey.publicKey,
    customFees: productionFees(ctx),
    memo: `Shark Bluff ${spikeId} spike token (testnet only)`,
    name: `Diamond ${spikeId} spike`,
    symbol: `DIAM${spikeId}`,
  });
  const result = await submit(ctx.op, tx, { signers: [ctx.house.privateKey, ctx.pot.privateKey] });
  s.require(`create ${spikeId} spike token`, result);
  const tokenId = result.receipt!.tokenId!.toString();
  s.link('spike token', hashscan.token('testnet', tokenId));
  return tokenId;
}

/**
 * A temporary player account: ED25519, funded by OPERATOR, one auto-association
 * slot. Its key lives only in memory for the spike and is then discarded.
 */
export async function createTempPlayer(s: Spike, ctx: SpikeContext, label: string, hbar = '5'): Promise<Signer> {
  const key = generateEd25519Key();
  const result = await createAccount(ctx.op, {
    publicKey: key.publicKey,
    initialTinybars: hbarToTinybars(hbar),
    maxAutoAssociations: 1,
    memo: `sharkbluff spike ${label}`,
  });
  s.require(`create ${label}`, result);
  s.link(label, hashscan.account('testnet', result.accountId!));
  return { accountId: result.accountId!, privateKey: key };
}

export interface MoveOutcome {
  ok: boolean;
  status: string;
  fees: AssessedFee[];
  record: TransactionRecord | null;
}

/** One token transfer from -> to, paid by `payer`, with its record inspected. */
export async function moveTokens(
  s: Spike,
  p: { label: string; payer: Client; signers: PrivateKey[]; tokenId: string; from: string; to: string; units: bigint; potId: string },
): Promise<MoveOutcome> {
  const tx = buildTransfer({
    token: { tokenId: p.tokenId, moves: [{ accountId: p.from, amount: -p.units }, { accountId: p.to, amount: p.units }] },
  });
  const result = await submit(p.payer, tx, { signers: p.signers, record: true });
  s.tx(p.label, result);
  if (!result.ok || !result.record) return { ok: false, status: result.status, fees: [], record: null };
  const fees = assessedFees(result.record, p.tokenId);
  const d = (id: string) => tokenDelta(result.record!, p.tokenId, id).toString();
  const feeText = fees.length
    ? fees.map((f) => `${f.amount} units -> ${f.collector} (paid by ${f.payers.join(',') || '?'})`).join('; ')
    : 'none';
  s.log(`      deltas: from ${d(p.from)}, to ${d(p.to)}, POT ${d(p.potId)}; assessed custom fees: ${feeText}`);
  return { ok: true, status: result.status, fees, record: result.record };
}

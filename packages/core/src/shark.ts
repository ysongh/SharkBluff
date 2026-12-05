/**
 * PRP §6 rules for the Shark agent (pure). Amounts are integers: DIAM units,
 * tinybars, and prices in tinybars per whole DIAM.
 */
import { commitHash, isSalt } from './snapshots.ts';
import { UNITS_PER_DIAM } from './units.ts';

/** dump: at most 10% of its tokens per tick; buy: at most 10% of its HBAR per tick. */
export const SHARK_MAX_TRADE_PCT = 10n;
export const RUMOR_MAX_CHARS = 200;
export const RUMOR_PREFIX = '[in-game] ';

export type PlanIntent = 'shakeout' | 'real_exit';

export function clampDumpUnits(requestedUnits: bigint, heldUnits: bigint): bigint {
  const cap = (heldUnits * SHARK_MAX_TRADE_PCT) / 100n;
  return requestedUnits < 0n ? 0n : requestedUnits > cap ? cap : requestedUnits;
}

export function clampBuyTinybars(requestedTinybars: bigint, hbarTinybars: bigint): bigint {
  const cap = (hbarTinybars * SHARK_MAX_TRADE_PCT) / 100n;
  return requestedTinybars < 0n ? 0n : requestedTinybars > cap ? cap : requestedTinybars;
}

/** Value of DIAM at a price, rounded down. */
export const valueTinybars = (units: bigint, priceTinybarsPerDiam: bigint): bigint =>
  (units * priceTinybarsPerDiam) / UNITS_PER_DIAM;

/** baseline = HBAR + tokens × p_start */
export const sharkBaseline = (p: { tinybars: bigint; units: bigint; price: bigint }): bigint =>
  p.tinybars + valueTinybars(p.units, p.price);

/** PnL = HBAR_now + tokens_now × p_now − baseline. It "beats the crowd" for a round if this is > 0 at the end. */
export const sharkPnl = (p: { tinybars: bigint; units: bigint; price: bigint; baseline: bigint }): bigint =>
  p.tinybars + valueTinybars(p.units, p.price) - p.baseline;

/** Round-start funding brings the Shark up to its starting inventory (never takes anything back). */
export const topUp = (target: bigint, current: bigint): bigint => (target > current ? target - current : 0n);

export interface SharkPlan {
  planId: string;
  roundId: string;
  intent: PlanIntent;
  horizonSeconds: number;
  note: string;
  createdMs: number;
  /** 32 random bytes, hex: keeps the commit from being guessed before the reveal. */
  salt: string;
}

/** §4.8: the plan's hash goes to HCS before any action of the plan executes. */
export function planCommit(plan: SharkPlan): string {
  if (!isSalt(plan.salt)) throw new RangeError('salt must be 32 bytes of lowercase hex');
  return commitHash(plan);
}

export const verifyPlanReveal = (commit: string, plan: SharkPlan): boolean =>
  isSalt(plan.salt) && planCommit(plan) === commit.toLowerCase();

/** §4.8: players whose streak multiplier is at least 2.0 count as loyal holders. */
export const LOYAL_STREAK_MULTIPLIER = 200;

export const isLoyal = (streakMultiplier: number): boolean => streakMultiplier >= LOYAL_STREAK_MULTIPLIER;

/** §4.8: the exact tip a loyal holder receives when a planned action runs. */
export function tipText(intent: PlanIntent, buybackInSeconds: number): string {
  if (intent === 'real_exit') return 'Shark real exit';
  return `Shark shakeout — it plans to buy back within ~${Math.max(0, Math.round(buybackInSeconds))}s`;
}

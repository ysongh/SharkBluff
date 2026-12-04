/**
 * PRP §4.3 points and streaks. Points accrue as balance × multiplier × time.
 * To stay exact, multipliers are integer hundredths (1.5 → 150) and points
 * are stored as integer millipoints (1 point = 1000 mp):
 *   mp = units × multiplierH × ms / 10^4   (units = 0.01 DIAM)
 */
import { formatUnits } from './units.ts';

export const MULTIPLIER_ONE = 100;
/** §4.3: the total multiplier (streak × lock) is capped at 6.0. */
export const MULTIPLIER_CAP = 600;

/** §4.3 streak tiers: time since the streak started, as a % of ROUND_SECONDS. */
export const STREAK_TIERS: ReadonlyArray<{ fromPct: number; multiplier: number }> = [
  { fromPct: 0, multiplier: 100 },
  { fromPct: 10, multiplier: 150 },
  { fromPct: 30, multiplier: 200 },
  { fromPct: 60, multiplier: 300 },
];

const MP_DIVISOR = 10_000n;

/** Milliseconds after the streak start at which tier `pct` begins (always an integer). */
const tierOffsetMs = (pct: number, roundSeconds: number) => pct * roundSeconds * 10;

export function streakMultiplier(streakStartMs: number, atMs: number, roundSeconds: number): number {
  const elapsed = atMs - streakStartMs;
  let multiplier = MULTIPLIER_ONE;
  for (const tier of STREAK_TIERS) {
    if (elapsed >= tierOffsetMs(tier.fromPct, roundSeconds)) multiplier = tier.multiplier;
  }
  return multiplier;
}

/** §4.3: locked balance is also multiplied by its lock multiplier; the total is capped at 6.0. */
export function totalMultiplier(streak: number, lock: number | null): number {
  const total = lock == null ? streak : Math.floor((streak * lock) / MULTIPLIER_ONE);
  return Math.min(total, MULTIPLIER_CAP);
}

/** When the next streak tier starts, or null at the top tier. */
export function nextTierAtMs(streakStartMs: number, atMs: number, roundSeconds: number): number | null {
  for (const tier of STREAK_TIERS) {
    const at = streakStartMs + tierOffsetMs(tier.fromPct, roundSeconds);
    if (at > atMs) return at;
  }
  return null;
}

export interface ActiveLock {
  untilMs: number;
  multiplier: number;
}

export interface AccrualInput {
  /** DIAM units held, constant over the interval (balances change only at settlement points). */
  units: bigint;
  streakStartMs: number;
  fromMs: number;
  toMs: number;
  roundSeconds: number;
  lock?: ActiveLock | null;
}

/**
 * Millipoints earned over [fromMs, toMs). The interval is split at every
 * streak-tier boundary and at the lock end, so each piece has one multiplier.
 */
export function accrue(i: AccrualInput): bigint {
  if (i.units <= 0n || i.toMs <= i.fromMs) return 0n;
  const cuts = new Set<number>([i.fromMs, i.toMs]);
  for (const tier of STREAK_TIERS) {
    const at = i.streakStartMs + tierOffsetMs(tier.fromPct, i.roundSeconds);
    if (at > i.fromMs && at < i.toMs) cuts.add(at);
  }
  if (i.lock && i.lock.untilMs > i.fromMs && i.lock.untilMs < i.toMs) cuts.add(i.lock.untilMs);
  const points = [...cuts].sort((a, b) => a - b);

  let raw = 0n;
  for (let n = 0; n < points.length - 1; n += 1) {
    const start = points[n]!;
    const end = points[n + 1]!;
    const lock = i.lock && start < i.lock.untilMs ? i.lock.multiplier : null;
    const multiplier = totalMultiplier(streakMultiplier(i.streakStartMs, start, i.roundSeconds), lock);
    raw += i.units * BigInt(multiplier) * BigInt(end - start);
  }
  return raw / MP_DIVISOR;
}

/** Current rate in points per second, as an exact decimal string (for the client's 1 s ticker). */
export function pointsPerSecond(units: bigint, multiplier: number): string {
  return formatUnits(units * BigInt(multiplier), 4);
}

/** A flat bonus of balance × seconds (snapshots §4.6, survivors §4.7), in millipoints. */
export function bonusMillipoints(units: bigint, bonusMs: number): bigint {
  return (units * BigInt(bonusMs)) / 100n;
}

export const formatPoints = (millipoints: bigint): string => formatUnits(millipoints, 3);

/** Per player, per round (the `streaks` table). */
export interface StreakState {
  /** null while the player holds nothing. */
  streakStartMs: number | null;
  unpaidMp: bigint;
  lastSettledMs: number;
  bestStreakMs: number;
}

export interface SettleContext {
  units: bigint;
  lock: ActiveLock | null;
  roundSeconds: number;
  roundStartMs: number;
  roundEndMs: number;
}

/**
 * §4.3 lazy settlement: add what accrued since the last settlement, clamped to
 * the round window. Call before every balance change, and on round end.
 */
export function settle(state: StreakState, ctx: SettleContext, nowMs: number): StreakState {
  const from = Math.max(state.lastSettledMs, ctx.roundStartMs);
  const to = Math.min(nowMs, ctx.roundEndMs);
  let accrued = 0n;
  let best = state.bestStreakMs;
  if (state.streakStartMs != null && ctx.units > 0n) {
    if (to > from) {
      accrued = accrue({
        units: ctx.units,
        streakStartMs: state.streakStartMs,
        fromMs: from,
        toMs: to,
        roundSeconds: ctx.roundSeconds,
        lock: ctx.lock,
      });
    }
    best = Math.max(best, Math.max(0, to - state.streakStartMs));
  }
  return {
    streakStartMs: state.streakStartMs,
    unpaidMp: state.unpaidMp + accrued,
    lastSettledMs: Math.max(state.lastSettledMs, nowMs),
    bestStreakMs: best,
  };
}

/**
 * Receiving DIAM never resets a streak (§4.3). A holding streak needs a
 * holding, so it starts when the balance goes from zero to positive.
 */
export function applyInflow(state: StreakState, balanceBeforeUnits: bigint, nowMs: number): StreakState {
  if (balanceBeforeUnits > 0n && state.streakStartMs != null) return state;
  return { ...state, streakStartMs: nowMs };
}

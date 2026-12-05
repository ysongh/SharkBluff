/**
 * Server glue around the pure points rules in packages/core: loading streak
 * state, settling it at a balance change, and computing live (read-only) points.
 */
import {
  LOCK_TIERS,
  settle,
  streakMultiplier,
  totalMultiplier,
  type ActiveLock,
  type SettleContext,
  type StreakState,
} from '@shark-bluff/core';
import type { PositionRow } from '../db/repos/positions.ts';
import { roundSecondsOf, type RoundRow } from '../db/repos/rounds.ts';
import { saveStreak, streakOf } from '../db/repos/streaks.ts';
import type { Db } from '../db/tx.ts';
import { toMs } from '../lib/util.ts';

/**
 * The position's latest lock, also after it ended: accrual applies the lock
 * multiplier only to time before untilMs. A lock is always settled from its
 * start (the streak is settled when the freeze is applied), so time before the
 * lock never gets it.
 */
export function lockOf(position: PositionRow): ActiveLock | null {
  const until = toMs(position.frozen_until_ms);
  if (until == null || !position.lock_tier) return null;
  return { untilMs: until, multiplier: LOCK_TIERS[position.lock_tier].multiplier };
}

/** The lock that multiplies points at `nowMs`, if any. */
export function activeLock(position: PositionRow, nowMs: number): ActiveLock | null {
  const lock = lockOf(position);
  return lock && lock.untilMs > nowMs ? lock : null;
}

export function settleContext(round: RoundRow, position: PositionRow | null): SettleContext {
  const startMs = toMs(round.start_ms)!;
  const endMs = toMs(round.end_ms)!;
  return {
    units: position?.token_units ?? 0n,
    lock: position ? lockOf(position) : null,
    roundSeconds: roundSecondsOf(round),
    roundStartMs: startMs,
    roundEndMs: endMs,
  };
}

/** No row yet: nothing earned, no streak until the first inflow. */
export const freshStreak = (nowMs: number): StreakState => ({
  streakStartMs: null,
  unpaidMp: 0n,
  lastSettledMs: nowMs,
  bestStreakMs: 0,
});

/** Loads (locking the row) and settles a player's streak up to now, inside a transaction. */
export async function settledStreak(
  db: Db,
  playerId: bigint,
  round: RoundRow,
  position: PositionRow | null,
  nowMs: number,
): Promise<StreakState> {
  const state = (await streakOf(db, playerId, round.id, { forUpdate: true })) ?? freshStreak(nowMs);
  return settle(state, settleContext(round, position), nowMs);
}

/**
 * Adds a flat bonus (snapshot §4.6, survivor §4.7) to a player's unpaid points
 * in the round, settling accrual first. Returns the new state.
 */
export async function addBonus(
  db: Db,
  playerId: bigint,
  round: RoundRow,
  position: PositionRow | null,
  bonusMp: bigint,
  nowMs: number,
): Promise<StreakState> {
  const state = await settledStreak(db, playerId, round, position, nowMs);
  const next = { ...state, unpaidMp: state.unpaidMp + bonusMp };
  await saveStreak(db, playerId, round.id, next);
  return next;
}

export interface LiveScore {
  points: bigint;
  multiplier: number;
  streakStartMs: number | null;
}

/** Points as of now without persisting anything (the "on read" settlement of PRP §4.3). */
export function liveScore(
  state: StreakState | undefined,
  round: RoundRow | null,
  position: PositionRow | null,
  nowMs: number,
): LiveScore {
  if (!round || !state) return { points: state?.unpaidMp ?? 0n, multiplier: 100, streakStartMs: null };
  const ctx = settleContext(round, position);
  const settled = settle(state, ctx, nowMs);
  const holding = settled.streakStartMs != null && ctx.units > 0n;
  const at = Math.min(nowMs, ctx.roundEndMs);
  const lock = position ? activeLock(position, at) : null;
  const multiplier = holding
    ? totalMultiplier(streakMultiplier(settled.streakStartMs!, at, ctx.roundSeconds), lock?.multiplier ?? null)
    : 100;
  return { points: settled.unpaidMp, multiplier, streakStartMs: holding ? settled.streakStartMs : null };
}

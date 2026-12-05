/**
 * PRP §4.7 survivor bonus. A crash opens when the price drops at least
 * CRASH_DROP_PCT below the max of the trailing CRASH_LOOKBACK_SECONDS. One
 * crash is open at a time, with CRASH_COOLDOWN_SECONDS after one closes.
 */
import { bonusMillipoints } from './points.ts';

export interface PricePoint {
  atMs: number;
  /** Tinybars per whole DIAM. */
  price: bigint;
}

export interface CrashParams {
  dropPct: number;
  lookbackSeconds: number;
  cooldownSeconds: number;
  windowSeconds: number;
}

export interface CrashTracker {
  open: { startMs: number; endsAtMs: number } | null;
  lastEndMs: number | null;
}

export type CrashCheck =
  | { start: false }
  | { start: true; startMs: number; endsAtMs: number; peak: bigint; price: bigint; dropBasisPoints: bigint };

export function checkCrash(
  history: readonly PricePoint[],
  now: PricePoint,
  params: CrashParams,
  tracker: CrashTracker,
): CrashCheck {
  if (tracker.open) return { start: false };
  if (tracker.lastEndMs != null && now.atMs < tracker.lastEndMs + params.cooldownSeconds * 1000) {
    return { start: false };
  }
  // The price is a step function: it stays at a trade's price until the next
  // trade. So the window's max includes the price in effect when it opened
  // (the last point before `since`), not only the points inside it.
  const since = now.atMs - params.lookbackSeconds * 1000;
  let peak = now.price;
  let inEffectAtStart: PricePoint | null = null;
  for (const point of history) {
    if (point.atMs > now.atMs) continue;
    if (point.atMs < since) {
      if (!inEffectAtStart || point.atMs >= inEffectAtStart.atMs) inEffectAtStart = point;
      continue;
    }
    if (point.price > peak) peak = point.price;
  }
  if (inEffectAtStart && inEffectAtStart.price > peak) peak = inEffectAtStart.price;
  if (peak <= 0n) return { start: false };
  // drop >= pct  <=>  price·100 <= peak·(100 − pct), all in integers
  const pct = BigInt(Math.round(params.dropPct * 100));
  if (now.price * 10_000n > peak * (10_000n - pct)) return { start: false };
  return {
    start: true,
    startMs: now.atMs,
    endsAtMs: now.atMs + params.windowSeconds * 1000,
    peak,
    price: now.price,
    dropBasisPoints: ((peak - now.price) * 10_000n) / peak,
  };
}

/** Held >= MIN_HOLD at crash start and sent nothing during the window. */
export function isSurvivor(p: { heldAtStartUnits: bigint; minHoldUnits: bigint; outflowInWindow: boolean }): boolean {
  return p.heldAtStartUnits >= p.minHoldUnits && !p.outflowInWindow;
}

/** balance × SURVIVOR_BONUS_SECONDS, in millipoints. */
export const survivorBonus = (unitsAtClose: bigint, bonusMs: number): bigint => bonusMillipoints(unitsAtClose, bonusMs);

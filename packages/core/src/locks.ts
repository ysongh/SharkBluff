/**
 * PRP §4.5 voluntary locks. Tiers S / M / L last 5% / 15% / 30% of
 * ROUND_SECONDS in fast mode (1 h / 6 h / 24 h in live mode) with multipliers
 * 1.5 / 2.0 / 3.0. A lock must end CASHOUT_BUFFER seconds before round end.
 */
export type LockTier = 'S' | 'M' | 'L';
export type GameMode = 'fast' | 'live';

export const LOCK_TIERS: Readonly<Record<LockTier, { pct: number; liveSeconds: number; multiplier: number }>> = {
  S: { pct: 5, liveSeconds: 3_600, multiplier: 150 },
  M: { pct: 15, liveSeconds: 21_600, multiplier: 200 },
  L: { pct: 30, liveSeconds: 86_400, multiplier: 300 },
};

export function lockDurationMs(tier: LockTier, roundSeconds: number, mode: GameMode): number {
  const t = LOCK_TIERS[tier];
  return mode === 'fast' ? t.pct * roundSeconds * 10 : t.liveSeconds * 1000;
}

export type LockPlan =
  | { ok: true; untilMs: number; multiplier: number }
  | { ok: false; reason: string };

export function planLock(p: {
  tier: LockTier;
  nowMs: number;
  roundEndMs: number;
  roundSeconds: number;
  mode: GameMode;
  cashoutBufferSeconds: number;
}): LockPlan {
  const untilMs = p.nowMs + lockDurationMs(p.tier, p.roundSeconds, p.mode);
  const latest = p.roundEndMs - p.cashoutBufferSeconds * 1000;
  if (untilMs > latest) {
    return { ok: false, reason: `a ${p.tier} lock would end less than ${p.cashoutBufferSeconds}s before round end` };
  }
  return { ok: true, untilMs, multiplier: LOCK_TIERS[p.tier].multiplier };
}

/**
 * PRP §4.4: any DIAM outflow resets the streak to now and forfeits unpaid
 * points ('all': to zero; 'proportional': keep unpaid × (1 − sent / before)).
 */
import { formatPoints, type StreakState } from './points.ts';
import { unitsToDiam } from './units.ts';

export type ForfeitMode = 'all' | 'proportional';

export interface ForfeitResult {
  keptMp: bigint;
  lostMp: bigint;
}

export function forfeit(
  unpaidMp: bigint,
  sentUnits: bigint,
  balanceBeforeUnits: bigint,
  mode: ForfeitMode,
): ForfeitResult {
  if (sentUnits <= 0n) return { keptMp: unpaidMp, lostMp: 0n };
  let keptMp = 0n;
  if (mode === 'proportional' && balanceBeforeUnits > 0n && sentUnits < balanceBeforeUnits) {
    // Rounded down: the player keeps at most their exact share.
    keptMp = (unpaidMp * (balanceBeforeUnits - sentUnits)) / balanceBeforeUnits;
  }
  return { keptMp, lostMp: unpaidMp - keptMp };
}

/** Applies an outflow to settled streak state. Settle up to `nowMs` first. */
export function applyOutflow(
  state: StreakState,
  o: { sentUnits: bigint; balanceBeforeUnits: bigint; mode: ForfeitMode; nowMs: number },
): { state: StreakState; lostMp: bigint } {
  const { keptMp, lostMp } = forfeit(state.unpaidMp, o.sentUnits, o.balanceBeforeUnits, o.mode);
  const stillHolding = o.balanceBeforeUnits - o.sentUnits > 0n;
  return {
    state: { ...state, unpaidMp: keptMp, streakStartMs: stillHolding ? o.nowMs : null },
    lostMp,
  };
}

/** §4.4: the exact text the sell modal must show. */
export function sellWarning(lostMp: bigint, taxUnits: bigint): string {
  return `Sell now and lose ${formatPoints(lostMp)} pts and pay ${unitsToDiam(taxUnits)} DIAM tax to the pot.`;
}

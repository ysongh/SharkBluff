/**
 * PRP §4.9 round-end payout: POT's DIAM is split pro rata by final points in
 * integer units (rounded down); the remainder goes to the top scorer.
 */
import { commitHash } from './snapshots.ts';

export interface Score {
  playerId: string;
  /** Final points, in millipoints. */
  points: bigint;
}

export interface Allocation {
  playerId: string;
  units: bigint;
}

/**
 * Ties for top scorer go to the earliest entry in `scores`, so callers pass a
 * deterministic order. Players with zero points receive nothing.
 */
export function splitPot(potUnits: bigint, scores: readonly Score[]): Allocation[] {
  const eligible = scores.filter((s) => s.points > 0n);
  const total = eligible.reduce((sum, s) => sum + s.points, 0n);
  if (potUnits <= 0n || total === 0n) return [];

  const allocations = eligible.map((s) => ({ playerId: s.playerId, units: (potUnits * s.points) / total }));
  const remainder = potUnits - allocations.reduce((sum, a) => sum + a.units, 0n);
  let top = 0;
  eligible.forEach((s, n) => {
    if (s.points > eligible[top]!.points) top = n;
  });
  allocations[top]!.units += remainder;
  return allocations.filter((a) => a.units > 0n);
}

/**
 * One payout line exactly as posted on HCS (`round_payouts`): player ID,
 * Hedera account, final points in millipoints, DIAM units paid. Lines are in
 * ascending player-ID order, the order `splitPot` received the scores in.
 */
export type PayoutLine = [playerId: string, accountId: string, pointsMp: string, units: string];

/**
 * §4.9 `round_end` carries this hash of the whole payout list, so anyone can
 * check the posted lines (and recompute the split from points and pot).
 */
export const payoutHash = (p: { roundId: string; potUnits: bigint; lines: readonly PayoutLine[] }): string =>
  commitHash({ roundId: p.roundId, potUnits: p.potUnits.toString(), lines: p.lines });

/** True if every line's units are exactly the pro-rata split of the pot by the lines' points. */
export function payoutLinesMatchSplit(potUnits: bigint, lines: readonly PayoutLine[]): boolean {
  const expected = new Map(
    splitPot(
      potUnits,
      lines.map(([playerId, , pointsMp]) => ({ playerId, points: BigInt(pointsMp) })),
    ).map((a) => [a.playerId, a.units]),
  );
  return lines.every(([playerId, , , units]) => (expected.get(playerId) ?? 0n) === BigInt(units));
}

/** Splits payouts into transfers that fit the transfer-list limit (VERIFY S6). */
export function batches<T>(items: readonly T[], maxPerTransfer: number): T[][] {
  if (!Number.isInteger(maxPerTransfer) || maxPerTransfer < 1) throw new RangeError('batch size must be >= 1');
  const out: T[][] = [];
  for (let n = 0; n < items.length; n += maxPerTransfer) out.push(items.slice(n, n + maxPerTransfer));
  return out;
}

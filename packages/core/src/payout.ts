/**
 * PRP §4.9 round-end payout: POT's DIAM is split pro rata by final points in
 * integer units (rounded down); the remainder goes to the top scorer.
 */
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

/** Splits payouts into transfers that fit the transfer-list limit (VERIFY S6). */
export function batches<T>(items: readonly T[], maxPerTransfer: number): T[][] {
  if (!Number.isInteger(maxPerTransfer) || maxPerTransfer < 1) throw new RangeError('batch size must be >= 1');
  const out: T[][] = [];
  for (let n = 0; n < items.length; n += maxPerTransfer) out.push(items.slice(n, n + maxPerTransfer));
  return out;
}

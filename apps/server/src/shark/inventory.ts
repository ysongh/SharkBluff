/**
 * The Shark's DIAM and HBAR as the server tracks them from its own receipts
 * (refreshed from a consensus-node balance query each tick, which also counts
 * the fees it paid), plus the current round's baseline (PRP §6).
 */
export class SharkInventory {
  tinybars = 0n;
  units = 0n;
  baseline: bigint | null = null;
  roundId: bigint | null = null;

  apply(delta: { tinybars?: bigint; units?: bigint }): void {
    this.tinybars += delta.tinybars ?? 0n;
    this.units += delta.units ?? 0n;
  }
}

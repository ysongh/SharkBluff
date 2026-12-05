/**
 * PRP §4.8 tips for loyal holders. When a planned Shark action runs, players
 * whose streak multiplier is at least 2.0 get the plan's real intent. A tip
 * lives only in the player's own `me` state (never in shared state) and only
 * until the plan is revealed on HCS, when everyone can read it anyway.
 */
import type { TipInfo } from '@shark-bluff/core';

export class TipBook {
  readonly #tips = new Map<bigint, TipInfo>();

  give(playerIds: bigint[], tip: TipInfo): void {
    for (const id of playerIds) this.#tips.set(id, tip);
  }

  of(playerId: bigint, nowMs: number): TipInfo | null {
    const tip = this.#tips.get(playerId);
    if (!tip) return null;
    if (Number(tip.revealAtMs) <= nowMs) {
      this.#tips.delete(playerId);
      return null;
    }
    return tip;
  }

  clear(): void {
    this.#tips.clear();
  }
}

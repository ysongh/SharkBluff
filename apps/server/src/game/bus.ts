import { EventEmitter } from 'node:events';
import type { ChartPoint, TradeEntry } from '@shark-bluff/core';

/** What changed. SSE connections turn this into a per-viewer `diff` event. */
export interface Change {
  market?: boolean;
  chartPoint?: ChartPoint;
  trade?: TradeEntry;
  leaderboard?: boolean;
  round?: boolean;
  /** The Shark's inventory, PnL or feed changed. */
  shark?: boolean;
  /** Snapshot or crash state changed. */
  events?: boolean;
  /** Players whose own state changed (their `me` section is resent). */
  players?: bigint[];
}

export class GameBus {
  readonly #emitter = new EventEmitter().setMaxListeners(0);

  publish(change: Change): void {
    this.#emitter.emit('change', change);
  }

  subscribe(listener: (change: Change) => void): () => void {
    this.#emitter.on('change', listener);
    return () => this.#emitter.off('change', listener);
  }
}

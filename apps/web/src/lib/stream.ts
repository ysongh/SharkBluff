import { useSyncExternalStore } from 'react';
import type { GameState, StateDiff } from '@shark-bluff/core';
import { API_BASE } from './api.ts';

export interface GameSnapshot {
  state: GameState | null;
  connection: 'connecting' | 'live' | 'reconnecting';
  /** client clock − server clock, ms (for local tickers). */
  skewMs: number;
}

/** The SSE store (PRP §8): full state on connect, then diffs applied in order. */
class GameStore {
  #snapshot: GameSnapshot = { state: null, connection: 'connecting', skewMs: 0 };
  #listeners = new Set<() => void>();
  #source: EventSource | null = null;

  connect(): void {
    this.#source?.close();
    const source = new EventSource(`${API_BASE}/api/stream`, { withCredentials: true });
    source.addEventListener('state', (e) => {
      const state = JSON.parse((e as MessageEvent<string>).data) as GameState;
      this.#set({ state, connection: 'live', skewMs: Date.now() - Number(state.serverTimeMs) });
    });
    source.addEventListener('diff', (e) => this.#apply(JSON.parse((e as MessageEvent<string>).data) as StateDiff));
    source.onerror = () => this.#set({ ...this.#snapshot, connection: 'reconnecting' });
    this.#source = source;
  }

  /** Reconnect after the session changes (join), so `me` is personalized. */
  reconnect(): void {
    this.connect();
  }

  #apply(diff: StateDiff): void {
    const prev = this.#snapshot.state;
    if (!prev) return;
    const next: GameState = { ...prev, serverTimeMs: diff.serverTimeMs };
    if ('round' in diff) next.round = diff.round ?? null;
    if (diff.market) next.market = diff.market;
    if (diff.chartPoint) next.chart = [...prev.chart, diff.chartPoint].slice(-300);
    if (diff.trade && !prev.trades.some((t) => t.id === diff.trade!.id)) next.trades = [diff.trade, ...prev.trades].slice(0, 25);
    if (diff.leaderboard) next.leaderboard = diff.leaderboard;
    if ('me' in diff) next.me = diff.me ?? null;
    if ('shark' in diff) next.shark = diff.shark ?? null;
    if (diff.events) next.events = diff.events;
    this.#set({ state: next, connection: 'live', skewMs: Date.now() - Number(diff.serverTimeMs) });
  }

  #set(snapshot: GameSnapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = () => this.#snapshot;
}

export const gameStore = new GameStore();

export function useGame(): GameSnapshot {
  return useSyncExternalStore(gameStore.subscribe, gameStore.getSnapshot);
}

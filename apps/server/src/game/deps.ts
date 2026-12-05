import type { Pool } from 'pg';
import type { ChainGateway } from '../chain/gateway.ts';
import type { GameConfig } from '../config.ts';
import type { KeyBox } from '../security/crypto.ts';
import type { SharkInventory } from '../shark/inventory.ts';
import type { GameBus } from './bus.ts';
import type { Market } from './market.ts';
import type { Rounds } from './rounds.ts';

export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

/** Everything the game services share. `now` is injected so tests control time. */
export interface GameDeps {
  pool: Pool;
  game: GameConfig;
  chain: ChainGateway | null;
  /** Why the chain is unavailable, for 503 messages. */
  chainProblem: string | null;
  keybox: KeyBox | null;
  bus: GameBus;
  market: Market;
  rounds: Rounds;
  /** The Shark's tracked inventory and round baseline (PRP §6). */
  shark: SharkInventory;
  ensParentName: string | null;
  now: () => number;
  log: Logger;
}

/** An error message safe to store and log: no stack, capped length. */
export const errorText = (err: unknown): string => String((err as Error)?.message ?? err).slice(0, 300);

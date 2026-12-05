/**
 * PRP §4.10: BOT_COUNT custodial bot players keep demo rounds lively. They
 * trade (and diamond bots lock) through exactly the same paths as people,
 * only during a live round, and back off while people's trades are queued.
 */
import { tinybarsToHbar, unitsToDiam } from '@shark-bluff/core';
import { tradesSince } from '../db/repos/ledger.ts';
import { botPlayers, type PlayerRow } from '../db/repos/players.ts';
import { allPositions } from '../db/repos/positions.ts';
import { errorText, type GameDeps } from '../game/deps.ts';
import type { JoinService } from '../game/join.ts';
import type { LockService } from '../game/locks.ts';
import type { TradeService } from '../game/trading.ts';
import { HttpError, toMs } from '../lib/util.ts';
import { PERSONAS, decideBot, personaOf } from './personas.ts';

/** Chance that a given bot acts on a tick (keeps the trade queue short on testnet). */
const ACT_PROBABILITY = 0.35;
const MAX_BOTS_PER_CALL = 20;
/** "diamond: takes an M lock early": in the first half of the round. */
const DIAMOND_LOCK_BEFORE_PCT = 50;

export class BotRunner {
  #running = false;

  constructor(
    private readonly d: GameDeps,
    private readonly trades: TradeService,
    private readonly join: JoinService,
    private readonly locks: LockService,
  ) {}

  /** Creates `count` more bots (handles bot-<persona>-<n>, personas in rotation). */
  async create(count: number): Promise<PlayerRow[]> {
    if (!Number.isInteger(count) || count < 1 || count > MAX_BOTS_PER_CALL) {
      throw new HttpError(400, 'bad_request', `count must be an integer from 1 to ${MAX_BOTS_PER_CALL}.`);
    }
    const existing = (await botPlayers(this.d.pool)).length;
    const created: PlayerRow[] = [];
    for (let i = 0; i < count; i += 1) {
      const n = existing + i + 1;
      created.push(await this.join.createBot(`bot-${PERSONAS[(n - 1) % PERSONAS.length]}-${n}`));
    }
    return created;
  }

  /** One round of bot decisions. Returns how many trades the bots made. */
  async tick(rng: () => number = Math.random): Promise<number> {
    const now = this.d.now();
    const round = this.d.rounds.live(now);
    if (this.#running || !this.d.chain || !round || this.trades.queueDepth > 1) return 0;
    const roundStart = toMs(round.start_ms)!;
    const earlyUntil = roundStart + this.d.rounds.roundSeconds(round) * 10 * DIAMOND_LOCK_BEFORE_PCT;
    this.#running = true;
    let traded = 0;
    try {
      const [bots, positions, recent] = await Promise.all([
        botPlayers(this.d.pool),
        allPositions(this.d.pool),
        tradesSince(this.d.pool, now - 60_000),
      ]);
      const byId = new Map(positions.map((p) => [p.player_id, p]));
      const prices = this.d.market.pricesSince(now - 60_000).map((p) => p.price);
      const price = this.d.market.priceTinybars;
      const peak = prices.reduce((max, p) => (p > max ? p : max), price);
      for (const bot of bots) {
        if (bot.status !== 'ready' || rng() > ACT_PROBABILITY) continue;
        const persona = personaOf(bot.handle);
        const position = byId.get(bot.id);
        if (!persona || !position) continue;
        if (
          persona === 'diamond' &&
          now < earlyUntil &&
          position.token_units >= this.d.game.minHoldUnits &&
          !position.chain_frozen &&
          position.round_id !== round.id
        ) {
          try {
            await this.locks.lock(bot, { tier: 'M' });
          } catch (err) {
            this.d.log.info({ bot: bot.handle, err: errorText(err) }, 'bot lock skipped');
          }
          continue;
        }
        if (position.chain_frozen) continue;
        const others = recent.filter((t) => t.player_id !== bot.id);
        const move = decideBot(
          persona,
          {
            units: position.token_units,
            tinybars: position.tinybars,
            price,
            peak60s: peak,
            buys60s: others.filter((t) => t.kind === 'buy' || t.kind === 'shark_buy').length,
            sells60s: others.filter((t) => t.kind === 'sell' || t.kind === 'shark_dump' || t.kind === 'offer_accept').length,
          },
          rng,
        );
        try {
          if (move.action === 'buy') {
            await this.trades.buy(bot, { hbar: tinybarsToHbar(move.tinybars) });
            traded += 1;
          } else if (move.action === 'sell') {
            await this.trades.sell(bot, { tokens: unitsToDiam(move.units) });
            traded += 1;
          }
        } catch (err) {
          this.d.log.info({ bot: bot.handle, err: errorText(err) }, 'bot trade skipped');
        }
      }
    } finally {
      this.#running = false;
    }
    return traded;
  }
}

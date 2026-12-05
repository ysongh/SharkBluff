/**
 * PRP §5 mirror reconciliation. The server's own receipts are the source of
 * truth; every 10 s each player's DIAM balance is compared with the mirror
 * node to catch transfers the server did not make (custodial keys never leave
 * the server, so this is a safety net). Accounts with server activity in the
 * last 30 s, or with an operation whose outcome is still unknown, are left
 * alone: the mirror lags consensus by a few seconds. A difference is applied
 * only when the mirror's recent transactions explain it exactly: each unknown
 * transfer goes into the ledger as 'external', an outflow forfeits points like
 * a sell (PRP §4.4) and an inflow never resets a streak (§4.3).
 */
import { applyInflow, applyOutflow, type StreakState } from '@shark-bluff/core';
import type { TokenMovement } from '@shark-bluff/hedera';
import { playersWithOpenOps } from '../db/repos/chainOps.ts';
import { knownTxIds, recordLedger } from '../db/repos/ledger.ts';
import { readyPlayers, type PlayerRow } from '../db/repos/players.ts';
import { allPositions, positionOf, setBalances, type PositionRow } from '../db/repos/positions.ts';
import { saveStreak } from '../db/repos/streaks.ts';
import { withTx } from '../db/tx.ts';
import { toMs } from '../lib/util.ts';
import { settledStreak } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { TradeService } from './trading.ts';

/** Leave accounts alone this long after the server last changed them (mirror lag). */
export const SETTLE_MARGIN_MS = 30_000;
/** Mirror requests per pass stay bounded: two per account checked. */
const ACCOUNTS_PER_PASS = 25;

export class Reconciler {
  #cursor = 0;
  #running = false;

  constructor(
    private readonly d: GameDeps,
    private readonly trades: TradeService,
  ) {}

  /** One pass. Returns how many accounts were corrected. */
  async runOnce(nowMs = this.d.now()): Promise<number> {
    if (!this.d.chain || this.#running) return 0;
    this.#running = true;
    let fixed = 0;
    try {
      const [players, positions, busy] = await Promise.all([
        readyPlayers(this.d.pool),
        allPositions(this.d.pool),
        playersWithOpenOps(this.d.pool),
      ]);
      const byId = new Map(positions.map((p) => [p.player_id, p]));
      const quiet = players.filter((p) => {
        const position = byId.get(p.id);
        return p.account_id && position && !busy.has(p.id) && (toMs(position.updated_ms) ?? 0) <= nowMs - SETTLE_MARGIN_MS;
      });
      if (quiet.length === 0) return 0;
      const start = this.#cursor % quiet.length;
      const batch = [...quiet.slice(start), ...quiet.slice(0, start)].slice(0, ACCOUNTS_PER_PASS);
      this.#cursor = start + batch.length;
      for (const player of batch) {
        try {
          if (await this.#check(player, byId.get(player.id)!)) fixed += 1;
        } catch (err) {
          this.d.log.warn({ playerId: player.id.toString(), err: errorText(err) }, 'reconcile: mirror check failed');
        }
      }
    } finally {
      this.#running = false;
    }
    return fixed;
  }

  async #check(player: PlayerRow, position: PositionRow): Promise<boolean> {
    const chain = this.d.chain!;
    const mirror = await chain.tokenBalance(player.account_id!);
    if (mirror == null || mirror === position.token_units) return false;
    const moves = await chain.tokenMovements(player.account_id!);
    const known = await knownTxIds(this.d.pool, player.id, moves.map((m) => m.txId));
    const unknown = moves.filter((m) => !known.has(m.txId)).reverse();
    const delta = unknown.reduce((sum, m) => sum + m.units, 0n);
    if (position.token_units + delta !== mirror) {
      this.d.log.warn(
        { playerId: player.id.toString(), tracked: position.token_units.toString(), mirror: mirror.toString() },
        'reconcile: the mirror balance differs and its recent transactions do not explain it yet',
      );
      return false;
    }
    return this.trades.serialized(() => this.#apply(player, position.token_units, unknown, mirror));
  }

  async #apply(player: PlayerRow, trackedUnits: bigint, moves: TokenMovement[], mirror: bigint): Promise<boolean> {
    const now = this.d.now();
    const live = this.d.rounds.live(now);
    const round = live && live.pot_units == null ? live : null;
    const applied = await withTx(this.d.pool, async (client) => {
      const position = await positionOf(client, player.id, { forUpdate: true });
      if (!position || position.token_units !== trackedUnits) return false;
      let state: StreakState | null = round ? await settledStreak(client, player.id, round, position, now) : null;
      let balance = position.token_units;
      for (const move of moves) {
        await recordLedger(client, {
          tsMs: now,
          txId: move.txId,
          kind: 'external',
          playerId: player.id,
          tokenUnits: move.units,
          tinybars: 0n,
          feeUnits: 0n,
          json: { consensusTs: move.consensusTs, source: 'mirror' },
        });
        if (state) {
          state =
            move.units < 0n
              ? applyOutflow(state, { sentUnits: -move.units, balanceBeforeUnits: balance, mode: this.d.game.forfeitMode, nowMs: now }).state
              : applyInflow(state, balance, now);
        }
        balance += move.units;
      }
      if (state && round) await saveStreak(client, player.id, round.id, state);
      await setBalances(client, player.id, { tokenUnits: mirror, tinybars: position.tinybars, nowMs: now });
      return true;
    });
    if (applied) {
      this.d.log.warn(
        { playerId: player.id.toString(), transfers: moves.map((m) => m.txId), balance: mirror.toString() },
        'reconcile: applied DIAM transfers the server did not make',
      );
      this.d.bus.publish({ players: [player.id], leaderboard: true });
    }
    return applied;
  }
}

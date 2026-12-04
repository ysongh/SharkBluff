import type { RoundInfo } from '@shark-bluff/core';
import type { Pool } from 'pg';
import type { GameConfig } from '../config.ts';
import { allPositions } from '../db/repos/positions.ts';
import { insertRound, latestRound, openRound, setRoundStatus, type RoundRow } from '../db/repos/rounds.ts';
import { saveStreak } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx } from '../db/tx.ts';
import { HttpError, ms, toMs } from '../lib/util.ts';
import type { GameBus } from './bus.ts';

/**
 * Phase 1 rounds: start (admin) and end at end_ms, which stops accrual.
 * Payouts, fee waiver and the cash-out window arrive in Phase 3.
 */
export class Rounds {
  /** The open round (live), cached. */
  current: RoundRow | null = null;
  /** The newest round of any status, for showing final points after an end. */
  latest: RoundRow | null = null;
  #timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly game: GameConfig,
    private readonly bus: GameBus,
    private readonly now: () => number,
  ) {}

  async load(): Promise<void> {
    this.current = await openRound(this.pool);
    this.latest = await latestRound(this.pool);
    this.#schedule();
  }

  /** The round whose points are shown: the open one, else the last one. */
  get display(): RoundRow | null {
    return this.current ?? this.latest;
  }

  roundSeconds(round: RoundRow): number {
    return Math.round((toMs(round.end_ms)! - toMs(round.start_ms)!) / 1000);
  }

  info(round: RoundRow | null): RoundInfo | null {
    if (!round) return null;
    return {
      id: round.id.toString(),
      status: round.status,
      startMs: ms(round.start_ms),
      endMs: ms(round.end_ms),
      roundSeconds: this.roundSeconds(round),
    };
  }

  /** Starts a round; current holders begin their streak at the round start. */
  async start(seconds: number): Promise<RoundRow> {
    const startMs = this.now();
    const endMs = startMs + seconds * 1000;
    const params = {
      roundSeconds: seconds,
      mode: this.game.mode,
      p0Hbar: this.game.p0Hbar,
      kHbar: this.game.kHbar,
      taxNum: Number(this.game.tax.num),
      taxDen: Number(this.game.tax.den),
      forfeitMode: this.game.forfeitMode,
      minHoldUnits: this.game.minHoldUnits.toString(),
    };
    let round: RoundRow;
    try {
      round = await withTx(this.pool, async (client) => {
        const created = await insertRound(client, { startMs, endMs, params });
        for (const position of await allPositions(client)) {
          if (position.token_units <= 0n) continue;
          await saveStreak(client, position.player_id, created.id, {
            streakStartMs: startMs,
            unpaidMp: 0n,
            lastSettledMs: startMs,
            bestStreakMs: 0,
          });
        }
        return created;
      });
    } catch (err) {
      if (uniqueViolation(err) === 'rounds_one_open_key') throw new HttpError(409, 'round_open', 'A round is already running.');
      throw err;
    }
    this.current = round;
    this.latest = round;
    this.#schedule();
    this.bus.publish({ round: true, leaderboard: true });
    return round;
  }

  /** Ends the open round. Accrual already stops at end_ms; this records it. */
  async end(): Promise<RoundRow> {
    const round = this.current;
    if (!round) throw new HttpError(409, 'no_round', 'No round is running.');
    await setRoundStatus(this.pool, round.id, 'ended');
    const ended: RoundRow = { ...round, status: 'ended' };
    this.current = null;
    this.latest = ended;
    this.#schedule();
    this.bus.publish({ round: true, leaderboard: true });
    return ended;
  }

  close(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #schedule(): void {
    this.close();
    if (!this.current) return;
    const delay = Math.max(0, toMs(this.current.end_ms)! - this.now());
    this.#timer = setTimeout(() => {
      this.end().catch(() => undefined);
    }, Math.min(delay, 2_147_483_000));
    this.#timer.unref();
  }
}

import type { RoundInfo } from '@shark-bluff/core';
import type { Pool } from 'pg';
import type { GameConfig } from '../config.ts';
import { allPositions } from '../db/repos/positions.ts';
import { insertRound, latestRound, openRound, setRoundStatus, type RoundRow } from '../db/repos/rounds.ts';
import { saveStreak } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx } from '../db/tx.ts';
import { HttpError, ms, toMs } from '../lib/util.ts';
import type { GameBus } from './bus.ts';
import { errorText, type Logger } from './deps.ts';

type RoundHook = (round: RoundRow) => Promise<void>;

/**
 * Rounds: an admin starts one; it ends at end_ms (checked by the game clock),
 * which stops accrual. Services hook into start (snapshot commit, Shark
 * funding) and end (snapshot reveal, Shark result). Payouts, the fee waiver
 * and the cash-out window arrive in Phase 3.
 */
export class Rounds {
  /** The open round (live), cached. */
  current: RoundRow | null = null;
  /** The newest round of any status, for showing final points after an end. */
  latest: RoundRow | null = null;
  readonly #onStart: RoundHook[] = [];
  readonly #onEnd: RoundHook[] = [];
  #ending: Promise<RoundRow> | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly game: GameConfig,
    private readonly bus: GameBus,
    private readonly now: () => number,
    private readonly log: Logger,
  ) {}

  onStart(hook: RoundHook): void {
    this.#onStart.push(hook);
  }

  onEnd(hook: RoundHook): void {
    this.#onEnd.push(hook);
  }

  async load(): Promise<void> {
    this.current = await openRound(this.pool);
    this.latest = await latestRound(this.pool);
  }

  /** Re-reads the cached rows (after a service updated snapshot columns). */
  async refresh(): Promise<void> {
    await this.load();
  }

  /** The round whose points are shown: the open one, else the last one. */
  get display(): RoundRow | null {
    return this.current ?? this.latest;
  }

  /** The open round, if it is still before its end. */
  live(nowMs: number): RoundRow | null {
    const round = this.current;
    return round && round.status === 'live' && nowMs < toMs(round.end_ms)! ? round : null;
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
      snapshotCount: this.game.snapshotCount,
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
    await this.#run(this.#onStart, round, 'start');
    await this.refresh();
    this.bus.publish({ round: true, leaderboard: true, events: true, shark: true });
    return this.current ?? round;
  }

  /** Ends the open round. Accrual already stops at end_ms; this records it and runs the end hooks once. */
  async end(): Promise<RoundRow> {
    if (this.#ending) return this.#ending;
    const round = this.current;
    if (!round) throw new HttpError(409, 'no_round', 'No round is running.');
    this.#ending = (async () => {
      await setRoundStatus(this.pool, round.id, 'ended');
      this.current = null;
      this.latest = { ...round, status: 'ended' };
      await this.#run(this.#onEnd, this.latest, 'end');
      await this.refresh();
      this.bus.publish({ round: true, leaderboard: true, events: true, shark: true });
      return this.latest ?? round;
    })();
    try {
      return await this.#ending;
    } finally {
      this.#ending = null;
    }
  }

  /** Game-clock tick: ends the round once its time is up. */
  async tick(nowMs: number): Promise<void> {
    const round = this.current;
    if (round && nowMs >= toMs(round.end_ms)!) await this.end();
  }

  close(): void {}

  async #run(hooks: RoundHook[], round: RoundRow, label: string): Promise<void> {
    for (const hook of hooks) {
      try {
        await hook(round);
      } catch (err) {
        this.log.error({ roundId: round.id.toString(), err: errorText(err) }, `round ${label} hook failed`);
      }
    }
  }
}

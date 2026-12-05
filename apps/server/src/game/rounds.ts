import type { RoundInfo } from '@shark-bluff/core';
import type { Pool } from 'pg';
import type { GameConfig } from '../config.ts';
import { allPositions } from '../db/repos/positions.ts';
import { endRound, insertRound, latestRound, openRound, roundSecondsOf, type RoundRow } from '../db/repos/rounds.ts';
import { saveStreak } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx } from '../db/tx.ts';
import { HttpError, ms, toMs } from '../lib/util.ts';
import type { GameBus } from './bus.ts';
import { errorText, type Logger } from './deps.ts';

type RoundHook = (round: RoundRow) => Promise<void>;

/**
 * Rounds: an admin starts one; it ends at end_ms (checked by the game clock)
 * or by the admin, which stops accrual and opens its cash-out phase (PRP §4.9).
 * Services hook into start (snapshot commit, Shark funding) and end (snapshot
 * reveal, crash close, Shark result, early unfreezes, then the Settlement:
 * final points, payouts, the fee waiver). The round is 'ended' once the exit
 * tax is restored after the cash-out window.
 */
export class Rounds {
  /** The open round (live or cashout), cached. */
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
    return roundSecondsOf(round);
  }

  /** The wire form without the payout result (StateService adds it). */
  info(round: RoundRow | null): RoundInfo | null {
    if (!round) return null;
    const windowOpen = round.status === 'cashout' && round.fee_waived_ms != null && round.cashout_ends_ms != null;
    return {
      id: round.id.toString(),
      status: round.status,
      startMs: ms(round.start_ms),
      endMs: ms(round.end_ms),
      roundSeconds: this.roundSeconds(round),
      cashoutEndsMs: windowOpen ? ms(round.cashout_ends_ms!) : null,
      result: null,
    };
  }

  /** Starts a round; current holders begin their streak at the round start. */
  async start(seconds: number): Promise<RoundRow> {
    if (this.current?.status === 'cashout') {
      throw new HttpError(
        409,
        'cashout_open',
        'The last round is still settling or in its cash-out window. The next round can start once the exit tax is restored.',
      );
    }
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
      cashoutSeconds: this.game.cashoutSeconds,
      cashoutBufferSeconds: this.game.cashoutBufferSeconds,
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

  /**
   * Ends the live round: accrual stops (end_ms moves back to now if the admin
   * ends it early) and the cash-out phase begins. The end hooks run once.
   */
  async end(): Promise<RoundRow> {
    if (this.#ending) return this.#ending;
    const round = this.current;
    if (!round) throw new HttpError(409, 'no_round', 'No round is running.');
    if (round.status !== 'live') throw new HttpError(409, 'round_over', 'The round already ended; it is settling or in its cash-out window.');
    this.#ending = (async () => {
      const ended = (await endRound(this.pool, round.id, this.now())) ?? (await openRound(this.pool)) ?? round;
      this.current = ended;
      this.latest = ended;
      this.bus.publish({ round: true, leaderboard: true, events: true, shark: true });
      await this.#run(this.#onEnd, ended, 'end');
      await this.refresh();
      this.bus.publish({ round: true, leaderboard: true, events: true, shark: true, market: true });
      return this.current ?? this.latest ?? ended;
    })();
    try {
      return await this.#ending;
    } finally {
      this.#ending = null;
    }
  }

  /** Game-clock tick: ends the live round once its time is up. */
  async tick(nowMs: number): Promise<void> {
    const round = this.current;
    if (round?.status === 'live' && nowMs >= toMs(round.end_ms)!) await this.end();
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

/**
 * PRP §4.6 surprise snapshots. At round start: draw the times, commit
 * sha256(canonicalJSON({roundId, times, salt})) to HCS in `round_start`, keep
 * the reveal secret. At each time: holders of >= MIN_HOLD get balance ×
 * SNAPSHOT_BONUS_SECONDS points and a `snapshot_hit` goes to HCS. At round
 * end: the reveal JSON goes to HCS, so anyone can recompute the commit.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { bonusMillipoints, drawSnapshotTimes, snapshotCommit, type EventsInfo } from '@shark-bluff/core';
import type { HcsLog } from '../chain/hcsLog.ts';
import { bonusMs } from '../config.ts';
import { allPositions } from '../db/repos/positions.ts';
import {
  claimSnapshot,
  markSnapshotRevealed,
  setSnapshotCommit,
  snapshotSecretOf,
  type RoundRow,
  type SnapshotSecret,
} from '../db/repos/rounds.ts';
import { withTx } from '../db/tx.ts';
import { diam, ms, toMs } from '../lib/util.ts';
import { addBonus } from './accrual.ts';
import type { GameDeps } from './deps.ts';

export class Snapshots {
  readonly #secrets = new Map<string, SnapshotSecret>();
  #firing = false;

  constructor(
    private readonly d: GameDeps,
    private readonly hcs: HcsLog,
  ) {
    d.rounds.onStart((round) => this.commit(round));
    d.rounds.onEnd((round) => this.reveal(round));
  }

  async commit(round: RoundRow): Promise<void> {
    const roundSeconds = this.d.rounds.roundSeconds(round);
    const secret: SnapshotSecret = {
      roundId: round.id.toString(),
      times: drawSnapshotTimes({
        count: this.d.game.snapshotCount,
        roundStartMs: toMs(round.start_ms)!,
        roundSeconds,
        randomInt: (n) => randomInt(n),
      }),
      salt: randomBytes(32).toString('hex'),
    };
    const commit = snapshotCommit(secret);
    await setSnapshotCommit(this.d.pool, round.id, commit, secret);
    this.#secrets.set(secret.roundId, secret);
    await this.hcs.post(
      'round_start',
      {
        roundId: secret.roundId,
        startMs: ms(round.start_ms),
        endMs: ms(round.end_ms),
        roundSeconds,
        tokenId: this.d.chain?.tokenId ?? null,
        p0Hbar: this.d.game.p0Hbar,
        kHbar: this.d.game.kHbar,
        tax: `${this.d.game.tax.num}/${this.d.game.tax.den}`,
        forfeitMode: this.d.game.forfeitMode,
        minHoldDiam: diam(this.d.game.minHoldUnits),
        snapshotCount: secret.times.length,
        snapshotCommit: commit,
      },
      { payer: 'house', roundId: round.id },
    );
  }

  async #secretOf(round: RoundRow): Promise<SnapshotSecret | null> {
    const key = round.id.toString();
    const cached = this.#secrets.get(key);
    if (cached) return cached;
    const secret = await snapshotSecretOf(this.d.pool, round.id);
    if (secret) this.#secrets.set(key, secret);
    return secret;
  }

  /** Game clock: fires each snapshot whose time has come, once (also catches up after a restart). */
  async tick(nowMs: number): Promise<void> {
    const round = this.d.rounds.current;
    if (this.#firing || !round || round.status !== 'live' || !round.snapshot_commit) return;
    this.#firing = true;
    try {
      const secret = await this.#secretOf(round);
      if (!secret) return;
      while (round.snapshots_fired < secret.times.length && secret.times[round.snapshots_fired]! <= nowMs) {
        await this.#fire(round, round.snapshots_fired, secret.times[round.snapshots_fired]!, nowMs);
      }
    } finally {
      this.#firing = false;
    }
  }

  async #fire(round: RoundRow, index: number, atMs: number, nowMs: number): Promise<void> {
    const bonus = bonusMs(this.d.game.snapshotBonusSeconds, this.d.rounds.roundSeconds(round));
    const holders: bigint[] = [];
    const claimed = await withTx(this.d.pool, async (client) => {
      if (!(await claimSnapshot(client, round.id, index))) return false;
      for (const position of await allPositions(client)) {
        if (position.token_units < this.d.game.minHoldUnits) continue;
        await addBonus(client, position.player_id, round, position, bonusMillipoints(position.token_units, bonus), nowMs);
        holders.push(position.player_id);
      }
      return true;
    });
    round.snapshots_fired = index + 1;
    if (!claimed) return;
    await this.hcs.post(
      'snapshot_hit',
      { roundId: round.id.toString(), index, atMs: ms(atMs), holders: holders.length, bonusSeconds: bonus / 1000 },
      { payer: 'house', roundId: round.id },
    );
    this.d.bus.publish({ events: true, leaderboard: true, players: holders });
  }

  /** Posts the reveal once, at round end. */
  async reveal(round: RoundRow): Promise<void> {
    if (!round.snapshot_commit || round.snapshot_revealed_ms != null) return;
    const secret = await this.#secretOf(round);
    if (!secret) return;
    const posted = await this.hcs.post(
      'snapshot_reveal',
      { roundId: secret.roundId, commit: round.snapshot_commit, times: secret.times, salt: secret.salt },
      { payer: 'house', roundId: round.id },
    );
    if (posted.ok) await markSnapshotRevealed(this.d.pool, round.id, this.d.now());
  }

  info(round: RoundRow | null): EventsInfo['snapshot'] {
    if (!round?.snapshot_commit) return null;
    const total = Number(round.params_json.snapshotCount ?? this.d.game.snapshotCount);
    return {
      commitPrefix: round.snapshot_commit.slice(0, 10),
      total,
      fired: round.snapshots_fired,
      revealed: round.snapshot_revealed_ms != null,
    };
  }
}

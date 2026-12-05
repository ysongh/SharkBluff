/**
 * PRP §4.7 crashes and the survivor bonus. After any price change, a crash
 * opens if the price is CRASH_DROP_PCT below the trailing max (one at a time,
 * with a cooldown). When its window closes, holders of >= MIN_HOLD at crash
 * start who sent no DIAM during it get balance × SURVIVOR_BONUS_SECONDS points
 * and crashes_survived + 1. crash_start / crash_end go to HCS.
 */
import { checkCrash, isSurvivor, survivorBonus, type EventsInfo } from '@shark-bluff/core';
import type { HcsLog } from '../chain/hcsLog.ts';
import { bonusMs } from '../config.ts';
import { closeCrash, insertCrash, lastCrashEndMs, openCrash, type CrashRow } from '../db/repos/crashes.ts';
import { playersWithOutflow } from '../db/repos/ledger.ts';
import { allPositions, positionOf } from '../db/repos/positions.ts';
import type { RoundRow } from '../db/repos/rounds.ts';
import { incrementCrashesSurvived } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx } from '../db/tx.ts';
import { hbar, ms, toMs } from '../lib/util.ts';
import { addBonus } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';

export class Crashes {
  open: CrashRow | null = null;
  lastEndMs: number | null = null;
  #busy: Promise<void> = Promise.resolve();

  constructor(
    private readonly d: GameDeps,
    private readonly hcs: HcsLog,
  ) {
    d.bus.subscribe((change) => {
      if (change.market) this.#queue(() => this.check(this.d.now()));
    });
    d.rounds.onEnd(async () => {
      if (this.open) await this.close(this.open, this.d.now());
    });
  }

  /** Crash work runs one step at a time. */
  #queue(fn: () => Promise<void>): Promise<void> {
    this.#busy = this.#busy.then(fn).catch((err) => this.d.log.error({ err: errorText(err) }, 'crashes: step failed'));
    return this.#busy;
  }

  async load(): Promise<void> {
    this.open = await openCrash(this.d.pool);
    this.lastEndMs = toMs(await lastCrashEndMs(this.d.pool));
  }

  /** Waits for queued crash checks (tests and shutdown). */
  settled(): Promise<void> {
    return this.#busy;
  }

  async check(nowMs: number): Promise<void> {
    const round = this.d.rounds.live(nowMs);
    if (!round) return;
    const c = this.d.game.crash;
    const verdict = checkCrash(
      this.d.market.points,
      { atMs: nowMs, price: this.d.market.priceTinybars },
      c,
      {
        open: this.open ? { startMs: toMs(this.open.start_ms)!, endsAtMs: toMs(this.open.closes_at_ms)! } : null,
        lastEndMs: this.lastEndMs,
      },
    );
    if (!verdict.start) return;
    const holders = (await allPositions(this.d.pool))
      .filter((p) => p.token_units >= this.d.game.minHoldUnits)
      .map((p) => ({ playerId: p.player_id.toString(), units: p.token_units.toString() }));
    const dropPct = (Number(verdict.dropBasisPoints) / 100).toFixed(2);
    try {
      this.open = await insertCrash(this.d.pool, {
        roundId: round.id,
        startMs: verdict.startMs,
        closesAtMs: verdict.endsAtMs,
        dropPct,
        peak: verdict.peak,
        price: verdict.price,
        holders,
      });
    } catch (err) {
      if (uniqueViolation(err) === 'crashes_one_open_key') return;
      throw err;
    }
    this.d.bus.publish({ events: true });
    await this.hcs.post(
      'crash_start',
      {
        roundId: round.id.toString(),
        crashId: this.open.id.toString(),
        startMs: ms(verdict.startMs),
        closesAtMs: ms(verdict.endsAtMs),
        dropPct,
        peakHbar: hbar(verdict.peak),
        priceHbar: hbar(verdict.price),
        holders: holders.length,
      },
      { payer: 'house', roundId: round.id },
    );
  }

  /** Game clock: closes the open crash when its window is over. */
  async tick(nowMs: number): Promise<void> {
    const open = this.open;
    if (open && nowMs >= toMs(open.closes_at_ms)!) await this.#queue(() => this.close(open, nowMs));
  }

  async close(crash: CrashRow, nowMs: number): Promise<void> {
    if (this.open?.id !== crash.id) return;
    const round = [this.d.rounds.current, this.d.rounds.latest].find((r): r is RoundRow => r?.id === crash.round_id);
    if (!round) return;
    const startMs = toMs(crash.start_ms)!;
    const ids = crash.holders_json.map((h) => BigInt(h.playerId));
    const sent = await playersWithOutflow(this.d.pool, ids, startMs, nowMs);
    const bonus = bonusMs(this.d.game.survivorBonusSeconds, this.d.rounds.roundSeconds(round));
    const survivors: bigint[] = [];
    await withTx(this.d.pool, async (client) => {
      const candidates = crash.holders_json.filter((h) =>
        isSurvivor({
          heldAtStartUnits: BigInt(h.units),
          minHoldUnits: this.d.game.minHoldUnits,
          outflowInWindow: sent.has(BigInt(h.playerId)),
        }),
      );
      if (!(await closeCrash(client, crash.id, nowMs, candidates.length))) return;
      for (const holder of candidates) {
        const playerId = BigInt(holder.playerId);
        const position = await positionOf(client, playerId, { forUpdate: true });
        await addBonus(client, playerId, round, position, survivorBonus(position?.token_units ?? 0n, bonus), nowMs);
        await incrementCrashesSurvived(client, playerId, round.id);
        survivors.push(playerId);
      }
    });
    this.open = null;
    this.lastEndMs = nowMs;
    this.d.bus.publish({ events: true, leaderboard: true, players: survivors });
    await this.hcs.post(
      'crash_end',
      { roundId: round.id.toString(), crashId: crash.id.toString(), endMs: ms(nowMs), survivors: survivors.length },
      { payer: 'house', roundId: round.id },
    );
  }

  info(): EventsInfo['crash'] {
    const open = this.open;
    return open ? { startMs: ms(open.start_ms), endsAtMs: ms(open.closes_at_ms), dropPct: open.drop_pct } : null;
  }
}

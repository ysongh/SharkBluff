/**
 * PRP §4.9 round end, as a resumable sequence. Every step is idempotent and
 * keyed on the round's columns, so the game clock picks it up again after a
 * restart:
 *   1. final points: once no trade of the round has an unknown outcome, every
 *      streak is settled at end_ms and POT's DIAM is split pro rata by final
 *      points (remainder to the top scorer); the list and its hash are stored;
 *   2. payouts: POT sends each batch in one transfer and pays its fee (the
 *      batch size waits on VERIFY S6);
 *   3. HCS: the payout list in `round_payouts` parts of at most 1 KB each, then
 *      `round_end` with the pot, the payout hash and the Shark's P&L;
 *   4. fee waive: HOUSE clears the custom fees and the cash-out window opens;
 *   5. fee restore once the window closes; the round is then 'ended'.
 * Payouts and both fee switches run in the trade queue: no trade is priced on
 * one side of a switch and executed on the other.
 */
import { payoutHash, settle, splitPot, type PayoutLine } from '@shark-bluff/core';
import { HCS_MAX_MESSAGE_BYTES } from '@shark-bluff/hedera';
import type { TransferActual } from '../chain/gateway.ts';
import { HcsLog } from '../chain/hcsLog.ts';
import { finishOp, hasOpenOps, insertOp, opById, roundOpOf } from '../db/repos/chainOps.ts';
import { hcsOfRound } from '../db/repos/hcs.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import {
  insertPayouts,
  payoutBatch,
  payoutCounts,
  payoutLinesOf,
  setBatchStatus,
  type PayoutLineRow,
  type PayoutRow,
} from '../db/repos/payouts.ts';
import { readyPlayers } from '../db/repos/players.ts';
import { allPositions, frozenPositions, positionOf, setBalances } from '../db/repos/positions.ts';
import {
  closeRound,
  markFeeRestored,
  markFeeWaived,
  markPayoutsDone,
  roundById,
  setRoundResult,
  type RoundRow,
} from '../db/repos/rounds.ts';
import { sharkRoundOf } from '../db/repos/sharkRounds.ts';
import { saveStreak, streaksOfRound } from '../db/repos/streaks.ts';
import { withTx } from '../db/tx.ts';
import { diam, hbar, ms, toMs } from '../lib/util.ts';
import { settleContext } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { TradeService } from './trading.ts';

/** After this many rejected attempts to clear the fee, the round closes without a cash-out window. */
const MAX_WAIVE_ATTEMPTS = 5;
/** Kinds whose forfeits or streak starts belong to the round: final points wait for their outcomes. */
const TRADE_KINDS = ['buy', 'sell', 'offer_accept'] as const;

export const toPayoutLine = (row: PayoutRow & { account_id: string }): PayoutLine => [
  row.player_id.toString(),
  row.account_id,
  row.points.toString(),
  row.units.toString(),
];

/** Splits the payout list into `round_payouts` message bodies of at most 1 KB each. */
export function payoutParts(roundId: string, lines: PayoutLine[]): PayoutLine[][] {
  const fits = (chunk: PayoutLine[]) =>
    new TextEncoder().encode(HcsLog.encode('round_payouts', { roundId, part: 9999, parts: 9999, lines: chunk })).length <=
    HCS_MAX_MESSAGE_BYTES;
  const parts: PayoutLine[][] = [];
  let current: PayoutLine[] = [];
  for (const line of lines) {
    if (current.length > 0 && !fits([...current, line])) {
      parts.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

export class Settlement {
  #running = false;
  #waiveFailures = 0;
  readonly #noted = new Set<string>();
  /** Rounds whose round_end is on HCS (saves a query per clock tick during the window). */
  readonly #posted = new Set<bigint>();
  /** Runs once a round's results are on HCS (ENS stat updates, PRP §7). */
  readonly #onResults: Array<(roundId: bigint) => Promise<void>> = [];

  constructor(
    private readonly d: GameDeps,
    private readonly trades: TradeService,
    private readonly hcs: HcsLog,
  ) {
    // Registered last: crash close, the Shark's result and early unfreezes run first.
    d.rounds.onEnd(() => this.run(this.d.now()));
  }

  onResults(hook: (roundId: bigint) => Promise<void>): void {
    this.#onResults.push(hook);
  }

  /** At boot: the token's fee state follows the open round's columns. */
  load(): void {
    const round = this.d.rounds.current;
    this.d.market.taxWaived = round?.status === 'cashout' && round.fee_waived_ms != null && round.fee_restored_ms == null;
  }

  /** Game clock (and the round-end hook): runs every step that is due, in order. */
  async run(nowMs: number): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      let round = this.d.rounds.current;
      if (!round || round.status !== 'cashout') return;
      if (round.pot_units == null && !(await this.#finalize(round))) return;
      round = await this.#reload(round);
      if (!this.d.chain) {
        // Without Hedera there is nothing to pay or switch: final points are recorded and the round closes.
        await markPayoutsDone(this.d.pool, round.id, this.d.now());
        await closeRound(this.d.pool, round.id);
        await this.#changed({ round: true, leaderboard: true });
        return;
      }
      if (round.payouts_done_ms == null && !(await this.#pay(round))) return;
      if (!(await this.#post(await this.#reload(round)))) return;
      round = await this.#reload(round);
      if (round.fee_waived_ms == null && !(await this.#waive(round))) return;
      round = await this.#reload(round);
      const ends = toMs(round.cashout_ends_ms);
      if (round.status === 'cashout' && ends != null && nowMs >= ends) await this.#restore(round);
    } catch (err) {
      this.d.log.error({ err: errorText(err) }, 'settlement: step failed; will retry');
    } finally {
      this.#running = false;
    }
  }

  /** The round's latest columns (every step that changes them also refreshes Rounds and publishes). */
  async #reload(round: RoundRow): Promise<RoundRow> {
    return (await roundById(this.d.pool, round.id)) ?? round;
  }

  async #changed(change: Parameters<GameDeps['bus']['publish']>[0]): Promise<void> {
    await this.d.rounds.refresh();
    this.d.bus.publish(change);
  }

  #note(key: string, message: string): void {
    if (this.#noted.has(key)) return;
    this.#noted.add(key);
    this.d.log.info({ key }, message);
  }

  // ---------------------------------------------------------- 1. final points

  async #finalize(round: RoundRow): Promise<boolean> {
    if (await hasOpenOps(this.d.pool, [...TRADE_KINDS])) {
      this.#note(`open-${round.id}`, 'settlement: waiting for trades with unknown outcomes before computing final points');
      return false;
    }
    return this.trades.serialized(async () => {
      const endMs = toMs(round.end_ms)!;
      const pot = this.d.market.potUnits;
      const [players, positions] = await Promise.all([readyPlayers(this.d.pool), allPositions(this.d.pool)]);
      const playerById = new Map(players.map((p) => [p.id, p]));
      const positionById = new Map(positions.map((p) => [p.player_id, p]));
      const scored: bigint[] = [];
      const done = await withTx(this.d.pool, async (client) => {
        const locked = await roundById(client, round.id, { forUpdate: true });
        if (!locked || locked.pot_units != null) return false;
        const scores: Array<{ playerId: bigint; accountId: string; points: bigint }> = [];
        for (const [playerId, state] of await streaksOfRound(client, round.id)) {
          const final = settle(state, settleContext(locked, positionById.get(playerId) ?? null), endMs);
          await saveStreak(client, playerId, round.id, final);
          const player = playerById.get(playerId);
          if (!player?.account_id || final.unpaidMp <= 0n) continue;
          if (player.kind === 'bot' && !this.d.game.payoutToBots) continue;
          scores.push({ playerId, accountId: player.account_id, points: final.unpaidMp });
        }
        scores.sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
        const split = new Map(
          splitPot(
            pot,
            scores.map((s) => ({ playerId: s.playerId.toString(), points: s.points })),
          ).map((a) => [a.playerId, a.units]),
        );
        let paidIndex = 0;
        const rows = scores.map((s) => {
          const units = split.get(s.playerId.toString()) ?? 0n;
          const batch = units > 0n ? Math.floor(paidIndex++ / this.d.game.payoutBatchSize) : null;
          return {
            round_id: round.id,
            player_id: s.playerId,
            points: s.points,
            units,
            batch,
            status: (units > 0n ? 'pending' : 'none') as PayoutRow['status'],
          };
        });
        const lines = rows.map((r) => toPayoutLine({ ...r, tx_id: null, account_id: playerById.get(r.player_id)!.account_id! }));
        await insertPayouts(client, rows);
        await setRoundResult(client, round.id, { potUnits: pot, payoutHash: payoutHash({ roundId: round.id.toString(), potUnits: pot, lines }) });
        scored.push(...rows.map((r) => r.player_id));
        return true;
      });
      if (done) {
        this.d.log.info({ roundId: round.id.toString(), pot: pot.toString(), players: scored.length }, 'settlement: final points and payouts computed');
        await this.#changed({ round: true, leaderboard: true, players: scored });
      }
      return true;
    });
  }

  // --------------------------------------------------------------- 2. payouts

  async #pay(round: RoundRow): Promise<boolean> {
    const lines = await payoutLinesOf(this.d.pool, round.id);
    const batches = [...new Set(lines.filter((l) => l.status === 'pending' && l.batch != null).map((l) => l.batch!))].sort(
      (a, b) => a - b,
    );
    for (const batch of batches) {
      const op = await roundOpOf(this.d.pool, 'payout', round.id, batch);
      if (op?.status === 'pending' || op?.status === 'unknown') return false;
      if (op?.status === 'failed') {
        await setBatchStatus(this.d.pool, round.id, batch, 'failed', null);
        continue;
      }
      if (op?.status === 'success') continue;
      const rows = lines.filter((l) => l.batch === batch);
      const frozen = new Set((await frozenPositions(this.d.pool)).map((p) => p.player_id));
      if (rows.some((r) => frozen.has(r.player_id))) {
        this.#note(`frozen-${round.id}-${batch}`, 'settlement: a payout recipient is still frozen; waiting for the unfreeze');
        return false;
      }
      if (!(await this.trades.serialized(() => this.#sendBatch(round, batch, rows)))) return false;
    }
    if ((await payoutLinesOf(this.d.pool, round.id)).some((l) => l.status === 'pending')) return false;
    await markPayoutsDone(this.d.pool, round.id, this.d.now());
    await this.#changed({ round: true });
    return true;
  }

  /** One POT transfer for a batch. True once its outcome is final (paid or failed). */
  async #sendBatch(round: RoundRow, batch: number, rows: PayoutLineRow[]): Promise<boolean> {
    const chain = this.d.chain!;
    const total = rows.reduce((sum, r) => sum + r.units, 0n);
    const txId = chain.newTxId('pot');
    const opId = await insertOp(this.d.pool, {
      kind: 'payout',
      playerId: null,
      txId,
      requestId: null,
      request: { roundId: round.id.toString(), batch, units: total.toString(), recipients: rows.length },
      nowMs: this.d.now(),
    });
    let result;
    try {
      result = await chain.transfer({
        txId,
        payer: 'pot',
        hbar: [],
        token: [{ accountId: chain.potId, amount: -total }, ...rows.map((r) => ({ accountId: r.account_id, amount: r.units }))],
        memo: `sharkbluff payout round ${round.id}`,
        record: true,
      });
    } catch (err) {
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      this.d.log.warn({ txId, err: errorText(err) }, 'settlement: payout outcome unknown; recovery will resolve it');
      return false;
    }
    if (!result.ok) {
      await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
      await setBatchStatus(this.d.pool, round.id, batch, 'failed', null);
      this.d.log.error({ txId, status: result.status, batch }, 'settlement: a payout transfer was rejected');
      return true;
    }
    await this.applyPayout({ opId, roundId: round.id, batch, txId, actual: result.actual });
    return true;
  }

  /** Records a confirmed payout batch once (also called by Recovery, inside the trade queue). */
  async applyPayout(f: { opId: bigint; roundId: bigint; batch: number; txId: string; actual: TransferActual | null }): Promise<void> {
    const now = this.d.now();
    const paid: PayoutLineRow[] = [];
    const applied = await withTx(this.d.pool, async (client) => {
      const op = await opById(client, f.opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      for (const row of await payoutBatch(client, f.roundId, f.batch, { forUpdate: true })) {
        if (row.status !== 'pending') continue;
        const position = await positionOf(client, row.player_id, { forUpdate: true });
        if (position) {
          await setBalances(client, row.player_id, { tokenUnits: position.token_units + row.units, tinybars: position.tinybars, nowMs: now });
        }
        await recordLedger(client, {
          tsMs: now,
          txId: f.txId,
          kind: 'payout',
          playerId: row.player_id,
          tokenUnits: row.units,
          tinybars: 0n,
          feeUnits: 0n,
          json: { roundId: f.roundId.toString(), batch: f.batch, pointsMp: row.points.toString(), taxFromRecord: f.actual?.taxUnits.toString() ?? null },
        });
        paid.push(row);
      }
      await setBatchStatus(client, f.roundId, f.batch, 'paid', f.txId);
      await finishOp(client, f.opId, { status: 'success', result: { recipients: paid.length }, nowMs: now });
      return true;
    });
    if (!applied) return;
    const total = paid.reduce((sum, r) => sum + r.units, 0n);
    this.d.market.potUnits += f.actual ? f.actual.potUnits : -total;
    if (f.actual && f.actual.taxUnits > 0n) {
      this.d.log.warn({ txId: f.txId, tax: f.actual.taxUnits.toString() }, 'settlement: the network taxed a POT payout (see VERIFY S1)');
    }
    this.d.bus.publish({ market: true, leaderboard: true, round: true, players: paid.map((r) => r.player_id) });
  }

  // ------------------------------------------------------------------- 3. HCS

  async #post(round: RoundRow): Promise<boolean> {
    if (this.#posted.has(round.id)) return true;
    const posted = await hcsOfRound(this.d.pool, round.id);
    if (posted.some((m) => m.type === 'round_end')) {
      this.#posted.add(round.id);
      return true;
    }
    const rows = await payoutLinesOf(this.d.pool, round.id);
    const parts = payoutParts(round.id.toString(), rows.map(toPayoutLine));
    for (const [n, lines] of parts.entries()) {
      if (posted.some((m) => m.type === 'round_payouts' && Number(m.json.part) === n + 1)) continue;
      const sent = await this.hcs.post(
        'round_payouts',
        { roundId: round.id.toString(), part: n + 1, parts: parts.length, lines },
        { payer: 'house', roundId: round.id },
      );
      if (!sent.ok) return false;
    }
    const [shark, counts] = await Promise.all([sharkRoundOf(this.d.pool, round.id), payoutCounts(this.d.pool, round.id)]);
    const sent = await this.hcs.post(
      'round_end',
      {
        roundId: round.id.toString(),
        startMs: ms(round.start_ms),
        endMs: ms(round.end_ms),
        potUnits: (round.pot_units ?? 0n).toString(),
        potDiam: diam(round.pot_units ?? 0n),
        payoutHash: round.payout_hash,
        scored: rows.length,
        winners: counts.winners,
        paid: counts.paid,
        parts: parts.length,
        sharkPnlHbar: shark?.end_pnl_tinybars != null ? hbar(shark.end_pnl_tinybars) : null,
        sharkBeatCrowd: shark?.beat_crowd ?? null,
        snapshotCommit: round.snapshot_commit,
      },
      { payer: 'house', roundId: round.id },
    );
    if (sent.ok) {
      this.#posted.add(round.id);
      for (const hook of this.#onResults) {
        await hook(round.id).catch((err) => this.d.log.warn({ err: errorText(err) }, 'settlement: results hook failed'));
      }
    }
    return sent.ok;
  }

  // ------------------------------------------------------------ 4./5. the fee

  async #waive(round: RoundRow): Promise<boolean> {
    return this.trades.serialized(async () => {
      const open = await roundOpOf(this.d.pool, 'fee_waive', round.id);
      if (open?.status === 'pending' || open?.status === 'unknown') return false;
      const chain = this.d.chain!;
      const txId = chain.newTxId('house');
      const opId = await insertOp(this.d.pool, {
        kind: 'fee_waive',
        playerId: null,
        txId,
        requestId: null,
        request: { roundId: round.id.toString() },
        nowMs: this.d.now(),
      });
      let result;
      try {
        result = await chain.setExitTax({ txId, tax: null });
      } catch (err) {
        await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
        return false;
      }
      // Already cleared (a retry after an unconfirmed attempt): the window can open all the same.
      if (!result.ok && result.status !== 'CUSTOM_SCHEDULE_ALREADY_HAS_NO_FEES') {
        await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
        this.#waiveFailures += 1;
        this.d.log.error({ txId, status: result.status, attempt: this.#waiveFailures }, 'settlement: clearing the exit tax was rejected');
        if (this.#waiveFailures >= MAX_WAIVE_ATTEMPTS) {
          this.d.log.error({ roundId: round.id.toString() }, 'settlement: closing the round without a cash-out window');
          await closeRound(this.d.pool, round.id);
          await this.#changed({ round: true, market: true });
        }
        return false;
      }
      this.#waiveFailures = 0;
      await this.applyWaive({ opId, roundId: round.id, txId, status: result.status });
      return true;
    });
  }

  /** Records the cleared fee once and opens the cash-out window (also called by Recovery). */
  async applyWaive(f: { opId: bigint; roundId: bigint; txId: string; status: string }): Promise<void> {
    const now = this.d.now();
    const endsMs = now + this.d.game.cashoutSeconds * 1000;
    const applied = await withTx(this.d.pool, async (client) => {
      const op = await opById(client, f.opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      await markFeeWaived(client, f.roundId, now, endsMs);
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'fee_waive',
        playerId: null,
        tokenUnits: 0n,
        tinybars: 0n,
        feeUnits: 0n,
        json: { roundId: f.roundId.toString(), cashoutEndsMs: ms(endsMs), status: f.status },
      });
      await finishOp(client, f.opId, { status: 'success', result: { status: f.status }, nowMs: now });
      return true;
    });
    if (!applied) return;
    this.d.market.taxWaived = true;
    await this.#changed({ round: true, market: true });
  }

  async #restore(round: RoundRow): Promise<void> {
    await this.trades.serialized(async () => {
      const open = await roundOpOf(this.d.pool, 'fee_restore', round.id);
      if (open?.status === 'pending' || open?.status === 'unknown') return;
      const chain = this.d.chain!;
      const txId = chain.newTxId('house');
      const opId = await insertOp(this.d.pool, {
        kind: 'fee_restore',
        playerId: null,
        txId,
        requestId: null,
        request: { roundId: round.id.toString() },
        nowMs: this.d.now(),
      });
      let result;
      try {
        result = await chain.setExitTax({ txId, tax: this.d.game.tax });
      } catch (err) {
        await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
        return;
      }
      if (!result.ok) {
        await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
        this.d.log.error({ txId, status: result.status }, 'settlement: restoring the exit tax was rejected; will retry');
        return;
      }
      await this.applyRestore({ opId, roundId: round.id, txId });
    });
  }

  /** Records the restored fee once and ends the round (also called by Recovery). */
  async applyRestore(f: { opId: bigint; roundId: bigint; txId: string }): Promise<void> {
    const now = this.d.now();
    const applied = await withTx(this.d.pool, async (client) => {
      const op = await opById(client, f.opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      await markFeeRestored(client, f.roundId, now);
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'fee_restore',
        playerId: null,
        tokenUnits: 0n,
        tinybars: 0n,
        feeUnits: 0n,
        json: { roundId: f.roundId.toString(), tax: `${this.d.game.tax.num}/${this.d.game.tax.den}` },
      });
      await finishOp(client, f.opId, { status: 'success', result: { restored: true }, nowMs: now });
      return true;
    });
    if (!applied) return;
    this.d.market.taxWaived = false;
    await this.#changed({ round: true, market: true, leaderboard: true });
  }
}

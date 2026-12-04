/**
 * Buys and sells against HOUSE (PRP §4.1–4.4). Each trade is ONE atomic
 * TransferTransaction (HBAR leg + DIAM leg) signed by the player, with HOUSE
 * paying the network fee. Trades run one at a time so every quote uses the
 * latest supply. The operation and its transaction ID are stored before
 * submission; the outcome is recorded in one DB transaction afterwards.
 */
import {
  applyInflow,
  applyOutflow,
  forfeit,
  parseUnits,
  quoteBuy,
  quoteSell,
  sellWarning,
  settle,
  spotPriceTinybars,
  formatPoints,
  type SellPreview,
  type TradeResult,
} from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import type { SwapActual } from '../chain/gateway.ts';
import { finishOp, insertOp, opById, opByRequestId, type OpJson } from '../db/repos/chainOps.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import { playerById, sealedKeyOf, type PlayerRow } from '../db/repos/players.ts';
import { positionOf, setBalances, type PositionRow } from '../db/repos/positions.ts';
import { saveStreak, streakOf } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx, type Db } from '../db/tx.ts';
import { HttpError, Mutex, diam, hbar, toMs } from '../lib/util.ts';
import { playerKeyAad } from '../security/crypto.ts';
import { freshStreak, settleContext, settledStreak } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';

export type TradeOutcome =
  | { httpStatus: 200; body: TradeResult }
  | { httpStatus: 202; body: { status: 'pending'; txId: string; txUrl: string; message: string } };

interface BuyFill {
  opId: bigint;
  playerId: bigint;
  txId: string;
  units: bigint;
  costTinybars: bigint;
  latencyMs: number;
}

interface SellFill {
  opId: bigint;
  playerId: bigint;
  txId: string;
  units: bigint;
  refundTinybars: bigint;
  predictedTaxUnits: bigint;
  actual: SwapActual | null;
  latencyMs: number;
}

const UNKNOWN_MESSAGE = 'Hedera did not confirm in time. The trade will be reconciled automatically; check again shortly.';

function parseAmount(text: unknown, decimals: number, label: string): bigint {
  if (typeof text !== 'string') throw new HttpError(400, 'bad_amount', `Send ${label} as a decimal string.`);
  try {
    const value = parseUnits(text, decimals);
    if (value <= 0n) throw new RangeError('zero');
    return value;
  } catch {
    throw new HttpError(400, 'bad_amount', `Enter a positive ${label} amount with at most ${decimals} decimals.`);
  }
}

const requestIdOf = (value: unknown): string | null => {
  if (value == null) return null;
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, 'bad_request', 'requestId must be a UUID.');
  }
  return value.toLowerCase();
};

const resultJson = (r: TradeResult): OpJson => ({ ...r });

export class TradeService {
  readonly #mutex = new Mutex();
  readonly #busy = new Set<bigint>();

  constructor(private readonly d: GameDeps) {}

  async buy(viewer: PlayerRow, body: Record<string, unknown>): Promise<TradeOutcome> {
    const chain = this.#requireChain();
    this.#requireReady(viewer);
    const budget = parseAmount(body.hbar, 8, 'HBAR');
    const requestId = requestIdOf(body.requestId);
    const replay = await this.#replay(viewer, requestId);
    if (replay) return replay;

    return this.#exclusive(viewer.id, async () => {
      const now = this.d.now();
      const position = await this.#position(viewer.id, now);
      if (budget > position.tinybars) {
        throw new HttpError(400, 'insufficient_hbar', `You have ${hbar(position.tinybars)} HBAR.`);
      }
      const { market } = this.d;
      const quote = quoteBuy(this.d.game.curve, {
        circulatingUnits: market.circulatingUnits,
        houseUnits: market.houseUnits,
        budgetTinybars: budget,
      });
      if (quote.units === 0n) throw new HttpError(400, 'too_small', 'That amount does not buy 0.01 DIAM.');

      const playerKeyDer = await this.#signingKey(viewer.id);
      const txId = chain.newTxId('house');
      const opId = await this.#writeAhead('buy', viewer.id, txId, requestId, {
        units: quote.units.toString(),
        costTinybars: quote.costTinybars.toString(),
        circulatingBefore: market.circulatingUnits.toString(),
      });
      const account = viewer.account_id!;
      let result;
      try {
        result = await chain.swap({
          txId,
          playerKeyDer,
          hbar: [
            { accountId: account, amount: -quote.costTinybars },
            { accountId: chain.houseId, amount: quote.costTinybars },
          ],
          token: [
            { accountId: chain.houseId, amount: -quote.units },
            { accountId: account, amount: quote.units },
          ],
          memo: 'sharkbluff buy',
          record: false,
        });
      } catch (err) {
        return this.#unknown(opId, txId, err);
      }
      if (!result.ok) return this.#rejected(opId, result.status);
      return {
        httpStatus: 200,
        body: await this.applyBuy({
          opId,
          playerId: viewer.id,
          txId,
          units: quote.units,
          costTinybars: quote.costTinybars,
          latencyMs: result.latencyMs,
        }),
      };
    });
  }

  async sell(viewer: PlayerRow, body: Record<string, unknown>): Promise<TradeOutcome | SellPreview> {
    const chain = this.#requireChain();
    this.#requireReady(viewer);
    const units = parseAmount(body.tokens, 2, 'DIAM');
    if (body.dryRun === true) return this.#preview(viewer, units);
    const requestId = requestIdOf(body.requestId);
    const replay = await this.#replay(viewer, requestId);
    if (replay) return replay;

    return this.#exclusive(viewer.id, async () => {
      const now = this.d.now();
      const position = await this.#position(viewer.id, now);
      if (units > position.token_units) {
        throw new HttpError(400, 'insufficient_diam', `You hold ${diam(position.token_units)} DIAM.`);
      }
      const quote = quoteSell(this.d.game.curve, {
        circulatingUnits: this.d.market.circulatingUnits,
        units,
        tax: this.d.game.tax,
      });

      const playerKeyDer = await this.#signingKey(viewer.id);
      const txId = chain.newTxId('house');
      const opId = await this.#writeAhead('sell', viewer.id, txId, requestId, {
        units: units.toString(),
        refundTinybars: quote.refundTinybars.toString(),
        predictedTaxUnits: quote.taxUnits.toString(),
        circulatingBefore: this.d.market.circulatingUnits.toString(),
      });
      const account = viewer.account_id!;
      let result;
      try {
        result = await chain.swap({
          txId,
          playerKeyDer,
          hbar: [
            { accountId: chain.houseId, amount: -quote.refundTinybars },
            { accountId: account, amount: quote.refundTinybars },
          ],
          // The network takes the exit tax out of HOUSE's credit and pays it to POT.
          token: [
            { accountId: account, amount: -units },
            { accountId: chain.houseId, amount: units },
          ],
          memo: 'sharkbluff sell',
          record: true,
        });
      } catch (err) {
        return this.#unknown(opId, txId, err);
      }
      if (!result.ok) return this.#rejected(opId, result.status);
      return {
        httpStatus: 200,
        body: await this.applySell({
          opId,
          playerId: viewer.id,
          txId,
          units,
          refundTinybars: quote.refundTinybars,
          predictedTaxUnits: quote.taxUnits,
          actual: result.actual,
          latencyMs: result.latencyMs,
        }),
      };
    });
  }

  /** Runs `fn` in the trade queue (Recovery applies fills through it too). */
  serialized<T>(fn: () => Promise<T>): Promise<T> {
    return this.#mutex.run(fn);
  }

  /** Records a successful buy exactly once (also called by Recovery, inside `serialized`). */
  async applyBuy(f: BuyFill): Promise<TradeResult> {
    const now = this.d.now();
    const round = this.d.rounds.current;
    const priceAfter = spotPriceTinybars(this.d.game.curve, this.d.market.circulatingUnits + f.units);
    const result = this.#result('buy', f.txId, f.units, f.costTinybars, 0n, 0n, priceAfter, f.latencyMs);
    const applied = await withTx(this.d.pool, async (client) => {
      if (!(await this.#claim(client, f.opId))) return false;
      const position = await positionOf(client, f.playerId, { forUpdate: true });
      if (!position) throw new Error(`no position for player ${f.playerId}`);
      if (round) {
        const state = await settledStreak(client, f.playerId, round, position, now);
        await saveStreak(client, f.playerId, round.id, applyInflow(state, position.token_units, now));
      }
      await setBalances(client, f.playerId, {
        tokenUnits: position.token_units + f.units,
        tinybars: this.#clampTinybars(position.tinybars - f.costTinybars, f.playerId),
        nowMs: now,
      });
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'buy',
        playerId: f.playerId,
        tokenUnits: f.units,
        tinybars: -f.costTinybars,
        feeUnits: 0n,
        json: { priceAfterTinybars: priceAfter.toString(), latencyMs: f.latencyMs },
      });
      await finishOp(client, f.opId, { status: 'success', result: resultJson(result), nowMs: now });
      return true;
    });
    if (applied) {
      this.d.market.applyBuy(f.units);
      await this.#publish('buy', f.playerId, f.txId, f.units, f.costTinybars, 0n, now);
    }
    return result;
  }

  /** Records a successful sell exactly once (also called by Recovery, inside `serialized`). */
  async applySell(f: SellFill): Promise<TradeResult> {
    const now = this.d.now();
    const round = this.d.rounds.current;
    const taxUnits = f.actual?.taxUnits ?? f.predictedTaxUnits;
    const houseReceived = f.actual?.houseUnits ?? f.units - f.predictedTaxUnits;
    const potReceived = f.actual?.potUnits ?? taxUnits;
    const mismatch =
      f.actual != null && (f.actual.taxUnits !== f.predictedTaxUnits || houseReceived !== f.units - f.predictedTaxUnits);
    if (mismatch) {
      this.d.log.warn(
        { txId: f.txId, predictedTax: f.predictedTaxUnits.toString(), actualTax: taxUnits.toString() },
        'sell: the exit tax the network assessed differs from the prediction (see VERIFY S1)',
      );
    }
    const priceAfter = spotPriceTinybars(this.d.game.curve, this.d.market.circulatingUnits - houseReceived);
    let result = this.#result('sell', f.txId, f.units, f.refundTinybars, taxUnits, 0n, priceAfter, f.latencyMs);
    const applied = await withTx(this.d.pool, async (client) => {
      if (!(await this.#claim(client, f.opId))) return false;
      const position = await positionOf(client, f.playerId, { forUpdate: true });
      if (!position) throw new Error(`no position for player ${f.playerId}`);
      let lostMp = 0n;
      if (round) {
        const state = await settledStreak(client, f.playerId, round, position, now);
        const out = applyOutflow(state, {
          sentUnits: f.units,
          balanceBeforeUnits: position.token_units,
          mode: this.d.game.forfeitMode,
          nowMs: now,
        });
        lostMp = out.lostMp;
        await saveStreak(client, f.playerId, round.id, out.state);
      }
      result = this.#result('sell', f.txId, f.units, f.refundTinybars, taxUnits, lostMp, priceAfter, f.latencyMs);
      await setBalances(client, f.playerId, {
        tokenUnits: position.token_units >= f.units ? position.token_units - f.units : 0n,
        tinybars: position.tinybars + f.refundTinybars,
        nowMs: now,
      });
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'sell',
        playerId: f.playerId,
        tokenUnits: -f.units,
        tinybars: f.refundTinybars,
        feeUnits: taxUnits,
        json: {
          priceAfterTinybars: priceAfter.toString(),
          predictedTaxUnits: f.predictedTaxUnits.toString(),
          houseReceivedUnits: houseReceived.toString(),
          taxFromRecord: f.actual != null,
          taxMismatch: mismatch,
          pointsLost: formatPoints(lostMp),
          latencyMs: f.latencyMs,
        },
      });
      await finishOp(client, f.opId, { status: 'success', result: resultJson(result), nowMs: now });
      return true;
    });
    if (applied) {
      this.d.market.applySell(houseReceived, potReceived);
      await this.#publish('sell', f.playerId, f.txId, f.units, f.refundTinybars, taxUnits, now);
    }
    return result;
  }

  /** Locks the operation row; true only if its outcome has not been recorded yet. */
  async #claim(client: Db, opId: bigint): Promise<boolean> {
    const op = await opById(client, opId, { forUpdate: true });
    return op != null && (op.status === 'pending' || op.status === 'unknown');
  }

  async #preview(viewer: PlayerRow, units: bigint): Promise<SellPreview> {
    const now = this.d.now();
    const position = await this.#position(viewer.id, now, { allowFrozen: true });
    if (units > position.token_units) {
      throw new HttpError(400, 'insufficient_diam', `You hold ${diam(position.token_units)} DIAM.`);
    }
    const quote = quoteSell(this.d.game.curve, {
      circulatingUnits: this.d.market.circulatingUnits,
      units,
      tax: this.d.game.tax,
    });
    let lostMp = 0n;
    const round = this.d.rounds.current;
    if (round) {
      const state = settle(
        (await streakOf(this.d.pool, viewer.id, round.id)) ?? freshStreak(now),
        settleContext(round, position, now),
        now,
      );
      lostMp = forfeit(state.unpaidMp, units, position.token_units, this.d.game.forfeitMode).lostMp;
    }
    return {
      dryRun: true,
      diam: diam(units),
      taxDiam: diam(quote.taxUnits),
      refundHbar: hbar(quote.refundTinybars),
      pointsLost: formatPoints(lostMp),
      warning: sellWarning(lostMp, quote.taxUnits),
    };
  }

  #result(
    kind: 'buy' | 'sell',
    txId: string,
    units: bigint,
    tinybars: bigint,
    taxUnits: bigint,
    lostMp: bigint,
    priceAfter: bigint,
    latencyMs: number,
  ): TradeResult {
    return {
      kind,
      txId,
      txUrl: hashscan.transaction('testnet', txId),
      diam: diam(units),
      hbar: hbar(tinybars),
      taxDiam: diam(taxUnits),
      pointsLost: formatPoints(lostMp),
      priceHbar: hbar(priceAfter),
      latencyMs,
    };
  }

  async #publish(kind: 'buy' | 'sell', playerId: bigint, txId: string, units: bigint, tinybars: bigint, tax: bigint, now: number) {
    const chartPoint = this.d.market.pushPrice(now);
    const player = await playerById(this.d.pool, playerId);
    this.d.bus.publish({
      market: true,
      chartPoint,
      leaderboard: true,
      players: [playerId],
      trade: {
        id: txId,
        kind,
        playerId: playerId.toString(),
        handle: player?.handle ?? '',
        diam: diam(units),
        hbar: hbar(tinybars),
        taxDiam: diam(tax),
        atMs: chartPoint.atMs,
        txId,
        txUrl: hashscan.transaction('testnet', txId),
      },
    });
  }

  #clampTinybars(value: bigint, playerId: bigint): bigint {
    if (value >= 0n) return value;
    this.d.log.warn({ playerId: playerId.toString() }, 'tracked HBAR balance went negative; clamped to 0');
    return 0n;
  }

  async #position(playerId: bigint, now: number, opts: { allowFrozen?: boolean } = {}): Promise<PositionRow> {
    const position = await positionOf(this.d.pool, playerId);
    if (!position) throw new HttpError(409, 'not_ready', 'Your account is still being created.');
    const frozenUntil = toMs(position.frozen_until_ms);
    if (!opts.allowFrozen && frozenUntil != null && frozenUntil > now) {
      throw new HttpError(409, 'locked', 'Your DIAM is locked (frozen on Hedera) until your lock ends.');
    }
    return position;
  }

  async #signingKey(playerId: bigint): Promise<string> {
    const keybox = this.d.keybox;
    if (!keybox) throw new HttpError(503, 'chain_unavailable', 'Trading is unavailable: the server has no ENCRYPTION_KEY.');
    const sealed = await sealedKeyOf(this.d.pool, playerId);
    if (!sealed) throw new HttpError(404, 'no_player', 'Player not found.');
    const der = keybox.open(sealed.enc_key, playerKeyAad(sealed.public_key));
    if (this.d.chain!.publicKeyOf(der) !== sealed.public_key) throw new Error('custodial key does not match its public key');
    return der;
  }

  async #writeAhead(kind: 'buy' | 'sell', playerId: bigint, txId: string, requestId: string | null, request: OpJson) {
    try {
      return await insertOp(this.d.pool, { kind, playerId, txId, requestId, request, nowMs: this.d.now() });
    } catch (err) {
      if (uniqueViolation(err) === 'chain_ops_request_id_key') {
        throw new HttpError(409, 'duplicate_request', 'This trade request was already submitted.');
      }
      throw err;
    }
  }

  async #unknown(opId: bigint, txId: string, err: unknown): Promise<TradeOutcome> {
    await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
    this.d.log.warn({ txId, err: errorText(err) }, 'trade outcome unknown; recovery will resolve it');
    return {
      httpStatus: 202,
      body: { status: 'pending', txId, txUrl: hashscan.transaction('testnet', txId), message: UNKNOWN_MESSAGE },
    };
  }

  async #rejected(opId: bigint, status: string): Promise<never> {
    await finishOp(this.d.pool, opId, { status: 'failed', error: status, nowMs: this.d.now() });
    throw new HttpError(502, 'hedera_rejected', `Hedera rejected the trade (${status}).`);
  }

  async #replay(viewer: PlayerRow, requestId: string | null): Promise<TradeOutcome | null> {
    if (!requestId) return null;
    const op = await opByRequestId(this.d.pool, requestId);
    if (!op) return null;
    if (op.player_id !== viewer.id) throw new HttpError(409, 'duplicate_request', 'That requestId was already used.');
    if (op.status === 'success' && op.result_json) return { httpStatus: 200, body: op.result_json as unknown as TradeResult };
    if (op.status === 'failed') throw new HttpError(409, 'trade_failed', `That trade failed (${op.error ?? 'unknown'}).`);
    return {
      httpStatus: 202,
      body: { status: 'pending', txId: op.tx_id, txUrl: hashscan.transaction('testnet', op.tx_id), message: UNKNOWN_MESSAGE },
    };
  }

  async #exclusive<T>(playerId: bigint, fn: () => Promise<T>): Promise<T> {
    if (this.#busy.has(playerId)) {
      throw new HttpError(409, 'trade_in_progress', 'Your previous trade is still settling.');
    }
    this.#busy.add(playerId);
    try {
      return await this.#mutex.run(fn);
    } finally {
      this.#busy.delete(playerId);
    }
  }

  #requireChain() {
    if (!this.d.chain) {
      throw new HttpError(503, 'chain_unavailable', 'Trading is unavailable: Hedera is not configured on this server.');
    }
    return this.d.chain;
  }

  #requireReady(viewer: PlayerRow): void {
    if (viewer.status !== 'ready' || !viewer.account_id) {
      throw new HttpError(409, 'not_ready', 'Your account is still being created.');
    }
  }
}

/**
 * Every DIAM trade (PRP §4.1–4.4, §6): player buys and sells against HOUSE,
 * the Shark's dumps and buys, and players accepting Shark offers. Each is ONE
 * atomic TransferTransaction (HBAR leg + DIAM leg) signed by every debited
 * party. Trades run one at a time so each quote uses the latest supply. The
 * operation and its transaction ID are stored before submission; the outcome
 * is recorded in one DB transaction afterwards, exactly once.
 */
import {
  applyInflow,
  applyOutflow,
  forfeit,
  formatPoints,
  parseUnits,
  quoteBuy,
  quoteOfferAccept,
  quoteSell,
  sellWarning,
  settle,
  spotPriceTinybars,
  type SellPreview,
  type TradeResult,
} from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import type { ChainResult, TransferActual, TransferRequest } from '../chain/gateway.ts';
import { finishOp, insertOp, opById, opByRequestId, type ChainOpKind, type OpJson } from '../db/repos/chainOps.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import { offerById, settleOffer } from '../db/repos/offers.ts';
import { playerById, sealedKeyOf, type PlayerRow } from '../db/repos/players.ts';
import { positionOf, setBalances, type PositionRow } from '../db/repos/positions.ts';
import { saveStreak, streakOf } from '../db/repos/streaks.ts';
import { uniqueViolation, withTx, type Db } from '../db/tx.ts';
import { HttpError, Mutex, diam, hbar, ms, toMs } from '../lib/util.ts';
import { playerKeyAad } from '../security/crypto.ts';
import { freshStreak, settleContext, settledStreak } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';

export type TradeOutcome =
  | { httpStatus: 200; body: TradeResult }
  | { httpStatus: 202; body: { status: 'pending'; txId: string; txUrl: string; message: string } };

export interface BuyFill {
  opId: bigint;
  playerId: bigint;
  /** The live round when the trade was submitted: its streak changes (null outside a round). */
  roundId: bigint | null;
  txId: string;
  units: bigint;
  costTinybars: bigint;
  latencyMs: number;
}

export interface SellFill {
  opId: bigint;
  playerId: bigint;
  roundId: bigint | null;
  txId: string;
  units: bigint;
  refundTinybars: bigint;
  predictedTaxUnits: bigint;
  actual: TransferActual | null;
  latencyMs: number;
}

export interface SharkFill {
  opId: bigint;
  txId: string;
  kind: 'shark_dump' | 'shark_buy';
  units: bigint;
  /** Refund received (dump) or cost paid (buy). */
  tinybars: bigint;
  predictedTaxUnits: bigint;
  actual: TransferActual | null;
  latencyMs: number;
}

export interface OfferFill {
  opId: bigint;
  playerId: bigint;
  roundId: bigint | null;
  offerId: bigint;
  txId: string;
  units: bigint;
  /** What the Shark pays the player. */
  tinybars: bigint;
  predictedTaxUnits: bigint;
  actual: TransferActual | null;
  latencyMs: number;
}

type Submitted = { opId: bigint; txId: string; result: ChainResult & { actual: TransferActual | null } };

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
  #queued = 0;

  constructor(private readonly d: GameDeps) {}

  /** Trades waiting or running (bots back off when humans are queued). */
  get queueDepth(): number {
    return this.#queued;
  }

  /** Runs `fn` in the trade queue (Recovery and Shark funding use it too). */
  async serialized<T>(fn: () => Promise<T>): Promise<T> {
    this.#queued += 1;
    try {
      return await this.#mutex.run(fn);
    } finally {
      this.#queued -= 1;
    }
  }

  // ------------------------------------------------------------- players

  async buy(viewer: PlayerRow, body: Record<string, unknown>): Promise<TradeOutcome> {
    this.#requireChain();
    this.#requireReady(viewer);
    const budget = parseAmount(body.hbar, 8, 'HBAR');
    const requestId = requestIdOf(body.requestId);
    const replay = await this.#replay(viewer, requestId);
    if (replay) return replay;

    return this.#exclusive(viewer.id, async () => {
      const now = this.d.now();
      this.#gate('buy', now);
      const roundId = this.d.rounds.live(now)?.id ?? null;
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
      const houseId = this.d.chain!.houseId;
      const account = viewer.account_id!;
      const run = await this.#submit(
        {
          kind: 'buy',
          playerId: viewer.id,
          requestId,
          request: {
            units: quote.units.toString(),
            costTinybars: quote.costTinybars.toString(),
            circulatingBefore: market.circulatingUnits.toString(),
            roundId: roundId?.toString() ?? null,
          },
        },
        {
          payer: 'house',
          playerKeyDer: await this.#signingKey(viewer.id),
          hbar: [
            { accountId: account, amount: -quote.costTinybars },
            { accountId: houseId, amount: quote.costTinybars },
          ],
          token: [
            { accountId: houseId, amount: -quote.units },
            { accountId: account, amount: quote.units },
          ],
          memo: 'sharkbluff buy',
          record: false,
        },
      );
      if ('pending' in run) return run.pending;
      return {
        httpStatus: 200,
        body: await this.applyBuy({
          opId: run.opId,
          playerId: viewer.id,
          roundId,
          txId: run.txId,
          units: quote.units,
          costTinybars: quote.costTinybars,
          latencyMs: run.result.latencyMs,
        }),
      };
    });
  }

  async sell(viewer: PlayerRow, body: Record<string, unknown>): Promise<TradeOutcome | SellPreview> {
    this.#requireChain();
    this.#requireReady(viewer);
    const units = parseAmount(body.tokens, 2, 'DIAM');
    if (body.dryRun === true) return this.#preview(viewer, units);
    const requestId = requestIdOf(body.requestId);
    const replay = await this.#replay(viewer, requestId);
    if (replay) return replay;

    return this.#exclusive(viewer.id, async () => {
      const now = this.d.now();
      this.#gate('sell', now);
      const roundId = this.d.rounds.live(now)?.id ?? null;
      const position = await this.#position(viewer.id, now);
      if (units > position.token_units) {
        throw new HttpError(400, 'insufficient_diam', `You hold ${diam(position.token_units)} DIAM.`);
      }
      const quote = quoteSell(this.d.game.curve, {
        circulatingUnits: this.d.market.circulatingUnits,
        units,
        tax: this.d.market.tax,
      });
      const houseId = this.d.chain!.houseId;
      const account = viewer.account_id!;
      const run = await this.#submit(
        {
          kind: 'sell',
          playerId: viewer.id,
          requestId,
          request: {
            units: units.toString(),
            refundTinybars: quote.refundTinybars.toString(),
            predictedTaxUnits: quote.taxUnits.toString(),
            circulatingBefore: this.d.market.circulatingUnits.toString(),
            roundId: roundId?.toString() ?? null,
          },
        },
        {
          payer: 'house',
          playerKeyDer: await this.#signingKey(viewer.id),
          hbar: [
            { accountId: houseId, amount: -quote.refundTinybars },
            { accountId: account, amount: quote.refundTinybars },
          ],
          // HOUSE pays the refund, but the DIAM goes to the sell desk: Hedera exempts the
          // treasury (HOUSE) from custom fees (VERIFY S1), so only a credit to the desk
          // pays the exit tax. The network takes it out of the desk's credit and pays POT.
          token: [
            { accountId: account, amount: -units },
            { accountId: this.d.chain!.deskId, amount: units },
          ],
          memo: 'sharkbluff sell',
          record: true,
        },
      );
      if ('pending' in run) return run.pending;
      return {
        httpStatus: 200,
        body: await this.applySell({
          opId: run.opId,
          playerId: viewer.id,
          roundId,
          txId: run.txId,
          units,
          refundTinybars: quote.refundTinybars,
          predictedTaxUnits: quote.taxUnits,
          actual: run.result.actual,
          latencyMs: run.result.latencyMs,
        }),
      };
    });
  }

  /** Records a successful buy exactly once (also called by Recovery, inside `serialized`). */
  async applyBuy(f: BuyFill): Promise<TradeResult> {
    const now = this.d.now();
    const round = this.#roundFor(f.roundId);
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
      await this.#publish({ kind: 'buy', playerId: f.playerId, txId: f.txId, units: f.units, tinybars: f.costTinybars, tax: 0n }, now, true);
    }
    return result;
  }

  /** Records a successful sell exactly once (also called by Recovery, inside `serialized`). */
  async applySell(f: SellFill): Promise<TradeResult> {
    const now = this.d.now();
    const taxUnits = f.actual?.taxUnits ?? f.predictedTaxUnits;
    const houseReceived = f.actual?.houseUnits ?? f.units - f.predictedTaxUnits;
    const potReceived = f.actual?.potUnits ?? taxUnits;
    const mismatch = this.#taxMismatch(f.txId, f.actual, f.predictedTaxUnits, f.units - f.predictedTaxUnits, 'houseUnits');
    const priceAfter = spotPriceTinybars(this.d.game.curve, this.d.market.circulatingUnits - houseReceived);
    let result = this.#result('sell', f.txId, f.units, f.refundTinybars, taxUnits, 0n, priceAfter, f.latencyMs);
    const applied = await withTx(this.d.pool, async (client) => {
      if (!(await this.#claim(client, f.opId))) return false;
      const position = await positionOf(client, f.playerId, { forUpdate: true });
      if (!position) throw new Error(`no position for player ${f.playerId}`);
      const lostMp = await this.#outflow(client, f.roundId, f.playerId, position, f.units, now);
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
      await this.#publish({ kind: 'sell', playerId: f.playerId, txId: f.txId, units: f.units, tinybars: f.refundTinybars, tax: taxUnits }, now, true);
    }
    return result;
  }

  // --------------------------------------------------------------- Shark

  /** The Shark sells to HOUSE, taxed like anyone (PRP §6 dump). SHARK pays the fee; HOUSE co-signs. */
  async sharkDump(units: bigint): Promise<TradeResult | null> {
    const chain = this.#requireChain();
    return this.serialized(async () => {
      if (units <= 0n || units > this.d.shark.units) return null;
      const quote = quoteSell(this.d.game.curve, { circulatingUnits: this.d.market.circulatingUnits, units, tax: this.d.market.tax });
      if (quote.refundTinybars <= 0n) return null;
      const run = await this.#submit(
        {
          kind: 'shark_dump',
          playerId: null,
          requestId: null,
          request: {
            units: units.toString(),
            tinybars: quote.refundTinybars.toString(),
            predictedTaxUnits: quote.taxUnits.toString(),
          },
        },
        {
          payer: 'shark',
          cosigners: ['house'],
          hbar: [
            { accountId: chain.houseId, amount: -quote.refundTinybars },
            { accountId: chain.sharkId, amount: quote.refundTinybars },
          ],
          // Taxed like any sell: the DIAM goes to the sell desk, not the (fee-exempt) treasury.
          token: [
            { accountId: chain.sharkId, amount: -units },
            { accountId: chain.deskId, amount: units },
          ],
          memo: 'sharkbluff shark dump',
          record: true,
        },
      );
      if ('pending' in run) return null;
      return this.applySharkTrade({
        opId: run.opId,
        txId: run.txId,
        kind: 'shark_dump',
        units,
        tinybars: quote.refundTinybars,
        predictedTaxUnits: quote.taxUnits,
        actual: run.result.actual,
        latencyMs: run.result.latencyMs,
      });
    });
  }

  /** The Shark buys from HOUSE (PRP §6 buy). */
  async sharkBuy(budgetTinybars: bigint): Promise<TradeResult | null> {
    const chain = this.#requireChain();
    return this.serialized(async () => {
      if (budgetTinybars <= 0n || budgetTinybars > this.d.shark.tinybars) return null;
      const quote = quoteBuy(this.d.game.curve, {
        circulatingUnits: this.d.market.circulatingUnits,
        houseUnits: this.d.market.houseUnits,
        budgetTinybars,
      });
      if (quote.units === 0n) return null;
      const run = await this.#submit(
        {
          kind: 'shark_buy',
          playerId: null,
          requestId: null,
          request: { units: quote.units.toString(), tinybars: quote.costTinybars.toString(), predictedTaxUnits: '0' },
        },
        {
          payer: 'shark',
          cosigners: ['house'],
          hbar: [
            { accountId: chain.sharkId, amount: -quote.costTinybars },
            { accountId: chain.houseId, amount: quote.costTinybars },
          ],
          token: [
            { accountId: chain.houseId, amount: -quote.units },
            { accountId: chain.sharkId, amount: quote.units },
          ],
          memo: 'sharkbluff shark buy',
          record: false,
        },
      );
      if ('pending' in run) return null;
      return this.applySharkTrade({
        opId: run.opId,
        txId: run.txId,
        kind: 'shark_buy',
        units: quote.units,
        tinybars: quote.costTinybars,
        predictedTaxUnits: 0n,
        actual: null,
        latencyMs: run.result.latencyMs,
      });
    });
  }

  /** Records a Shark dump or buy exactly once (also called by Recovery, inside `serialized`). */
  async applySharkTrade(f: SharkFill): Promise<TradeResult> {
    const now = this.d.now();
    const dump = f.kind === 'shark_dump';
    const tax = dump ? (f.actual?.taxUnits ?? f.predictedTaxUnits) : 0n;
    const houseReceived = dump ? (f.actual?.houseUnits ?? f.units - f.predictedTaxUnits) : 0n;
    const potReceived = dump ? (f.actual?.potUnits ?? tax) : 0n;
    const mismatch = dump && this.#taxMismatch(f.txId, f.actual, f.predictedTaxUnits, f.units - f.predictedTaxUnits, 'houseUnits');
    const circulating = this.d.market.circulatingUnits;
    const priceAfter = spotPriceTinybars(this.d.game.curve, dump ? circulating - houseReceived : circulating + f.units);
    const result = this.#result(dump ? 'sell' : 'buy', f.txId, f.units, f.tinybars, tax, 0n, priceAfter, f.latencyMs);
    const applied = await withTx(this.d.pool, async (client) => {
      if (!(await this.#claim(client, f.opId))) return false;
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: f.kind,
        playerId: null,
        tokenUnits: dump ? -f.units : f.units,
        tinybars: dump ? f.tinybars : -f.tinybars,
        feeUnits: tax,
        json: { priceAfterTinybars: priceAfter.toString(), taxMismatch: mismatch, latencyMs: f.latencyMs },
      });
      await finishOp(client, f.opId, { status: 'success', result: resultJson(result), nowMs: now });
      return true;
    });
    if (applied) {
      if (dump) {
        this.d.market.applySell(houseReceived, potReceived);
        this.d.shark.apply({ units: -f.units, tinybars: f.tinybars });
      } else {
        this.d.market.applyBuy(f.units);
        this.d.shark.apply({ units: f.units, tinybars: -f.tinybars });
      }
      await this.#publish({ kind: dump ? 'sell' : 'buy', playerId: null, txId: f.txId, units: f.units, tinybars: f.tinybars, tax }, now, true);
    }
    return result;
  }

  // -------------------------------------------------------------- offers

  /**
   * PRP §6: accepting runs one atomic transfer: player DIAM → SHARK (taxed 20%
   * to POT), SHARK HBAR → player. It is an outflow, so the forfeit applies.
   */
  async acceptOffer(viewer: PlayerRow, offerIdText: string): Promise<TradeOutcome> {
    const chain = this.#requireChain();
    this.#requireReady(viewer);
    const offerId = this.#offerId(offerIdText);
    return this.#exclusive(viewer.id, async () => {
      const now = this.d.now();
      const offer = await offerById(this.d.pool, offerId);
      if (!offer || offer.player_id !== viewer.id) throw new HttpError(404, 'no_offer', 'Offer not found.');
      if (offer.status !== 'open') throw new HttpError(409, 'offer_closed', `This offer was ${offer.status}.`);
      if (toMs(offer.expires_ms)! <= now) throw new HttpError(409, 'offer_expired', 'This offer has expired.');
      const round = this.d.rounds.live(now);
      if (!round || round.id !== offer.round_id) throw new HttpError(409, 'offer_closed', "This offer's round is over.");
      const position = await this.#position(viewer.id, now);
      if (position.token_units < offer.tokens) {
        throw new HttpError(400, 'insufficient_diam', `You hold ${diam(position.token_units)} DIAM.`);
      }
      const quote = quoteOfferAccept({ units: offer.tokens, priceTinybarsPerToken: offer.price, tax: this.d.market.tax });
      if (this.d.shark.tinybars < quote.playerReceivesTinybars) {
        throw new HttpError(409, 'shark_short', 'The Shark cannot pay for this offer right now.');
      }
      const account = viewer.account_id!;
      const run = await this.#submit(
        {
          kind: 'offer_accept',
          playerId: viewer.id,
          requestId: null,
          request: {
            offerId: offerId.toString(),
            units: offer.tokens.toString(),
            tinybars: quote.playerReceivesTinybars.toString(),
            predictedTaxUnits: quote.taxUnits.toString(),
            roundId: round.id.toString(),
          },
        },
        {
          payer: 'shark',
          playerKeyDer: await this.#signingKey(viewer.id),
          hbar: [
            { accountId: chain.sharkId, amount: -quote.playerReceivesTinybars },
            { accountId: account, amount: quote.playerReceivesTinybars },
          ],
          token: [
            { accountId: account, amount: -offer.tokens },
            { accountId: chain.sharkId, amount: offer.tokens },
          ],
          memo: 'sharkbluff offer accepted',
          record: true,
        },
      );
      if ('pending' in run) return run.pending;
      return {
        httpStatus: 200,
        body: await this.applyOfferAccept({
          opId: run.opId,
          playerId: viewer.id,
          roundId: round.id,
          offerId,
          txId: run.txId,
          units: offer.tokens,
          tinybars: quote.playerReceivesTinybars,
          predictedTaxUnits: quote.taxUnits,
          actual: run.result.actual,
          latencyMs: run.result.latencyMs,
        }),
      };
    });
  }

  /** Records an accepted offer exactly once (also called by Recovery, inside `serialized`). */
  async applyOfferAccept(f: OfferFill): Promise<TradeResult> {
    const now = this.d.now();
    const taxUnits = f.actual?.taxUnits ?? f.predictedTaxUnits;
    const sharkReceived = f.actual?.sharkUnits ?? f.units - f.predictedTaxUnits;
    const potReceived = f.actual?.potUnits ?? taxUnits;
    const mismatch = this.#taxMismatch(f.txId, f.actual, f.predictedTaxUnits, f.units - f.predictedTaxUnits, 'sharkUnits');
    const price = this.d.market.priceTinybars;
    let result = this.#result('offer_accept', f.txId, f.units, f.tinybars, taxUnits, 0n, price, f.latencyMs);
    const applied = await withTx(this.d.pool, async (client) => {
      if (!(await this.#claim(client, f.opId))) return false;
      const position = await positionOf(client, f.playerId, { forUpdate: true });
      if (!position) throw new Error(`no position for player ${f.playerId}`);
      const lostMp = await this.#outflow(client, f.roundId, f.playerId, position, f.units, now);
      result = this.#result('offer_accept', f.txId, f.units, f.tinybars, taxUnits, lostMp, price, f.latencyMs);
      await setBalances(client, f.playerId, {
        tokenUnits: position.token_units >= f.units ? position.token_units - f.units : 0n,
        tinybars: position.tinybars + f.tinybars,
        nowMs: now,
      });
      await settleOffer(client, f.offerId, 'accepted', f.txId);
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'offer_accept',
        playerId: f.playerId,
        tokenUnits: -f.units,
        tinybars: f.tinybars,
        feeUnits: taxUnits,
        json: {
          offerId: f.offerId.toString(),
          sharkReceivedUnits: sharkReceived.toString(),
          taxMismatch: mismatch,
          pointsLost: formatPoints(lostMp),
          latencyMs: f.latencyMs,
        },
      });
      await finishOp(client, f.opId, { status: 'success', result: resultJson(result), nowMs: now });
      return true;
    });
    if (applied) {
      this.d.market.applySell(0n, potReceived);
      this.d.shark.apply({ units: sharkReceived, tinybars: -f.tinybars });
      await this.#publish({ kind: 'offer', playerId: f.playerId, txId: f.txId, units: f.units, tinybars: f.tinybars, tax: taxUnits }, now, false);
    }
    return result;
  }

  async declineOffer(viewer: PlayerRow, offerIdText: string): Promise<void> {
    const offerId = this.#offerId(offerIdText);
    const offer = await offerById(this.d.pool, offerId);
    if (!offer || offer.player_id !== viewer.id) throw new HttpError(404, 'no_offer', 'Offer not found.');
    if (!(await settleOffer(this.d.pool, offerId, 'declined'))) {
      throw new HttpError(409, 'offer_closed', `This offer was ${offer.status}.`);
    }
    this.d.bus.publish({ players: [viewer.id], shark: true });
  }

  // ------------------------------------------------------------- helpers

  async #preview(viewer: PlayerRow, units: bigint): Promise<SellPreview> {
    const now = this.d.now();
    const position = await this.#position(viewer.id, now, { allowFrozen: true });
    if (units > position.token_units) {
      throw new HttpError(400, 'insufficient_diam', `You hold ${diam(position.token_units)} DIAM.`);
    }
    const quote = quoteSell(this.d.game.curve, {
      circulatingUnits: this.d.market.circulatingUnits,
      units,
      tax: this.d.market.tax,
    });
    let lostMp = 0n;
    const round = this.d.rounds.live(now);
    if (round) {
      const state = settle(
        (await streakOf(this.d.pool, viewer.id, round.id)) ?? freshStreak(now),
        settleContext(round, position),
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

  /** PRP §4.4: settle, then forfeit and reset the streak, inside the caller's transaction. */
  async #outflow(client: Db, roundId: bigint | null, playerId: bigint, position: PositionRow, units: bigint, now: number): Promise<bigint> {
    const round = this.#roundFor(roundId);
    if (!round) return 0n;
    const state = await settledStreak(client, playerId, round, position, now);
    const out = applyOutflow(state, {
      sentUnits: units,
      balanceBeforeUnits: position.token_units,
      mode: this.d.game.forfeitMode,
      nowMs: now,
    });
    await saveStreak(client, playerId, round.id, out.state);
    return out.lostMp;
  }

  /** VERIFY S1: compare the tax the network assessed with the prediction. */
  #taxMismatch(
    txId: string,
    actual: TransferActual | null,
    predictedTax: bigint,
    predictedReceived: bigint,
    receiver: 'houseUnits' | 'sharkUnits',
  ): boolean {
    if (!actual) return false;
    const mismatch = actual.taxUnits !== predictedTax || actual[receiver] !== predictedReceived;
    if (mismatch) {
      this.d.log.warn(
        { txId, predictedTax: predictedTax.toString(), actualTax: actual.taxUnits.toString() },
        'the exit tax the network assessed differs from the prediction (see VERIFY S1)',
      );
    }
    return mismatch;
  }

  #result(
    kind: TradeResult['kind'],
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

  async #publish(
    t: { kind: 'buy' | 'sell' | 'offer'; playerId: bigint | null; txId: string; units: bigint; tinybars: bigint; tax: bigint },
    now: number,
    priceMoved: boolean,
  ): Promise<void> {
    const chartPoint = priceMoved ? this.d.market.pushPrice(now) : undefined;
    const player = t.playerId != null ? await playerById(this.d.pool, t.playerId) : null;
    this.d.bus.publish({
      market: true,
      ...(chartPoint ? { chartPoint } : {}),
      leaderboard: true,
      shark: t.playerId == null || t.kind === 'offer',
      players: t.playerId != null ? [t.playerId] : [],
      trade: {
        id: t.txId,
        kind: t.kind,
        playerId: t.playerId?.toString() ?? null,
        handle: player?.handle ?? 'Shark',
        diam: diam(t.units),
        hbar: hbar(t.tinybars),
        taxDiam: diam(t.tax),
        atMs: ms(now),
        txId: t.txId,
        txUrl: hashscan.transaction('testnet', t.txId),
      },
    });
  }

  /** Write-ahead, submit, and turn Hedera outcomes into results or errors. */
  async #submit(
    op: { kind: ChainOpKind; playerId: bigint | null; requestId: string | null; request: OpJson },
    transfer: Omit<TransferRequest, 'txId'>,
  ): Promise<Submitted | { pending: TradeOutcome }> {
    const chain = this.#requireChain();
    const txId = chain.newTxId(transfer.payer);
    const opId = await this.#writeAhead(op.kind, op.playerId, txId, op.requestId, op.request);
    let result;
    try {
      result = await chain.transfer({ ...transfer, txId });
    } catch (err) {
      return { pending: await this.#unknown(opId, txId, err) };
    }
    if (!result.ok) await this.#rejected(opId, result.status);
    return { opId, txId, result };
  }

  /** Locks the operation row; true only if its outcome has not been recorded yet. */
  async #claim(client: Db, opId: bigint): Promise<boolean> {
    const op = await opById(client, opId, { forUpdate: true });
    return op != null && (op.status === 'pending' || op.status === 'unknown');
  }

  #offerId(text: string): bigint {
    if (!/^\d{1,18}$/.test(text)) throw new HttpError(404, 'no_offer', 'Offer not found.');
    return BigInt(text);
  }

  #clampTinybars(value: bigint, playerId: bigint): bigint {
    if (value >= 0n) return value;
    this.d.log.warn({ playerId: playerId.toString() }, 'tracked HBAR balance went negative; clamped to 0');
    return 0n;
  }

  async #position(playerId: bigint, now: number, opts: { allowFrozen?: boolean } = {}): Promise<PositionRow> {
    const position = await positionOf(this.d.pool, playerId);
    if (!position) throw new HttpError(409, 'not_ready', 'Your account is still being created.');
    if (!opts.allowFrozen && position.chain_frozen) {
      const until = toMs(position.frozen_until_ms);
      if (until != null && until > now) {
        throw new HttpError(409, 'locked', 'Your DIAM is locked (frozen on Hedera) until your lock ends.');
      }
      throw new HttpError(409, 'unlocking', 'Your lock has ended; Hedera is unfreezing your DIAM. Try again in a few seconds.');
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

  async #writeAhead(kind: ChainOpKind, playerId: bigint | null, txId: string, requestId: string | null, request: OpJson) {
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

  /**
   * PRP §4.9 phases: during a round's cash-out phase buying is closed; selling
   * opens (tax-free) only once the exit tax is cleared on Hedera, until the
   * window ends. Between rounds and during a round both are open.
   */
  #gate(kind: 'buy' | 'sell', now: number): void {
    const round = this.d.rounds.current;
    if (round?.status !== 'cashout') return;
    if (kind === 'buy') {
      throw new HttpError(409, 'cashout', 'The round is over. During the cash-out window you can only sell, tax-free.');
    }
    const ends = toMs(round.cashout_ends_ms);
    if (!this.d.market.taxWaived || ends == null || now >= ends) {
      throw new HttpError(409, 'settling', 'The round is settling (payouts, then the exit tax switch). Try again in a few seconds.');
    }
  }

  /** The round a trade's streak change belongs to: the round it was placed in, while its points are still open. */
  #roundFor(roundId: bigint | null) {
    const round = this.d.rounds.current;
    if (roundId == null || !round || round.id !== roundId) return null;
    if (round.pot_units != null) {
      this.d.log.warn({ roundId: roundId.toString() }, 'a trade of this round settled after its final points; points unchanged');
      return null;
    }
    return round;
  }

  /** One action at a time per player, outside the global trade queue (locks: they do not move supply). */
  async forPlayer<T>(playerId: bigint, fn: () => Promise<T>): Promise<T> {
    if (this.#busy.has(playerId)) {
      throw new HttpError(409, 'trade_in_progress', 'Your previous trade is still settling.');
    }
    this.#busy.add(playerId);
    try {
      return await fn();
    } finally {
      this.#busy.delete(playerId);
    }
  }

  #exclusive<T>(playerId: bigint, fn: () => Promise<T>): Promise<T> {
    return this.forPlayer(playerId, () => this.serialized(fn));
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

/**
 * Resolves Hedera operations whose outcome the server never saw (a timeout,
 * a crash between submit and receipt). Each op's transaction ID was stored
 * before submission, so its fate is knowable:
 *   - a receipt (kept by consensus nodes for a few minutes), or
 *   - after the transaction's valid window has passed, the mirror node:
 *     found → apply its result; not found → it can never execute → failed.
 */
import { TX_VALID_DURATION_MS, txValidStartMs, type ReceiptLookup } from '@shark-bluff/hedera';
import type { LockTier } from '@shark-bluff/core';
import type { HcsLog } from '../chain/hcsLog.ts';
import { finishOp, openOps, type ChainOpRow } from '../db/repos/chainOps.ts';
import type { SharkService } from '../shark/service.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { JoinService } from './join.ts';
import type { LockService } from './locks.ts';
import type { Settlement } from './settlement.ts';
import type { TradeService } from './trading.ts';

/** Leave ops alone while their request may still be in flight. */
const GRACE_MS = 15_000;
/** Mirror lag margin after a transaction's valid window closes. */
const MIRROR_MARGIN_MS = 60_000;

const big = (value: unknown): bigint => BigInt(String(value));
const bigOrNull = (value: unknown): bigint | null => (value == null ? null : BigInt(String(value)));

export class Recovery {
  #timer: NodeJS.Timeout | null = null;
  #running = false;

  constructor(
    private readonly d: GameDeps,
    private readonly join: JoinService,
    private readonly trades: TradeService,
    private readonly hcs: HcsLog,
    private readonly shark: SharkService,
    private readonly locks: LockService,
    private readonly settlement: Settlement,
  ) {}

  start(intervalMs = 10_000): void {
    this.#timer = setInterval(() => void this.runOnce(), intervalMs);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  /** Returns how many ops were resolved. */
  async runOnce(): Promise<number> {
    if (!this.d.chain || this.#running) return 0;
    this.#running = true;
    let resolved = 0;
    try {
      for (const op of await openOps(this.d.pool, this.d.now() - GRACE_MS)) {
        try {
          if (await this.#resolve(op)) resolved += 1;
        } catch (err) {
          this.d.log.warn({ txId: op.tx_id, err: errorText(err) }, 'recovery: lookup failed; will retry');
        }
      }
    } finally {
      this.#running = false;
    }
    return resolved;
  }

  async #lookup(txId: string): Promise<ReceiptLookup | null> {
    const chain = this.d.chain!;
    const receipt = await chain.receipt(txId);
    if (receipt) return receipt;
    if (this.d.now() < txValidStartMs(txId) + TX_VALID_DURATION_MS + MIRROR_MARGIN_MS) return null;
    const mirror = await chain.mirrorTx(txId);
    return mirror
      ? { status: mirror.result, accountId: mirror.entityId, scheduleId: mirror.entityId }
      : { status: 'NOT_EXECUTED', accountId: null };
  }

  async #resolve(op: ChainOpRow): Promise<boolean> {
    const outcome = await this.#lookup(op.tx_id);
    if (!outcome) return false;
    const r = op.request_json;

    if (outcome.status !== 'SUCCESS') {
      if (op.kind === 'account_create') await this.join.fail(op.player_id!, op.id, outcome.status);
      else await finishOp(this.d.pool, op.id, { status: 'failed', error: outcome.status, nowMs: this.d.now() });
      this.d.log.info({ txId: op.tx_id, status: outcome.status }, 'recovery: operation did not succeed');
      return true;
    }

    // The record is not re-read: amounts come from the transfer list that was signed.
    const base = { opId: op.id, txId: op.tx_id, latencyMs: 0, actual: null };
    switch (op.kind) {
      case 'account_create':
        if (!outcome.accountId) throw new Error('successful account creation without an account ID');
        await this.join.finalize(op.player_id!, op.id, op.tx_id, outcome.accountId, null);
        break;
      case 'buy':
        await this.trades.serialized(() =>
          this.trades.applyBuy({
            ...base,
            playerId: op.player_id!,
            roundId: bigOrNull(r.roundId),
            units: big(r.units),
            costTinybars: big(r.costTinybars),
          }),
        );
        break;
      case 'sell':
        await this.trades.serialized(() =>
          this.trades.applySell({
            ...base,
            playerId: op.player_id!,
            roundId: bigOrNull(r.roundId),
            units: big(r.units),
            refundTinybars: big(r.refundTinybars),
            predictedTaxUnits: big(r.predictedTaxUnits),
          }),
        );
        break;
      case 'shark_dump':
      case 'shark_buy':
        await this.trades.serialized(() =>
          this.trades.applySharkTrade({
            ...base,
            kind: op.kind as 'shark_dump' | 'shark_buy',
            units: big(r.units),
            tinybars: big(r.tinybars),
            predictedTaxUnits: big(r.predictedTaxUnits),
          }),
        );
        break;
      case 'offer_accept':
        await this.trades.serialized(() =>
          this.trades.applyOfferAccept({
            ...base,
            playerId: op.player_id!,
            roundId: bigOrNull(r.roundId),
            offerId: big(r.offerId),
            units: big(r.units),
            tinybars: big(r.tinybars),
            predictedTaxUnits: big(r.predictedTaxUnits),
          }),
        );
        break;
      case 'fund':
        await this.trades.serialized(() => this.shark.applyFunding(op.id, op.tx_id, big(r.tinybars), big(r.units)));
        break;
      case 'lock':
        await this.locks.applyLock({
          opId: op.id,
          playerId: op.player_id!,
          txId: op.tx_id,
          tier: String(r.tier) as LockTier,
          untilMs: Number(r.untilMs),
          roundId: big(r.roundId),
        });
        break;
      case 'unlock_schedule':
        if (!outcome.scheduleId) throw new Error('successful ScheduleCreate without a schedule ID');
        await this.locks.applySchedule({
          opId: op.id,
          playerId: op.player_id!,
          txId: op.tx_id,
          scheduleId: outcome.scheduleId,
          untilMs: Number(r.untilMs),
        });
        break;
      case 'unlock':
        await this.locks.applyUnlock({ opId: op.id, playerId: op.player_id!, txId: op.tx_id, mode: 'timer' });
        break;
      case 'payout':
        await this.trades.serialized(() =>
          this.settlement.applyPayout({ opId: op.id, roundId: big(r.roundId), batch: Number(r.batch), txId: op.tx_id, actual: null }),
        );
        break;
      case 'fee_waive':
        await this.settlement.applyWaive({ opId: op.id, roundId: big(r.roundId), txId: op.tx_id, status: outcome.status });
        break;
      case 'fee_restore':
        await this.settlement.applyRestore({ opId: op.id, roundId: big(r.roundId), txId: op.tx_id });
        break;
      case 'hcs_message':
        await this.hcs.record(op.id, {
          txId: op.tx_id,
          type: String(r.type),
          message: String(r.message),
          roundId: r.roundId == null ? null : big(r.roundId),
          sequence: outcome.topicSequenceNumber ?? null,
          consensusTs: null,
        });
        break;
    }
    this.d.log.info({ txId: op.tx_id, kind: op.kind }, 'recovery: applied a confirmed operation');
    return true;
  }
}

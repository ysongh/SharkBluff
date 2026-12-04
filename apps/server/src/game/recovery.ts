/**
 * Resolves Hedera operations whose outcome the server never saw (a timeout,
 * a crash between submit and receipt). Each op's transaction ID was stored
 * before submission, so its fate is knowable:
 *   - a receipt (kept by consensus nodes for a few minutes), or
 *   - after the transaction's valid window has passed, the mirror node:
 *     found → apply its result; not found → it can never execute → failed.
 */
import { TX_VALID_DURATION_MS, txValidStartMs, type ReceiptLookup } from '@shark-bluff/hedera';
import { finishOp, openOps, type ChainOpRow } from '../db/repos/chainOps.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { JoinService } from './join.ts';
import type { TradeService } from './trading.ts';

/** Leave ops alone while their request may still be in flight. */
const GRACE_MS = 15_000;
/** Mirror lag margin after a transaction's valid window closes. */
const MIRROR_MARGIN_MS = 60_000;

export class Recovery {
  #timer: NodeJS.Timeout | null = null;
  #running = false;

  constructor(
    private readonly d: GameDeps,
    private readonly join: JoinService,
    private readonly trades: TradeService,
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
    return mirror ? { status: mirror.result, accountId: mirror.entityId } : { status: 'NOT_EXECUTED', accountId: null };
  }

  async #resolve(op: ChainOpRow): Promise<boolean> {
    const outcome = await this.#lookup(op.tx_id);
    if (!outcome) return false;
    const playerId = op.player_id!;
    const request = op.request_json;

    if (outcome.status !== 'SUCCESS') {
      if (op.kind === 'account_create') await this.join.fail(playerId, op.id, outcome.status);
      else await finishOp(this.d.pool, op.id, { status: 'failed', error: outcome.status, nowMs: this.d.now() });
      this.d.log.info({ txId: op.tx_id, status: outcome.status }, 'recovery: operation did not succeed');
      return true;
    }

    switch (op.kind) {
      case 'account_create':
        if (!outcome.accountId) throw new Error('successful account creation without an account ID');
        await this.join.finalize(playerId, op.id, op.tx_id, outcome.accountId, null);
        break;
      case 'buy':
        await this.trades.serialized(() =>
          this.trades.applyBuy({
            opId: op.id,
            playerId,
            txId: op.tx_id,
            units: BigInt(String(request.units)),
            costTinybars: BigInt(String(request.costTinybars)),
            latencyMs: 0,
          }),
        );
        break;
      case 'sell':
        // The record is not re-read: amounts come from the transfer list that was signed.
        await this.trades.serialized(() =>
          this.trades.applySell({
            opId: op.id,
            playerId,
            txId: op.tx_id,
            units: BigInt(String(request.units)),
            refundTinybars: BigInt(String(request.refundTinybars)),
            predictedTaxUnits: BigInt(String(request.predictedTaxUnits)),
            actual: null,
            latencyMs: 0,
          }),
        );
        break;
    }
    this.d.log.info({ txId: op.tx_id, kind: op.kind }, 'recovery: applied a confirmed operation');
    return true;
  }
}

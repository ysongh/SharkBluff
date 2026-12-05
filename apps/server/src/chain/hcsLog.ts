/**
 * The deployment's HCS topic (PRP §5): every message is canonical JSON with a
 * `type`. Each post is an on-chain operation: written ahead (chain_ops), then
 * submitted, then recorded in `hcs` (with its sequence number) and `ledger`.
 */
import { canonicalJson } from '@shark-bluff/core';
import { HCS_MAX_MESSAGE_BYTES, hashscan } from '@shark-bluff/hedera';
import { finishOp, insertOp, opById } from '../db/repos/chainOps.ts';
import { recordHcs } from '../db/repos/hcs.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import { withTx } from '../db/tx.ts';
import { errorText, type GameDeps } from '../game/deps.ts';

export type HcsType =
  | 'round_start'
  | 'snapshot_hit'
  | 'snapshot_reveal'
  | 'crash_start'
  | 'crash_end'
  | 'shark_plan_commit'
  | 'shark_action'
  | 'rumor'
  | 'shark_plan_reveal'
  | 'lock'
  | 'unlock'
  | 'round_payouts'
  | 'round_end';

/** JSON-safe payload values only (bigints must already be strings). */
export type HcsPayload = Record<string, unknown>;

export interface Posted {
  ok: boolean;
  txId: string;
  txUrl: string;
  sequence: string | null;
  status: string;
}

export class HcsLog {
  constructor(private readonly d: GameDeps) {}

  /** The exact message text for a payload (also what the Verify page will re-hash). */
  static encode(type: HcsType, payload: HcsPayload): string {
    return canonicalJson({ ...payload, type });
  }

  /**
   * Posts one message. Never throws for a Hedera failure: callers that must
   * not act before the message lands (plan commits) check `ok`.
   */
  async post(type: HcsType, payload: HcsPayload, opts: { payer: 'house' | 'shark'; roundId: bigint | null }): Promise<Posted> {
    const chain = this.d.chain;
    if (!chain) return { ok: false, txId: '', txUrl: '', sequence: null, status: 'CHAIN_UNAVAILABLE' };
    const message = HcsLog.encode(type, payload);
    if (new TextEncoder().encode(message).length > HCS_MAX_MESSAGE_BYTES) {
      this.d.log.error({ type }, 'hcs: message too large, not posted');
      return { ok: false, txId: '', txUrl: '', sequence: null, status: 'MESSAGE_TOO_LARGE' };
    }
    const txId = chain.newTxId(opts.payer);
    const txUrl = hashscan.transaction('testnet', txId);
    const opId = await insertOp(this.d.pool, {
      kind: 'hcs_message',
      playerId: null,
      txId,
      requestId: null,
      request: { type, message, roundId: opts.roundId?.toString() ?? null },
      nowMs: this.d.now(),
    });
    let result;
    try {
      result = await chain.submitMessage({ txId, payer: opts.payer, message });
    } catch (err) {
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      this.d.log.warn({ txId, type, err: errorText(err) }, 'hcs: outcome unknown; recovery will resolve it');
      return { ok: false, txId, txUrl, sequence: null, status: 'UNKNOWN' };
    }
    if (!result.ok) {
      await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
      this.d.log.error({ txId, type, status: result.status }, 'hcs: message rejected');
      return { ok: false, txId, txUrl, sequence: null, status: result.status };
    }
    await this.record(opId, { txId, type, message, roundId: opts.roundId, sequence: result.sequence, consensusTs: result.consensusTs });
    return { ok: true, txId, txUrl, sequence: result.sequence, status: result.status };
  }

  /** Records a delivered message once (also called by Recovery). */
  async record(
    opId: bigint,
    m: { txId: string; type: string; message: string; roundId: bigint | null; sequence: string | null; consensusTs: string | null },
  ): Promise<void> {
    const now = this.d.now();
    await withTx(this.d.pool, async (client) => {
      const op = await opById(client, opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return;
      await recordHcs(client, {
        roundId: m.roundId,
        seq: m.sequence,
        type: m.type,
        json: JSON.parse(m.message) as Record<string, unknown>,
        consensusTs: m.consensusTs,
        txId: m.txId,
        nowMs: now,
      });
      await recordLedger(client, {
        tsMs: now,
        txId: m.txId,
        kind: 'hcs_message',
        playerId: null,
        tokenUnits: 0n,
        tinybars: 0n,
        feeUnits: 0n,
        json: { type: m.type, seq: m.sequence },
      });
      await finishOp(client, opId, { status: 'success', result: { seq: m.sequence }, nowMs: now });
    });
  }
}

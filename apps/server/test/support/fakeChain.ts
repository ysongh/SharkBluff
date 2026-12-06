// A FAKE Hedera gateway for server-logic tests. It keeps balances in memory,
// requires a signature from every debited account (player keys are checked
// against the account they created; system accounts must pay or co-sign),
// applies a 20% fractional fee to tokens sent by anyone but HOUSE or POT
// while the fee schedule is on, refuses transfers touching a frozen account,
// runs scheduled unfreezes once their time has come (on the next call, like
// the network does on its next transaction), and keeps an ordered log of HCS
// messages and of every account's DIAM movements (its "mirror"). It proves
// nothing about Hedera itself: testnet behavior is proven by the spikes,
// `pnpm check:core-loop` and `pnpm e2e`.
import { setTimeout as sleep } from 'node:timers/promises';
import {
  TESTNET_MIRROR_URL,
  generateCustodialKey,
  publicKeyRawOf,
  type CustodialKey,
  type ReceiptLookup,
  type TokenMovement,
} from '@shark-bluff/hedera';
import type { Tax } from '@shark-bluff/core';
import type { ChainGateway, Party, TransferActual, TransferRequest } from '../../src/chain/gateway.ts';

export type Behavior = 'ok' | { fail: string } | { throw: 'before' | 'after' };

export interface FakeMessage {
  seq: number;
  txId: string;
  payer: 'house' | 'shark';
  json: Record<string, unknown>;
}

interface FakeSchedule {
  id: string;
  txId: string;
  accountId: string;
  atMs: number;
  executed: boolean;
  result: string | null;
}

export class FakeChain implements ChainGateway {
  readonly network = 'testnet' as const;
  readonly tokenId = '0.0.9000';
  readonly houseId = '0.0.9001';
  readonly potId = '0.0.9002';
  readonly sharkId = '0.0.9003';
  readonly deskId = '0.0.9004';
  readonly topicId = '0.0.9100';
  readonly operatorId = '0.0.2';
  readonly mirrorUrl = TESTNET_MIRROR_URL;
  /** `swap` counts every transfer (the Phase 1 tests read it). */
  readonly calls = { createAccount: 0, swap: 0, messages: 0, freeze: 0, unfreeze: 0, schedule: 0, feeUpdates: 0 };
  readonly hbar = new Map<string, bigint>();
  readonly tokens = new Map<string, bigint>();
  readonly executed = new Map<string, ReceiptLookup>();
  readonly messages: FakeMessage[] = [];
  /** Every successful transaction in order: account creations, transfers, messages, freezes, fee updates. */
  readonly order: string[] = [];
  /** Accounts whose DIAM relationship is frozen. */
  readonly frozen = new Set<string>();
  readonly schedules = new Map<string, FakeSchedule>();
  /** DIAM movements per account, oldest first (what the mirror would list). */
  readonly movements = new Map<string, TokenMovement[]>();
  readonly #keys = new Map<string, string>();
  /** Behaviors for the next account creations and transfers, in order; 'ok' when empty. */
  readonly plan: Behavior[] = [];
  /** Behaviors for the next HCS messages. */
  readonly hcsPlan: Behavior[] = [];
  /** Behaviors for the next freezes, unfreezes, schedule creations and fee-schedule updates. */
  readonly opsPlan: Behavior[] = [];
  /** The fee schedule: on (20% to POT) or cleared (the cash-out window). */
  feeOn = true;
  /** false: schedules are created but never run (to exercise the timer fallback). */
  schedulesRun = true;
  latencyMs = 0;
  #seq = 0;
  #topicSeq = 0;
  #nextAccount = 10_000;
  #nextSchedule = 20_000;

  constructor(
    private readonly now: () => number,
    private readonly tax = { num: 1n, den: 5n },
  ) {
    this.tokens.set(this.houseId, 1_000_000_000n);
    this.tokens.set(this.potId, 0n);
    this.tokens.set(this.sharkId, 0n);
    this.tokens.set(this.deskId, 0n);
    this.hbar.set(this.houseId, 100_000_000_000n);
    this.hbar.set(this.potId, 2_000_000_000n);
    this.hbar.set(this.sharkId, 0n);
    this.hbar.set(this.operatorId, 10_000_000_000_000n);
  }

  #accountOf(party: Party): string {
    return { operator: this.operatorId, house: this.houseId, shark: this.sharkId, pot: this.potId }[party];
  }

  newTxId(payer: Party): string {
    const t = this.now();
    this.#seq += 1;
    const nanos = ((t % 1000) * 1_000_000 + this.#seq).toString().padStart(9, '0');
    return `${this.#accountOf(payer)}@${Math.floor(t / 1000)}.${nanos}`;
  }

  newKey(): CustodialKey {
    return generateCustodialKey();
  }

  publicKeyOf(privateKeyDer: string): string {
    return publicKeyRawOf(privateKeyDer);
  }

  async #behave(queue: Behavior[]): Promise<Behavior> {
    this.runSchedules();
    if (this.latencyMs) await sleep(this.latencyMs);
    const behavior = queue.shift() ?? 'ok';
    if (typeof behavior === 'object' && 'throw' in behavior && behavior.throw === 'before') {
      throw new Error('fake: request timed out before reaching consensus');
    }
    return behavior;
  }

  /** Runs every schedule whose time has come (Hedera runs them as it handles later transactions). */
  runSchedules(): void {
    if (!this.schedulesRun) return;
    for (const s of this.schedules.values()) {
      if (s.executed || s.atMs > this.now()) continue;
      s.executed = true;
      this.frozen.delete(s.accountId);
      s.result = 'SUCCESS';
      this.executed.set(`${s.txId}?scheduled`, { status: 'SUCCESS', accountId: null });
      this.order.push(`${s.txId}?scheduled`);
    }
  }

  async createAccount(p: { txId: string; privateKeyDer: string; initialTinybars: bigint; memo: string }) {
    this.calls.createAccount += 1;
    const behavior = await this.#behave(this.plan);
    if (typeof behavior === 'object' && 'fail' in behavior) {
      this.executed.set(p.txId, { status: behavior.fail, accountId: null });
      return { txId: p.txId, status: behavior.fail, ok: false, latencyMs: this.latencyMs, accountId: null };
    }
    const accountId = `0.0.${this.#nextAccount++}`;
    this.#keys.set(accountId, publicKeyRawOf(p.privateKeyDer));
    this.hbar.set(this.operatorId, this.hbar.get(this.operatorId)! - p.initialTinybars);
    this.hbar.set(accountId, p.initialTinybars);
    this.executed.set(p.txId, { status: 'SUCCESS', accountId });
    this.order.push(p.txId);
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    return { txId: p.txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs, accountId };
  }

  async transfer(p: TransferRequest) {
    this.calls.swap += 1;
    const behavior = await this.#behave(this.plan);
    const fail = (status: string) => {
      this.executed.set(p.txId, { status, accountId: null });
      return { txId: p.txId, status, ok: false, latencyMs: this.latencyMs, actual: null };
    };
    if (typeof behavior === 'object' && 'fail' in behavior) return fail(behavior.fail);

    // Every debited account must have signed.
    const playerSigner = p.playerKeyDer ? publicKeyRawOf(p.playerKeyDer) : null;
    const systemSigners = new Set([p.payer, ...(p.cosigners ?? [])].map((party) => this.#accountOf(party)));
    for (const move of [...p.hbar, ...p.token]) {
      if (move.amount >= 0n) continue;
      const signed = this.#keys.has(move.accountId) ? this.#keys.get(move.accountId) === playerSigner : systemSigners.has(move.accountId);
      if (!signed) return fail('INVALID_SIGNATURE');
    }
    if (p.token.some((m) => this.frozen.has(m.accountId))) return fail('ACCOUNT_FROZEN_FOR_TOKEN');
    for (const move of p.hbar) if ((this.hbar.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_ACCOUNT_BALANCE');
    for (const move of p.token) if ((this.tokens.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_TOKEN_BALANCE');

    for (const move of p.hbar) this.hbar.set(move.accountId, (this.hbar.get(move.accountId) ?? 0n) + move.amount);
    const actual = this.#moveTokens(p.txId, p.token);
    this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
    this.order.push(p.txId);
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    return { txId: p.txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs, actual: p.record ? actual : null };
  }

  /**
   * The inclusive fractional fee as testnet assesses it (VERIFY S1, 2026-12-06):
   * while the fee schedule is on, a credit is taxed only when neither the sender
   * nor that receiver is exempt. HOUSE (the treasury) and POT (the collector) are
   * exempt, so buys, payouts and transfers into HOUSE are untaxed, while sells to
   * the desk, offers to the Shark and player-to-player transfers are taxed. The
   * fee comes out of the receiver's credit and goes to POT.
   */
  #moveTokens(txId: string, moves: TransferRequest['token']): TransferActual {
    const exempt = (accountId: string) => accountId === this.houseId || accountId === this.potId;
    const sender = moves.find((m) => m.amount < 0n);
    const senderTaxable = this.feeOn && sender != null && !exempt(sender.accountId);
    const before = {
      house: this.tokens.get(this.houseId)!,
      desk: this.tokens.get(this.deskId)!,
      pot: this.tokens.get(this.potId)!,
      shark: this.tokens.get(this.sharkId)!,
    };
    const deltas = new Map<string, bigint>();
    let fee = 0n;
    for (const move of moves) {
      let credit = move.amount;
      if (senderTaxable && move.amount > 0n && !exempt(move.accountId)) {
        const part = (move.amount * this.tax.num) / this.tax.den;
        fee += part;
        credit -= part;
      }
      deltas.set(move.accountId, (deltas.get(move.accountId) ?? 0n) + credit);
    }
    if (fee > 0n) deltas.set(this.potId, (deltas.get(this.potId) ?? 0n) + fee);
    const t = this.now();
    for (const [accountId, units] of deltas) {
      this.tokens.set(accountId, (this.tokens.get(accountId) ?? 0n) + units);
      if (units === 0n) continue;
      const list = this.movements.get(accountId) ?? [];
      list.push({ txId, consensusTs: `${Math.floor(t / 1000)}.${(t % 1000).toString().padStart(3, '0')}000000`, units });
      this.movements.set(accountId, list);
    }
    return {
      houseUnits: this.tokens.get(this.houseId)! - before.house + (this.tokens.get(this.deskId)! - before.desk),
      potUnits: this.tokens.get(this.potId)! - before.pot,
      sharkUnits: this.tokens.get(this.sharkId)! - before.shark,
      taxUnits: fee,
    };
  }

  /**
   * Test helper: a DIAM transfer the server did not make (signed elsewhere),
   * taxed like any player-sent transfer. Returns its transaction ID.
   */
  externalTransfer(from: string, to: string, units: bigint): string {
    const txId = `0.0.4242@${Math.floor(this.now() / 1000)}.${(++this.#seq).toString().padStart(9, '0')}`;
    this.#moveTokens(txId, [
      { accountId: from, amount: -units },
      { accountId: to, amount: units },
    ]);
    this.executed.set(txId, { status: 'SUCCESS', accountId: null });
    this.order.push(txId);
    return txId;
  }

  async #adminOp(counter: 'freeze' | 'unfreeze' | 'schedule' | 'feeUpdates', txId: string, apply: () => string | null) {
    this.calls[counter] += 1;
    const behavior = await this.#behave(this.opsPlan);
    if (typeof behavior === 'object' && 'fail' in behavior) {
      this.executed.set(txId, { status: behavior.fail, accountId: null });
      return { txId, status: behavior.fail, ok: false, latencyMs: this.latencyMs };
    }
    const refusal = apply();
    if (refusal) {
      this.executed.set(txId, { status: refusal, accountId: null });
      return { txId, status: refusal, ok: false, latencyMs: this.latencyMs };
    }
    this.order.push(txId);
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    return { txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs };
  }

  freeze(p: { txId: string; accountId: string }) {
    return this.#adminOp('freeze', p.txId, () => {
      if (!this.#keys.has(p.accountId)) return 'TOKEN_NOT_ASSOCIATED_TO_ACCOUNT';
      this.frozen.add(p.accountId);
      this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
      return null;
    });
  }

  unfreeze(p: { txId: string; accountId: string }) {
    return this.#adminOp('unfreeze', p.txId, () => {
      this.frozen.delete(p.accountId);
      this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
      return null;
    });
  }

  async scheduleUnfreeze(p: { txId: string; accountId: string; atMs: number; memo: string }) {
    let scheduleId: string | null = null;
    const result = await this.#adminOp('schedule', p.txId, () => {
      if (p.atMs <= this.now()) return 'SCHEDULE_EXPIRATION_TIME_MUST_BE_HIGHER_THAN_CONSENSUS_TIME';
      scheduleId = `0.0.${this.#nextSchedule++}`;
      this.schedules.set(scheduleId, { id: scheduleId, txId: p.txId, accountId: p.accountId, atMs: p.atMs, executed: false, result: null });
      this.executed.set(p.txId, { status: 'SUCCESS', accountId: null, scheduleId });
      return null;
    });
    return { ...result, scheduleId };
  }

  async scheduleState(p: { scheduleId: string; scheduleTxId: string }) {
    this.runSchedules();
    const s = this.schedules.get(p.scheduleId);
    return { executed: s?.executed ?? false, result: s?.result ?? null };
  }

  setExitTax(p: { txId: string; tax: Tax | null }) {
    return this.#adminOp('feeUpdates', p.txId, () => {
      if (!p.tax && !this.feeOn) return 'CUSTOM_SCHEDULE_ALREADY_HAS_NO_FEES';
      this.feeOn = p.tax != null;
      this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
      return null;
    });
  }

  async submitMessage(p: { txId: string; payer: 'house' | 'shark'; message: string }) {
    this.calls.messages += 1;
    const behavior = await this.#behave(this.hcsPlan);
    if (typeof behavior === 'object' && 'fail' in behavior) {
      this.executed.set(p.txId, { status: behavior.fail, accountId: null });
      return { txId: p.txId, status: behavior.fail, ok: false, latencyMs: 0, sequence: null, consensusTs: null };
    }
    this.#topicSeq += 1;
    this.messages.push({ seq: this.#topicSeq, txId: p.txId, payer: p.payer, json: JSON.parse(p.message) });
    this.executed.set(p.txId, { status: 'SUCCESS', accountId: null, topicSequenceNumber: String(this.#topicSeq) });
    this.order.push(p.txId);
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    const t = this.now();
    return {
      txId: p.txId,
      status: 'SUCCESS',
      ok: true,
      latencyMs: 0,
      sequence: String(this.#topicSeq),
      consensusTs: `${Math.floor(t / 1000)}.${(t % 1000).toString().padStart(3, '0')}000000`,
    };
  }

  /** The messages of one type, in topic order. */
  messagesOf(type: string): FakeMessage[] {
    return this.messages.filter((m) => m.json.type === type);
  }

  async receipt(txId: string): Promise<ReceiptLookup | null> {
    this.runSchedules();
    return this.executed.get(txId) ?? null;
  }

  async mirrorTx(txId: string) {
    const r = this.executed.get(txId);
    return r ? { result: r.status, entityId: r.scheduleId ?? r.accountId } : null;
  }

  async balances() {
    const house = this.tokens.get(this.houseId);
    return {
      houseUnits: house == null ? null : house + (this.tokens.get(this.deskId) ?? 0n),
      potUnits: this.tokens.get(this.potId) ?? null,
      sharkUnits: this.tokens.get(this.sharkId) ?? null,
    };
  }

  async tokenBalance(accountId: string): Promise<bigint | null> {
    this.runSchedules();
    return this.tokens.get(accountId) ?? null;
  }

  async tokenMovements(accountId: string): Promise<TokenMovement[]> {
    return [...(this.movements.get(accountId) ?? [])].reverse().slice(0, 25);
  }

  async sharkTinybars(): Promise<bigint> {
    return this.hbar.get(this.sharkId) ?? 0n;
  }

  close(): void {}
}

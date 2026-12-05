// A FAKE Hedera gateway for server-logic tests. It keeps balances in memory,
// requires a signature from every debited account (player keys are checked
// against the account they created; system accounts must pay or co-sign),
// applies a 20% fractional fee to tokens sent by anyone but HOUSE or POT, and
// keeps an ordered log of HCS messages. It proves nothing about Hedera itself:
// testnet behavior is proven by the spikes and `pnpm check:core-loop`.
import { setTimeout as sleep } from 'node:timers/promises';
import { generateCustodialKey, publicKeyRawOf, type CustodialKey, type ReceiptLookup } from '@shark-bluff/hedera';
import type { ChainGateway, Party, TransferActual, TransferRequest } from '../../src/chain/gateway.ts';

export type Behavior = 'ok' | { fail: string } | { throw: 'before' | 'after' };

export interface FakeMessage {
  seq: number;
  txId: string;
  payer: 'house' | 'shark';
  json: Record<string, unknown>;
}

export class FakeChain implements ChainGateway {
  readonly network = 'testnet' as const;
  readonly tokenId = '0.0.9000';
  readonly houseId = '0.0.9001';
  readonly potId = '0.0.9002';
  readonly sharkId = '0.0.9003';
  readonly topicId = '0.0.9100';
  readonly operatorId = '0.0.2';
  /** `swap` counts every transfer (the Phase 1 tests read it). */
  readonly calls = { createAccount: 0, swap: 0, messages: 0 };
  readonly hbar = new Map<string, bigint>();
  readonly tokens = new Map<string, bigint>();
  readonly executed = new Map<string, ReceiptLookup>();
  readonly messages: FakeMessage[] = [];
  /** Every successful transaction in order: account creations, transfers and messages. */
  readonly order: string[] = [];
  readonly #keys = new Map<string, string>();
  /** Behaviors for the next account creations and transfers, in order; 'ok' when empty. */
  readonly plan: Behavior[] = [];
  /** Behaviors for the next HCS messages. */
  readonly hcsPlan: Behavior[] = [];
  latencyMs = 0;
  #seq = 0;
  #topicSeq = 0;
  #nextAccount = 10_000;

  constructor(
    private readonly now: () => number,
    private readonly tax = { num: 1n, den: 5n },
  ) {
    this.tokens.set(this.houseId, 1_000_000_000n);
    this.tokens.set(this.potId, 0n);
    this.tokens.set(this.sharkId, 0n);
    this.hbar.set(this.houseId, 100_000_000_000n);
    this.hbar.set(this.sharkId, 0n);
    this.hbar.set(this.operatorId, 10_000_000_000_000n);
  }

  #accountOf(party: Party): string {
    return party === 'operator' ? this.operatorId : party === 'house' ? this.houseId : this.sharkId;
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
    if (this.latencyMs) await sleep(this.latencyMs);
    const behavior = queue.shift() ?? 'ok';
    if (typeof behavior === 'object' && 'throw' in behavior && behavior.throw === 'before') {
      throw new Error('fake: request timed out before reaching consensus');
    }
    return behavior;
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
    for (const move of p.hbar) if ((this.hbar.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_ACCOUNT_BALANCE');
    for (const move of p.token) if ((this.tokens.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_TOKEN_BALANCE');

    // Inclusive fractional fee on tokens sent by anyone but HOUSE or POT: out of the receiver's credit, to POT.
    const sender = p.token.find((m) => m.amount < 0n);
    const fee =
      sender && sender.accountId !== this.houseId && sender.accountId !== this.potId
        ? (-sender.amount * this.tax.num) / this.tax.den
        : 0n;
    const before = { house: this.tokens.get(this.houseId)!, pot: this.tokens.get(this.potId)!, shark: this.tokens.get(this.sharkId)! };
    for (const move of p.hbar) this.hbar.set(move.accountId, (this.hbar.get(move.accountId) ?? 0n) + move.amount);
    for (const move of p.token) {
      const credit = move.amount > 0n ? move.amount - fee : move.amount;
      this.tokens.set(move.accountId, (this.tokens.get(move.accountId) ?? 0n) + credit);
    }
    this.tokens.set(this.potId, this.tokens.get(this.potId)! + fee);
    this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
    this.order.push(p.txId);
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    const actual: TransferActual | null = p.record
      ? {
          houseUnits: this.tokens.get(this.houseId)! - before.house,
          potUnits: this.tokens.get(this.potId)! - before.pot,
          sharkUnits: this.tokens.get(this.sharkId)! - before.shark,
          taxUnits: fee,
        }
      : null;
    return { txId: p.txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs, actual };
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
    return this.executed.get(txId) ?? null;
  }

  async mirrorTx(txId: string) {
    const r = this.executed.get(txId);
    return r ? { result: r.status, entityId: r.accountId } : null;
  }

  async balances() {
    return {
      houseUnits: this.tokens.get(this.houseId) ?? null,
      potUnits: this.tokens.get(this.potId) ?? null,
      sharkUnits: this.tokens.get(this.sharkId) ?? null,
    };
  }

  async sharkTinybars(): Promise<bigint> {
    return this.hbar.get(this.sharkId) ?? 0n;
  }

  close(): void {}
}

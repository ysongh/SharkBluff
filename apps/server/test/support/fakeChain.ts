// A FAKE Hedera gateway for server-logic tests. It keeps balances in memory,
// checks the signer key against the account it created, and applies a 20%
// fractional fee to tokens a player sends. It proves nothing about Hedera
// itself: testnet behavior is proven by the spikes and `pnpm e2e`.
import { setTimeout as sleep } from 'node:timers/promises';
import { generateCustodialKey, publicKeyRawOf, type CustodialKey, type Move, type ReceiptLookup } from '@shark-bluff/hedera';
import type { ChainGateway, SwapActual } from '../../src/chain/gateway.ts';

export type Behavior = 'ok' | { fail: string } | { throw: 'before' | 'after' };

export class FakeChain implements ChainGateway {
  readonly network = 'testnet' as const;
  readonly tokenId = '0.0.9000';
  readonly houseId = '0.0.9001';
  readonly potId = '0.0.9002';
  readonly operatorId = '0.0.2';
  readonly calls = { createAccount: 0, swap: 0 };
  readonly hbar = new Map<string, bigint>();
  readonly tokens = new Map<string, bigint>();
  readonly executed = new Map<string, ReceiptLookup>();
  readonly #keys = new Map<string, string>();
  /** Behaviors for the next calls, in order; 'ok' when empty. */
  readonly plan: Behavior[] = [];
  latencyMs = 0;
  #seq = 0;
  #nextAccount = 10_000;

  constructor(
    private readonly now: () => number,
    private readonly tax = { num: 1n, den: 5n },
  ) {
    this.tokens.set(this.houseId, 1_000_000_000n);
    this.tokens.set(this.potId, 0n);
    this.hbar.set(this.houseId, 100_000_000_000n);
    this.hbar.set(this.operatorId, 1_000_000_000_000n);
  }

  newTxId(payer: 'operator' | 'house'): string {
    const t = this.now();
    this.#seq += 1;
    const nanos = ((t % 1000) * 1_000_000 + this.#seq).toString().padStart(9, '0');
    return `${payer === 'operator' ? this.operatorId : this.houseId}@${Math.floor(t / 1000)}.${nanos}`;
  }

  newKey(): CustodialKey {
    return generateCustodialKey();
  }

  publicKeyOf(privateKeyDer: string): string {
    return publicKeyRawOf(privateKeyDer);
  }

  async #behave(): Promise<Behavior> {
    if (this.latencyMs) await sleep(this.latencyMs);
    const behavior = this.plan.shift() ?? 'ok';
    if (typeof behavior === 'object' && 'throw' in behavior && behavior.throw === 'before') {
      throw new Error('fake: request timed out before reaching consensus');
    }
    return behavior;
  }

  async createAccount(p: { txId: string; privateKeyDer: string; initialTinybars: bigint; memo: string }) {
    this.calls.createAccount += 1;
    const behavior = await this.#behave();
    if (typeof behavior === 'object' && 'fail' in behavior) {
      this.executed.set(p.txId, { status: behavior.fail, accountId: null });
      return { txId: p.txId, status: behavior.fail, ok: false, latencyMs: this.latencyMs, accountId: null };
    }
    const accountId = `0.0.${this.#nextAccount++}`;
    this.#keys.set(accountId, publicKeyRawOf(p.privateKeyDer));
    this.hbar.set(this.operatorId, this.hbar.get(this.operatorId)! - p.initialTinybars);
    this.hbar.set(accountId, p.initialTinybars);
    this.executed.set(p.txId, { status: 'SUCCESS', accountId });
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    return { txId: p.txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs, accountId };
  }

  async swap(p: { txId: string; playerKeyDer: string; hbar: Move[]; token: Move[]; memo: string; record: boolean }) {
    this.calls.swap += 1;
    const behavior = await this.#behave();
    const fail = (status: string) => {
      this.executed.set(p.txId, { status, accountId: null });
      return { txId: p.txId, status, ok: false, latencyMs: this.latencyMs, actual: null };
    };
    if (typeof behavior === 'object' && 'fail' in behavior) return fail(behavior.fail);

    // Every debited player account must be signed by its own key.
    const signer = publicKeyRawOf(p.playerKeyDer);
    for (const move of [...p.hbar, ...p.token]) {
      if (move.amount < 0n && this.#keys.has(move.accountId) && this.#keys.get(move.accountId) !== signer) {
        return fail('INVALID_SIGNATURE');
      }
    }
    for (const move of p.hbar) if ((this.hbar.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_ACCOUNT_BALANCE');
    for (const move of p.token) if ((this.tokens.get(move.accountId) ?? 0n) + move.amount < 0n) return fail('INSUFFICIENT_TOKEN_BALANCE');

    // Inclusive fractional fee on tokens a player sends: taken from the receiver's credit, paid to POT.
    const sender = p.token.find((m) => m.amount < 0n);
    const fee =
      sender && sender.accountId !== this.houseId && sender.accountId !== this.potId
        ? (-sender.amount * this.tax.num) / this.tax.den
        : 0n;
    const before = { house: this.tokens.get(this.houseId)!, pot: this.tokens.get(this.potId)! };
    for (const move of p.hbar) this.hbar.set(move.accountId, (this.hbar.get(move.accountId) ?? 0n) + move.amount);
    for (const move of p.token) {
      const credit = move.amount > 0n ? move.amount - fee : move.amount;
      this.tokens.set(move.accountId, (this.tokens.get(move.accountId) ?? 0n) + credit);
    }
    this.tokens.set(this.potId, this.tokens.get(this.potId)! + fee);
    this.executed.set(p.txId, { status: 'SUCCESS', accountId: null });
    if (behavior !== 'ok') throw new Error('fake: executed, but the receipt timed out');
    const actual: SwapActual | null = p.record
      ? {
          houseUnits: this.tokens.get(this.houseId)! - before.house,
          potUnits: this.tokens.get(this.potId)! - before.pot,
          taxUnits: fee,
        }
      : null;
    return { txId: p.txId, status: 'SUCCESS', ok: true, latencyMs: this.latencyMs, actual };
  }

  async receipt(txId: string): Promise<ReceiptLookup | null> {
    return this.executed.get(txId) ?? null;
  }

  async mirrorTx(txId: string) {
    const r = this.executed.get(txId);
    return r ? { result: r.status, entityId: r.accountId } : null;
  }

  async balances() {
    return { houseUnits: this.tokens.get(this.houseId) ?? null, potUnits: this.tokens.get(this.potId) ?? null };
  }

  close(): void {}
}

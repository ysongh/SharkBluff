/**
 * The server's only door to Hedera. Game logic depends on this interface; the
 * implementation below uses packages/hedera exclusively (AGENTS.md). Keys
 * cross it as DER strings that never leave the server process.
 */
import {
  assessedFees,
  buildFeeScheduleUpdate,
  buildFreeze,
  buildScheduledUnfreeze,
  buildTopicMessage,
  buildTransfer,
  buildUnfreeze,
  closeClients,
  createAccount,
  createClient,
  exitTaxFees,
  generateCustodialKey,
  lookupReceipt,
  mirrorHbarBalance,
  mirrorSchedule,
  mirrorTokenBalance,
  mirrorTokenMovements,
  mirrorTransaction,
  newTransactionId,
  parsePrivateKey,
  publicKeyRawOf,
  submit,
  tokenDelta,
  type Client,
  type CustodialKey,
  type Move,
  type PrivateKey,
  type ReceiptLookup,
  type TokenMovement,
} from '@shark-bluff/hedera';
import type { Tax } from '@shark-bluff/core';
import type { HederaConfig } from '../config.ts';

/** System accounts the server signs for. */
export type Party = 'operator' | 'house' | 'shark' | 'pot';

export interface ChainResult {
  txId: string;
  status: string;
  ok: boolean;
  latencyMs: number;
}

/** DIAM each system account actually received in a transfer, from its record. */
export interface TransferActual {
  /** HOUSE plus the sell desk: the house's inventory (sells credit the desk). */
  houseUnits: bigint;
  potUnits: bigint;
  sharkUnits: bigint;
  /** Custom fees assessed to POT (the exit tax). */
  taxUnits: bigint;
}

export interface TransferRequest {
  txId: string;
  /** Pays the network fee and signs (PRP §5 fee payers). */
  payer: Party;
  /** Other system accounts debited in the transfer, which must sign too. */
  cosigners?: Party[];
  /** A custodial player's key, when the player is debited. */
  playerKeyDer?: string;
  hbar: Move[];
  token: Move[];
  memo: string;
  record: boolean;
}

export interface ChainGateway {
  readonly network: 'testnet';
  readonly tokenId: string;
  readonly topicId: string;
  readonly houseId: string;
  readonly potId: string;
  readonly sharkId: string;
  /** The sell desk (see HederaConfig.deskId): sells and Shark dumps credit it, so the exit tax applies. */
  readonly deskId: string;
  readonly operatorId: string;
  /** The public mirror node REST base URL (the Verify page re-reads HCS from it). */
  readonly mirrorUrl: string;
  newTxId(payer: Party): string;
  newKey(): CustodialKey;
  publicKeyOf(privateKeyDer: string): string;
  /** OPERATOR pays the fee and funds the initial balance; maxAutomaticTokenAssociations = 1 (PRP §5). */
  createAccount(p: {
    txId: string;
    privateKeyDer: string;
    initialTinybars: bigint;
    memo: string;
  }): Promise<ChainResult & { accountId: string | null }>;
  /** One atomic TransferTransaction (an HBAR leg and a DIAM leg, PRP §4.1). */
  transfer(p: TransferRequest): Promise<ChainResult & { actual: TransferActual | null }>;
  /** One JSON message to the deployment topic; HOUSE or SHARK pays (PRP §5). */
  submitMessage(p: {
    txId: string;
    payer: 'house' | 'shark';
    message: string;
  }): Promise<ChainResult & { sequence: string | null; consensusTs: string | null }>;
  /** PRP §4.5: HOUSE (freeze key) freezes a player's DIAM relationship; HOUSE pays. */
  freeze(p: { txId: string; accountId: string }): Promise<ChainResult>;
  /** The fallback unfreeze at lock end (PRP §4.5); HOUSE pays. */
  unfreeze(p: { txId: string; accountId: string }): Promise<ChainResult>;
  /**
   * A long-term scheduled TokenUnfreeze (waitForExpiry) that the network runs
   * at `atMs`. HOUSE pays for the schedule and for the unfreeze it runs.
   */
  scheduleUnfreeze(p: {
    txId: string;
    accountId: string;
    atMs: number;
    memo: string;
  }): Promise<ChainResult & { scheduleId: string | null }>;
  /**
   * Whether the network has run a schedule, and the result of the transaction
   * it ran (null while the mirror has not shown it yet).
   */
  scheduleState(p: { scheduleId: string; scheduleTxId: string }): Promise<{ executed: boolean; result: string | null }>;
  /**
   * PRP §4.9: `tax: null` clears the custom fees (the cash-out window); a tax
   * restores the fractional exit tax to POT. HOUSE holds the fee-schedule key.
   */
  setExitTax(p: { txId: string; tax: Tax | null }): Promise<ChainResult>;
  receipt(txId: string): Promise<ReceiptLookup | null>;
  mirrorTx(txId: string): Promise<{ result: string; entityId: string | null } | null>;
  /** DIAM balances of the system accounts from the mirror node (used at boot); houseUnits includes the desk. */
  balances(): Promise<{ houseUnits: bigint | null; potUnits: bigint | null; sharkUnits: bigint | null }>;
  /** One account's DIAM balance as the mirror sees it (a few seconds behind consensus). */
  tokenBalance(accountId: string): Promise<bigint | null>;
  /** Recent DIAM movements of one account from the mirror, newest first (PRP §5 reconciliation). */
  tokenMovements(accountId: string): Promise<TokenMovement[]>;
  /**
   * The Shark's HBAR from the mirror node: includes the fees it paid, a few
   * seconds behind consensus (the network no longer answers AccountBalanceQuery).
   */
  sharkTinybars(): Promise<bigint>;
  close(): void;
}

export class HederaGateway implements ChainGateway {
  readonly network = 'testnet' as const;
  readonly #clients: Record<Party, Client>;
  readonly #keys: Record<Party, PrivateKey>;

  constructor(private readonly cfg: HederaConfig) {
    this.#clients = {
      operator: createClient('testnet', cfg.operator),
      house: createClient('testnet', cfg.house),
      shark: createClient('testnet', cfg.shark),
      pot: createClient('testnet', cfg.pot),
    };
    this.#keys = {
      operator: cfg.operator.privateKey,
      house: cfg.house.privateKey,
      shark: cfg.shark.privateKey,
      pot: cfg.pot.privateKey,
    };
  }

  get tokenId() {
    return this.cfg.tokenId;
  }
  get topicId() {
    return this.cfg.topicId;
  }
  get houseId() {
    return this.cfg.house.accountId;
  }
  get potId() {
    return this.cfg.pot.accountId;
  }
  get sharkId() {
    return this.cfg.shark.accountId;
  }
  get deskId() {
    return this.cfg.deskId;
  }
  get operatorId() {
    return this.cfg.operator.accountId;
  }
  get mirrorUrl() {
    return this.cfg.mirrorUrl;
  }

  #accountOf(party: Party): string {
    return this.cfg[party].accountId;
  }

  newTxId(payer: Party): string {
    return newTransactionId(this.#accountOf(payer));
  }

  newKey(): CustodialKey {
    return generateCustodialKey();
  }

  publicKeyOf(privateKeyDer: string): string {
    return publicKeyRawOf(privateKeyDer);
  }

  async createAccount(p: { txId: string; privateKeyDer: string; initialTinybars: bigint; memo: string }) {
    const key = parsePrivateKey(p.privateKeyDer);
    const result = await createAccount(
      this.#clients.operator,
      { publicKey: key.publicKey, initialTinybars: p.initialTinybars, maxAutoAssociations: 1, memo: p.memo },
      { txId: p.txId },
    );
    return { txId: result.txId, status: result.status, ok: result.ok, latencyMs: result.latencyMs, accountId: result.accountId };
  }

  async transfer(p: TransferRequest) {
    const tx = buildTransfer({ hbar: p.hbar, token: { tokenId: this.cfg.tokenId, moves: p.token }, memo: p.memo });
    const signers = (p.cosigners ?? []).filter((party) => party !== p.payer).map((party) => this.#keys[party]);
    if (p.playerKeyDer) signers.push(parsePrivateKey(p.playerKeyDer));
    const result = await submit(this.#clients[p.payer], tx, { signers, record: p.record, txId: p.txId });
    let actual: TransferActual | null = null;
    if (result.ok && result.record) {
      const token = this.cfg.tokenId;
      actual = {
        houseUnits: tokenDelta(result.record, token, this.houseId) + tokenDelta(result.record, token, this.deskId),
        potUnits: tokenDelta(result.record, token, this.potId),
        sharkUnits: tokenDelta(result.record, token, this.sharkId),
        taxUnits: assessedFees(result.record, token)
          .filter((fee) => fee.collector === this.potId)
          .reduce((sum, fee) => sum + fee.amount, 0n),
      };
    }
    return { txId: result.txId, status: result.status, ok: result.ok, latencyMs: result.latencyMs, actual };
  }

  async submitMessage(p: { txId: string; payer: 'house' | 'shark'; message: string }) {
    const result = await submit(this.#clients[p.payer], buildTopicMessage(this.cfg.topicId, p.message), {
      record: true,
      txId: p.txId,
    });
    return {
      txId: result.txId,
      status: result.status,
      ok: result.ok,
      latencyMs: result.latencyMs,
      sequence: result.receipt?.topicSequenceNumber?.toString() ?? null,
      consensusTs: result.record?.consensusTimestamp?.toString() ?? null,
    };
  }

  async freeze(p: { txId: string; accountId: string }) {
    return this.#result(await submit(this.#clients.house, buildFreeze(this.cfg.tokenId, p.accountId), { txId: p.txId }));
  }

  async unfreeze(p: { txId: string; accountId: string }) {
    return this.#result(await submit(this.#clients.house, buildUnfreeze(this.cfg.tokenId, p.accountId), { txId: p.txId }));
  }

  async scheduleUnfreeze(p: { txId: string; accountId: string; atMs: number; memo: string }) {
    const tx = buildScheduledUnfreeze({
      tokenId: this.cfg.tokenId,
      accountId: p.accountId,
      at: new Date(p.atMs),
      payerId: this.houseId,
      memo: p.memo,
    });
    const result = await submit(this.#clients.house, tx, { txId: p.txId });
    return { ...this.#result(result), scheduleId: result.receipt?.scheduleId?.toString() ?? null };
  }

  async scheduleState(p: { scheduleId: string; scheduleTxId: string }) {
    // Mirror only: a consensus receipt query for a transaction that has not run
    // yet is retried by the SDK for a long time. The mirror lags a few seconds.
    const schedule = await mirrorSchedule(this.cfg.mirrorUrl, p.scheduleId);
    if (!schedule?.executedAt) return { executed: false, result: null };
    const entries = await mirrorTransaction(this.cfg.mirrorUrl, `${p.scheduleTxId}?scheduled`);
    return { executed: true, result: entries?.find((e) => e.scheduled)?.result ?? entries?.[0]?.result ?? null };
  }

  async setExitTax(p: { txId: string; tax: Tax | null }) {
    const fees = p.tax
      ? exitTaxFees({ collectorId: this.potId, numerator: Number(p.tax.num), denominator: Number(p.tax.den) })
      : [];
    return this.#result(await submit(this.#clients.house, buildFeeScheduleUpdate(this.cfg.tokenId, fees), { txId: p.txId }));
  }

  #result(r: { txId: string; status: string; ok: boolean; latencyMs: number }): ChainResult {
    return { txId: r.txId, status: r.status, ok: r.ok, latencyMs: r.latencyMs };
  }

  receipt(txId: string): Promise<ReceiptLookup | null> {
    return lookupReceipt(this.#clients.house, txId);
  }

  async mirrorTx(txId: string) {
    const entries = await mirrorTransaction(this.cfg.mirrorUrl, txId);
    const main = entries?.find((e) => !e.scheduled) ?? entries?.[0];
    return main ? { result: main.result, entityId: main.entity_id ?? null } : null;
  }

  async balances() {
    const read = (accountId: string) => mirrorTokenBalance(this.cfg.mirrorUrl, accountId, this.cfg.tokenId);
    const [house, potUnits, sharkUnits, desk] = await Promise.all([
      read(this.houseId),
      read(this.potId),
      read(this.sharkId),
      read(this.deskId),
    ]);
    // A desk that has never received DIAM has no token relationship yet (null): it holds none.
    return { houseUnits: house == null ? null : house + (desk ?? 0n), potUnits, sharkUnits };
  }

  tokenBalance(accountId: string): Promise<bigint | null> {
    return mirrorTokenBalance(this.cfg.mirrorUrl, accountId, this.cfg.tokenId);
  }

  tokenMovements(accountId: string): Promise<TokenMovement[]> {
    return mirrorTokenMovements(this.cfg.mirrorUrl, accountId, this.cfg.tokenId);
  }

  async sharkTinybars(): Promise<bigint> {
    const tinybars = await mirrorHbarBalance(this.cfg.mirrorUrl, this.sharkId);
    if (tinybars == null) throw new Error('the mirror node does not know the Shark account yet');
    return tinybars;
  }

  close(): void {
    closeClients(this.#clients.operator, this.#clients.house, this.#clients.shark, this.#clients.pot);
  }
}

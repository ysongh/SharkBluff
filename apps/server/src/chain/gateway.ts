/**
 * The server's only door to Hedera. Game logic depends on this interface; the
 * implementation below uses packages/hedera exclusively (AGENTS.md). Keys
 * cross it as DER strings that never leave the server process.
 */
import {
  assessedFees,
  buildTopicMessage,
  buildTransfer,
  closeClients,
  createAccount,
  createClient,
  generateCustodialKey,
  hbarBalance,
  lookupReceipt,
  mirrorTokenBalance,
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
} from '@shark-bluff/hedera';
import type { HederaConfig } from '../config.ts';

/** System accounts the server signs for. */
export type Party = 'operator' | 'house' | 'shark';

export interface ChainResult {
  txId: string;
  status: string;
  ok: boolean;
  latencyMs: number;
}

/** DIAM each system account actually received in a transfer, from its record. */
export interface TransferActual {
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
  readonly operatorId: string;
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
  receipt(txId: string): Promise<ReceiptLookup | null>;
  mirrorTx(txId: string): Promise<{ result: string; entityId: string | null } | null>;
  /** DIAM balances of the system accounts from the mirror node (used at boot). */
  balances(): Promise<{ houseUnits: bigint | null; potUnits: bigint | null; sharkUnits: bigint | null }>;
  /** The Shark's HBAR from a (free) consensus-node balance query: includes the fees it paid. */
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
    };
    this.#keys = { operator: cfg.operator.privateKey, house: cfg.house.privateKey, shark: cfg.shark.privateKey };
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
    return this.cfg.potId;
  }
  get sharkId() {
    return this.cfg.shark.accountId;
  }
  get operatorId() {
    return this.cfg.operator.accountId;
  }

  #accountOf(party: Party): string {
    return party === 'operator' ? this.cfg.operator.accountId : party === 'house' ? this.houseId : this.sharkId;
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
        houseUnits: tokenDelta(result.record, token, this.houseId),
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
    const [houseUnits, potUnits, sharkUnits] = await Promise.all([read(this.houseId), read(this.potId), read(this.sharkId)]);
    return { houseUnits, potUnits, sharkUnits };
  }

  sharkTinybars(): Promise<bigint> {
    return hbarBalance(this.#clients.shark, this.sharkId);
  }

  close(): void {
    closeClients(this.#clients.operator, this.#clients.house, this.#clients.shark);
  }
}

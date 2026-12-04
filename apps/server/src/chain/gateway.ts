/**
 * The server's only door to Hedera. Game logic depends on this interface; the
 * implementation below uses packages/hedera exclusively (AGENTS.md). Keys
 * cross it as DER strings that never leave the server process.
 */
import {
  assessedFees,
  buildTransfer,
  closeClients,
  createAccount,
  createClient,
  generateCustodialKey,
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
  type ReceiptLookup,
} from '@shark-bluff/hedera';
import type { HederaConfig } from '../config.ts';

export interface ChainResult {
  txId: string;
  status: string;
  ok: boolean;
  latencyMs: number;
}

export interface SwapActual {
  /** DIAM HOUSE actually received (after any custom fee). */
  houseUnits: bigint;
  /** DIAM POT actually received. */
  potUnits: bigint;
  /** Custom fees assessed to POT. */
  taxUnits: bigint;
}

export interface ChainGateway {
  readonly network: 'testnet';
  readonly tokenId: string;
  readonly houseId: string;
  readonly potId: string;
  newTxId(payer: 'operator' | 'house'): string;
  newKey(): CustodialKey;
  publicKeyOf(privateKeyDer: string): string;
  /** OPERATOR pays the fee and funds the initial balance; maxAutomaticTokenAssociations = 1 (PRP §5). */
  createAccount(p: {
    txId: string;
    privateKeyDer: string;
    initialTinybars: bigint;
    memo: string;
  }): Promise<ChainResult & { accountId: string | null }>;
  /** One atomic transfer (HBAR leg + DIAM leg) signed by the player; HOUSE pays the fee (PRP §4.1). */
  swap(p: {
    txId: string;
    playerKeyDer: string;
    hbar: Move[];
    token: Move[];
    memo: string;
    record: boolean;
  }): Promise<ChainResult & { actual: SwapActual | null }>;
  receipt(txId: string): Promise<ReceiptLookup | null>;
  mirrorTx(txId: string): Promise<{ result: string; entityId: string | null } | null>;
  /** HOUSE and POT DIAM balances from the mirror node (used at boot). */
  balances(): Promise<{ houseUnits: bigint | null; potUnits: bigint | null }>;
  close(): void;
}

export class HederaGateway implements ChainGateway {
  readonly network = 'testnet' as const;
  readonly #operator: Client;
  readonly #house: Client;

  constructor(private readonly cfg: HederaConfig) {
    this.#operator = createClient('testnet', cfg.operator);
    this.#house = createClient('testnet', cfg.house);
  }

  get tokenId() {
    return this.cfg.tokenId;
  }
  get houseId() {
    return this.cfg.house.accountId;
  }
  get potId() {
    return this.cfg.potId;
  }

  newTxId(payer: 'operator' | 'house'): string {
    return newTransactionId(payer === 'operator' ? this.cfg.operator.accountId : this.cfg.house.accountId);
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
      this.#operator,
      { publicKey: key.publicKey, initialTinybars: p.initialTinybars, maxAutoAssociations: 1, memo: p.memo },
      { txId: p.txId },
    );
    return { txId: result.txId, status: result.status, ok: result.ok, latencyMs: result.latencyMs, accountId: result.accountId };
  }

  async swap(p: { txId: string; playerKeyDer: string; hbar: Move[]; token: Move[]; memo: string; record: boolean }) {
    const tx = buildTransfer({ hbar: p.hbar, token: { tokenId: this.cfg.tokenId, moves: p.token }, memo: p.memo });
    const result = await submit(this.#house, tx, {
      signers: [parsePrivateKey(p.playerKeyDer)],
      record: p.record,
      txId: p.txId,
    });
    let actual: SwapActual | null = null;
    if (result.ok && result.record) {
      const tax = assessedFees(result.record, this.cfg.tokenId)
        .filter((fee) => fee.collector === this.cfg.potId)
        .reduce((sum, fee) => sum + fee.amount, 0n);
      actual = {
        houseUnits: tokenDelta(result.record, this.cfg.tokenId, this.houseId),
        potUnits: tokenDelta(result.record, this.cfg.tokenId, this.cfg.potId),
        taxUnits: tax,
      };
    }
    return { txId: result.txId, status: result.status, ok: result.ok, latencyMs: result.latencyMs, actual };
  }

  receipt(txId: string): Promise<ReceiptLookup | null> {
    return lookupReceipt(this.#house, txId);
  }

  async mirrorTx(txId: string) {
    const entries = await mirrorTransaction(this.cfg.mirrorUrl, txId);
    const main = entries?.find((e) => !e.scheduled) ?? entries?.[0];
    return main ? { result: main.result, entityId: main.entity_id ?? null } : null;
  }

  async balances() {
    const [houseUnits, potUnits] = await Promise.all([
      mirrorTokenBalance(this.cfg.mirrorUrl, this.houseId, this.cfg.tokenId),
      mirrorTokenBalance(this.cfg.mirrorUrl, this.cfg.potId, this.cfg.tokenId),
    ]);
    return { houseUnits, potUnits };
  }

  close(): void {
    closeClients(this.#operator, this.#house);
  }
}

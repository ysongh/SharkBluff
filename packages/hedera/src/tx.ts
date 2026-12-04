import {
  PrecheckStatusError,
  Status,
  TransactionReceiptQuery,
  type Client,
  type PrivateKey,
  type Transaction,
  type TransactionReceipt,
  type TransactionRecord,
} from '@hiero-ledger/sdk';

export interface TxResult {
  /** SDK form, e.g. 0.0.5@1700000000.000000123 */
  txId: string;
  /** 'SUCCESS' or the Hedera status code name */
  status: string;
  ok: boolean;
  /** 'precheck' = rejected by the node before consensus (no fee for a bad payer signature) */
  stage: 'precheck' | 'consensus';
  receipt: TransactionReceipt | null;
  record: TransactionRecord | null;
  /** execute() start → receipt available */
  latencyMs: number;
}

/**
 * Freezes the transaction with the payer's client (if not already frozen),
 * adds the extra signatures, submits it and waits for the receipt.
 * Hedera statuses never throw: failures come back as { ok: false, status }.
 * Network errors (timeouts, unreachable nodes) still throw.
 */
export async function submit(
  client: Client,
  tx: Transaction,
  opts: { signers?: PrivateKey[]; record?: boolean } = {},
): Promise<TxResult> {
  if (!tx.isFrozen()) tx.freezeWith(client);
  for (const key of opts.signers ?? []) await tx.sign(key);

  const started = Date.now();
  let response;
  try {
    response = await tx.execute(client);
  } catch (err) {
    if (err instanceof PrecheckStatusError) {
      return {
        txId: err.transactionId.toString(),
        status: err.status.toString(),
        ok: false,
        stage: 'precheck',
        receipt: null,
        record: null,
        latencyMs: Date.now() - started,
      };
    }
    throw err;
  }

  const receipt = await response.getReceiptQuery().setValidateStatus(false).execute(client);
  const latencyMs = Date.now() - started;
  const ok = receipt.status.toString() === Status.Success.toString();
  const record = opts.record
    ? await response.getRecordQuery().setValidateReceiptStatus(false).execute(client)
    : null;

  return {
    txId: response.transactionId.toString(),
    status: receipt.status.toString(),
    ok,
    stage: 'consensus',
    receipt,
    record,
    latencyMs,
  };
}

/**
 * Status of any transaction by ID (e.g. one the network executed from a schedule).
 * Receipts are kept by consensus nodes for a few minutes; older ones need the mirror node.
 */
export async function receiptStatus(client: Client, txId: string): Promise<string> {
  const receipt = await new TransactionReceiptQuery().setTransactionId(txId).setValidateStatus(false).execute(client);
  return receipt.status.toString();
}

/** Net change of one account's token balance in a record (0n if absent). */
export function tokenDelta(record: TransactionRecord, tokenId: string, accountId: string): bigint {
  const amount = record.tokenTransfers.get(tokenId)?.get(accountId);
  return amount == null ? 0n : BigInt(amount.toString());
}

/** Net change of one account's HBAR balance in a record, in tinybars (0n if absent). */
export function hbarDelta(record: TransactionRecord, accountId: string): bigint {
  let total = 0n;
  for (const transfer of record.transfers) {
    if (transfer.accountId.toString() === accountId) {
      total += BigInt(transfer.amount.toTinybars().toString());
    }
  }
  return total;
}

export interface AssessedFee {
  tokenId: string | null;
  collector: string | null;
  amount: bigint;
  payers: string[];
}

/** Custom fees the network assessed for one token in a record. */
export function assessedFees(record: TransactionRecord, tokenId: string): AssessedFee[] {
  return record.assessedCustomFees
    .filter((fee) => fee.tokenId?.toString() === tokenId)
    .map((fee) => ({
      tokenId: fee.tokenId?.toString() ?? null,
      collector: fee.feeCollectorAccountId?.toString() ?? null,
      amount: BigInt(fee.amount?.toString() ?? '0'),
      payers: (fee.payerAccountIds ?? []).map((id) => id.toString()),
    }));
}

/** Network fee charged to the payer, in tinybars. */
export function feeTinybars(record: TransactionRecord): bigint {
  return BigInt(record.transactionFee.toTinybars().toString());
}

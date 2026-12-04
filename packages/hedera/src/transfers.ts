import { Hbar, TransferTransaction } from '@hiero-ledger/sdk';

/** Negative amount = debit. HBAR in tinybars, tokens in smallest units. */
export interface Move {
  accountId: string;
  amount: bigint;
}

export interface TransferSpec {
  hbar?: Move[];
  token?: { tokenId: string; moves: Move[] };
  memo?: string;
}

/**
 * One atomic TransferTransaction (PRP §4.1: a trade carries the HBAR leg and
 * the token leg together). Each leg must net to zero before custom fees.
 */
export function buildTransfer(spec: TransferSpec): TransferTransaction {
  const tx = new TransferTransaction();
  if (spec.hbar?.length) {
    assertBalanced('HBAR', spec.hbar);
    for (const move of spec.hbar) {
      tx.addHbarTransfer(move.accountId, Hbar.fromTinybars(move.amount.toString()));
    }
  }
  if (spec.token?.moves.length) {
    assertBalanced(`token ${spec.token.tokenId}`, spec.token.moves);
    for (const move of spec.token.moves) {
      tx.addTokenTransfer(spec.token.tokenId, move.accountId, move.amount);
    }
  }
  if (spec.memo) tx.setTransactionMemo(spec.memo);
  return tx;
}

/** One sender paying `each` to every recipient (the payout shape). */
export function fanOut(from: string, to: string[], each: bigint): Move[] {
  return [
    { accountId: from, amount: -each * BigInt(to.length) },
    ...to.map((accountId) => ({ accountId, amount: each })),
  ];
}

function assertBalanced(label: string, moves: Move[]): void {
  const sum = moves.reduce((total, move) => total + move.amount, 0n);
  if (sum !== 0n) throw new Error(`${label} transfers do not net to zero (sum ${sum})`);
}

import {
  AccountBalanceQuery,
  AccountCreateTransaction,
  Hbar,
  type Client,
  type PublicKey,
} from '@hiero-ledger/sdk';
import { submit, type TxResult } from './tx.ts';

export interface AccountCreateParams {
  publicKey: PublicKey;
  initialTinybars: bigint;
  /** PRP §5: players need >= 1 so their first DIAM transfer auto-associates. */
  maxAutoAssociations: number;
  memo?: string;
}

/** Create + fund + association config in one transaction (one tx ID). */
export function buildAccountCreate(p: AccountCreateParams): AccountCreateTransaction {
  return new AccountCreateTransaction()
    .setKeyWithoutAlias(p.publicKey)
    .setInitialBalance(Hbar.fromTinybars(p.initialTinybars.toString()))
    .setMaxAutomaticTokenAssociations(p.maxAutoAssociations)
    .setAccountMemo(p.memo ?? '');
}

export interface AccountCreateResult extends TxResult {
  accountId: string | null;
}

/** The client's operator pays the fee and funds the initial balance. */
export async function createAccount(
  client: Client,
  p: AccountCreateParams,
  opts: { record?: boolean; txId?: string } = {},
): Promise<AccountCreateResult> {
  const result = await submit(client, buildAccountCreate(p), opts);
  return { ...result, accountId: result.receipt?.accountId?.toString() ?? null };
}

/** Free query against consensus nodes (no mirror lag). */
export async function hbarBalance(client: Client, accountId: string): Promise<bigint> {
  const balance = await new AccountBalanceQuery().setAccountId(accountId).execute(client);
  return BigInt(balance.hbars.toTinybars().toString());
}

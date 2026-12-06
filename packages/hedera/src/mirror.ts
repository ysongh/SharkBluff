import { z } from 'zod';
import { fromMirrorTxId, toMirrorTxId } from './links.ts';

/**
 * Mirror node helpers. The mirror lags consensus by a few seconds: callers use
 * it for recovery and cross-checks, never as the source of truth (AGENTS.md).
 */

const TransactionsResponse = z.object({
  transactions: z.array(
    z.object({
      transaction_id: z.string(),
      consensus_timestamp: z.string(),
      result: z.string(),
      name: z.string(),
      entity_id: z.string().nullable().optional(),
      scheduled: z.boolean().optional(),
    }),
  ),
});
export type MirrorTransaction = z.infer<typeof TransactionsResponse>['transactions'][number];

const AccountsResponse = z.object({
  accounts: z.array(z.object({ account: z.string() })),
});

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`mirror node returned ${res.status} for ${new URL(url).pathname}`);
  return res.json();
}

/** All mirror entries for a transaction ID (incl. children), or null if not visible yet. */
export async function mirrorTransaction(
  mirrorUrl: string,
  txId: string,
): Promise<MirrorTransaction[] | null> {
  const body = await getJson(`${mirrorUrl}/transactions/${toMirrorTxId(txId)}`);
  return body == null ? null : TransactionsResponse.parse(body).transactions;
}

const AccountResponse = z.object({
  balance: z.object({ balance: z.union([z.number().int(), z.string().regex(/^\d+$/)]) }),
});

/**
 * An account's HBAR balance in tinybars as the mirror sees it (a few seconds
 * behind consensus), or null if the mirror does not know the account. The
 * network no longer answers AccountBalanceQuery (SDK 2.91 deprecation).
 */
export async function mirrorHbarBalance(mirrorUrl: string, accountId: string): Promise<bigint | null> {
  const body = await getJson(`${mirrorUrl}/accounts/${accountId}`);
  return body == null ? null : BigInt(AccountResponse.parse(body).balance.balance);
}

const AccountTokensResponse = z.object({
  tokens: z.array(z.object({ token_id: z.string(), balance: z.union([z.number(), z.string()]) })),
});

/**
 * An account's balance of one token, in smallest units, as the mirror sees it
 * (a few seconds behind consensus). null if the account is not associated.
 */
export async function mirrorTokenBalance(mirrorUrl: string, accountId: string, tokenId: string): Promise<bigint | null> {
  const body = await getJson(`${mirrorUrl}/accounts/${accountId}/tokens?token.id=${tokenId}`);
  if (body == null) return null;
  const entry = AccountTokensResponse.parse(body).tokens.find((t) => t.token_id === tokenId);
  return entry ? BigInt(entry.balance) : null;
}

/** Accounts whose key is this public key (raw hex). Used to recover after a crash in setup. */
export async function mirrorAccountsByPublicKey(
  mirrorUrl: string,
  publicKeyRawHex: string,
): Promise<string[]> {
  const body = await getJson(`${mirrorUrl}/accounts?account.publickey=${publicKeyRawHex}&limit=5`);
  return body == null ? [] : AccountsResponse.parse(body).accounts.map((a) => a.account);
}

const ScheduleResponse = z.object({
  schedule_id: z.string(),
  executed_timestamp: z.string().nullable().optional(),
  deleted: z.boolean().optional(),
  expiration_time: z.string().nullable().optional(),
});

export interface MirrorSchedule {
  scheduleId: string;
  /** Consensus time the network executed the scheduled transaction, or null while it waits. */
  executedAt: string | null;
  deleted: boolean;
}

/** A schedule's state as the mirror sees it (PRP §4.5 scheduled unfreeze). null if not visible yet. */
export async function mirrorSchedule(mirrorUrl: string, scheduleId: string): Promise<MirrorSchedule | null> {
  const body = await getJson(`${mirrorUrl}/schedules/${scheduleId}`);
  if (body == null) return null;
  const s = ScheduleResponse.parse(body);
  return { scheduleId: s.schedule_id, executedAt: s.executed_timestamp ?? null, deleted: s.deleted ?? false };
}

const AccountTransactionsResponse = z.object({
  transactions: z.array(
    z.object({
      transaction_id: z.string(),
      consensus_timestamp: z.string(),
      result: z.string(),
      scheduled: z.boolean().optional(),
      token_transfers: z
        .array(z.object({ token_id: z.string(), account: z.string(), amount: z.union([z.number(), z.string()]) }))
        .optional(),
    }),
  ),
});

export interface TokenMovement {
  /** SDK form; '?scheduled' for a transaction the network ran from a schedule. */
  txId: string;
  consensusTs: string;
  /** Net change of the account's balance of the token, in smallest units. */
  units: bigint;
}

/** Net token movements of one account per successful transaction in a mirror `/transactions` page. */
export function tokenMovements(body: unknown, accountId: string, tokenId: string): TokenMovement[] {
  const out: TokenMovement[] = [];
  for (const tx of AccountTransactionsResponse.parse(body).transactions) {
    if (tx.result !== 'SUCCESS') continue;
    const units = (tx.token_transfers ?? [])
      .filter((t) => t.token_id === tokenId && t.account === accountId)
      .reduce((sum, t) => sum + BigInt(t.amount), 0n);
    if (units !== 0n) {
      out.push({ txId: fromMirrorTxId(tx.transaction_id, tx.scheduled ?? false), consensusTs: tx.consensus_timestamp, units });
    }
  }
  return out;
}

/**
 * Recent movements of a token in or out of one account, newest first (PRP §5
 * reconciliation: finds transfers the server did not make).
 */
export async function mirrorTokenMovements(
  mirrorUrl: string,
  accountId: string,
  tokenId: string,
  limit = 25,
): Promise<TokenMovement[]> {
  const body = await getJson(`${mirrorUrl}/transactions?account.id=${accountId}&order=desc&limit=${limit}`);
  return body == null ? [] : tokenMovements(body, accountId, tokenId);
}

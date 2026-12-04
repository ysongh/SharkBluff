import { z } from 'zod';
import { toMirrorTxId } from './links.ts';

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

/** Accounts whose key is this public key (raw hex). Used to recover after a crash in setup. */
export async function mirrorAccountsByPublicKey(
  mirrorUrl: string,
  publicKeyRawHex: string,
): Promise<string[]> {
  const body = await getJson(`${mirrorUrl}/accounts?account.publickey=${publicKeyRawHex}&limit=5`);
  return body == null ? [] : AccountsResponse.parse(body).accounts.map((a) => a.account);
}

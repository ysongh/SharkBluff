/**
 * The viem side of the live ENS reads, loaded on demand (it is most of viem's
 * weight in the bundle). Names come from the server's state; every value is
 * read from Sepolia through the Universal Resolver in viem's chain definition.
 */
import type { EnsRecordKey } from '@shark-bluff/core';
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';

/** A public Sepolia RPC by default; VITE_SEPOLIA_RPC_URL must not contain a private API key (it ships in the bundle). */
const client = createPublicClient({
  chain: sepolia,
  transport: http(import.meta.env.VITE_SEPOLIA_RPC_URL || undefined),
  batch: { multicall: true },
});

export async function fetchRecords(name: string, keys: readonly EnsRecordKey[]): Promise<Partial<Record<EnsRecordKey, string | null>>> {
  const normalized = normalize(name);
  const entries = await Promise.all(
    keys.map(async (key) => [key, await client.getEnsText({ name: normalized, key }).catch(() => null)] as const),
  );
  return Object.fromEntries(entries) as Partial<Record<EnsRecordKey, string | null>>;
}

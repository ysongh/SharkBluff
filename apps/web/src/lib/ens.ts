/**
 * Live ENS reads in the browser (PRP §7, AGENTS.md): every name comes from the
 * server's state and every record value is read from Sepolia (ensClient.ts,
 * loaded on first use). Nothing is hard-coded.
 */
import { useEffect, useState } from 'react';
import type { EnsRecordKey } from '@shark-bluff/core';

export type EnsRecordValues = Partial<Record<EnsRecordKey, string | null>>;

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; values: EnsRecordValues }>();

export async function readRecords(name: string, keys: readonly EnsRecordKey[]): Promise<EnsRecordValues> {
  const cacheKey = `${name}|${keys.join(',')}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.values;
  const { fetchRecords } = await import('./ensClient.ts');
  const values = await fetchRecords(name, keys);
  cache.set(cacheKey, { at: Date.now(), values });
  return values;
}

export interface EnsRead {
  values: EnsRecordValues;
  loading: boolean;
  error: string | null;
  readAt: number | null;
}

/** Reads `keys` for `name` live, and again every minute. */
export function useEnsRecords(name: string | null, keys: readonly EnsRecordKey[]): EnsRead {
  const [read, setRead] = useState<EnsRead>({ values: {}, loading: name != null, error: null, readAt: null });
  const keyList = keys.join(',');
  useEffect(() => {
    if (!name) return;
    let cancelled = false;
    const load = () =>
      readRecords(name, keys)
        .then((values) => !cancelled && setRead({ values, loading: false, error: null, readAt: Date.now() }))
        .catch((err: Error) => !cancelled && setRead((r) => ({ ...r, loading: false, error: err.message.split('\n')[0] ?? 'read failed' })));
    void load();
    const timer = setInterval(load, CACHE_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // keyList stands in for keys: the same keys in the same order mean the same read.
  }, [name, keyList]);
  return read;
}

export const ensAppUrl = (name: string): string => `https://sepolia.app.ens.domains/${encodeURIComponent(name)}`;

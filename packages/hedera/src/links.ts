/** Shark Bluff runs on Hedera testnet only (AGENTS.md). */
export type HederaNetwork = 'testnet';

export const TESTNET_MIRROR_URL = 'https://testnet.mirrornode.hedera.com/api/v1';

const HASHSCAN = 'https://hashscan.io';

/**
 * Hashscan accepts transaction IDs in the SDK's '@' form (with nanos), the
 * mirror node's dash form, consensus timestamps and hashes, plus an optional
 * '?scheduled' suffix (checked against the explorer's TransactionLocParser).
 */
export const hashscan = {
  transaction: (network: HederaNetwork, txId: string) => `${HASHSCAN}/${network}/transaction/${txId}`,
  account: (network: HederaNetwork, id: string) => `${HASHSCAN}/${network}/account/${id}`,
  token: (network: HederaNetwork, id: string) => `${HASHSCAN}/${network}/token/${id}`,
  topic: (network: HederaNetwork, id: string) => `${HASHSCAN}/${network}/topic/${id}`,
  schedule: (network: HederaNetwork, id: string) => `${HASHSCAN}/${network}/schedule/${id}`,
};

const SDK_TX_ID = /^(\d+\.\d+\.\d+)@(\d+)\.(\d+)(\?scheduled)?$/;

/** A transaction can only reach consensus within this window after its valid start. */
export const TX_VALID_DURATION_MS = 120_000;

/** Valid-start time of an SDK-form transaction ID, in ms since epoch. */
export function txValidStartMs(txId: string): number {
  const match = SDK_TX_ID.exec(txId);
  if (!match) throw new Error(`not an SDK transaction ID: '${txId}'`);
  return Number(match[2]) * 1000 + Math.floor(Number((match[3] ?? '0').padStart(9, '0')) / 1_000_000);
}

/**
 * Converts the SDK form '0.0.5@1700000000.123' to the mirror REST form
 * '0.0.5-1700000000-000000123' (nanos zero-padded to 9 digits).
 */
export function toMirrorTxId(txId: string): string {
  const match = SDK_TX_ID.exec(txId);
  if (!match) throw new Error(`not an SDK transaction ID: '${txId}'`);
  const [, account, seconds, nanos, scheduled] = match;
  const id = `${account}-${seconds}-${(nanos ?? '0').padStart(9, '0')}`;
  return scheduled ? `${id}?scheduled=true` : id;
}

const MIRROR_TX_ID = /^(\d+\.\d+\.\d+)-(\d+)-(\d+)$/;

/** The mirror REST form '0.0.5-1700000000-000000123' back to the SDK form (scheduled: '?scheduled'). */
export function fromMirrorTxId(mirrorId: string, scheduled = false): string {
  const match = MIRROR_TX_ID.exec(mirrorId);
  if (!match) throw new Error(`not a mirror transaction ID: '${mirrorId}'`);
  const [, account, seconds, nanos] = match;
  return `${account}@${seconds}.${(nanos ?? '0').padStart(9, '0')}${scheduled ? '?scheduled' : ''}`;
}

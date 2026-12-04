/**
 * PRP §4.6 surprise snapshots with commit/reveal:
 * commit = sha256(canonicalJSON({roundId, times, salt})), salt = 32 random bytes (hex).
 * Randomness is passed in, so this module stays pure.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Deterministic JSON: object keys sorted by code unit, no whitespace. Only
 * JSON-safe values are allowed (bigints must be converted to strings first).
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: non-finite number');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported ${typeof value}`);
  }
}

export const sha256Hex = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

export const commitHash = (payload: unknown): string => sha256Hex(canonicalJson(payload));

export interface SnapshotReveal {
  roundId: string;
  /** Absolute snapshot times, ms since epoch, ascending. */
  times: number[];
  /** 32 random bytes as lowercase hex. */
  salt: string;
}

export const isSalt = (salt: string): boolean => /^[0-9a-f]{64}$/.test(salt);

export function snapshotCommit(reveal: SnapshotReveal): string {
  if (!isSalt(reveal.salt)) throw new RangeError('salt must be 32 bytes of lowercase hex');
  return commitHash({ roundId: reveal.roundId, times: reveal.times, salt: reveal.salt });
}

export function verifySnapshotReveal(commit: string, reveal: SnapshotReveal): boolean {
  return isSalt(reveal.salt) && snapshotCommit(reveal) === commit.toLowerCase();
}

/**
 * Draws `count` times uniformly in [0.05, 0.95] × ROUND_SECONDS after round start.
 * `randomInt(n)` must return a uniform integer in [0, n) (crypto.randomInt on the server).
 */
export function drawSnapshotTimes(p: {
  count: number;
  roundStartMs: number;
  roundSeconds: number;
  randomInt: (maxExclusive: number) => number;
}): number[] {
  const lo = p.roundStartMs + 50 * p.roundSeconds;
  const hi = p.roundStartMs + 950 * p.roundSeconds;
  const times: number[] = [];
  for (let n = 0; n < p.count; n += 1) times.push(lo + p.randomInt(hi - lo + 1));
  return times.sort((a, b) => a - b);
}

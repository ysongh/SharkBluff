/** Small server utilities: HTTP errors, a mutex, a rate limiter, wire formatting. */
import { tinybarsToHbar, unitsToDiam } from '@shark-bluff/core';

/** An error with an HTTP status and a stable code. `message` is shown to players. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Serializes async work (one Hedera trade at a time, so each is priced on the latest supply). */
export class Mutex {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(fn);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}

/** Fixed-window counter per key, in memory (one server instance). */
export class RateLimiter {
  readonly #hits = new Map<string, number[]>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  /** Records a hit and reports whether it is allowed. */
  take(key: string, nowMs: number): boolean {
    const recent = (this.#hits.get(key) ?? []).filter((t) => t > nowMs - this.windowMs);
    if (recent.length >= this.limit) {
      this.#hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.#hits.set(key, recent);
    return true;
  }

  /** Gives back the most recent hit (e.g. when the request turned out to be invalid). */
  refund(key: string): void {
    this.#hits.get(key)?.pop();
  }
}

export const diam = (units: bigint): string => unitsToDiam(units);
export const hbar = (tinybars: bigint): string => tinybarsToHbar(tinybars);
/** *_ms values travel as decimal strings (PRP §10). */
export const ms = (value: number | bigint): string => BigInt(value).toString();

/** BIGINT ms from Postgres (bigint) to a JS number; ms timestamps are always safe integers. */
export function toMs(value: bigint | number | null): number | null {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError('timestamp out of range');
  return n;
}

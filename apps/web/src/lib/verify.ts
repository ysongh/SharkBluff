/**
 * The Verify page's checks, run in the browser (PRP §4.6, §4.8, §4.9). They
 * are written from the commitment format, independently of packages/core:
 * the web app imports core types only (AGENTS.md), and a verifier that does
 * not reuse the server's code is a stronger check. apps/web/test/verify.test.ts
 * pins these functions to core's implementation.
 */

/** Deterministic JSON: object keys sorted by UTF-16 code unit, no whitespace, undefined dropped. */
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
      const keys = Object.keys(value as Record<string, unknown>)
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported ${typeof value}`);
  }
}

/** sha256 of the UTF-8 text, lowercase hex (WebCrypto). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const commitOf = (value: unknown): Promise<string> => sha256Hex(canonicalJson(value));

/** [playerId, accountId, pointsMp, units] as posted in `round_payouts`. */
export type PayoutLine = [string, string, string, string];

/** The `round_end` payout hash: sha256(canonicalJSON({roundId, potUnits, lines})). */
export const payoutHashOf = (roundId: string, potUnits: string, lines: PayoutLine[]): Promise<string> =>
  commitOf({ roundId, potUnits, lines });

/**
 * PRP §4.9: each line's units must be floor(pot × points / total points),
 * with the remainder to the first line with the most points.
 */
export function linesMatchSplit(potUnits: bigint, lines: PayoutLine[]): boolean {
  const scored = lines.map(([id, , mp]) => ({ id, points: BigInt(mp) })).filter((l) => l.points > 0n);
  const total = scored.reduce((sum, l) => sum + l.points, 0n);
  const expected = new Map<string, bigint>();
  if (potUnits > 0n && total > 0n) {
    let top = 0;
    scored.forEach((l, n) => {
      expected.set(l.id, (potUnits * l.points) / total);
      if (l.points > scored[top]!.points) top = n;
    });
    const paid = [...expected.values()].reduce((sum, u) => sum + u, 0n);
    const topId = scored[top]!.id;
    expected.set(topId, expected.get(topId)! + potUnits - paid);
  }
  return lines.every(([id, , , units]) => (expected.get(id) ?? 0n) === BigInt(units));
}

export interface MirrorMessage {
  seq: number;
  consensusTs: string;
  /** The message text exactly as it is on the topic. */
  text: string;
}

function decodeBase64(b64: string): string {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Reads a range of the topic straight from the public mirror node, without the
 * game server in between. The mirror is a few seconds behind consensus.
 */
export async function readTopic(mirrorUrl: string, topicId: string, fromSeq: number, toSeq: number): Promise<Map<number, MirrorMessage>> {
  const out = new Map<number, MirrorMessage>();
  const base = new URL(mirrorUrl);
  let next: string | null =
    `${mirrorUrl}/topics/${encodeURIComponent(topicId)}/messages?sequencenumber=gte:${fromSeq}&sequencenumber=lte:${toSeq}&limit=100&order=asc`;
  for (let page = 0; next && page < 50; page += 1) {
    const res = await fetch(next, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`the mirror node answered ${res.status}`);
    const body = (await res.json()) as {
      messages?: Array<{ sequence_number: number; consensus_timestamp: string; message: string }>;
      links?: { next?: string | null };
    };
    for (const m of body.messages ?? []) {
      out.set(m.sequence_number, { seq: m.sequence_number, consensusTs: m.consensus_timestamp, text: decodeBase64(m.message) });
    }
    // links.next is a path on the same host ("/api/v1/topics/..."); never follow it anywhere else.
    next = body.links?.next ? new URL(body.links.next, base.origin).toString() : null;
    if (next && new URL(next).origin !== base.origin) next = null;
  }
  return out;
}

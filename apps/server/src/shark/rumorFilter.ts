/**
 * Rumors are in-game fiction only (AGENTS.md, PRP §6): no real people,
 * companies, tokens, projects, URLs or real-world claims, no harassment, and
 * no naming players. Every rumor passes this filter before it is posted; the
 * LLM mode (Phase 4) adds a self-check on top.
 */
import { RUMOR_MAX_CHARS, RUMOR_PREFIX } from '@shark-bluff/core';

const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|app|gg|co|eth|fi|finance|exchange|ai|dev|me)\b)/i;
const CONTACT = /(^|\s)@\w{2,}|\S+@\S+\.\S+/;
const CONTROL = /[\u0000-\u001f\u007f​-‏‪-‮]/;

/** Real-world names and claims the game's fiction must never touch. */
const REAL_WORLD = [
  'bitcoin', 'btc', 'ethereum', 'ether', 'eth', 'solana', 'sol', 'dogecoin', 'doge', 'xrp', 'ripple', 'cardano',
  'tether', 'usdt', 'usdc', 'hedera', 'hbar', 'hashgraph', 'binance', 'coinbase', 'kraken', 'ftx', 'metamask',
  'sec', 'cftc', 'irs', 'fbi', 'fed', 'federal reserve', 'government', 'president', 'congress', 'senate',
  'elon', 'musk', 'trump', 'biden', 'tesla', 'apple', 'google', 'microsoft', 'amazon', 'meta', 'nvidia',
  'openai', 'anthropic', 'blackrock', 'jpmorgan', 'goldman', 'nasdaq', 'nyse', 'wall street', 'etf',
  'lawsuit', 'arrested', 'hacked', 'exploit', 'bank', 'police', 'court', 'ethglobal', 'ens',
];
const ABUSE = ['idiot', 'stupid', 'loser', 'kill', 'die', 'hate', 'dumb', 'scam', 'fraud', 'moron', 'trash'];

export type RumorCheck = { ok: true; text: string } | { ok: false; reason: string };

const wordRe = (term: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/\s+/g, '\\s+')}($|[^\\p{L}\\p{N}])`, 'iu');

export function checkRumor(raw: string, opts: { handles?: string[] } = {}): RumorCheck {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'empty' };
  if ([...text].length > RUMOR_MAX_CHARS) return { ok: false, reason: `longer than ${RUMOR_MAX_CHARS} characters` };
  if (CONTROL.test(raw)) return { ok: false, reason: 'control characters' };
  if (URL_LIKE.test(text)) return { ok: false, reason: 'links are not allowed' };
  if (CONTACT.test(text)) return { ok: false, reason: 'mentions and addresses are not allowed' };
  for (const term of REAL_WORLD) if (wordRe(term).test(text)) return { ok: false, reason: 'real-world reference' };
  for (const term of ABUSE) if (wordRe(term).test(text)) return { ok: false, reason: 'abusive wording' };
  for (const handle of opts.handles ?? []) {
    if (handle.length >= 2 && wordRe(handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(text)) {
      return { ok: false, reason: 'rumors may not name players' };
    }
  }
  return { ok: true, text: `${RUMOR_PREFIX}${text}` };
}

import { normalizeName } from '@shark-bluff/ens';

/** Names players cannot take: system roles, routes, and the bot namespace (Phase 2). */
export const RESERVED_HANDLES = new Set([
  'admin',
  'api',
  'bot',
  'bots',
  'house',
  'mod',
  'moderator',
  'null',
  'official',
  'operator',
  'play',
  'pot',
  'root',
  'shark',
  'sharkbluff',
  'support',
  'system',
  'treasury',
  'undefined',
  'verify',
  'www',
]);

export const HANDLE_MIN = 2;
export const HANDLE_MAX = 20;

export type HandleCheck = { ok: true; handle: string } | { ok: false; reason: string };

/**
 * PRP §7: handles become `<handle>.<parent>` ENS subnames, so they are
 * normalized with ENSIP-15 and must be a single label. Uniqueness is enforced
 * on the normalized form by the database.
 */
export function checkHandle(raw: string): HandleCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: 'Enter a handle.' };
  let handle: string;
  try {
    handle = normalizeName(trimmed);
  } catch {
    return { ok: false, reason: 'That handle is not a valid ENS name. Try letters, digits and hyphens.' };
  }
  if (handle.includes('.')) return { ok: false, reason: 'A handle is a single name, without dots.' };
  const length = [...handle].length;
  if (length < HANDLE_MIN || length > HANDLE_MAX) {
    return { ok: false, reason: `A handle is ${HANDLE_MIN} to ${HANDLE_MAX} characters long.` };
  }
  if (RESERVED_HANDLES.has(handle) || handle.startsWith('bot-')) {
    return { ok: false, reason: `'${handle}' is reserved. Pick another handle.` };
  }
  return { ok: true, handle };
}

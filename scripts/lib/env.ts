import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
export const ENV_LOCAL = path.join(REPO_ROOT, '.env.local');

/** Loads .env.local into process.env without overriding non-empty variables already set. */
export function loadEnvLocal(): boolean {
  if (!existsSync(ENV_LOCAL)) return false;
  const values = parseEnv(readFileSync(ENV_LOCAL, 'utf8'));
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '' && !process.env[key]) process.env[key] = value;
  }
  return true;
}

/** Names (never values) of variables that are unset or empty. */
export function missingVars(names: readonly string[]): string[] {
  return names.filter((name) => !process.env[name]);
}

/** process.env without empty strings (a copied .env.example has empty values). */
export function cleanEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => !!entry[1]),
  );
}

/**
 * Sets KEY=value lines in .env.local: replaces existing lines, appends new ones,
 * keeps everything else. Written atomically with owner-only permissions (0600).
 * Values are never printed.
 */
export function updateEnvLocal(updates: Record<string, string>, file = ENV_LOCAL): void {
  for (const [key, value] of Object.entries(updates)) {
    if (!/^[A-Z0-9_]+$/.test(key) || /[\s#"'\\]/.test(value)) {
      throw new Error(`refusing to write ${key}: unexpected characters`);
    }
  }
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  const pending = new Map(Object.entries(updates));
  const out = lines.map((line) => {
    const key = /^\s*([A-Z0-9_]+)\s*=/.exec(line)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key);
      pending.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  for (const [key, value] of pending) out.push(`${key}=${value}`);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${out.join('\n')}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  Object.assign(process.env, updates);
}

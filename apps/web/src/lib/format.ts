/** Display-only formatting. Amounts arrive as exact decimal strings; nothing here is settlement math. */
export function short(value: string, decimals = 2): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return n.toLocaleString(undefined, { maximumFractionDigits: decimals });
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const newRequestId = (): string => crypto.randomUUID();

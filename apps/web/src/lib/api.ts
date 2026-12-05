import type { GameState, JoinResponse, LockResult, LockTier, SellPreview, TradeResult, VerifyResponse } from '@shark-bluff/core';

/** Empty in development and behind the Netlify proxy: /api is same-origin, so the session cookie is first-party. */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
  /** True when the request may not have reached the server: retry with the same requestId. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 504;
  }
}

export interface Pending {
  status: 'pending';
  txId: string;
  txUrl: string;
  message: string;
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the game server. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? 'http_error', data?.message ?? `The server answered ${res.status}.`);
  }
  return { status: res.status, data: data as T };
}

export const api = {
  state: () => request<GameState>('GET', '/api/state'),
  join: (handle: string, requestId: string) => request<JoinResponse>('POST', '/api/join', { handle, requestId }),
  buy: (hbar: string, requestId: string) => request<TradeResult | Pending>('POST', '/api/buy', { hbar, requestId }),
  sellPreview: (tokens: string) => request<SellPreview>('POST', '/api/sell', { tokens, dryRun: true }),
  sell: (tokens: string, requestId: string) => request<TradeResult | Pending>('POST', '/api/sell', { tokens, requestId }),
  acceptOffer: (id: string) => request<TradeResult | Pending>('POST', `/api/offers/${encodeURIComponent(id)}/accept`, {}),
  declineOffer: (id: string) => request<{ ok: true }>('POST', `/api/offers/${encodeURIComponent(id)}/decline`, {}),
  lock: (tier: LockTier) => request<LockResult | Pending>('POST', '/api/lock', { tier }),
  verify: (roundId: string) => request<VerifyResponse>('GET', `/api/rounds/${encodeURIComponent(roundId)}/verify`),
};

export const isPending = (r: TradeResult | LockResult | Pending): r is Pending => 'status' in r && r.status === 'pending';

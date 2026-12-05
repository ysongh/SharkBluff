import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { JoinResponse } from '@shark-bluff/core';
import { ApiError, api } from '../lib/api.ts';
import { newRequestId } from '../lib/format.ts';

export function Join({ onJoined, chainConfigured }: { onJoined: (r: JoinResponse) => void; chainConfigured: boolean }) {
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  // One requestId per join attempt: retries after a network error reuse it, so a
  // double click or a retry never creates (or funds) a second account.
  const attempt = useRef(newRequestId());

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [busy]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setSeconds(0);
    setError(null);
    try {
      const { data } = await api.join(handle, attempt.current);
      onJoined(data);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Something went wrong.');
      setError(apiError.message);
      if (!apiError.retryable) attempt.current = newRequestId();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <h1 className="text-4xl font-black tracking-tight text-white">Shark Bluff</h1>
      <p className="mt-2 text-lg text-sky-200">The shark bluffs. Hold, and the sellers pay you.</p>
      <ul className="mt-6 space-y-1 text-sm text-slate-300">
        <li>• Hold DIAM to earn points; the longer you hold, the higher your multiplier.</li>
        <li>• Sellers pay a 20% exit tax into the pot. Holders split it at round end.</li>
        <li>• No wallet needed: we create a Hedera testnet account for you.</li>
      </ul>
      <form onSubmit={submit} className="mt-8 rounded-2xl bg-slate-800/70 p-5 shadow-xl ring-1 ring-white/10">
        <label htmlFor="handle" className="block text-sm font-semibold text-slate-200">
          Pick a handle
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="handle"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            maxLength={40}
            autoComplete="off"
            autoFocus
            disabled={busy}
            placeholder="e.g. diamondhands"
            className="min-w-0 flex-1 rounded-lg bg-slate-900 px-3 py-2 text-white outline-none ring-1 ring-slate-600 focus:ring-sky-400"
          />
          <button
            type="submit"
            disabled={busy || !handle.trim() || !chainConfigured}
            className="rounded-lg bg-sky-500 px-4 py-2 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-400">2–20 characters. It becomes your ENS name later, so it is normalized (lowercase).</p>
        {busy && (
          <p className="mt-3 text-sm text-sky-200" role="status">
            Creating and funding your Hedera testnet account… {seconds}s
          </p>
        )}
        {error && (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {error}
          </p>
        )}
        {!chainConfigured && (
          <p className="mt-3 text-sm text-amber-300">Joining is offline: the server has no Hedera testnet credentials yet.</p>
        )}
      </form>
    </main>
  );
}

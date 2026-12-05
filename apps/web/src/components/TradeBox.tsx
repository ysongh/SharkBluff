import { useRef, useState, type FormEvent } from 'react';
import type { MeState, RoundInfo, SellPreview, TradeResult } from '@shark-bluff/core';
import { ApiError, api, isPending, type Pending } from '../lib/api.ts';
import { newRequestId, short } from '../lib/format.ts';

type Notice = { kind: 'ok' | 'error' | 'pending'; text: string; url?: string };

export function TradeBox({ me, round, taxWaived }: { me: MeState; round: RoundInfo | null; taxWaived: boolean }) {
  const [tab, setTab] = useState<'buy' | 'sell'>('buy');
  const [hbar, setHbar] = useState('1');
  const [tokens, setTokens] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<SellPreview | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // One requestId per trade attempt; a retry after a network error reuses it (no double trade).
  const attempt = useRef(newRequestId());

  async function run(fn: (requestId: string) => Promise<{ data: TradeResult | Pending }>) {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await fn(attempt.current);
      attempt.current = newRequestId();
      if (isPending(data)) setNotice({ kind: 'pending', text: data.message, url: data.txUrl });
      else
        setNotice({
          kind: 'ok',
          text:
            data.kind === 'buy'
              ? `Bought ${short(data.diam)} DIAM for ${short(data.hbar, 6)} HBAR.`
              : `Sold ${short(data.diam)} DIAM for ${short(data.hbar, 6)} HBAR (tax ${data.taxDiam} DIAM, lost ${data.pointsLost} pts).`,
          url: data.txUrl,
        });
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Something went wrong.');
      if (!e.retryable) attempt.current = newRequestId();
      setNotice({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function onBuy(e: FormEvent) {
    e.preventDefault();
    await run((id) => api.buy(hbar, id));
  }

  async function onSell(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      setPreview((await api.sellPreview(tokens)).data);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof ApiError ? err.message : 'Something went wrong.' });
    }
  }

  async function confirmSell() {
    setPreview(null);
    await run((id) => api.sell(tokens, id));
  }

  const held = Number(me.balance.diam);
  // PRP §4.9: after a round ends, buying waits for the next round; selling opens tax-free in the cash-out window.
  const cashout = round?.status === 'cashout';
  const locked = me.locked != null;
  const tabClass = (t: string) =>
    `flex-1 rounded-lg py-2 text-sm font-bold ${tab === t ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`;

  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <div className="flex gap-1 rounded-xl bg-slate-900/60 p-1">
        <button className={tabClass('buy')} onClick={() => setTab('buy')} type="button">
          Buy
        </button>
        <button className={tabClass('sell')} onClick={() => setTab('sell')} type="button">
          Sell
        </button>
      </div>

      {tab === 'buy' ? (
        <form onSubmit={onBuy} className="mt-4 space-y-3">
          <label className="block text-sm text-slate-300">
            Spend HBAR
            <input
              value={hbar}
              onChange={(e) => setHbar(e.target.value)}
              inputMode="decimal"
              className="mt-1 w-full rounded-lg bg-slate-900 px-3 py-2 text-white ring-1 ring-slate-600 focus:outline-none focus:ring-sky-400"
            />
          </label>
          <div className="flex gap-2">
            {['1', '2', '5'].map((v) => (
              <button key={v} type="button" onClick={() => setHbar(v)} className="rounded-md bg-slate-700 px-3 py-1 text-xs text-slate-200">
                {v} HBAR
              </button>
            ))}
          </div>
          <button
            disabled={busy || cashout || locked}
            className="w-full rounded-lg bg-emerald-500 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy ? 'Settling on Hedera…' : cashout ? 'Buying reopens next round' : locked ? 'Locked: frozen on Hedera' : 'Buy DIAM'}
          </button>
        </form>
      ) : (
        <form onSubmit={onSell} className="mt-4 space-y-3">
          <label className="block text-sm text-slate-300">
            Sell DIAM <span className="text-slate-500">(you hold {short(me.balance.diam)})</span>
            <input
              value={tokens}
              onChange={(e) => setTokens(e.target.value)}
              inputMode="decimal"
              className="mt-1 w-full rounded-lg bg-slate-900 px-3 py-2 text-white ring-1 ring-slate-600 focus:outline-none focus:ring-sky-400"
            />
          </label>
          <div className="flex gap-2">
            {[0.25, 0.5, 1].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setTokens((Math.floor(held * f * 100) / 100).toFixed(2))}
                className="rounded-md bg-slate-700 px-3 py-1 text-xs text-slate-200"
              >
                {f === 1 ? 'All' : `${f * 100}%`}
              </button>
            ))}
          </div>
          <button
            disabled={busy || !tokens || locked || (cashout && !taxWaived)}
            className="w-full rounded-lg bg-rose-500 py-2 font-bold text-white hover:bg-rose-400 disabled:opacity-50"
          >
            {busy
              ? 'Settling on Hedera…'
              : locked
                ? 'Locked: frozen on Hedera'
                : cashout
                  ? taxWaived
                    ? 'Sell DIAM tax-free'
                    : 'Cash-out opens in a moment'
                  : 'Sell DIAM'}
          </button>
        </form>
      )}

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`mt-3 text-sm ${notice.kind === 'error' ? 'text-rose-300' : notice.kind === 'pending' ? 'text-amber-300' : 'text-emerald-300'}`}
        >
          {notice.text}{' '}
          {notice.url && (
            <a href={notice.url} target="_blank" rel="noreferrer" className="underline">
              View on Hashscan
            </a>
          )}
        </p>
      )}

      {preview && <ForfeitModal preview={preview} onConfirm={confirmSell} onCancel={() => setPreview(null)} />}
    </section>
  );
}

/** PRP §4.4: show the exact cost before confirming. */
function ForfeitModal({ preview, onConfirm, onCancel }: { preview: SellPreview; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl bg-slate-800 p-5 shadow-2xl ring-1 ring-rose-400/40">
        <h3 className="text-lg font-black text-white">Sell {short(preview.diam)} DIAM?</h3>
        <p className="mt-3 rounded-lg bg-rose-500/10 p-3 text-sm font-semibold text-rose-200">{preview.warning}</p>
        <p className="mt-2 text-sm text-slate-300">You would receive about {short(preview.refundHbar, 6)} HBAR.</p>
        <div className="mt-4 flex gap-2">
          <button onClick={onCancel} className="flex-1 rounded-lg bg-slate-600 py-2 font-bold text-white hover:bg-slate-500">
            Keep holding
          </button>
          <button onClick={onConfirm} className="flex-1 rounded-lg bg-rose-500 py-2 font-bold text-white hover:bg-rose-400">
            Sell anyway
          </button>
        </div>
      </div>
    </div>
  );
}

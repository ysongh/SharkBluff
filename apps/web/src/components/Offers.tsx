import { useEffect, useState } from 'react';
import type { OfferInfo } from '@shark-bluff/core';
import { ApiError, api, isPending } from '../lib/api.ts';
import { clock, short } from '../lib/format.ts';

/** The Shark's offers to this player (PRP §6): accepting sells to the Shark, pays the exit tax and forfeits points. */
export function Offers({ offers, skewMs }: { offers: OfferInfo[]; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; url?: string } | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (offers.length === 0 && !notice) return null;

  async function act(offer: OfferInfo, accept: boolean) {
    setBusy(offer.id);
    setNotice(null);
    try {
      if (accept) {
        const { data } = await api.acceptOffer(offer.id);
        setNotice(
          isPending(data)
            ? { ok: true, text: data.message, url: data.txUrl }
            : { ok: true, text: `Sold ${short(data.diam)} DIAM to the Shark for ${short(data.hbar, 6)} HBAR. You lost ${data.pointsLost} pts.`, url: data.txUrl },
        );
      } else {
        await api.declineOffer(offer.id);
        setNotice({ ok: true, text: 'Offer declined. Diamond hands.' });
      }
    } catch (err) {
      setNotice({ ok: false, text: err instanceof ApiError ? err.message : 'Something went wrong.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl bg-amber-500/10 p-4 ring-1 ring-amber-400/40">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-amber-200">🦈 The Shark wants your DIAM</h2>
      <ul className="mt-2 space-y-2">
        {offers.map((offer) => {
          const left = Number(offer.expiresMs) - (now - skewMs);
          return (
            <li key={offer.id} className="rounded-xl bg-slate-900/60 p-3 text-sm text-slate-200">
              <p>
                {short(offer.diam)} DIAM at <strong>{short(offer.priceHbar, 6)} HBAR</strong> each: you get{' '}
                <strong>{short(offer.totalHbar, 6)} HBAR</strong>. The pot takes {offer.taxDiam} DIAM tax and you lose all your
                unpaid points. Expires in {clock(left)}.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  disabled={busy !== null || left <= 0}
                  onClick={() => act(offer, false)}
                  className="flex-1 rounded-lg bg-slate-600 py-1.5 font-bold text-white hover:bg-slate-500 disabled:opacity-50"
                >
                  Keep holding
                </button>
                <button
                  disabled={busy !== null || left <= 0}
                  onClick={() => act(offer, true)}
                  className="flex-1 rounded-lg bg-amber-500 py-1.5 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy === offer.id ? 'Settling…' : 'Sell to the Shark'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${notice.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
          {notice.text}{' '}
          {notice.url && (
            <a href={notice.url} target="_blank" rel="noreferrer" className="underline">
              View on Hashscan
            </a>
          )}
        </p>
      )}
    </section>
  );
}

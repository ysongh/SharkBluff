import { useEffect, useState } from 'react';
import type { GameState, MeState, TipInfo } from '@shark-bluff/core';
import { clock, short } from '../lib/format.ts';

/** PRP §4.8: only holders at 2x+ streak see this; the plan behind it was committed on HCS before the Shark acted. */
export function TipBanner({ tip }: { tip: TipInfo }) {
  return (
    <section className="mt-4 rounded-2xl bg-emerald-500/15 p-4 text-sm text-emerald-100 ring-1 ring-emerald-400/40" role="status">
      <p className="font-black">🤫 Loyal-holder tip: {tip.text}</p>
      <p className="mt-1 text-xs text-emerald-200/80">
        Only holders with a 2x streak or better see this. The Shark committed this plan's hash on Hedera before acting; the plan
        itself is revealed at {new Date(Number(tip.revealAtMs)).toLocaleTimeString()}, so anyone can check this tip on the Verify page.
      </p>
    </section>
  );
}

/** PRP §4.9: the round's result, this player's share of the pot, and the tax-free cash-out window. */
export function RoundEnd({ state, me, skewMs }: { state: GameState; me: MeState; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const round = state.round;
  if (!round || round.status === 'live') return null;
  const left = round.cashoutEndsMs ? Number(round.cashoutEndsMs) - (now - skewMs) : 0;
  const result = round.result;
  const payout = me.payout?.roundId === round.id ? me.payout : null;
  return (
    <section className="mt-4 rounded-2xl bg-amber-500/10 p-4 text-sm text-slate-200 ring-1 ring-amber-400/40">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-black text-amber-200">🏁 Round {round.id} is over</h2>
        <a href={`/verify/${round.id}`} className="text-sm font-bold text-sky-300 underline">
          Verify this round →
        </a>
      </div>
      {round.status === 'cashout' &&
        (left > 0 ? (
          <p className="mt-2 rounded-lg bg-emerald-500/15 p-2 font-semibold text-emerald-200">
            Tax-free cash-out window: {clock(left)} left. Selling now pays no exit tax and costs no points.
          </p>
        ) : (
          <p className="mt-2 text-amber-200">
            {result?.payoutsDone ? 'Switching the exit tax…' : 'Paying out the pot. The tax-free cash-out window opens right after.'}
          </p>
        ))}
      {result && (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <Stat label="Pot shared" value={`${short(result.potDiam)} DIAM`} />
          <Stat label="Paid out" value={`${result.paid}/${result.winners} players`} />
          <Stat
            label="Shark P&L"
            value={result.sharkPnlHbar == null ? '—' : `${Number(result.sharkPnlHbar) > 0 ? '+' : ''}${short(result.sharkPnlHbar, 4)} HBAR`}
          />
          <Stat label="Payout hash" value={`${result.payoutHash.slice(0, 10)}…`} mono />
        </dl>
      )}
      {payout && (
        <p className="mt-3 font-semibold text-white">
          {payout.status === 'paid' ? (
            <>
              You received <span className="text-amber-300">{short(payout.diam)} DIAM</span> from the pot for {short(payout.points, 1)} points.{' '}
              {payout.txUrl && (
                <a href={payout.txUrl} target="_blank" rel="noreferrer" className="text-sky-300 underline">
                  Payout on Hashscan
                </a>
              )}
            </>
          ) : payout.status === 'none' ? (
            <>Your {short(payout.points, 1)} points were too few for a share of this pot.</>
          ) : payout.status === 'failed' ? (
            <>Your payout transfer failed. It is recorded on the Verify page.</>
          ) : (
            <>Your share of the pot ({short(payout.diam)} DIAM) is being sent…</>
          )}
        </p>
      )}
    </section>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-900/60 p-2">
      <dt className="text-slate-400">{label}</dt>
      <dd className={`text-sm font-bold text-white ${mono ? 'font-mono' : ''}`}>{value}</dd>
    </div>
  );
}

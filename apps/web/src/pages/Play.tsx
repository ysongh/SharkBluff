import { useEffect, useState } from 'react';
import type { GameState, MeState } from '@shark-bluff/core';
import { EnsBadges } from '../components/EnsBadges.tsx';
import { EventsBar } from '../components/EventsBar.tsx';
import { Leaderboard, TradeFeed } from '../components/Leaderboard.tsx';
import { LockPanel } from '../components/LockPanel.tsx';
import { MyPanel } from '../components/MyPanel.tsx';
import { Offers } from '../components/Offers.tsx';
import { PriceChart } from '../components/PriceChart.tsx';
import { RoundEnd, TipBanner } from '../components/RoundEnd.tsx';
import { SharkPanel } from '../components/SharkPanel.tsx';
import { TradeBox } from '../components/TradeBox.tsx';
import { clock, short } from '../lib/format.ts';

export function Play({ state, me, skewMs }: { state: GameState; me: MeState; skewMs: number }) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-white">Shark Bluff</h1>
          <p className="text-sm text-sky-200">The shark bluffs. Hold, and the sellers pay you.</p>
        </div>
        <RoundBadge state={state} skewMs={skewMs} />
      </header>

      <Welcome me={me} ensWrites={state.ens.writes} />
      {me.tip && <TipBanner tip={me.tip} />}
      <RoundEnd state={state} me={me} skewMs={skewMs} />
      <EventsBar events={state.events} skewMs={skewMs} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <PriceChart points={state.chart} market={state.market} />
          {state.shark && <SharkPanel shark={state.shark} />}
          <TradeFeed trades={state.trades} />
        </div>
        <div className="space-y-4">
          <Offers offers={me.offers} skewMs={skewMs} />
          <MyPanel me={me} round={state.round} skewMs={skewMs} />
          <TradeBox me={me} round={state.round} taxWaived={state.market.taxWaived} />
          <LockPanel me={me} state={state} skewMs={skewMs} />
          <Leaderboard rows={state.leaderboard} meId={me.playerId} />
        </div>
      </div>
    </main>
  );
}

/** The join confirmation: handle, Hedera account, initial funding and Hashscan links. */
function Welcome({ me, ensWrites }: { me: MeState; ensWrites: boolean }) {
  return (
    <section className="mt-4 rounded-2xl bg-sky-500/10 p-4 text-sm text-slate-200 ring-1 ring-sky-400/30">
      {me.status === 'ready' ? (
        <p>
          Playing as <strong className="text-white">{me.handle}</strong> · Hedera testnet account{' '}
          {me.accountUrl ? (
            <a href={me.accountUrl} target="_blank" rel="noreferrer" className="font-mono text-sky-300 underline">
              {me.accountId}
            </a>
          ) : (
            me.accountId
          )}{' '}
          funded with <strong>{short(me.startHbar)} HBAR</strong>
          {me.joinTxUrl && (
            <>
              {' '}
              (
              <a href={me.joinTxUrl} target="_blank" rel="noreferrer" className="text-sky-300 underline">
                funding transaction
              </a>
              )
            </>
          )}
          .
        </p>
      ) : null}
      {me.status === 'ready' ? (
        <EnsBadges me={me} writes={ensWrites} />
      ) : (
        <p>
          Creating your Hedera account for <strong>{me.handle}</strong>… The network has not confirmed it yet; this page
          updates by itself.{' '}
          {me.joinTxUrl && (
            <a href={me.joinTxUrl} target="_blank" rel="noreferrer" className="text-sky-300 underline">
              Transaction
            </a>
          )}
        </p>
      )}
    </section>
  );
}

function RoundBadge({ state, skewMs }: { state: GameState; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const round = state.round;
  const left = round ? Number(round.endMs) - (now - skewMs) : 0;
  if (round?.status === 'cashout') {
    const cashout = round.cashoutEndsMs ? Number(round.cashoutEndsMs) - (now - skewMs) : 0;
    return (
      <p className="rounded-full bg-amber-500/20 px-3 py-1 text-sm font-bold text-amber-200">
        Round {round.id} over · {cashout > 0 ? `tax-free cash-out ${clock(cashout)}` : 'settling'}
      </p>
    );
  }
  if (!round || round.status !== 'live' || left <= 0) {
    return (
      <p className="rounded-full bg-slate-700 px-3 py-1 text-xs text-slate-200">
        No round running: trading works, points accrue only during a round
      </p>
    );
  }
  return (
    <p className="rounded-full bg-emerald-500/20 px-3 py-1 text-sm font-bold text-emerald-200">
      Round {round.id} · {clock(left)} left
    </p>
  );
}

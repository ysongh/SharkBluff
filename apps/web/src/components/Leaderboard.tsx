import type { LeaderboardRow, TradeEntry } from '@shark-bluff/core';
import { short } from '../lib/format.ts';

export function Leaderboard({ rows, meId }: { rows: LeaderboardRow[]; meId: string | null }) {
  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Leaderboard</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">Nobody is holding yet. Be first.</p>
      ) : (
        <ol className="mt-3 space-y-1">
          {rows.map((row, i) => (
            <li
              key={row.playerId}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${row.playerId === meId ? 'bg-sky-500/15 ring-1 ring-sky-400/40' : 'bg-slate-900/50'}`}
            >
              <span className="flex items-center gap-2 text-slate-100">
                <span className="w-5 text-right text-slate-500">{i + 1}</span>
                <span className="font-semibold">{row.handle}</span>
                {row.kind === 'bot' && <span className="rounded bg-slate-700 px-1.5 text-[10px] uppercase text-slate-300">bot</span>}
              </span>
              <span className="text-right text-xs text-slate-400">
                <span className="font-bold text-amber-300">{short(row.points, 0)} pts</span> · {short(row.diam)} DIAM · {row.multiplier}x
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function TradeFeed({ trades }: { trades: TradeEntry[] }) {
  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Trades on Hedera</h2>
      {trades.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">No trades yet.</p>
      ) : (
        <ul className="mt-3 space-y-1 text-sm">
          {trades.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/50 px-3 py-2">
              <span className="text-slate-200">
                <span className={t.kind === 'buy' ? 'font-bold text-emerald-300' : 'font-bold text-rose-300'}>
                  {t.kind === 'offer' ? 'sold to the Shark' : t.kind}
                </span>{' '}
                <span className={t.playerId === null ? 'font-semibold text-rose-200' : 'font-semibold'}>
                  {t.playerId === null ? '🦈 Shark' : t.handle}
                </span>{' '}
                {short(t.diam)} DIAM for {short(t.hbar, 4)} HBAR
                {t.kind !== 'buy' && <span className="text-amber-300"> (tax {t.taxDiam})</span>}
              </span>
              <a href={t.txUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-sky-300 underline">
                Hashscan
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import type { SharkInfo } from '@shark-bluff/core';
import { short } from '../lib/format.ts';

const ICON: Record<string, string> = { fund: '💰', plan: '🔒', dump: '📉', buy: '📈', rumor: '🗯️', offer: '🤝', reveal: '🔓', wait: '…' };

/** PRP §6: the Shark is the game's adversary, a bluffing shark. Live PnL and its actions, each with a Hashscan link. */
export function SharkPanel({ shark }: { shark: SharkInfo }) {
  const pnl = Number(shark.pnlHbar);
  return (
    <section className="rounded-2xl bg-rose-950/40 p-4 ring-1 ring-rose-400/30">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-rose-200">🦈 The Shark — your adversary</h2>
        <span className="flex gap-3 text-xs">
          <a href="/shark" className="text-rose-200 underline">
            {shark.ensName ?? 'Profile'}
          </a>
          <a href={shark.accountUrl} target="_blank" rel="noreferrer" className="font-mono text-rose-200 underline">
            {shark.accountId}
          </a>
        </span>
      </div>
      <p className="mt-1 text-xs text-rose-100/70">
        It bluffs: it dumps, spreads in-game rumors and makes tempting offers so you sell. Every plan is committed to Hedera before it acts.
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-slate-900/60 p-2">
          <p className="text-xs text-slate-400">PnL this round</p>
          <p className={`text-lg font-black ${pnl > 0 ? 'text-emerald-300' : pnl < 0 ? 'text-rose-300' : 'text-white'}`}>
            {pnl > 0 ? '+' : ''}
            {short(shark.pnlHbar, 4)} HBAR
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-2">
          <p className="text-xs text-slate-400">DIAM</p>
          <p className="text-lg font-black text-white">{short(shark.diam, 0)}</p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-2">
          <p className="text-xs text-slate-400">HBAR</p>
          <p className="text-lg font-black text-white">{short(shark.hbar, 2)}</p>
        </div>
      </div>
      {shark.feed.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">The Shark is circling…</p>
      ) : (
        <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto text-sm">
          {shark.feed.map((entry) => (
            <li key={entry.id} className="flex items-start justify-between gap-2 rounded-lg bg-slate-900/50 px-3 py-2">
              <span className={entry.kind === 'rumor' ? 'italic text-amber-200' : 'text-slate-200'}>
                <span aria-hidden="true">{ICON[entry.kind] ?? '•'} </span>
                {entry.text}
              </span>
              {entry.txUrl && (
                <a href={entry.txUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-sky-300 underline">
                  Hashscan
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

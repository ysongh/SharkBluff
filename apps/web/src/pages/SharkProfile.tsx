import type { GameState } from '@shark-bluff/core';
import { SHARK_KEYS } from '../lib/badges.ts';
import { ensAppUrl, useEnsRecords } from '../lib/ens.ts';
import { short } from '../lib/format.ts';

const LABELS: Record<(typeof SHARK_KEYS)[number], string> = {
  description: 'Description',
  'com.sharkbluff.role': 'Role',
  'com.sharkbluff.hedera': 'Hedera account',
  'com.sharkbluff.pnl_hbar_total': 'Total PnL (HBAR)',
  'com.sharkbluff.rounds_beat_crowd': 'Rounds it beat the crowd',
  'com.sharkbluff.rounds_lost': 'Rounds it lost',
  'agent-context': 'agent-context (ENSIP-26)',
  'agent-endpoint[web]': 'agent-endpoint[web] (ENSIP-26)',
};

/**
 * PRP §3/§7: `shark.<parent>` with its live reputation records. The name comes
 * from the server's state and every value is read from Sepolia in this browser.
 */
export function SharkProfile({ state }: { state: GameState }) {
  const shark = state.shark;
  const name = shark?.ensName ?? null;
  const read = useEnsRecords(name, SHARK_KEYS);
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 text-slate-200">
      <a href="/" className="text-sm text-sky-300 underline">
        ← Back to the game
      </a>
      <h1 className="mt-2 text-2xl font-black text-white">🦈 The Shark</h1>
      <p className="mt-1 text-sm text-slate-400">
        The game's adversary: an agent with its own Hedera account that bluffs, trades and logs every decision on HCS.
      </p>

      {shark && (
        <section className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Stat label="PnL this round" value={`${short(shark.pnlHbar, 4)} HBAR`} />
          <Stat label="HBAR" value={short(shark.hbar, 2)} />
          <Stat label="DIAM" value={short(shark.diam, 0)} />
          <Stat label="Mode" value={shark.mode === 'llm' ? 'LLM' : 'scripted'} />
        </section>
      )}

      <section className="mt-6 rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-mono text-lg font-bold text-white">{name ?? 'No ENS name on this server'}</h2>
          {name && (
            <a href={ensAppUrl(name)} target="_blank" rel="noreferrer" className="text-sm text-sky-300 underline">
              Open in the ENS app
            </a>
          )}
        </div>
        {name && (
          <p className="mt-1 text-xs text-slate-400">
            Read live from Sepolia ENS just now{read.readAt ? ` (${new Date(read.readAt).toLocaleTimeString()})` : ''}; refreshed
            every minute.{!state.ens.writes && ' This server does not write ENS records, so some may be empty.'}
          </p>
        )}
        {read.error && <p className="mt-2 text-sm text-rose-300">Could not read ENS: {read.error}</p>}
        {name && (
          <dl className="mt-3 space-y-2 text-sm">
            {SHARK_KEYS.map((key) => (
              <div key={key} className="rounded-lg bg-slate-900/60 px-3 py-2">
                <dt className="text-xs text-slate-400">
                  {LABELS[key]} <span className="font-mono text-slate-500">{key}</span>
                </dt>
                <dd className="mt-0.5 break-words text-slate-100">
                  {read.loading ? 'Reading…' : (read.values[key] ?? <span className="text-slate-500">not set yet</span>)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {shark && (
        <p className="mt-4 text-sm">
          Hedera account:{' '}
          <a href={shark.accountUrl} target="_blank" rel="noreferrer" className="font-mono text-sky-300 underline">
            {shark.accountId}
          </a>
          {state.events.topicUrl && (
            <>
              {' '}
              · decisions on{' '}
              <a href={state.events.topicUrl} target="_blank" rel="noreferrer" className="font-mono text-sky-300 underline">
                HCS {state.events.topicId}
              </a>
            </>
          )}
        </p>
      )}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-900/60 p-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-lg font-black text-white">{value}</p>
    </div>
  );
}

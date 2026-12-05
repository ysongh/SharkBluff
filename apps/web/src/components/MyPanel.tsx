import { useEffect, useState } from 'react';
import type { MeState, RoundInfo } from '@shark-bluff/core';
import { clock, short } from '../lib/format.ts';

/** Balance, streak, multiplier and a 1 s points ticker animated locally (PRP §4.3). */
export function MyPanel({ me, round, skewMs }: { me: MeState; round: RoundInfo | null; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const serverNow = now - skewMs;
  const end = round ? Number(round.endMs) : serverNow;
  const elapsed = Math.max(0, Math.min(serverNow, end) - Number(me.pointsAtMs)) / 1000;
  const points = Number(me.points) + Number(me.pointsPerSecond) * elapsed;
  const nextTier = me.streak.nextTierAtMs ? Number(me.streak.nextTierAtMs) - serverNow : null;

  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">My panel</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Stat label="DIAM held" value={short(me.balance.diam)} />
        <Stat label="HBAR" value={short(me.balance.hbar, 4)} />
        <Stat
          label="Streak multiplier"
          value={`${me.streak.multiplier}x`}
          hint={nextTier != null && nextTier > 0 ? `next tier in ${clock(nextTier)}` : me.streak.startMs ? 'top tier' : 'buy to start a streak'}
        />
        <Stat label="Points" value={points.toLocaleString(undefined, { maximumFractionDigits: 1 })} accent />
      </div>
      {me.locked && <p className="mt-3 text-sm text-sky-300">Locked ({me.locked.tier}) until {new Date(Number(me.locked.untilMs)).toLocaleTimeString()}</p>}
    </section>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-900/60 p-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`text-xl font-black ${accent ? 'text-amber-300' : 'text-white'}`}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

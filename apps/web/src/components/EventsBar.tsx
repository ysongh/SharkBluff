import { useEffect, useState } from 'react';
import type { EventsInfo } from '@shark-bluff/core';
import { clock } from '../lib/format.ts';

/** Snapshot commit (PRP §4.6), the open crash window (§4.7) and the HCS topic that logs it all. */
export function EventsBar({ events, skewMs }: { events: EventsInfo; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const crash = events.crash;
  const snap = events.snapshot;
  return (
    <div className="mt-4 space-y-2">
      {crash && (
        <p className="rounded-xl bg-rose-600/30 px-4 py-2 text-sm font-semibold text-rose-100 ring-1 ring-rose-400/50" role="status">
          🌊 Crash! The price fell {crash.dropPct}%. Hold through the next {clock(Number(crash.endsAtMs) - (now - skewMs))} without
          selling to earn a survivor bonus.
        </p>
      )}
      <div className="flex flex-wrap gap-2 text-xs text-slate-300">
        {snap && (
          <span className="rounded-full bg-slate-800 px-3 py-1 ring-1 ring-white/10">
            {snap.revealed
              ? `Snapshots revealed (${snap.fired}/${snap.total} hit)`
              : `Next snapshot: hidden — commit ${snap.commitPrefix}… (${snap.fired}/${snap.total} hit)`}
          </span>
        )}
        {events.topicUrl && (
          <a href={events.topicUrl} target="_blank" rel="noreferrer" className="rounded-full bg-slate-800 px-3 py-1 underline ring-1 ring-white/10">
            Game log on HCS: {events.topicId}
          </a>
        )}
      </div>
    </div>
  );
}

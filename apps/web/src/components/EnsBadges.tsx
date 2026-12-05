import type { MeState } from '@shark-bluff/core';
import { PLAYER_KEYS, playerBadges } from '../lib/badges.ts';
import { ensAppUrl, useEnsRecords } from '../lib/ens.ts';

const STATUS: Record<MeState['ens']['status'], string> = {
  active: 'on ENS',
  pending: 'records on their way to ENS',
  failed: 'ENS write failed',
  'not-configured': 'no ENS on this server',
};

/** The player's subname and badges, read live from Sepolia (PRP §3, §7). */
export function EnsBadges({ me, writes }: { me: MeState; writes: boolean }) {
  const name = me.ens.name;
  const read = useEnsRecords(name && me.ens.status === 'active' ? name : null, PLAYER_KEYS);
  if (!name) return null;
  const badges = playerBadges(read.values);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <a href={ensAppUrl(name)} target="_blank" rel="noreferrer" className="font-mono text-sky-300 underline">
        {name}
      </a>
      <span className={me.ens.status === 'active' ? 'text-emerald-300' : me.ens.status === 'failed' ? 'text-rose-300' : 'text-amber-300'}>
        ({writes || me.ens.status !== 'pending' ? STATUS[me.ens.status] : 'ENS writes are off on this server'})
      </span>
      {me.ensTxUrl && (
        <a href={me.ensTxUrl} target="_blank" rel="noreferrer" className="text-sky-300 underline">
          last ENS update
        </a>
      )}
      {badges.map((b) => (
        <span key={b.label} className="rounded-full bg-slate-800 px-2 py-0.5 text-slate-100 ring-1 ring-white/10" title="Read live from your ENS records">
          {b.icon} {b.label}
        </span>
      ))}
    </div>
  );
}

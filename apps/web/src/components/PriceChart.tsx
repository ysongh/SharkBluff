import type { ChartPoint, MarketInfo } from '@shark-bluff/core';
import { short } from '../lib/format.ts';

const W = 640;
const H = 220;
const PAD = 8;

export function PriceChart({ points, market }: { points: ChartPoint[]; market: MarketInfo }) {
  const prices = points.map((p) => Number(p.priceHbar));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || max * 0.01 || 1;
  const path = points
    .map((p, i) => {
      const x = PAD + (points.length > 1 ? (i / (points.length - 1)) * (W - 2 * PAD) : (W - 2 * PAD) / 2);
      const y = H - PAD - ((Number(p.priceHbar) - min) / span) * (H - 2 * PAD);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">DIAM price</h2>
        <p className="text-2xl font-black text-white">
          {short(market.priceHbar, 6)} <span className="text-sm font-semibold text-slate-400">HBAR</span>
        </p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-48 w-full" role="img" aria-label="DIAM price history">
        <path d={path} fill="none" stroke="#38bdf8" strokeWidth={2.5} strokeLinejoin="round" />
      </svg>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-400">
        <div>
          <dt>Circulating</dt>
          <dd className="text-sm font-semibold text-slate-100">{short(market.circulatingDiam)} DIAM</dd>
        </div>
        <div>
          <dt>{market.taxWaived ? 'Pot (exit tax off: cash-out)' : `Pot (exit tax ${Math.round((market.tax.num / market.tax.den) * 100)}%)`}</dt>
          <dd className="text-sm font-semibold text-amber-300">{short(market.potDiam)} DIAM</dd>
        </div>
        <div>
          <dt>Token</dt>
          <dd className="text-sm font-semibold text-slate-100">
            {market.tokenUrl ? (
              <a href={market.tokenUrl} target="_blank" rel="noreferrer" className="underline decoration-dotted">
                {market.tokenId}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}

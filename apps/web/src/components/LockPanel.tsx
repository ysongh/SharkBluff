import { useEffect, useState, type ReactNode } from 'react';
import type { GameState, LockTier, MeState } from '@shark-bluff/core';
import { ApiError, api, isPending } from '../lib/api.ts';
import { clock, short } from '../lib/format.ts';

type Notice = { ok: boolean; text: string; links?: Array<{ label: string; url: string }> };

/**
 * PRP §4.5: lock S / M / L for a bigger multiplier. The DIAM is frozen on
 * Hedera (you truly cannot sell), and a scheduled transaction unfreezes it at
 * the lock end; both are linked on Hashscan.
 */
export function LockPanel({ me, state, skewMs }: { me: MeState; state: GameState; skewMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const serverNow = now - skewMs;
  const round = state.round;
  const live = round?.status === 'live' && serverNow < Number(round.endMs);
  const lock = me.locked;

  async function take(tier: LockTier) {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await api.lock(tier);
      if (isPending(data)) setNotice({ ok: true, text: data.message, links: [{ label: 'Freeze transaction', url: data.txUrl }] });
      else
        setNotice({
          ok: true,
          text:
            data.unlockMode === 'scheduled'
              ? `Locked ${data.tier}: ${data.multiplier}x points until ${new Date(Number(data.untilMs)).toLocaleTimeString()}. Hedera unfreezes you then by itself.`
              : `Locked ${data.tier}: ${data.multiplier}x points. Scheduling failed, so the server unfreezes you at the end.`,
          links: [
            { label: 'Freeze', url: data.freezeTxUrl },
            ...(data.scheduleUrl ? [{ label: 'Scheduled unfreeze', url: data.scheduleUrl }] : []),
          ],
        });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof ApiError ? err.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl bg-slate-800/70 p-4 ring-1 ring-white/10">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Diamond lock</h2>
      {lock ? (
        <div className="mt-3 space-y-2 text-sm text-slate-200">
          <p className="rounded-lg bg-sky-500/15 p-3 ring-1 ring-sky-400/40">
            🔒 <strong>{lock.tier}</strong> lock: {lock.multiplier}x points.{' '}
            {Number(lock.untilMs) > serverNow ? (
              <>
                Frozen on Hedera for <strong>{clock(Number(lock.untilMs) - serverNow)}</strong>: you cannot sell, so you cannot panic-sell.
              </>
            ) : (
              <>Your lock has ended. Hedera is unfreezing your DIAM…</>
            )}
          </p>
          <p className="flex flex-wrap gap-3 text-xs">
            {lock.freezeTxUrl && <A href={lock.freezeTxUrl}>Freeze tx</A>}
            {lock.scheduleUrl ? (
              <A href={lock.scheduleUrl}>Schedule {lock.scheduleId}</A>
            ) : (
              <span className="text-amber-300">Unfrozen by the server at the end (no schedule)</span>
            )}
            {lock.unfreezeTxUrl && <A href={lock.unfreezeTxUrl}>Unfreeze tx (runs at the end)</A>}
          </p>
        </div>
      ) : live ? (
        <>
          <p className="mt-2 text-xs text-slate-400">
            Freeze your DIAM for a while to multiply your points. While frozen you can neither sell nor receive DIAM. A lock must end{' '}
            {state.rules.cashoutBufferSeconds}s before the round does.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {state.rules.lockTiers.map((t) => {
              const fits = serverNow + t.durationMs <= Number(round!.endMs) - state.rules.cashoutBufferSeconds * 1000;
              const enough = Number(me.balance.diam) >= Number(state.rules.minHoldDiam);
              return (
                <button
                  key={t.tier}
                  type="button"
                  disabled={busy || !fits || !enough}
                  onClick={() => take(t.tier)}
                  title={!enough ? `Hold at least ${state.rules.minHoldDiam} DIAM` : !fits ? 'Too close to the round end' : ''}
                  className="rounded-lg bg-slate-900/70 px-2 py-2 text-center ring-1 ring-sky-400/30 hover:bg-sky-500/10 disabled:opacity-40"
                >
                  <span className="block text-lg font-black text-white">{t.tier}</span>
                  <span className="block text-xs text-slate-300">{clock(t.durationMs)}</span>
                  <span className="block text-xs font-bold text-amber-300">{t.multiplier}x</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-400">Locks open during a live round.</p>
      )}
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${notice.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
          {notice.text}{' '}
          {notice.links?.map((l) => (
            <span key={l.url}>
              <A href={l.url}>{l.label}</A>{' '}
            </span>
          ))}
        </p>
      )}
      {me.balance.diam !== '0' && !lock && live && Number(me.balance.diam) < Number(state.rules.minHoldDiam) && (
        <p className="mt-2 text-xs text-slate-500">Hold at least {short(state.rules.minHoldDiam)} DIAM to lock.</p>
      )}
    </section>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-sky-300 underline">
      {children}
    </a>
  );
}

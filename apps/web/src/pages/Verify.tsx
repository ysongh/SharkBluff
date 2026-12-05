import { useEffect, useState } from 'react';
import type { VerifyMessage, VerifyResponse } from '@shark-bluff/core';
import { ApiError, api } from '../lib/api.ts';
import { clock, short } from '../lib/format.ts';
import { canonicalJson, commitOf, linesMatchSplit, payoutHashOf, readTopic, type PayoutLine } from '../lib/verify.ts';

type Status = 'pass' | 'fail' | 'pending';

interface Check {
  title: string;
  status: Status;
  detail: string;
}

interface Msg extends VerifyMessage {
  /** Where the JSON used for the checks came from. */
  source: 'mirror' | 'server';
}

interface PlanRow {
  planId: string;
  status: Status;
  beforeAction: boolean | null;
  intent: string | null;
  horizonSeconds: number | null;
  note: string | null;
  commitUrl: string | null;
  revealUrl: string | null;
}

interface Report {
  data: VerifyResponse;
  checks: Check[];
  plans: PlanRow[];
  snapshotOffsets: number[];
}

const str = (v: unknown) => (v == null ? '' : String(v));

/**
 * Re-reads the round's HCS messages from the public mirror node, then
 * recomputes every commitment in this browser: the snapshot commit, each Shark
 * plan, and the payout list (hash and pro-rata split).
 */
async function buildReport(data: VerifyResponse): Promise<Report> {
  const seqs = data.messages.filter((m) => m.seq != null).map((m) => Number(m.seq));
  let mirror = new Map<number, { text: string }>();
  let mirrorError: string | null = null;
  if (data.mirrorUrl && data.topicId && seqs.length > 0) {
    try {
      mirror = await readTopic(data.mirrorUrl, data.topicId, Math.min(...seqs), Math.max(...seqs));
    } catch (err) {
      mirrorError = (err as Error).message;
    }
  }
  let matched = 0;
  let mismatched = 0;
  const msgs: Msg[] = data.messages.map((m) => {
    const copy = m.seq != null ? mirror.get(Number(m.seq)) : undefined;
    if (!copy) return { ...m, source: 'server' };
    if (copy.text === canonicalJson(m.json)) matched += 1;
    else mismatched += 1;
    let json = m.json;
    try {
      json = JSON.parse(copy.text) as Record<string, unknown>;
    } catch {
      /* keep the server copy; the mismatch is already counted */
    }
    return { ...m, json, source: 'mirror' };
  });
  const missing = msgs.length - matched - mismatched;
  const checks: Check[] = [
    {
      title: 'The game log on Hedera matches the server',
      status: mismatched > 0 ? 'fail' : matched > 0 && missing === 0 ? 'pass' : 'pending',
      detail: mirrorError
        ? `Could not reach the mirror node (${mirrorError}); the checks below use the server's copy.`
        : `${matched} of ${msgs.length} messages re-read from the public mirror node match the server's copy` +
          (mismatched > 0 ? `; ${mismatched} differ.` : missing > 0 ? `; ${missing} are not on the mirror yet (it lags a few seconds).` : '.'),
    },
  ];

  // Surprise snapshots (PRP §4.6).
  const start = msgs.find((m) => m.type === 'round_start');
  const reveal = msgs.find((m) => m.type === 'snapshot_reveal');
  let snapshotOffsets: number[] = [];
  if (!start) {
    checks.push({ title: 'Surprise snapshots were fixed in advance', status: 'pending', detail: 'No round_start message for this round.' });
  } else if (!reveal) {
    checks.push({
      title: 'Surprise snapshots were fixed in advance',
      status: 'pending',
      detail: `Commit ${str(start.json.snapshotCommit).slice(0, 16)}… is on HCS; the times are revealed when the round ends.`,
    });
  } else {
    const times = reveal.json.times as number[];
    const recomputed = await commitOf({ roundId: reveal.json.roundId, times, salt: reveal.json.salt });
    snapshotOffsets = times.map((t) => t - Number(start.json.startMs));
    checks.push({
      title: 'Surprise snapshots were fixed in advance',
      status: recomputed === start.json.snapshotCommit ? 'pass' : 'fail',
      detail: `sha256 of the revealed times and salt = ${recomputed.slice(0, 16)}…; the commit posted at round start = ${str(start.json.snapshotCommit).slice(0, 16)}….`,
    });
  }

  // Shark plans, which back the loyal-holder tips (PRP §4.8).
  const plans: PlanRow[] = [];
  for (const commit of msgs.filter((m) => m.type === 'shark_plan_commit')) {
    const planId = str(commit.json.planId);
    const planReveal = msgs.find((m) => m.type === 'shark_plan_reveal' && str(m.json.planId) === planId);
    const actions = msgs.filter(
      (m) => (m.type === 'shark_action' || m.type === 'rumor') && str(m.json.planId) === planId && m.json.tool !== 'wait' && m.seq != null,
    );
    const firstAction = actions.length > 0 ? Math.min(...actions.map((m) => Number(m.seq))) : null;
    const plan = planReveal?.json.plan as Record<string, unknown> | undefined;
    let status: Status = 'pending';
    if (plan) status = (await commitOf(plan)) === commit.json.commit ? 'pass' : 'fail';
    plans.push({
      planId,
      status,
      beforeAction: firstAction == null || commit.seq == null ? null : Number(commit.seq) < firstAction,
      intent: plan ? str(plan.intent) : null,
      horizonSeconds: plan ? Number(plan.horizonSeconds) : null,
      note: plan ? str(plan.note) : null,
      commitUrl: commit.txUrl,
      revealUrl: planReveal?.txUrl ?? null,
    });
  }
  const revealed = plans.filter((p) => p.status !== 'pending');
  checks.push({
    title: "The Shark's plans (and so the tips) were honest",
    status: plans.some((p) => p.status === 'fail' || p.beforeAction === false)
      ? 'fail'
      : plans.length > 0 && revealed.length === plans.length
        ? 'pass'
        : 'pending',
    detail:
      plans.length === 0
        ? 'The Shark made no plan this round.'
        : `${revealed.length} of ${plans.length} plans revealed; each reveal must hash to the commit posted before its first action.`,
  });

  // Payouts (PRP §4.9).
  const end = msgs.find((m) => m.type === 'round_end');
  if (!end) {
    checks.push({ title: 'The pot was split fairly', status: 'pending', detail: 'The round has not settled yet.' });
  } else {
    const parts = new Map<number, PayoutLine[]>();
    for (const m of msgs.filter((x) => x.type === 'round_payouts')) parts.set(Number(m.json.part), m.json.lines as PayoutLine[]);
    const lines = [...parts.entries()].sort(([a], [b]) => a - b).flatMap(([, l]) => l);
    const complete = parts.size === Number(end.json.parts);
    const hash = await payoutHashOf(str(end.json.roundId), str(end.json.potUnits), lines);
    const fair = linesMatchSplit(BigInt(str(end.json.potUnits) || '0'), lines);
    const served = data.payouts.lines.map((l): PayoutLine => [l.playerId, l.accountId, l.pointsMp, l.units]);
    checks.push({
      title: 'The payout list on HCS is the one that was hashed',
      status: !complete ? 'pending' : hash === end.json.payoutHash ? 'pass' : 'fail',
      detail: `sha256 of ${lines.length} posted lines = ${hash.slice(0, 16)}…; round_end says ${str(end.json.payoutHash).slice(0, 16)}….`,
    });
    checks.push({
      title: 'The pot was split pro rata by final points',
      status: complete && fair && canonicalJson(served) === canonicalJson(lines) ? 'pass' : complete ? 'fail' : 'pending',
      detail: `${short(str(end.json.potDiam))} DIAM split by points (remainder to the top scorer), recomputed here line by line.`,
    });
  }
  return { data, checks, plans, snapshotOffsets };
}

const ICON: Record<Status, string> = { pass: '✅', fail: '❌', pending: '⏳' };

export function Verify({ roundId }: { roundId: string | null }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!roundId) return;
    let cancelled = false;
    setReport(null);
    setError(null);
    api
      .verify(roundId)
      .then(({ data }) => buildReport(data))
      .then((r) => !cancelled && setReport(r))
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : (err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [roundId]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 text-slate-200">
      <a href="/" className="text-sm text-sky-300 underline">
        ← Back to the game
      </a>
      <h1 className="mt-2 text-2xl font-black text-white">Verify round {roundId ?? '—'}</h1>
      <p className="mt-1 text-sm text-slate-400">
        Everything below is recomputed in your browser from the round's messages on Hedera Consensus Service, read straight from the
        public mirror node. You do not have to trust the game server.
      </p>
      {!roundId && <p className="mt-4">No round has been played yet.</p>}
      {error && <p className="mt-4 text-rose-300">{error}</p>}
      {roundId && !report && !error && <p className="mt-4">Reading Hedera…</p>}
      {report && <ReportView report={report} />}
    </main>
  );
}

function ReportView({ report }: { report: Report }) {
  const { data } = report;
  return (
    <>
      <p className="mt-3 text-sm">
        Round {data.round.id} ({data.round.status}) · {data.messages.length} messages on topic{' '}
        {data.topicUrl ? (
          <a href={data.topicUrl} target="_blank" rel="noreferrer" className="font-mono text-sky-300 underline">
            {data.topicId}
          </a>
        ) : (
          '—'
        )}
      </p>
      <ul className="mt-4 space-y-2">
        {report.checks.map((c) => (
          <li key={c.title} className="rounded-xl bg-slate-800/70 p-3 ring-1 ring-white/10">
            <p className="font-bold text-white">
              {ICON[c.status]} {c.title}
            </p>
            <p className="mt-1 text-xs text-slate-400">{c.detail}</p>
          </li>
        ))}
      </ul>

      {report.snapshotOffsets.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Snapshot times (into the round)</h2>
          <p className="mt-1 text-sm">{report.snapshotOffsets.map((t) => clock(t)).join(' · ')}</p>
        </section>
      )}

      {report.plans.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Shark plans</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {report.plans.map((p) => (
              <li key={p.planId} className="rounded-lg bg-slate-900/50 px-3 py-2">
                {ICON[p.status]} Plan #{p.planId}:{' '}
                {p.intent ? (
                  <>
                    <strong>{p.intent === 'shakeout' ? 'shakeout' : 'real exit'}</strong>, {p.horizonSeconds}s horizon, “{p.note}”
                  </>
                ) : (
                  'not revealed yet'
                )}
                {p.beforeAction != null && <span className="text-slate-400"> · {p.beforeAction ? 'committed before it acted' : 'acted before committing!'}</span>}{' '}
                {p.commitUrl && <Link href={p.commitUrl}>commit</Link>} {p.revealUrl && <Link href={p.revealUrl}>reveal</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.payouts.lines.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Payouts</h2>
          <table className="mt-2 w-full text-left text-sm">
            <thead className="text-xs text-slate-400">
              <tr>
                <th className="py-1">Player</th>
                <th>Points</th>
                <th>DIAM</th>
                <th>Transfer</th>
              </tr>
            </thead>
            <tbody>
              {data.payouts.lines.map((l) => (
                <tr key={l.playerId} className="border-t border-white/5">
                  <td className="py-1">{l.handle}</td>
                  <td>{short((Number(l.pointsMp) / 1000).toString(), 1)}</td>
                  <td>{short((Number(l.units) / 100).toString())}</td>
                  <td>{l.txUrl ? <Link href={l.txUrl}>{l.status}</Link> : l.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function Link({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-sky-300 underline">
      {children}
    </a>
  );
}

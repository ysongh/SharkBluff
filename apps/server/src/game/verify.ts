/**
 * GET /api/rounds/:id/verify (PRP §9): everything the Verify page needs to
 * recompute a round's commitments in the browser: the snapshot commit and its
 * reveal, each Shark plan's commit and reveal, the payout list and its hash,
 * and the round's HCS messages (which the page also re-reads from the public
 * mirror node). Secrets are served only after their reveal is on HCS: the SQL
 * itself returns null for an unrevealed snapshot or plan.
 */
import type { VerifyResponse } from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import { hcsOfRound } from '../db/repos/hcs.ts';
import { payoutLinesOf } from '../db/repos/payouts.ts';
import { revealedSnapshotOf, roundById } from '../db/repos/rounds.ts';
import { plansOfRound } from '../db/repos/sharkPlans.ts';
import { HttpError } from '../lib/util.ts';
import type { GameDeps } from './deps.ts';
import type { StateService } from './state.ts';

export async function buildVerify(d: GameDeps, state: StateService, idText: string): Promise<VerifyResponse> {
  if (!/^\d{1,18}$/.test(idText)) throw new HttpError(404, 'no_round', 'Round not found.');
  const round = await roundById(d.pool, BigInt(idText));
  if (!round) throw new HttpError(404, 'no_round', 'Round not found.');
  const [info, messages, snapshot, plans, payouts] = await Promise.all([
    state.roundInfo(round),
    hcsOfRound(d.pool, round.id),
    revealedSnapshotOf(d.pool, round.id),
    plansOfRound(d.pool, round.id),
    payoutLinesOf(d.pool, round.id),
  ]);
  const chain = d.chain;
  return {
    round: info!,
    topicId: chain?.topicId ?? null,
    topicUrl: chain ? hashscan.topic('testnet', chain.topicId) : null,
    mirrorUrl: chain?.mirrorUrl ?? null,
    snapshot: { commit: round.snapshot_commit, reveal: snapshot },
    plans: plans.map((p) => ({
      planId: p.id.toString(),
      commit: p.commit_hash,
      commitTxId: p.commit_tx_id,
      reveal: p.revealed_plan,
      revealTxId: p.reveal_tx_id,
    })),
    payouts: {
      potUnits: round.pot_units?.toString() ?? null,
      hash: round.payout_hash,
      lines: payouts.map((p) => ({
        playerId: p.player_id.toString(),
        handle: p.handle,
        accountId: p.account_id,
        pointsMp: p.points.toString(),
        units: p.units.toString(),
        status: p.status,
        txId: p.tx_id,
        txUrl: p.tx_id ? hashscan.transaction('testnet', p.tx_id) : null,
      })),
    },
    messages: messages.map((m) => ({
      seq: m.seq?.toString() ?? null,
      type: m.type,
      json: m.json,
      txId: m.tx_id,
      txUrl: hashscan.transaction('testnet', m.tx_id),
      consensusTs: m.consensus_ts,
    })),
  };
}

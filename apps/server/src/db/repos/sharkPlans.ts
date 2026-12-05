import type { SharkPlan } from '@shark-bluff/core';
import type { Db } from '../tx.ts';

export interface PlanRow {
  id: bigint;
  round_id: bigint;
  commit_hash: string;
  created_ms: bigint;
  reveal_at_ms: bigint;
  revealed_ms: bigint | null;
  commit_tx_id: string | null;
}

/** Never includes reveal_json: the plan stays secret until revealed. */
const COLUMNS = 'id, round_id, commit_hash, created_ms, reveal_at_ms, revealed_ms, commit_tx_id';

/** Reserves the plan ID first: the ID is part of the committed plan. */
export async function nextPlanId(db: Db): Promise<bigint> {
  const { rows } = await db.query<{ id: bigint }>(
    `select nextval(pg_get_serial_sequence('sharkbluff.shark_plans', 'id')) as id`,
  );
  return rows[0]!.id;
}

export async function insertPlan(
  db: Db,
  p: { id: bigint; roundId: bigint; commit: string; plan: SharkPlan; revealAtMs: number; commitTxId: string; nowMs: number },
): Promise<void> {
  await db.query(
    `insert into sharkbluff.shark_plans (id, round_id, commit_hash, reveal_json, created_ms, reveal_at_ms, commit_tx_id)
     overriding system value values ($1, $2, $3, $4, $5, $6, $7)`,
    [p.id, p.roundId, p.commit, JSON.stringify(p.plan), p.nowMs, p.revealAtMs, p.commitTxId],
  );
}

/** Plans whose horizon has passed (or all unrevealed ones when `all`), with their secret contents. */
export async function plansToReveal(db: Db, nowMs: number, all = false): Promise<Array<PlanRow & { reveal_json: SharkPlan }>> {
  const { rows } = await db.query<PlanRow & { reveal_json: SharkPlan }>(
    `select ${COLUMNS}, reveal_json from sharkbluff.shark_plans
      where revealed_ms is null and ($2 or reveal_at_ms <= $1) order by id`,
    [nowMs, all],
  );
  return rows;
}

export async function markPlanRevealed(db: Db, id: bigint, nowMs: number, txId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.shark_plans set revealed_ms = $2, reveal_tx_id = $3 where id = $1 and revealed_ms is null',
    [id, nowMs, txId],
  );
  return rowCount === 1;
}

/** A round's plans for the Verify page: a plan's contents only once it has been revealed on HCS. */
export async function plansOfRound(
  db: Db,
  roundId: bigint,
): Promise<Array<PlanRow & { reveal_tx_id: string | null; revealed_plan: SharkPlan | null }>> {
  const { rows } = await db.query<PlanRow & { reveal_tx_id: string | null; revealed_plan: SharkPlan | null }>(
    `select ${COLUMNS}, reveal_tx_id, case when revealed_ms is not null then reveal_json end as revealed_plan
       from sharkbluff.shark_plans where round_id = $1 order by id`,
    [roundId],
  );
  return rows;
}

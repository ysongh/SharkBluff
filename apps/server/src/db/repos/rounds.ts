import type { Db } from '../tx.ts';

export type RoundStatus = 'live' | 'cashout' | 'ended';

export interface RoundRow {
  id: bigint;
  status: RoundStatus;
  start_ms: bigint;
  end_ms: bigint;
  params_json: Record<string, unknown>;
  snapshot_commit: string | null;
  snapshots_fired: number;
  snapshot_revealed_ms: bigint | null;
  /** PRP §4.9: set once final points and the payout list are computed. */
  pot_units: bigint | null;
  payout_hash: string | null;
  payouts_done_ms: bigint | null;
  fee_waived_ms: bigint | null;
  cashout_ends_ms: bigint | null;
  fee_restored_ms: bigint | null;
}

/**
 * The round's planned length in seconds: streak tiers, lock tiers and bonuses
 * are fractions of it. It stays fixed when an admin ends a round early (only
 * end_ms moves back), so tiers never arrive retroactively sooner.
 */
export function roundSecondsOf(round: Pick<RoundRow, 'params_json' | 'start_ms' | 'end_ms'>): number {
  const planned = Number(round.params_json.roundSeconds);
  if (Number.isSafeInteger(planned) && planned > 0) return planned;
  return Math.round((Number(round.end_ms) - Number(round.start_ms)) / 1000);
}

/** Never includes snapshot_reveal_json: it stays secret until the reveal. */
const COLUMNS =
  'id, status, start_ms, end_ms, params_json, snapshot_commit, snapshots_fired, snapshot_revealed_ms, ' +
  'pot_units, payout_hash, payouts_done_ms, fee_waived_ms, cashout_ends_ms, fee_restored_ms';

/** The live or cash-out round, if any (at most one, by a partial unique index). */
export async function openRound(db: Db): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRow>(
    `select ${COLUMNS} from sharkbluff.rounds where status in ('live', 'cashout') limit 1`,
  );
  return rows[0] ?? null;
}

export async function roundById(db: Db, id: bigint, opts: { forUpdate?: boolean } = {}): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRow>(
    `select ${COLUMNS} from sharkbluff.rounds where id = $1${opts.forUpdate ? ' for update' : ''}`,
    [id],
  );
  return rows[0] ?? null;
}

export async function latestRound(db: Db): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRow>(`select ${COLUMNS} from sharkbluff.rounds order by id desc limit 1`);
  return rows[0] ?? null;
}

export async function insertRound(
  db: Db,
  r: { startMs: number; endMs: number; params: Record<string, unknown> },
): Promise<RoundRow> {
  const { rows } = await db.query<RoundRow>(
    `insert into sharkbluff.rounds (status, start_ms, end_ms, params_json) values ('live', $1, $2, $3) returning ${COLUMNS}`,
    [r.startMs, r.endMs, JSON.stringify(r.params)],
  );
  return rows[0]!;
}

/**
 * PRP §4.9: the live round ends and its cash-out phase begins. Accrual stops at
 * end_ms, which moves back to `atMs` when an admin ends the round early.
 */
export async function endRound(db: Db, id: bigint, atMs: number): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRow>(
    `update sharkbluff.rounds set status = 'cashout', end_ms = least(end_ms, greatest($2::bigint, start_ms + 1))
      where id = $1 and status = 'live' returning ${COLUMNS}`,
    [id, atMs],
  );
  return rows[0] ?? null;
}

/** Final points are in `payouts`; the pot and the payout hash are fixed once. */
export async function setRoundResult(db: Db, id: bigint, r: { potUnits: bigint; payoutHash: string }): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.rounds set pot_units = $2, payout_hash = $3 where id = $1 and pot_units is null',
    [id, r.potUnits, r.payoutHash],
  );
  return rowCount === 1;
}

export async function markPayoutsDone(db: Db, id: bigint, atMs: number): Promise<void> {
  await db.query('update sharkbluff.rounds set payouts_done_ms = $2 where id = $1 and payouts_done_ms is null', [id, atMs]);
}

/** The exit tax is cleared on Hedera: the cash-out window runs until `endsMs`. */
export async function markFeeWaived(db: Db, id: bigint, atMs: number, endsMs: number): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.rounds set fee_waived_ms = $2, cashout_ends_ms = $3 where id = $1 and fee_waived_ms is null',
    [id, atMs, endsMs],
  );
  return rowCount === 1;
}

/** The exit tax is back on Hedera: the round is over and the next one may start. */
export async function markFeeRestored(db: Db, id: bigint, atMs: number): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.rounds set fee_restored_ms = $2, status = 'ended' where id = $1 and status = 'cashout'`,
    [id, atMs],
  );
  return rowCount === 1;
}

/** Closes a cash-out phase without a tax-free window (no Hedera, or the fee could not be cleared). */
export async function closeRound(db: Db, id: bigint): Promise<void> {
  await db.query(`update sharkbluff.rounds set status = 'ended' where id = $1 and status = 'cashout'`, [id]);
}

export interface SnapshotSecret {
  roundId: string;
  times: number[];
  salt: string;
}

export async function setSnapshotCommit(db: Db, id: bigint, commit: string, secret: SnapshotSecret): Promise<void> {
  await db.query('update sharkbluff.rounds set snapshot_commit = $2, snapshot_reveal_json = $3 where id = $1', [
    id,
    commit,
    JSON.stringify(secret),
  ]);
}

/** The snapshot reveal, only once it has been revealed on HCS (for the Verify page). */
export async function revealedSnapshotOf(db: Db, id: bigint): Promise<SnapshotSecret | null> {
  const { rows } = await db.query<{ s: SnapshotSecret | null }>(
    `select case when snapshot_revealed_ms is not null then snapshot_reveal_json end as s from sharkbluff.rounds where id = $1`,
    [id],
  );
  return rows[0]?.s ?? null;
}

/** Only for firing snapshots and the round-end reveal. */
export async function snapshotSecretOf(db: Db, id: bigint): Promise<SnapshotSecret | null> {
  const { rows } = await db.query<{ s: SnapshotSecret | null }>(
    'select snapshot_reveal_json as s from sharkbluff.rounds where id = $1',
    [id],
  );
  return rows[0]?.s ?? null;
}

/** Claims snapshot `index` exactly once. */
export async function claimSnapshot(db: Db, id: bigint, index: number): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.rounds set snapshots_fired = $2 + 1 where id = $1 and snapshots_fired = $2',
    [id, index],
  );
  return rowCount === 1;
}

export async function markSnapshotRevealed(db: Db, id: bigint, atMs: number): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.rounds set snapshot_revealed_ms = $2 where id = $1 and snapshot_revealed_ms is null',
    [id, atMs],
  );
  return rowCount === 1;
}

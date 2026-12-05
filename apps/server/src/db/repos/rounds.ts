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
}

/** Never includes snapshot_reveal_json: it stays secret until the reveal. */
const COLUMNS = 'id, status, start_ms, end_ms, params_json, snapshot_commit, snapshots_fired, snapshot_revealed_ms';

/** The live or cash-out round, if any (at most one, by a partial unique index). */
export async function openRound(db: Db): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRow>(
    `select ${COLUMNS} from sharkbluff.rounds where status in ('live', 'cashout') limit 1`,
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

export async function setRoundStatus(db: Db, id: bigint, status: RoundStatus): Promise<void> {
  await db.query('update sharkbluff.rounds set status = $2 where id = $1', [id, status]);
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

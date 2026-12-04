import type { Db } from '../tx.ts';

export type RoundStatus = 'live' | 'cashout' | 'ended';

export interface RoundRow {
  id: bigint;
  status: RoundStatus;
  start_ms: bigint;
  end_ms: bigint;
  params_json: Record<string, unknown>;
}

const COLUMNS = 'id, status, start_ms, end_ms, params_json';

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

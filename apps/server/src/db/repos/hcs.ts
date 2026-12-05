import type { Db } from '../tx.ts';

export interface HcsRow {
  id: bigint;
  round_id: bigint | null;
  seq: bigint | null;
  type: string;
  json: Record<string, unknown>;
  consensus_ts: string | null;
  tx_id: string;
  created_ms: bigint;
}

const COLUMNS = 'id, round_id, seq, type, json, consensus_ts, tx_id, created_ms';

/** Idempotent per transaction ID. */
export async function recordHcs(
  db: Db,
  m: { roundId: bigint | null; seq: string | null; type: string; json: Record<string, unknown>; consensusTs: string | null; txId: string; nowMs: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into sharkbluff.hcs (round_id, seq, type, json, consensus_ts, tx_id, created_ms)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict (tx_id) do nothing`,
    [m.roundId, m.seq, m.type, JSON.stringify(m.json), m.consensusTs, m.txId, m.nowMs],
  );
  return rowCount === 1;
}

/** Newest first. */
export async function recentHcs(db: Db, types: string[], limit: number): Promise<HcsRow[]> {
  const { rows } = await db.query<HcsRow>(
    `select ${COLUMNS} from sharkbluff.hcs where type = any($1::text[]) order by id desc limit $2`,
    [types, limit],
  );
  return rows;
}

export async function hcsOfRound(db: Db, roundId: bigint): Promise<HcsRow[]> {
  const { rows } = await db.query<HcsRow>(`select ${COLUMNS} from sharkbluff.hcs where round_id = $1 order by id`, [roundId]);
  return rows;
}

import type { Db } from '../tx.ts';

export interface SharkRoundRow {
  round_id: bigint;
  start_tinybars: bigint;
  start_units: bigint;
  start_price: bigint;
  baseline_tinybars: bigint;
  end_pnl_tinybars: bigint | null;
  beat_crowd: boolean | null;
}

const COLUMNS = 'round_id, start_tinybars, start_units, start_price, baseline_tinybars, end_pnl_tinybars, beat_crowd';

export async function insertSharkRound(
  db: Db,
  r: { roundId: bigint; tinybars: bigint; units: bigint; price: bigint; baseline: bigint },
): Promise<void> {
  await db.query(
    `insert into sharkbluff.shark_rounds (round_id, start_tinybars, start_units, start_price, baseline_tinybars)
     values ($1, $2, $3, $4, $5) on conflict (round_id) do nothing`,
    [r.roundId, r.tinybars, r.units, r.price, r.baseline],
  );
}

export async function sharkRoundOf(db: Db, roundId: bigint): Promise<SharkRoundRow | null> {
  const { rows } = await db.query<SharkRoundRow>(`select ${COLUMNS} from sharkbluff.shark_rounds where round_id = $1`, [roundId]);
  return rows[0] ?? null;
}

export async function finishSharkRound(db: Db, roundId: bigint, pnl: bigint): Promise<void> {
  await db.query(
    'update sharkbluff.shark_rounds set end_pnl_tinybars = $2, beat_crowd = $3 where round_id = $1 and end_pnl_tinybars is null',
    [roundId, pnl, pnl > 0n],
  );
}

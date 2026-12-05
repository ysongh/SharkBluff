import type { Db } from '../tx.ts';

export interface CrashHolder {
  playerId: string;
  units: string;
}

export interface CrashRow {
  id: bigint;
  round_id: bigint;
  start_ms: bigint;
  closes_at_ms: bigint;
  end_ms: bigint | null;
  drop_pct: string;
  peak_price: bigint;
  start_price: bigint;
  holders_json: CrashHolder[];
  survivors: number | null;
}

const COLUMNS = 'id, round_id, start_ms, closes_at_ms, end_ms, drop_pct, peak_price, start_price, holders_json, survivors';

export async function openCrash(db: Db): Promise<CrashRow | null> {
  const { rows } = await db.query<CrashRow>(`select ${COLUMNS} from sharkbluff.crashes where end_ms is null limit 1`);
  return rows[0] ?? null;
}

export async function lastCrashEndMs(db: Db): Promise<bigint | null> {
  const { rows } = await db.query<{ end_ms: bigint | null }>('select max(end_ms) as end_ms from sharkbluff.crashes');
  return rows[0]?.end_ms ?? null;
}

export async function insertCrash(
  db: Db,
  c: { roundId: bigint; startMs: number; closesAtMs: number; dropPct: string; peak: bigint; price: bigint; holders: CrashHolder[] },
): Promise<CrashRow> {
  const { rows } = await db.query<CrashRow>(
    `insert into sharkbluff.crashes (round_id, start_ms, closes_at_ms, drop_pct, peak_price, start_price, holders_json)
     values ($1, $2, $3, $4, $5, $6, $7) returning ${COLUMNS}`,
    [c.roundId, c.startMs, c.closesAtMs, c.dropPct, c.peak, c.price, JSON.stringify(c.holders)],
  );
  return rows[0]!;
}

/** Closes a crash once; false if it was already closed. */
export async function closeCrash(db: Db, id: bigint, endMs: number, survivors: number): Promise<boolean> {
  const { rowCount } = await db.query(
    'update sharkbluff.crashes set end_ms = $2, survivors = $3 where id = $1 and end_ms is null',
    [id, endMs, survivors],
  );
  return rowCount === 1;
}

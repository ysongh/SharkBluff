import type { Db } from '../tx.ts';

export type PayoutStatus = 'pending' | 'paid' | 'failed' | 'none';

export interface PayoutRow {
  round_id: bigint;
  player_id: bigint;
  /** Final millipoints. */
  points: bigint;
  units: bigint;
  batch: number | null;
  status: PayoutStatus;
  tx_id: string | null;
}

/** With the player's handle and account, for the Verify page and HCS. */
export interface PayoutLineRow extends PayoutRow {
  handle: string;
  account_id: string;
}

const COLUMNS = 'round_id, player_id, points, units, batch, status, tx_id';

export async function insertPayouts(db: Db, rows: Array<Omit<PayoutRow, 'tx_id'>>): Promise<void> {
  for (const r of rows) {
    await db.query(
      `insert into sharkbluff.payouts (round_id, player_id, points, units, batch, status) values ($1, $2, $3, $4, $5, $6)`,
      [r.round_id, r.player_id, r.points, r.units, r.batch, r.status],
    );
  }
}

/** Ascending player ID: the order of the posted payout list. */
export async function payoutLinesOf(db: Db, roundId: bigint): Promise<PayoutLineRow[]> {
  const { rows } = await db.query<PayoutLineRow>(
    `select p.round_id, p.player_id, p.points, p.units, p.batch, p.status, p.tx_id, pl.handle, pl.account_id
       from sharkbluff.payouts p join sharkbluff.players pl on pl.id = p.player_id
      where p.round_id = $1 order by p.player_id`,
    [roundId],
  );
  return rows;
}

export async function payoutBatch(db: Db, roundId: bigint, batch: number, opts: { forUpdate?: boolean } = {}): Promise<PayoutLineRow[]> {
  const { rows } = await db.query<PayoutLineRow>(
    `select p.round_id, p.player_id, p.points, p.units, p.batch, p.status, p.tx_id, pl.handle, pl.account_id
       from sharkbluff.payouts p join sharkbluff.players pl on pl.id = p.player_id
      where p.round_id = $1 and p.batch = $2 order by p.player_id${opts.forUpdate ? ' for update of p' : ''}`,
    [roundId, batch],
  );
  return rows;
}

export async function setBatchStatus(db: Db, roundId: bigint, batch: number, status: 'paid' | 'failed', txId: string | null): Promise<void> {
  await db.query(
    `update sharkbluff.payouts set status = $3, tx_id = coalesce($4, tx_id) where round_id = $1 and batch = $2 and status = 'pending'`,
    [roundId, batch, status, txId],
  );
}

/** Counts for the round result: players sharing the pot (units > 0) and confirmed transfers. */
export async function payoutCounts(db: Db, roundId: bigint): Promise<{ winners: number; paid: number }> {
  const { rows } = await db.query<{ winners: number; paid: number }>(
    `select count(*) filter (where units > 0)::int as winners, count(*) filter (where status = 'paid')::int as paid
       from sharkbluff.payouts where round_id = $1`,
    [roundId],
  );
  return rows[0] ?? { winners: 0, paid: 0 };
}

/** A player's payout in their latest settled round. */
export async function latestPayoutOf(db: Db, playerId: bigint): Promise<PayoutRow | null> {
  const { rows } = await db.query<PayoutRow>(
    `select ${COLUMNS} from sharkbluff.payouts where player_id = $1 order by round_id desc limit 1`,
    [playerId],
  );
  return rows[0] ?? null;
}

import type { Db } from '../tx.ts';

export type OfferStatus = 'open' | 'accepted' | 'declined' | 'expired' | 'failed';

export interface OfferRow {
  id: bigint;
  round_id: bigint;
  player_id: bigint;
  plan_id: bigint | null;
  /** DIAM units. */
  tokens: bigint;
  /** Tinybars per whole DIAM. */
  price: bigint;
  expires_ms: bigint;
  status: OfferStatus;
  tx_id: string | null;
}

const COLUMNS = 'id, round_id, player_id, plan_id, tokens, price, expires_ms, status, tx_id';

export async function insertOffer(
  db: Db,
  o: { roundId: bigint; playerId: bigint; planId: bigint | null; tokens: bigint; price: bigint; expiresMs: number; nowMs: number },
): Promise<OfferRow> {
  const { rows } = await db.query<OfferRow>(
    `insert into sharkbluff.offers (round_id, player_id, plan_id, tokens, price, expires_ms, created_ms)
     values ($1, $2, $3, $4, $5, $6, $7) returning ${COLUMNS}`,
    [o.roundId, o.playerId, o.planId, o.tokens, o.price, o.expiresMs, o.nowMs],
  );
  return rows[0]!;
}

export async function offerById(db: Db, id: bigint, opts: { forUpdate?: boolean } = {}): Promise<OfferRow | null> {
  const { rows } = await db.query<OfferRow>(
    `select ${COLUMNS} from sharkbluff.offers where id = $1${opts.forUpdate ? ' for update' : ''}`,
    [id],
  );
  return rows[0] ?? null;
}

/** How many offers a player got this round (PRP §6: at most 3). */
export async function offerCount(db: Db, roundId: bigint, playerId: bigint): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'select count(*)::int as n from sharkbluff.offers where round_id = $1 and player_id = $2',
    [roundId, playerId],
  );
  return rows[0]?.n ?? 0;
}

export async function openOffersOf(db: Db, playerId: bigint, nowMs: number): Promise<OfferRow[]> {
  const { rows } = await db.query<OfferRow>(
    `select ${COLUMNS} from sharkbluff.offers where player_id = $1 and status = 'open' and expires_ms > $2 order by id`,
    [playerId, nowMs],
  );
  return rows;
}

/** Moves an open offer to a final status; false if it was not open. */
export async function settleOffer(db: Db, id: bigint, status: Exclude<OfferStatus, 'open'>, txId: string | null = null): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.offers set status = $2, tx_id = coalesce($3, tx_id) where id = $1 and status = 'open'`,
    [id, status, txId],
  );
  return rowCount === 1;
}

/** Expires every open offer past its time (or every open offer when `all`); returns the affected players. */
export async function expireOffers(db: Db, nowMs: number, all = false): Promise<bigint[]> {
  const { rows } = await db.query<{ player_id: bigint }>(
    `update sharkbluff.offers set status = 'expired'
      where status = 'open' and ($2 or expires_ms <= $1) returning player_id`,
    [nowMs, all],
  );
  return rows.map((r) => r.player_id);
}

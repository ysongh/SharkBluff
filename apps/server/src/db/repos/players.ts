import type { Db } from '../tx.ts';

export type PlayerKind = 'human' | 'bot';
export type PlayerStatus = 'creating' | 'ready' | 'failed';

/** A player without secrets. enc_key and session_hash are only read by the functions that need them. */
export interface PlayerRow {
  id: bigint;
  handle: string;
  kind: PlayerKind;
  status: PlayerStatus;
  account_id: string | null;
  public_key: string;
  ens_name: string | null;
  start_tinybars: bigint;
}

const COLUMNS = 'id, handle, kind, status, account_id, public_key, ens_name, start_tinybars';

export async function insertPlayer(
  db: Db,
  p: {
    handle: string;
    kind: PlayerKind;
    publicKey: string;
    encKey: string;
    ensName: string | null;
    /** null for bots: they never have a browser session. */
    sessionHash: string | null;
    joinRequestId: string | null;
    startTinybars: bigint;
  },
): Promise<PlayerRow> {
  const { rows } = await db.query<PlayerRow>(
    `insert into sharkbluff.players (handle, kind, public_key, enc_key, ens_name, session_hash, join_request_id, start_tinybars)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${COLUMNS}`,
    [p.handle, p.kind, p.publicKey, p.encKey, p.ensName, p.sessionHash, p.joinRequestId, p.startTinybars],
  );
  return rows[0]!;
}

async function one(db: Db, where: string, value: unknown): Promise<PlayerRow | null> {
  const { rows } = await db.query<PlayerRow>(`select ${COLUMNS} from sharkbluff.players where ${where}`, [value]);
  return rows[0] ?? null;
}

export const playerById = (db: Db, id: bigint) => one(db, 'id = $1', id);
export const playerBySessionHash = (db: Db, hash: string) => one(db, 'session_hash = $1', hash);
export const playerByJoinRequest = (db: Db, requestId: string) => one(db, 'join_request_id = $1', requestId);

export async function setSessionHash(db: Db, id: bigint, hash: string): Promise<void> {
  await db.query('update sharkbluff.players set session_hash = $2 where id = $1', [id, hash]);
}

export async function markPlayerReady(db: Db, id: bigint, accountId: string): Promise<void> {
  await db.query(
    `update sharkbluff.players set status = 'ready', account_id = $2, ready_at = now() where id = $1 and status = 'creating'`,
    [id, accountId],
  );
}

/** Frees the handle (the unique index skips failed rows). */
export async function markPlayerFailed(db: Db, id: bigint): Promise<void> {
  await db.query(`update sharkbluff.players set status = 'failed' where id = $1 and status = 'creating'`, [id]);
}

/** Only for signing: the sealed key and the public key it is bound to. */
export async function sealedKeyOf(db: Db, id: bigint): Promise<{ enc_key: string; public_key: string } | null> {
  const { rows } = await db.query<{ enc_key: string; public_key: string }>(
    'select enc_key, public_key from sharkbluff.players where id = $1',
    [id],
  );
  return rows[0] ?? null;
}

export async function botPlayers(db: Db): Promise<PlayerRow[]> {
  const { rows } = await db.query<PlayerRow>(`select ${COLUMNS} from sharkbluff.players where kind = 'bot' order by id`);
  return rows;
}

export async function readyPlayers(db: Db): Promise<PlayerRow[]> {
  const { rows } = await db.query<PlayerRow>(`select ${COLUMNS} from sharkbluff.players where status = 'ready' order by id`);
  return rows;
}

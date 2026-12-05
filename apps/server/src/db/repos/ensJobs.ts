import type { Db } from '../tx.ts';

export type EnsJobStatus = 'pending' | 'sent' | 'confirmed' | 'failed';

export interface EnsJobRow {
  id: bigint;
  name: string;
  player_id: bigint | null;
  records_json: Record<string, string>;
  status: EnsJobStatus;
  tx_hash: string | null;
  raw_tx: string | null;
  attempts: number;
  error: string | null;
  created_ms: bigint;
  updated_ms: bigint;
}

const COLUMNS = 'id, name, player_id, records_json, status, tx_hash, raw_tx, attempts, error, created_ms, updated_ms';

/** Queues records for a name. A name has at most one pending batch: new records merge into it (later wins). */
export async function enqueueEnsJob(
  db: Db,
  j: { name: string; playerId: bigint | null; records: Record<string, string>; nowMs: number },
): Promise<void> {
  await db.query(
    `insert into sharkbluff.ens_jobs (name, player_id, records_json, created_ms, updated_ms) values ($1, $2, $3, $4, $4)
     on conflict (name) where status = 'pending'
     do update set records_json = sharkbluff.ens_jobs.records_json || excluded.records_json, updated_ms = excluded.updated_ms`,
    [j.name, j.playerId, JSON.stringify(j.records), j.nowMs],
  );
}

/** Jobs whose transaction is out but not confirmed yet. */
export async function sentEnsJobs(db: Db): Promise<EnsJobRow[]> {
  const { rows } = await db.query<EnsJobRow>(`select ${COLUMNS} from sharkbluff.ens_jobs where status = 'sent' order by id`);
  return rows;
}

/** The oldest pending job that is due (a failed attempt waits 30 s per attempt before the next). */
export async function nextEnsJob(db: Db, nowMs: number): Promise<EnsJobRow | null> {
  const { rows } = await db.query<EnsJobRow>(
    `select ${COLUMNS} from sharkbluff.ens_jobs
      where status = 'pending' and updated_ms + attempts * 30000 <= $1 order by id limit 1`,
    [nowMs],
  );
  return rows[0] ?? null;
}

/** Write-ahead: the signed transaction and its hash are stored before it is broadcast. */
export async function markEnsJobSent(db: Db, id: bigint, s: { hash: string; raw: string; nowMs: number }): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.ens_jobs set status = 'sent', tx_hash = $2, raw_tx = $3, attempts = attempts + 1, error = null, updated_ms = $4
      where id = $1 and status = 'pending'`,
    [id, s.hash, s.raw, s.nowMs],
  );
  return rowCount === 1;
}

export async function finishEnsJob(db: Db, id: bigint, f: { status: 'confirmed' | 'failed'; error?: string | null; nowMs: number }): Promise<void> {
  await db.query(
    `update sharkbluff.ens_jobs set status = $2, error = $3, updated_ms = $4 where id = $1 and status in ('pending', 'sent')`,
    [id, f.status, f.error ?? null, f.nowMs],
  );
}

/** A failed attempt to prepare a transaction (nothing was sent); fails the job after `maxAttempts`. */
export async function noteEnsJobAttempt(db: Db, id: bigint, f: { error: string; nowMs: number; maxAttempts: number }): Promise<void> {
  await db.query(
    `update sharkbluff.ens_jobs
        set attempts = attempts + 1, error = $2, updated_ms = $3,
            status = case when attempts + 1 >= $4 then 'failed' else status end
      where id = $1 and status = 'pending'`,
    [id, f.error, f.nowMs, f.maxAttempts],
  );
}

/** The latest job for a name: what the UI reports as the name's state. */
export async function latestEnsJobOf(db: Db, name: string): Promise<EnsJobRow | null> {
  const { rows } = await db.query<EnsJobRow>(`select ${COLUMNS} from sharkbluff.ens_jobs where name = $1 order by id desc limit 1`, [name]);
  return rows[0] ?? null;
}

/** The latest confirmed write for a name (its Etherscan link). */
export async function lastConfirmedEnsJobOf(db: Db, name: string): Promise<EnsJobRow | null> {
  const { rows } = await db.query<EnsJobRow>(
    `select ${COLUMNS} from sharkbluff.ens_jobs where name = $1 and status = 'confirmed' order by id desc limit 1`,
    [name],
  );
  return rows[0] ?? null;
}

/** Ready players with an ENS name and no job yet (joined before ENS writes were configured). */
export async function playersWithoutEnsJob(db: Db): Promise<Array<{ id: bigint; kind: 'human' | 'bot'; ens_name: string; account_id: string }>> {
  const { rows } = await db.query<{ id: bigint; kind: 'human' | 'bot'; ens_name: string; account_id: string }>(
    `select p.id, p.kind, p.ens_name, p.account_id from sharkbluff.players p
      where p.status = 'ready' and p.ens_name is not null and p.account_id is not null
        and not exists (select 1 from sharkbluff.ens_jobs j where j.name = p.ens_name)
      order by p.id`,
  );
  return rows;
}

export interface PlayerStatsRow {
  player_id: bigint;
  ens_name: string;
  best_streak_s: bigint;
  crashes_survived: number;
  rounds_played: number;
  top3_finishes: number;
}

/** PRP §7 player stats across all rounds, for the players who played round `roundId`. */
export async function statsOfRoundPlayers(db: Db, roundId: bigint): Promise<PlayerStatsRow[]> {
  const { rows } = await db.query<PlayerStatsRow>(
    `with players as (
       select s.player_id, p.ens_name from sharkbluff.streaks s join sharkbluff.players p on p.id = s.player_id
        where s.round_id = $1 and p.status = 'ready' and p.ens_name is not null
     ),
     ranked as (
       select s.player_id, s.unpaid_points, rank() over (partition by s.round_id order by s.unpaid_points desc) as place
         from sharkbluff.streaks s join sharkbluff.rounds r on r.id = s.round_id
        where r.pot_units is not null
     )
     select pl.player_id, pl.ens_name,
            coalesce(max(s.best_streak_s), 0) as best_streak_s,
            coalesce(sum(s.crashes_survived), 0)::int as crashes_survived,
            count(s.round_id)::int as rounds_played,
            (select count(*)::int from ranked k where k.player_id = pl.player_id and k.place <= 3 and k.unpaid_points > 0) as top3_finishes
       from players pl join sharkbluff.streaks s on s.player_id = pl.player_id
      group by pl.player_id, pl.ens_name
      order by pl.player_id`,
    [roundId],
  );
  return rows;
}

export async function sharkTotals(db: Db): Promise<{ pnl: bigint; won: number; lost: number }> {
  const { rows } = await db.query<{ pnl: bigint; won: number; lost: number }>(
    `select coalesce(sum(end_pnl_tinybars), 0)::bigint as pnl,
            count(*) filter (where beat_crowd)::int as won,
            count(*) filter (where beat_crowd = false)::int as lost
       from sharkbluff.shark_rounds where end_pnl_tinybars is not null`,
  );
  return rows[0] ?? { pnl: 0n, won: 0, lost: 0 };
}

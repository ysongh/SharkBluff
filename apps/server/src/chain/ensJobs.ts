/**
 * PRP §7 ENS on Sepolia. Joins and round ends queue text records (ens_jobs);
 * this worker sends one resolver multicall per name, one transaction at a
 * time (one signer, one nonce sequence). Each transaction is signed first and
 * its hash stored before it is broadcast, so an uncertain send is resolved
 * from its receipt and the same bytes can be re-broadcast. Joining never waits
 * for ENS: a join only inserts a queue row.
 *
 * Names follow S5 (Phase 0): Sepolia runs ENSv2, and `<label>.<parent>`
 * records live on the parent's resolver, keyed by DNS-encoded name, and resolve
 * through the Universal Resolver by wildcard (VERIFY S5: unproven on testnet).
 */
import {
  SHARK_LABEL,
  playerStatRecords,
  profileRecords,
  sharkStatRecords,
  subname,
  type EnsRecords,
} from '@shark-bluff/core';
import {
  broadcastTx,
  ensPublicClient,
  ensWalletClient,
  etherscanTx,
  findResolver,
  signRecordsTx,
  txStatus,
  type Address,
  type EnsPublicClient,
  type EnsWalletClient,
  type Hex,
} from '@shark-bluff/ens';
import type { EnsWriteConfig } from '../config.ts';
import {
  enqueueEnsJob,
  finishEnsJob,
  lastConfirmedEnsJobOf,
  latestEnsJobOf,
  markEnsJobSent,
  nextEnsJob,
  noteEnsJobAttempt,
  playersWithoutEnsJob,
  sentEnsJobs,
  sharkTotals,
  statsOfRoundPlayers,
} from '../db/repos/ensJobs.ts';
import type { PlayerRow } from '../db/repos/players.ts';
import { errorText, type GameDeps } from '../game/deps.ts';

/** The network side, so the queue logic can be tested without Sepolia. */
export interface EnsWriter {
  /** Simulates, then signs one multicall for `name`. Nothing is sent yet. Throws if the simulation reverts. */
  prepare(name: string, records: Record<string, string>): Promise<{ hash: string; raw: string }>;
  broadcast(raw: string): Promise<void>;
  status(hash: string): Promise<'success' | 'reverted' | null>;
}

const MAX_ATTEMPTS = 5;
/** A sent transaction not mined after this long is broadcast again (same bytes, same hash). */
const REBROADCAST_AFTER_MS = 90_000;
/** After this long it is given up (its nonce was most likely used by another transaction) and its records re-queued. */
const GIVE_UP_AFTER_MS = 600_000;

export class SepoliaEnsWriter implements EnsWriter {
  readonly #public: EnsPublicClient;
  readonly #wallet: EnsWalletClient;
  #resolver: Address | null = null;

  constructor(private readonly cfg: EnsWriteConfig) {
    this.#public = ensPublicClient(cfg.rpcUrl);
    this.#wallet = ensWalletClient(cfg.rpcUrl, cfg.ownerKey);
  }

  /**
   * viem's HTTP errors quote the request URL, and an RPC URL often carries an API
   * key: errors leave this class as one short line with the URL removed.
   */
  async #clean<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const e = err as { shortMessage?: string; message?: string };
      const line = (e.shortMessage ?? e.message ?? String(err)).split('\n')[0]!;
      throw new Error(line.split(this.cfg.rpcUrl).join('<rpc>').slice(0, 200));
    }
  }

  prepare(name: string, records: Record<string, string>) {
    return this.#clean(async () => {
      this.#resolver ??= await findResolver(this.#public, this.cfg.parent);
      const signed = await signRecordsTx({ publicClient: this.#public, walletClient: this.#wallet, resolver: this.#resolver, name, records });
      return { hash: signed.hash, raw: signed.serialized };
    });
  }

  broadcast(raw: string): Promise<void> {
    return this.#clean(async () => {
      await broadcastTx(this.#public, raw as Hex);
    });
  }

  status(hash: string) {
    return this.#clean(() => txStatus(this.#public, hash as Hex));
  }
}

export interface EnsState {
  status: 'active' | 'pending' | 'failed' | 'not-configured';
  txUrl: string | null;
}

export class EnsService {
  #running = false;

  constructor(
    private readonly d: GameDeps,
    private readonly writer: EnsWriter | null,
    private readonly publicBaseUrl: string | null,
  ) {}

  /** Records are written only when the parent name and a writer are configured. */
  get enabled(): boolean {
    return this.writer != null && this.d.ensParentName != null;
  }

  get sharkName(): string | null {
    return this.d.ensParentName ? subname(SHARK_LABEL, this.d.ensParentName) : null;
  }

  async #enqueue(name: string, playerId: bigint | null, records: EnsRecords): Promise<void> {
    if (!this.enabled) return;
    await enqueueEnsJob(this.d.pool, { name, playerId, records: records as Record<string, string>, nowMs: this.d.now() });
  }

  /** At join (account ready): the player's profile records. Only a queue row: the join never waits. */
  async onPlayerReady(player: PlayerRow): Promise<void> {
    if (!player.ens_name || !player.account_id) return;
    await this.#enqueue(
      player.ens_name,
      player.id,
      profileRecords({ role: player.kind === 'bot' ? 'bot' : 'player', hederaAccount: player.account_id, url: this.publicBaseUrl }),
    );
  }

  /** At boot: players who joined before ENS writes were configured get their profile queued. */
  async backfill(): Promise<number> {
    if (!this.enabled) return 0;
    const missing = await playersWithoutEnsJob(this.d.pool);
    for (const p of missing) {
      await this.#enqueue(p.ens_name, p.id, profileRecords({ role: p.kind === 'bot' ? 'bot' : 'player', hederaAccount: p.account_id, url: this.publicBaseUrl }));
    }
    return missing.length;
  }

  /** PRP §7: at round end, every player of the round and the Shark get their updated stats. */
  async onRoundResults(roundId: bigint): Promise<void> {
    if (!this.enabled) return;
    for (const row of await statsOfRoundPlayers(this.d.pool, roundId)) {
      await this.#enqueue(
        row.ens_name,
        row.player_id,
        playerStatRecords({
          bestStreakSeconds: Number(row.best_streak_s),
          crashesSurvived: row.crashes_survived,
          roundsPlayed: row.rounds_played,
          top3Finishes: row.top3_finishes,
        }),
      );
    }
    const shark = this.sharkName;
    if (shark) {
      const totals = await sharkTotals(this.d.pool);
      await this.#enqueue(shark, null, sharkStatRecords({ pnlTinybars: totals.pnl, roundsBeatCrowd: totals.won, roundsLost: totals.lost }));
    }
  }

  async stateOf(name: string | null): Promise<EnsState> {
    if (!name) return { status: 'not-configured', txUrl: null };
    const [latest, confirmed] = await Promise.all([latestEnsJobOf(this.d.pool, name), lastConfirmedEnsJobOf(this.d.pool, name)]);
    const txUrl = confirmed?.tx_hash ? etherscanTx(confirmed.tx_hash as Hex) : null;
    if (!latest) return { status: this.enabled ? 'pending' : 'not-configured', txUrl };
    if (latest.status === 'confirmed') return { status: 'active', txUrl };
    if (latest.status === 'failed') return { status: confirmed ? 'active' : 'failed', txUrl };
    return { status: confirmed ? 'active' : 'pending', txUrl };
  }

  /** The worker (every few seconds): settle the transaction in flight, then send the next name. */
  async tick(nowMs = this.d.now()): Promise<void> {
    const writer = this.writer;
    if (!writer || !this.enabled || this.#running) return;
    this.#running = true;
    try {
      for (const job of await sentEnsJobs(this.d.pool)) {
        const outcome = await writer.status(job.tx_hash!);
        if (outcome === 'success') {
          await finishEnsJob(this.d.pool, job.id, { status: 'confirmed', nowMs });
          this.#changed(job.player_id);
        } else if (outcome === 'reverted') {
          await finishEnsJob(this.d.pool, job.id, { status: 'failed', error: 'reverted', nowMs });
          this.d.log.error({ name: job.name, tx: job.tx_hash }, 'ens: records transaction reverted');
          this.#changed(job.player_id);
        } else if (nowMs - Number(job.updated_ms) > GIVE_UP_AFTER_MS) {
          await finishEnsJob(this.d.pool, job.id, { status: 'failed', error: 'not mined', nowMs });
          await enqueueEnsJob(this.d.pool, { name: job.name, playerId: job.player_id, records: job.records_json, nowMs });
          this.d.log.warn({ name: job.name, tx: job.tx_hash }, 'ens: transaction not mined; records queued again');
        } else {
          if (nowMs - Number(job.updated_ms) > REBROADCAST_AFTER_MS) await writer.broadcast(job.raw_tx!).catch(() => undefined);
          return; // one transaction in flight at a time
        }
      }
      const job = await nextEnsJob(this.d.pool, nowMs);
      if (!job) return;
      let signed;
      try {
        signed = await writer.prepare(job.name, job.records_json);
      } catch (err) {
        await noteEnsJobAttempt(this.d.pool, job.id, { error: errorText(err), nowMs, maxAttempts: MAX_ATTEMPTS });
        this.d.log.warn({ name: job.name, err: errorText(err) }, 'ens: could not prepare the records transaction (simulation or RPC); will retry');
        this.#changed(job.player_id);
        return;
      }
      if (!(await markEnsJobSent(this.d.pool, job.id, { hash: signed.hash, raw: signed.raw, nowMs }))) return;
      try {
        await writer.broadcast(signed.raw);
      } catch (err) {
        // The outcome is uncertain; the stored hash is checked on the next tick and the bytes re-broadcast if needed.
        this.d.log.warn({ name: job.name, tx: signed.hash, err: errorText(err) }, 'ens: broadcast failed; will check the receipt');
      }
      this.#changed(job.player_id);
    } catch (err) {
      this.d.log.warn({ err: errorText(err) }, 'ens: worker step failed; will retry');
    } finally {
      this.#running = false;
    }
  }

  #changed(playerId: bigint | null): void {
    this.d.bus.publish(playerId != null ? { players: [playerId] } : { shark: true });
  }
}

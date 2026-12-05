/**
 * Wallet-free onboarding (PRP §3.1, §5): a handle becomes a custodial Hedera
 * testnet account funded with START_HBAR. Bots (PRP §4.10) are provisioned
 * the same way, without a session. Order of operations:
 *   1. one DB transaction stores the player, the sealed key and the
 *      account_create operation with its transaction ID (write-ahead);
 *   2. the AccountCreate is submitted with exactly that transaction ID;
 *   3. a second DB transaction records the outcome.
 * If step 2's outcome is unknown, Recovery finishes it from the receipt or mirror.
 */
import type { JoinResponse } from '@shark-bluff/core';
import { z } from 'zod';
import { finishOp, insertOp } from '../db/repos/chainOps.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import {
  insertPlayer,
  markPlayerFailed,
  markPlayerReady,
  playerByJoinRequest,
  playerById,
  playerBySessionHash,
  setSessionHash,
  type PlayerKind,
  type PlayerRow,
} from '../db/repos/players.ts';
import { insertPosition } from '../db/repos/positions.ts';
import { uniqueViolation, withTx } from '../db/tx.ts';
import { checkHandle } from '../handles.ts';
import { HttpError, RateLimiter } from '../lib/util.ts';
import { playerKeyAad } from '../security/crypto.ts';
import { hashToken, newSessionToken } from '../security/session.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { StateService } from './state.ts';

const JoinBody = z.object({
  handle: z.string().max(100),
  requestId: z.uuid().optional(),
});

export interface JoinOutcome {
  httpStatus: 200 | 202;
  body: JoinResponse;
  /** A new session token to set as a cookie, or null to keep the current one. */
  sessionToken: string | null;
}

export class JoinService {
  readonly #inflight = new Map<string, Promise<JoinOutcome>>();
  /** Runs once a player's account is confirmed (ENS profile records are queued here, PRP §7). */
  readonly #onReady: Array<(player: PlayerRow) => Promise<void>> = [];
  readonly #perIp: RateLimiter;
  readonly #global: RateLimiter;

  constructor(
    private readonly d: GameDeps,
    private readonly state: StateService,
    limits: { perIp: number; global: number; windowMs: number },
  ) {
    this.#perIp = new RateLimiter(limits.perIp, limits.windowMs);
    this.#global = new RateLimiter(limits.global, limits.windowMs);
  }

  async join(input: { body: unknown; ip: string; sessionToken: string | null }): Promise<JoinOutcome> {
    const started = this.d.now();

    // Already joined in this browser: return that player, create nothing.
    if (input.sessionToken) {
      const current = await playerBySessionHash(this.d.pool, hashToken(input.sessionToken));
      if (current && current.status !== 'failed') return this.#respond(current, started, null);
    }

    const parsed = JoinBody.safeParse(input.body);
    if (!parsed.success) throw new HttpError(400, 'bad_request', 'Send a JSON body with a handle.');
    const check = checkHandle(parsed.data.handle);
    if (!check.ok) throw new HttpError(400, 'invalid_handle', check.reason);
    this.#requireChain();

    // A repeated click or a retry of the same attempt shares one account creation.
    const requestId = parsed.data.requestId ?? null;
    if (!requestId) return this.#create(check.handle, null, input.ip, started);
    const running = this.#inflight.get(requestId);
    if (running) return running;
    const attempt = this.#create(check.handle, requestId, input.ip, started).finally(() => {
      this.#inflight.delete(requestId);
    });
    this.#inflight.set(requestId, attempt);
    return attempt;
  }

  /** A custodial bot player (no session, no rate limit), labeled 'bot' everywhere. */
  async createBot(handle: string): Promise<PlayerRow> {
    this.#requireChain();
    return this.#provision({ handle, kind: 'bot', sessionHash: null, requestId: null });
  }

  async #create(handle: string, requestId: string | null, ip: string, started: number): Promise<JoinOutcome> {
    // The same attempt seen before (e.g. a retry after a timeout): reissue the session.
    if (requestId) {
      const prior = await playerByJoinRequest(this.d.pool, requestId);
      if (prior) {
        if (prior.status === 'failed') throw new HttpError(409, 'join_failed', 'That join attempt failed. Please try again.');
        const session = newSessionToken();
        await setSessionHash(this.d.pool, prior.id, session.hash);
        return this.#respond(prior, started, session.token);
      }
    }

    // Only attempts that will create and fund an account count against the limits.
    const now = this.d.now();
    if (!this.#perIp.take(ip, now)) {
      throw new HttpError(429, 'rate_limited', 'Too many joins from this network. Please wait a few minutes.');
    }
    if (!this.#global.take('all', now)) {
      this.#perIp.refund(ip);
      throw new HttpError(429, 'rate_limited', 'The game is getting a lot of new players. Please try again in a few minutes.');
    }

    const session = newSessionToken();
    let player: PlayerRow;
    try {
      player = await this.#provision({ handle, kind: 'human', sessionHash: session.hash, requestId });
    } catch (err) {
      if (err instanceof HttpError && (err.code === 'handle_taken' || err.code === 'duplicate_request')) {
        this.#perIp.refund(ip);
        this.#global.refund('all');
      }
      throw err;
    }
    return this.#respond(player, started, session.token);
  }

  /** Write-ahead, submit, record. Returns the player: ready, or still creating if the outcome is unknown. */
  async #provision(p: { handle: string; kind: PlayerKind; sessionHash: string | null; requestId: string | null }): Promise<PlayerRow> {
    const chain = this.d.chain!;
    const keybox = this.d.keybox!;
    const key = chain.newKey();
    const sealed = keybox.seal(key.privateKeyDer, playerKeyAad(key.publicKeyRaw));
    const txId = chain.newTxId('operator');
    const startTinybars = this.d.game.startTinybars;
    const ensName = this.d.ensParentName ? `${p.handle}.${this.d.ensParentName}` : null;

    let player: PlayerRow;
    let opId: bigint;
    try {
      ({ player, opId } = await withTx(this.d.pool, async (client) => {
        const created = await insertPlayer(client, {
          handle: p.handle,
          kind: p.kind,
          publicKey: key.publicKeyRaw,
          encKey: sealed,
          ensName,
          sessionHash: p.sessionHash,
          joinRequestId: p.requestId,
          startTinybars,
        });
        const id = await insertOp(client, {
          kind: 'account_create',
          playerId: created.id,
          txId,
          requestId: null,
          request: { startTinybars: startTinybars.toString(), publicKey: key.publicKeyRaw },
          nowMs: this.d.now(),
        });
        return { player: created, opId: id };
      }));
    } catch (err) {
      const constraint = uniqueViolation(err);
      if (constraint === 'players_handle_live_key') {
        throw new HttpError(409, 'handle_taken', `'${p.handle}' is taken. Pick another handle.`);
      }
      if (constraint === 'players_join_request_id_key') {
        throw new HttpError(409, 'duplicate_request', 'This join is already being processed. Reload the page.');
      }
      throw err;
    }

    let result;
    try {
      result = await chain.createAccount({
        txId,
        privateKeyDer: key.privateKeyDer,
        initialTinybars: startTinybars,
        memo: `sharkbluff ${p.kind === 'bot' ? 'bot' : 'player'} ${p.handle}`,
      });
    } catch (err) {
      // Submitted or not, we cannot tell: Recovery resolves it from the receipt or the mirror.
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      this.d.log.warn({ txId, err: errorText(err) }, 'join: account creation outcome unknown');
      return player;
    }

    if (!result.ok || !result.accountId) {
      await this.fail(player.id, opId, result.status);
      throw new HttpError(502, 'hedera_rejected', `Hedera rejected the account creation (${result.status}). Please try again.`);
    }

    await this.finalize(player.id, opId, txId, result.accountId, result.latencyMs);
    this.d.log.info({ txId, accountId: result.accountId, hederaMs: result.latencyMs, kind: p.kind }, 'join: account created');
    return (await playerById(this.d.pool, player.id))!;
  }

  /** Records a successful AccountCreate once (also called by Recovery). */
  async finalize(playerId: bigint, opId: bigint, txId: string, accountId: string, latencyMs: number | null): Promise<void> {
    const now = this.d.now();
    const applied = await withTx(this.d.pool, async (client) => {
      const finished = await finishOp(client, opId, {
        status: 'success',
        result: { accountId, latencyMs },
        nowMs: now,
      });
      if (!finished) return false;
      await markPlayerReady(client, playerId, accountId);
      const player = (await playerById(client, playerId))!;
      await insertPosition(client, playerId, player.start_tinybars, now);
      await recordLedger(client, {
        tsMs: now,
        txId,
        kind: 'join',
        playerId,
        tokenUnits: 0n,
        tinybars: player.start_tinybars,
        feeUnits: 0n,
        json: { accountId, latencyMs },
      });
      return true;
    });
    if (!applied) return;
    this.d.bus.publish({ leaderboard: true, players: [playerId] });
    const player = await playerById(this.d.pool, playerId);
    for (const hook of this.#onReady) {
      if (player) await hook(player).catch((err) => this.d.log.warn({ err: errorText(err) }, 'join: ready hook failed'));
    }
  }

  onReady(hook: (player: PlayerRow) => Promise<void>): void {
    this.#onReady.push(hook);
  }

  /** Marks an account creation that definitively failed (also called by Recovery). */
  async fail(playerId: bigint, opId: bigint, reason: string): Promise<void> {
    await withTx(this.d.pool, async (client) => {
      await finishOp(client, opId, { status: 'failed', error: reason, nowMs: this.d.now() });
      await markPlayerFailed(client, playerId);
    });
  }

  #requireChain(): void {
    if (!this.d.chain || !this.d.keybox) {
      throw new HttpError(503, 'chain_unavailable', 'Joining is unavailable: Hedera is not configured on this server.');
    }
  }

  async #respond(player: PlayerRow, started: number, sessionToken: string | null): Promise<JoinOutcome> {
    const ready = player.status === 'ready';
    return {
      httpStatus: ready ? 200 : 202,
      body: { status: ready ? 'ready' : 'pending', joinMs: this.d.now() - started, player: await this.state.playerInfoOf(player) },
      sessionToken,
    };
  }
}

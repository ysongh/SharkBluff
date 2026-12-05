/**
 * PRP §4.5 voluntary locks, as a real freeze on Hedera (the keeper runs on its
 * own 1 s loop, outside the game clock, so a slow Hedera call never delays
 * snapshots or the round end):
 *   1. HOUSE (freeze key) freezes the player's DIAM relationship: they truly
 *      cannot send (or receive) DIAM until it ends. The streak is settled at
 *      that moment, so the lock multiplier counts from the freeze on.
 *   2. A long-term scheduled TokenUnfreeze (waitForExpiry) is created to run at
 *      the lock end; its schedule ID is shown with a Hashscan link (VERIFY S2).
 *   3. `lock` goes to HCS with the schedule ID.
 * The keeper (game clock) confirms the scheduled unfreeze ran. If there is no
 * schedule, or it has not run UNLOCK_GRACE after the lock end, the server
 * unfreezes the account itself and posts `unlock` with that transaction ID
 * (the PRP's fallback). When a round ends early, open locks are unfrozen at
 * once so the round's payouts can reach them.
 */
import { LOCK_TIERS, formatUnits, planLock, type LockResult, type LockTier } from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import { z } from 'zod';
import type { HcsLog } from '../chain/hcsLog.ts';
import { finishOp, insertOp, opById } from '../db/repos/chainOps.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import { playerById, type PlayerRow } from '../db/repos/players.ts';
import { frozenPositions, positionOf, setLock, setSchedule, setUnfrozen, type PositionRow } from '../db/repos/positions.ts';
import { saveStreak } from '../db/repos/streaks.ts';
import { withTx } from '../db/tx.ts';
import { HttpError, diam, ms, toMs } from '../lib/util.ts';
import { settledStreak } from './accrual.ts';
import { errorText, type GameDeps } from './deps.ts';
import type { TradeService } from './trading.ts';

/** How long after the lock end the keeper waits for the scheduled unfreeze before unfreezing itself. */
export const UNLOCK_GRACE_MS = 15_000;
/** Minimum time between two status checks of the same lock. */
const CHECK_EVERY_MS = 3_000;

const LockBody = z.object({ tier: z.enum(['S', 'M', 'L']) });

export type LockOutcome =
  | { httpStatus: 200; body: LockResult }
  | { httpStatus: 202; body: { status: 'pending'; txId: string; txUrl: string; message: string } };

const multiplierText = (tier: LockTier) => formatUnits(BigInt(LOCK_TIERS[tier].multiplier), 2);

export class LockService {
  readonly #checkedAt = new Map<bigint, number>();
  #ticking = false;

  constructor(
    private readonly d: GameDeps,
    private readonly trades: TradeService,
    private readonly hcs: HcsLog,
  ) {
    // Runs before the Settlement's hook: payouts cannot reach a frozen account.
    d.rounds.onEnd(() => this.tick(this.d.now()));
  }

  async lock(viewer: PlayerRow, body: Record<string, unknown>): Promise<LockOutcome> {
    const chain = this.d.chain;
    if (!chain) throw new HttpError(503, 'chain_unavailable', 'Locks are unavailable: Hedera is not configured on this server.');
    if (viewer.status !== 'ready' || !viewer.account_id) throw new HttpError(409, 'not_ready', 'Your account is still being created.');
    const parsed = LockBody.safeParse(body);
    if (!parsed.success) throw new HttpError(400, 'bad_request', "tier must be 'S', 'M' or 'L'.");
    const tier = parsed.data.tier;

    return this.trades.forPlayer(viewer.id, async () => {
      const now = this.d.now();
      const round = this.d.rounds.live(now);
      if (!round) throw new HttpError(409, 'no_round', 'Locks need a live round: they multiply the points it pays out.');
      const position = await positionOf(this.d.pool, viewer.id);
      if (!position) throw new HttpError(409, 'not_ready', 'Your account is still being created.');
      if (position.chain_frozen) throw new HttpError(409, 'locked', 'You already have a lock.');
      if (position.token_units < this.d.game.minHoldUnits) {
        throw new HttpError(400, 'too_small', `Lock at least ${diam(this.d.game.minHoldUnits)} DIAM.`);
      }
      const plan = planLock({
        tier,
        nowMs: now,
        roundEndMs: toMs(round.end_ms)!,
        roundSeconds: this.d.rounds.roundSeconds(round),
        mode: this.d.game.mode,
        cashoutBufferSeconds: this.d.game.cashoutBufferSeconds,
      });
      if (!plan.ok) {
        throw new HttpError(
          409,
          'too_late',
          `A ${tier} lock would end less than ${this.d.game.cashoutBufferSeconds}s before the round ends. Pick a shorter lock.`,
        );
      }

      // 1) The freeze: written ahead, then submitted (HOUSE pays, PRP §5).
      const txId = chain.newTxId('house');
      const txUrl = hashscan.transaction('testnet', txId);
      const opId = await insertOp(this.d.pool, {
        kind: 'lock',
        playerId: viewer.id,
        txId,
        requestId: null,
        request: { tier, untilMs: String(plan.untilMs), roundId: round.id.toString() },
        nowMs: now,
      });
      let result;
      try {
        result = await chain.freeze({ txId, accountId: viewer.account_id! });
      } catch (err) {
        await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
        this.d.log.warn({ txId, err: errorText(err) }, 'lock: freeze outcome unknown; recovery will resolve it');
        return {
          httpStatus: 202,
          body: {
            status: 'pending',
            txId,
            txUrl,
            message: 'Hedera did not confirm the freeze in time. Your lock will be recorded automatically if it went through.',
          },
        };
      }
      if (!result.ok) {
        await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
        throw new HttpError(502, 'hedera_rejected', `Hedera rejected the freeze (${result.status}).`);
      }
      await this.applyLock({ opId, playerId: viewer.id, txId, tier, untilMs: plan.untilMs, roundId: round.id });

      // 2) The scheduled unfreeze at the lock end (VERIFY S2). On failure the keeper unfreezes at the end.
      const schedule = await this.#schedule(viewer, plan.untilMs, round.id);

      // 3) The lock on HCS, with the schedule ID (PRP §5).
      await this.hcs.post(
        'lock',
        {
          roundId: round.id.toString(),
          player: viewer.handle,
          accountId: viewer.account_id,
          tier,
          multiplier: multiplierText(tier),
          untilMs: ms(plan.untilMs),
          freezeTxId: txId,
          scheduleId: schedule?.scheduleId ?? null,
          unlock: schedule ? 'scheduled' : 'timer',
        },
        { payer: 'house', roundId: round.id },
      );
      const unfreezeTxId = schedule ? `${schedule.scheduleTxId}?scheduled` : null;
      return {
        httpStatus: 200,
        body: {
          tier,
          untilMs: ms(plan.untilMs),
          multiplier: multiplierText(tier),
          freezeTxId: txId,
          freezeTxUrl: txUrl,
          scheduleId: schedule?.scheduleId ?? null,
          scheduleUrl: schedule ? hashscan.schedule('testnet', schedule.scheduleId) : null,
          unfreezeTxId,
          unfreezeTxUrl: unfreezeTxId ? hashscan.transaction('testnet', unfreezeTxId) : null,
          unlockMode: schedule ? 'scheduled' : 'timer',
        },
      };
    });
  }

  /**
   * Records a confirmed freeze once (also called by Recovery). The streak is
   * settled first, so the lock multiplier applies from now on only.
   */
  async applyLock(f: { opId: bigint; playerId: bigint; txId: string; tier: LockTier; untilMs: number; roundId: bigint }): Promise<boolean> {
    const now = this.d.now();
    const round = this.d.rounds.current?.id === f.roundId && this.d.rounds.current.pot_units == null ? this.d.rounds.current : null;
    const applied = await withTx(this.d.pool, async (client) => {
      const op = await opById(client, f.opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      const position = await positionOf(client, f.playerId, { forUpdate: true });
      if (!position) throw new Error(`no position for player ${f.playerId}`);
      if (round) await saveStreak(client, f.playerId, round.id, await settledStreak(client, f.playerId, round, position, now));
      await setLock(client, f.playerId, { tier: f.tier, untilMs: f.untilMs, roundId: f.roundId, lockTxId: f.txId, nowMs: now });
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'lock',
        playerId: f.playerId,
        tokenUnits: 0n,
        tinybars: 0n,
        feeUnits: 0n,
        json: { tier: f.tier, untilMs: String(f.untilMs), roundId: f.roundId.toString(), lockedUnits: position.token_units.toString() },
      });
      await finishOp(client, f.opId, { status: 'success', result: { tier: f.tier, untilMs: String(f.untilMs) }, nowMs: now });
      return true;
    });
    if (applied) this.d.bus.publish({ players: [f.playerId], leaderboard: true });
    return applied;
  }

  async #schedule(player: PlayerRow, untilMs: number, roundId: bigint): Promise<{ scheduleId: string; scheduleTxId: string } | null> {
    const chain = this.d.chain!;
    const txId = chain.newTxId('house');
    const opId = await insertOp(this.d.pool, {
      kind: 'unlock_schedule',
      playerId: player.id,
      txId,
      requestId: null,
      request: { untilMs: String(untilMs), roundId: roundId.toString() },
      nowMs: this.d.now(),
    });
    let result;
    try {
      result = await chain.scheduleUnfreeze({
        txId,
        accountId: player.account_id!,
        atMs: untilMs,
        memo: `sharkbluff unlock ${player.handle} r${roundId}`,
      });
    } catch (err) {
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      this.d.log.warn({ txId, err: errorText(err) }, 'lock: schedule outcome unknown; recovery will resolve it');
      return null;
    }
    if (!result.ok || !result.scheduleId) {
      await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
      this.d.log.warn(
        { txId, status: result.status },
        'lock: scheduling the unfreeze failed; the server unfreezes at the lock end instead (PRP §4.5 fallback)',
      );
      return null;
    }
    await this.applySchedule({ opId, playerId: player.id, txId, scheduleId: result.scheduleId, untilMs });
    return { scheduleId: result.scheduleId, scheduleTxId: txId };
  }

  /** Records a created schedule once (also called by Recovery). */
  async applySchedule(f: { opId: bigint; playerId: bigint; txId: string; scheduleId: string; untilMs: number }): Promise<void> {
    const now = this.d.now();
    await withTx(this.d.pool, async (client) => {
      const op = await opById(client, f.opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return;
      const attached = await setSchedule(client, f.playerId, { untilMs: f.untilMs, scheduleId: f.scheduleId, scheduleTxId: f.txId });
      await recordLedger(client, {
        tsMs: now,
        txId: f.txId,
        kind: 'unlock_schedule',
        playerId: f.playerId,
        tokenUnits: 0n,
        tinybars: 0n,
        feeUnits: 0n,
        json: { scheduleId: f.scheduleId, untilMs: String(f.untilMs), scheduledTxId: `${f.txId}?scheduled`, attached },
      });
      await finishOp(client, f.opId, { status: 'success', result: { scheduleId: f.scheduleId }, nowMs: now });
    });
    this.d.bus.publish({ players: [f.playerId] });
  }

  /**
   * Game clock: confirms unfreezes. A lock is checked once it has ended (or at
   * once when its round is over early); the server unfreezes it itself when
   * there is no schedule or the schedule has not run within UNLOCK_GRACE_MS.
   */
  async tick(nowMs: number): Promise<void> {
    const chain = this.d.chain;
    if (!chain || this.#ticking) return;
    this.#ticking = true;
    try {
      for (const position of await frozenPositions(this.d.pool)) {
        const until = toMs(position.frozen_until_ms) ?? 0;
        const roundOver = position.round_id != null && this.d.rounds.live(nowMs)?.id !== position.round_id;
        if (until > nowMs && !roundOver) continue;
        if (nowMs - (this.#checkedAt.get(position.player_id) ?? -Infinity) < CHECK_EVERY_MS) continue;
        this.#checkedAt.set(position.player_id, nowMs);
        try {
          await this.#settleUnlock(position, until, nowMs);
        } catch (err) {
          this.d.log.warn({ playerId: position.player_id.toString(), err: errorText(err) }, 'lock: unfreeze check failed; will retry');
        }
      }
    } finally {
      this.#ticking = false;
    }
  }

  async #settleUnlock(position: PositionRow, until: number, nowMs: number): Promise<void> {
    const chain = this.d.chain!;
    if (position.schedule_id && position.schedule_tx_id && until <= nowMs) {
      const state = await chain.scheduleState({ scheduleId: position.schedule_id, scheduleTxId: position.schedule_tx_id });
      if (state.executed && state.result === 'SUCCESS') {
        await this.applyUnlock({ opId: null, playerId: position.player_id, txId: `${position.schedule_tx_id}?scheduled`, mode: 'scheduled' });
        return;
      }
      // Not run yet, or run but its result not on the mirror yet: wait out the grace period.
      if (state.result == null && nowMs < until + UNLOCK_GRACE_MS) return;
      this.d.log.warn(
        { scheduleId: position.schedule_id, executed: state.executed, result: state.result },
        'lock: the scheduled unfreeze did not run in time; unfreezing directly (PRP §4.5 fallback)',
      );
    }
    const player = await playerById(this.d.pool, position.player_id);
    if (!player?.account_id) return;
    const txId = chain.newTxId('house');
    const opId = await insertOp(this.d.pool, {
      kind: 'unlock',
      playerId: player.id,
      txId,
      requestId: null,
      request: { mode: 'timer', untilMs: String(until) },
      nowMs,
    });
    let result;
    try {
      result = await chain.unfreeze({ txId, accountId: player.account_id });
    } catch (err) {
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      return;
    }
    if (!result.ok) {
      await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
      this.d.log.error({ txId, status: result.status }, 'lock: the fallback unfreeze was rejected; will retry');
      return;
    }
    await this.applyUnlock({ opId, playerId: player.id, txId, mode: 'timer' });
  }

  /** Records a confirmed unfreeze once (scheduled or the server's own; also called by Recovery). */
  async applyUnlock(f: { opId: bigint | null; playerId: bigint; txId: string; mode: 'scheduled' | 'timer' }): Promise<void> {
    const now = this.d.now();
    let position: PositionRow | null = null;
    const applied = await withTx(this.d.pool, async (client) => {
      if (f.opId != null) {
        const op = await opById(client, f.opId, { forUpdate: true });
        if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      }
      position = await positionOf(client, f.playerId, { forUpdate: true });
      const unfrozen = await setUnfrozen(client, f.playerId, { unlockTxId: f.txId, nowMs: now });
      if (unfrozen) {
        await recordLedger(client, {
          tsMs: now,
          txId: f.txId,
          kind: 'unlock',
          playerId: f.playerId,
          tokenUnits: 0n,
          tinybars: 0n,
          feeUnits: 0n,
          json: { mode: f.mode, scheduleId: position?.schedule_id ?? null },
        });
      }
      if (f.opId != null) await finishOp(client, f.opId, { status: 'success', result: { mode: f.mode }, nowMs: now });
      return unfrozen;
    });
    if (!applied) return;
    this.#checkedAt.delete(f.playerId);
    const p = position as PositionRow | null;
    const player = await playerById(this.d.pool, f.playerId);
    this.d.bus.publish({ players: [f.playerId], leaderboard: true });
    await this.hcs.post(
      'unlock',
      {
        roundId: p?.round_id?.toString() ?? null,
        player: player?.handle ?? null,
        accountId: player?.account_id ?? null,
        mode: f.mode,
        txId: f.txId,
        scheduleId: p?.schedule_id ?? null,
      },
      { payer: 'house', roundId: p?.round_id ?? null },
    );
  }
}

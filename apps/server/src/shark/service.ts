/**
 * The Shark (PRP §6): its own Hedera account, funded at round start, that
 * pays for its own trades and HCS messages and logs every decision to HCS.
 * Each tick it builds a summary, picks one tool (scripted mode), validates it
 * (zod) and runs it with the limits enforced again.
 */
import { randomBytes } from 'node:crypto';
import {
  MAX_OFFERS_PER_PLAYER,
  SHARK_LABEL,
  subname,
  clampBuyTinybars,
  clampDumpUnits,
  diamToUnits,
  hbarToTinybars,
  isLoyal,
  planCommit,
  quoteOfferAccept,
  sharkBaseline,
  sharkPnl,
  spotPriceTinybars,
  streakMultiplier,
  tipText,
  topUp,
  type SharkFeedEntry,
  type SharkInfo,
  type SharkPlan,
} from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import type { HcsLog, HcsPayload, HcsType, Posted } from '../chain/hcsLog.ts';
import { finishOp, insertOp, opById } from '../db/repos/chainOps.ts';
import { recentHcs } from '../db/repos/hcs.ts';
import { recordLedger } from '../db/repos/ledger.ts';
import { expireOffers, insertOffer, offerCount } from '../db/repos/offers.ts';
import { playerById, readyPlayers } from '../db/repos/players.ts';
import { allPositions, positionOf } from '../db/repos/positions.ts';
import type { RoundRow } from '../db/repos/rounds.ts';
import { insertPlan, markPlanRevealed, nextPlanId, plansToReveal } from '../db/repos/sharkPlans.ts';
import { finishSharkRound, insertSharkRound, sharkRoundOf } from '../db/repos/sharkRounds.ts';
import { streaksOfRound } from '../db/repos/streaks.ts';
import { withTx } from '../db/tx.ts';
import { errorText, type GameDeps } from '../game/deps.ts';
import type { TradeService } from '../game/trading.ts';
import { diam, hbar, ms } from '../lib/util.ts';
import type { SharkBrain } from './brain.ts';
import { summaryJson, type RunningPlan } from './llm/prompt.ts';
import { checkRumor } from './rumorFilter.ts';
import { initialScript, scriptedDecision, type ScriptState } from './scripted.ts';
import { buildSummary, type SharkSummary } from './summary.ts';
import { TipBook } from './tips.ts';
import { parseToolCall, type ToolCall } from './tools.ts';

const FEED_SIZE = 30;
const FEED_TYPES = ['shark_plan_commit', 'shark_action', 'rumor', 'shark_plan_reveal'];

/** A feed line from one of the Shark's HCS messages; waits stay on HCS only. */
export function feedEntry(row: { tx_id: string; created_ms: bigint; type: string; json: Record<string, unknown> }): SharkFeedEntry | null {
  const j = row.json;
  const make = (kind: SharkFeedEntry['kind'], text: string, txId = row.tx_id): SharkFeedEntry => ({
    id: row.tx_id,
    atMs: row.created_ms.toString(),
    kind,
    text,
    txId,
    txUrl: hashscan.transaction('testnet', txId),
  });
  switch (row.type) {
    case 'shark_plan_commit':
      return make('plan', `Committed plan #${j.planId} (hash ${String(j.commit).slice(0, 10)}…). It is revealed after its horizon.`);
    case 'shark_plan_reveal': {
      const plan = j.plan as SharkPlan;
      return make(
        'reveal',
        `Revealed plan #${j.planId}: ${plan.intent === 'shakeout' ? 'a shakeout' : 'a real exit'}, ${plan.horizonSeconds}s horizon. "${plan.note}"`,
      );
    }
    case 'rumor':
      return make('rumor', String(j.text));
    case 'shark_action':
      if (j.tool === 'dump') return make('dump', `Dumped ${j.tokens} DIAM to the house for ${j.hbar} HBAR.`, String(j.txId));
      if (j.tool === 'buy') return make('buy', `Bought ${j.tokens} DIAM back for ${j.hbar} HBAR.`, String(j.txId));
      if (j.tool === 'offer') return make('offer', `Offered ${j.player} ${j.priceHbar} HBAR per DIAM for ${j.tokens} DIAM (${j.ttlSeconds}s).`);
      return null;
    default:
      return null;
  }
}

const describe = (call: ToolCall): string => {
  switch (call.tool) {
    case 'plan':
      return `plan ${call.intent} ${call.horizonSeconds}s`;
    case 'dump':
      return `dump ${call.tokens} DIAM`;
    case 'buy':
      return `buy ${call.hbar} HBAR`;
    case 'rumor':
      return 'rumor';
    case 'offer':
      return `offer to player ${call.player}`;
    case 'wait':
      return `wait (${call.reason ?? ''})`;
  }
};

export class SharkService {
  #script: ScriptState = initialScript();
  #planId: bigint | null = null;
  /** The running plan's contents, for loyal-holder tips (PRP §4.8) and the LLM's summary. */
  #plan: RunningPlan | null = null;
  readonly tips = new TipBook();
  #feed: SharkFeedEntry[] = [];
  #lastActions: string[] = [];
  #ticking = false;
  /** Injectable for tests. */
  rng: () => number = Math.random;

  constructor(
    private readonly d: GameDeps,
    private readonly hcs: HcsLog,
    private readonly trades: TradeService,
    /** LLM mode when set (PRP §6); scripted mode otherwise. */
    private readonly brain: SharkBrain | null = null,
  ) {
    d.rounds.onStart((round) => this.onRoundStart(round));
    d.rounds.onEnd((round) => this.onRoundEnd(round));
  }

  get script(): ScriptState {
    return this.#script;
  }

  async load(): Promise<void> {
    const chain = this.d.chain;
    if (!chain) return;
    await this.#refreshHbar();
    const round = this.d.rounds.current;
    if (round) {
      const row = await sharkRoundOf(this.d.pool, round.id);
      if (row) {
        this.d.shark.baseline = row.baseline_tinybars;
        this.d.shark.roundId = round.id;
      }
    }
    const rows = await recentHcs(this.d.pool, FEED_TYPES, FEED_SIZE * 3);
    this.#feed = rows.map(feedEntry).filter((e): e is SharkFeedEntry => e != null).slice(0, FEED_SIZE);
  }

  info(): SharkInfo | null {
    const chain = this.d.chain;
    if (!chain) return null;
    const inv = this.d.shark;
    const pnl =
      inv.baseline == null
        ? 0n
        : sharkPnl({ tinybars: inv.tinybars, units: inv.units, price: this.d.market.priceTinybars, baseline: inv.baseline });
    return {
      accountId: chain.sharkId,
      accountUrl: hashscan.account('testnet', chain.sharkId),
      mode: this.brain ? 'llm' : 'scripted',
      hbar: hbar(inv.tinybars),
      diam: diam(inv.units),
      pnlHbar: hbar(pnl),
      baselineHbar: inv.baseline == null ? null : hbar(inv.baseline),
      ensName: this.d.ensParentName ? subname(SHARK_LABEL, this.d.ensParentName) : null,
      feed: this.#feed,
    };
  }

  // ---------------------------------------------------------- round hooks

  /** PRP §6: HOUSE sends SHARK_START_TOKENS and OPERATOR funds SHARK_START_HBAR (topped up, see report). */
  async onRoundStart(round: RoundRow): Promise<void> {
    const chain = this.d.chain;
    if (!chain) return;
    this.#script = initialScript();
    this.#planId = null;
    this.#plan = null;
    this.tips.clear();
    await this.#refreshHbar();
    const inv = this.d.shark;
    const tinybars = topUp(this.d.game.sharkStartTinybars, inv.tinybars);
    let units = topUp(this.d.game.sharkStartUnits, inv.units);
    if (units > this.d.market.houseUnits) units = this.d.market.houseUnits;
    if (tinybars > 0n || units > 0n) await this.trades.serialized(() => this.#fund(tinybars, units));
    const price = this.d.market.priceTinybars;
    const baseline = sharkBaseline({ tinybars: inv.tinybars, units: inv.units, price });
    await insertSharkRound(this.d.pool, { roundId: round.id, tinybars: inv.tinybars, units: inv.units, price, baseline });
    inv.baseline = baseline;
    inv.roundId = round.id;
    this.d.bus.publish({ shark: true });
  }

  async onRoundEnd(round: RoundRow): Promise<void> {
    if (!this.d.chain) return;
    const now = this.d.now();
    await this.revealDue(now, true);
    const expired = await expireOffers(this.d.pool, now, true);
    await this.#refreshHbar();
    const inv = this.d.shark;
    if (inv.baseline != null && inv.roundId === round.id) {
      const pnl = sharkPnl({ tinybars: inv.tinybars, units: inv.units, price: this.d.market.priceTinybars, baseline: inv.baseline });
      await finishSharkRound(this.d.pool, round.id, pnl);
    }
    this.#script = initialScript();
    this.#planId = null;
    this.#plan = null;
    this.tips.clear();
    this.d.bus.publish({ shark: true, players: expired, round: true });
  }

  async #fund(tinybars: bigint, units: bigint): Promise<void> {
    const chain = this.d.chain!;
    const txId = chain.newTxId('operator');
    const opId = await insertOp(this.d.pool, {
      kind: 'fund',
      playerId: null,
      txId,
      requestId: null,
      request: { tinybars: tinybars.toString(), units: units.toString() },
      nowMs: this.d.now(),
    });
    let result;
    try {
      result = await chain.transfer({
        txId,
        payer: 'operator',
        cosigners: units > 0n ? ['house'] : [],
        hbar:
          tinybars > 0n
            ? [
                { accountId: chain.operatorId, amount: -tinybars },
                { accountId: chain.sharkId, amount: tinybars },
              ]
            : [],
        token:
          units > 0n
            ? [
                { accountId: chain.houseId, amount: -units },
                { accountId: chain.sharkId, amount: units },
              ]
            : [],
        memo: 'sharkbluff shark funding',
        record: false,
      });
    } catch (err) {
      await finishOp(this.d.pool, opId, { status: 'unknown', error: errorText(err), nowMs: this.d.now() });
      this.d.log.warn({ txId, err: errorText(err) }, 'shark funding outcome unknown; recovery will resolve it');
      return;
    }
    if (!result.ok) {
      await finishOp(this.d.pool, opId, { status: 'failed', error: result.status, nowMs: this.d.now() });
      this.d.log.error({ txId, status: result.status }, 'shark funding rejected');
      return;
    }
    await this.applyFunding(opId, txId, tinybars, units);
  }

  /** Records the round-start funding once (also called by Recovery, inside the trade queue). */
  async applyFunding(opId: bigint, txId: string, tinybars: bigint, units: bigint): Promise<void> {
    const now = this.d.now();
    const priceAfter = spotPriceTinybars(this.d.game.curve, this.d.market.circulatingUnits + units);
    const applied = await withTx(this.d.pool, async (client) => {
      const op = await opById(client, opId, { forUpdate: true });
      if (!op || (op.status !== 'pending' && op.status !== 'unknown')) return false;
      await recordLedger(client, {
        tsMs: now,
        txId,
        kind: 'shark_fund',
        playerId: null,
        tokenUnits: units,
        tinybars,
        feeUnits: 0n,
        json: units > 0n ? { priceAfterTinybars: priceAfter.toString() } : {},
      });
      await finishOp(client, opId, { status: 'success', result: { tinybars: tinybars.toString(), units: units.toString() }, nowMs: now });
      return true;
    });
    if (!applied) return;
    this.d.shark.apply({ tinybars, units });
    const chartPoint = units > 0n ? (this.d.market.applyBuy(units), this.d.market.pushPrice(now)) : undefined;
    this.#feed.unshift({
      id: txId,
      atMs: ms(now),
      kind: 'fund',
      text: `Funded for the round: +${hbar(tinybars)} HBAR from the operator, +${diam(units)} DIAM from the house.`,
      txId,
      txUrl: hashscan.transaction('testnet', txId),
    });
    this.#feed.length = Math.min(this.#feed.length, FEED_SIZE);
    this.d.bus.publish({ market: units > 0n, ...(chartPoint ? { chartPoint } : {}), shark: true });
  }

  // ---------------------------------------------------------------- loop

  /** One Shark decision. Returns the tool call it ran (null if it did not act). */
  async tick(nowMs = this.d.now()): Promise<ToolCall | null> {
    const round = this.d.rounds.live(nowMs);
    if (this.#ticking || !this.d.chain || !round) return null;
    this.#ticking = true;
    try {
      await this.revealDue(nowMs, false);
      const expired = await expireOffers(this.d.pool, nowMs);
      if (expired.length > 0) this.d.bus.publish({ players: expired, shark: true });
      await this.#refreshHbar();
      const inv = this.d.shark;
      const pnl =
        inv.baseline == null
          ? null
          : sharkPnl({ tinybars: inv.tinybars, units: inv.units, price: this.d.market.priceTinybars, baseline: inv.baseline });
      const summary = await buildSummary(this.d, round, nowMs, this.#lastActions, pnl);
      let call: ToolCall;
      let at = nowMs;
      if (this.brain) {
        // LLM mode: a plan runs until its horizon; the model picks one tool from the summary.
        if (this.#plan && nowMs >= this.#plan.revealAtMs) {
          this.#planId = null;
          this.#plan = null;
        }
        const decision = await this.brain.decide(summaryJson(summary, this.#plan));
        const parsed = decision.call == null ? null : parseToolCall(decision.call);
        if (!parsed) call = { tool: 'wait', reason: `no decision: ${decision.reason}` };
        else if (!parsed.valid) call = parsed.call;
        // The model's own words reach HCS only through filtered fields (rumor text, plan note): its
        // reasons for waiting could leak its secret plan, so they stay in the server log.
        else if (parsed.call.tool === 'wait') {
          this.d.log.info({ reason: parsed.call.reason?.slice(0, 200) }, 'shark (llm): waits');
          call = { tool: 'wait', reason: 'the Shark waits' };
        } else call = parsed.call;
        // The model took a while: act on the current time, and only while the round is still live.
        at = this.d.now();
        if (!this.d.rounds.live(at)) return null;
      } else {
        const decision = scriptedDecision(summary, this.#script, this.rng);
        call = parseToolCall(decision.call).call;
        this.#script = decision.next;
      }
      await this.#execute(call, round, summary, at);
      if (!this.brain && this.#script.phase === 'idle') {
        this.#planId = null;
        this.#plan = null;
      }
      this.#lastActions = [describe(call), ...this.#lastActions].slice(0, 5);
      return call;
    } catch (err) {
      this.d.log.error({ err: errorText(err) }, 'shark tick failed');
      return null;
    } finally {
      this.#ticking = false;
    }
  }

  /**
   * Runs one raw tool call through the same validation and executor the loop
   * uses (the LLM mode in Phase 4 and the tests call this). Null when no round is live.
   */
  async runTool(raw: unknown, nowMs = this.d.now()): Promise<ToolCall | null> {
    const round = this.d.rounds.live(nowMs);
    if (!this.d.chain || !round) return null;
    const { call } = parseToolCall(raw);
    const summary = await buildSummary(this.d, round, nowMs, this.#lastActions, null);
    await this.#execute(call, round, summary, nowMs);
    return call;
  }

  async #execute(call: ToolCall, round: RoundRow, summary: SharkSummary, now: number): Promise<void> {
    const roundId = round.id.toString();
    const planId = this.#planId?.toString() ?? null;
    switch (call.tool) {
      case 'plan': {
        const id = await nextPlanId(this.d.pool);
        // A plan's note is revealed publicly later: model-written notes pass the rumor filter first.
        const note = this.brain && !checkRumor(call.note, { handles: summary.handles }).ok ? '' : call.note;
        const plan: SharkPlan = {
          planId: id.toString(),
          roundId,
          intent: call.intent,
          horizonSeconds: call.horizonSeconds,
          note,
          createdMs: now,
          salt: randomBytes(32).toString('hex'),
        };
        const commit = planCommit(plan);
        // §4.8: the hash must be on HCS before any action of the plan runs.
        const posted = await this.#log('shark_plan_commit', { roundId, planId: plan.planId, commit }, round.id);
        if (!posted.ok) {
          this.#script = { ...initialScript(), rumorIndex: this.#script.rumorIndex };
          return;
        }
        await insertPlan(this.d.pool, {
          id,
          roundId: round.id,
          commit,
          plan,
          revealAtMs: now + call.horizonSeconds * 1000,
          commitTxId: posted.txId,
          nowMs: now,
        });
        this.#planId = id;
        this.#plan = { plan, revealAtMs: now + call.horizonSeconds * 1000 };
        return;
      }
      case 'dump': {
        if (planId == null) return this.#wait('no committed plan', round.id);
        const units = clampDumpUnits(diamToUnits(call.tokens), this.d.shark.units);
        const result = units > 0n ? await this.#trade(() => this.trades.sharkDump(units)) : null;
        if (!result) return this.#wait('dump skipped', round.id);
        await this.#log(
          'shark_action',
          { roundId, planId, tool: 'dump', tokens: result.diam, hbar: result.hbar, taxDiam: result.taxDiam, txId: result.txId },
          round.id,
        );
        await this.#tip(round, now);
        return;
      }
      case 'buy': {
        const budget = clampBuyTinybars(hbarToTinybars(call.hbar), this.d.shark.tinybars);
        const result = budget > 0n ? await this.#trade(() => this.trades.sharkBuy(budget)) : null;
        if (!result) return this.#wait('buy skipped', round.id);
        await this.#log('shark_action', { roundId, planId, tool: 'buy', tokens: result.diam, hbar: result.hbar, txId: result.txId }, round.id);
        return;
      }
      case 'rumor': {
        const check = checkRumor(call.text, { handles: summary.handles });
        if (!check.ok) return this.#wait(`rumor dropped by the filter (${check.reason})`, round.id);
        if (this.brain) {
          // PRP §6: the pattern filter plus an LLM self-check; a failed or unclear check drops the rumor.
          const verdict = await this.brain.checkRumor(call.text);
          if (!verdict.fiction) {
            this.d.log.info({ reason: verdict.reason.slice(0, 200) }, 'shark: rumor dropped by the self-check');
            return this.#wait('rumor dropped by the self-check', round.id);
          }
        }
        await this.#log('rumor', { roundId, planId, text: check.text }, round.id);
        return;
      }
      case 'offer': {
        if (planId == null) return this.#wait('no committed plan', round.id);
        const playerId = BigInt(call.player);
        const [player, position] = await Promise.all([playerById(this.d.pool, playerId), positionOf(this.d.pool, playerId)]);
        const units = diamToUnits(call.tokens);
        const price = hbarToTinybars(call.priceHbarPerToken);
        if (!player || player.status !== 'ready' || !position || units <= 0n || price <= 0n || position.token_units < units) {
          return this.#wait('offer target not eligible', round.id);
        }
        if ((await offerCount(this.d.pool, round.id, playerId)) >= MAX_OFFERS_PER_PLAYER) {
          return this.#wait('offer limit reached for that player', round.id);
        }
        const quote = quoteOfferAccept({ units, priceTinybarsPerToken: price, tax: this.d.game.tax });
        if (quote.playerReceivesTinybars > this.d.shark.tinybars) return this.#wait('not enough HBAR for that offer', round.id);
        const offer = await insertOffer(this.d.pool, {
          roundId: round.id,
          playerId,
          planId: this.#planId,
          tokens: units,
          price,
          expiresMs: now + call.ttlSeconds * 1000,
          nowMs: now,
        });
        await this.#log(
          'shark_action',
          {
            roundId,
            planId,
            tool: 'offer',
            offerId: offer.id.toString(),
            player: player.handle,
            tokens: diam(units),
            priceHbar: hbar(price),
            ttlSeconds: call.ttlSeconds,
          },
          round.id,
        );
        this.d.bus.publish({ players: [playerId], shark: true });
        await this.#tip(round, now);
        return;
      }
      case 'wait':
        return this.#wait(call.reason ?? 'waiting', round.id);
    }
  }

  /**
   * PRP §4.8: a planned action ran, so every loyal holder (streak multiplier
   * >= 2.0, people only: bots have no screen) gets the plan's real intent.
   */
  async #tip(round: RoundRow, now: number): Promise<void> {
    const running = this.#plan;
    if (!running || running.plan.roundId !== round.id.toString()) return;
    const roundSeconds = this.d.rounds.roundSeconds(round);
    const [players, positions, streaks] = await Promise.all([
      readyPlayers(this.d.pool),
      allPositions(this.d.pool),
      streaksOfRound(this.d.pool, round.id),
    ]);
    const units = new Map(positions.map((p) => [p.player_id, p.token_units]));
    const loyal = players
      .filter((p) => {
        const start = streaks.get(p.id)?.streakStartMs ?? null;
        return p.kind === 'human' && (units.get(p.id) ?? 0n) > 0n && start != null && isLoyal(streakMultiplier(start, now, roundSeconds));
      })
      .map((p) => p.id);
    if (loyal.length === 0) return;
    this.tips.give(loyal, {
      planId: running.plan.planId,
      intent: running.plan.intent,
      text: tipText(running.plan.intent, (running.revealAtMs - now) / 1000),
      atMs: ms(now),
      revealAtMs: ms(running.revealAtMs),
    });
    this.d.bus.publish({ players: loyal });
  }

  /** Plans whose horizon passed (or all at round end) are revealed on HCS. */
  async revealDue(nowMs: number, all: boolean): Promise<void> {
    for (const plan of await plansToReveal(this.d.pool, nowMs, all)) {
      const posted = await this.#log(
        'shark_plan_reveal',
        { roundId: plan.round_id.toString(), planId: plan.id.toString(), commit: plan.commit_hash, plan: plan.reveal_json },
        plan.round_id,
      );
      if (posted.ok) await markPlanRevealed(this.d.pool, plan.id, nowMs, posted.txId);
    }
  }

  async #trade<T>(fn: () => Promise<T | null>): Promise<T | null> {
    try {
      return await fn();
    } catch (err) {
      this.d.log.warn({ err: errorText(err) }, 'shark trade failed');
      return null;
    }
  }

  /** Every decision is logged on HCS (PRP §2), including waits. */
  async #wait(reason: string, roundId: bigint): Promise<void> {
    await this.#log('shark_action', { roundId: roundId.toString(), planId: this.#planId?.toString() ?? null, tool: 'wait', reason }, roundId);
  }

  async #log(type: HcsType, payload: HcsPayload, roundId: bigint): Promise<Posted> {
    const posted = await this.hcs.post(type, payload, { payer: 'shark', roundId });
    if (posted.ok) {
      const entry = feedEntry({ tx_id: posted.txId, created_ms: BigInt(this.d.now()), type, json: { ...payload, type } });
      if (entry) {
        this.#feed.unshift(entry);
        this.#feed.length = Math.min(this.#feed.length, FEED_SIZE);
        this.d.bus.publish({ shark: true });
      }
    }
    return posted;
  }

  async #refreshHbar(): Promise<void> {
    try {
      this.d.shark.tinybars = await this.d.chain!.sharkTinybars();
    } catch (err) {
      this.d.log.warn({ err: errorText(err) }, 'shark: balance query failed; keeping the tracked HBAR');
    }
  }
}

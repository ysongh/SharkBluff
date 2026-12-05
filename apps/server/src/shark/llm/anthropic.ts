/**
 * LLM_PROVIDER=anthropic (the default): the Shark decides with Claude through
 * the official SDK. One request per tick, tool use with strict schemas, at most
 * one tool call (Claude Opus 5.5 does not take a forced tool_choice, so the
 * prompt asks for exactly one and `auto` + `disable_parallel_tool_use` allow at
 * most one). Low effort keeps the 20 s tick responsive. Server-side refusal
 * fallbacks are on for the models that support them.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { failure, type BrainDecision, type RumorVerdict, type SharkBrain } from '../brain.ts';
import { RUMOR_CHECK_PROMPT, RumorVerdictSchema, SHARK_SYSTEM_PROMPT, TOOL_SPECS } from './prompt.ts';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/** Models that accept `fallbacks: "default"` (server-side refusal fallback; not Haiku). */
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-5)/;

const fallbacksFor = (model: string) =>
  FALLBACK_MODELS.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {};

export function decisionRequest(model: string, summaryJson: string): Anthropic.Beta.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: 16000,
    ...fallbacksFor(model),
    output_config: { effort: 'low' },
    // Stable prefix (tools, then system) first, so repeated ticks can read it from the cache.
    system: [{ type: 'text', text: SHARK_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, input_schema: { ...t.schema, type: 'object' as const }, strict: true })),
    tool_choice: { type: 'auto', disable_parallel_tool_use: true },
    messages: [{ role: 'user', content: `Game state (JSON):\n${summaryJson}\n\nChoose your move for this turn: call exactly one tool.` }],
  };
}

/** The one tool call in a response, as `{tool, ...input}`; null (with why) for refusals, truncation or text-only replies. */
export function readDecision(message: Pick<Anthropic.Beta.BetaMessage, 'stop_reason' | 'content'>): BrainDecision {
  if (message.stop_reason === 'refusal') return { call: null, reason: 'the model declined this turn' };
  if (message.stop_reason === 'max_tokens') return { call: null, reason: 'the model ran out of tokens' };
  const use = message.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
  if (!use) return { call: null, reason: 'the model called no tool' };
  const input = use.input && typeof use.input === 'object' ? (use.input as Record<string, unknown>) : {};
  return { call: { ...input, tool: use.name }, reason: 'anthropic' };
}

export function rumorCheckRequest(model: string, text: string) {
  return {
    model,
    // Room for adaptive thinking, which cannot be turned off on Claude Opus 5.5.
    max_tokens: 2048,
    ...fallbacksFor(model),
    output_config: { effort: 'low' as const, format: betaZodOutputFormat(RumorVerdictSchema) },
    system: RUMOR_CHECK_PROMPT,
    messages: [{ role: 'user' as const, content: `Rumor: ${JSON.stringify(text)}` }],
  };
}

function describe(err: unknown): string {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return 'the request timed out';
  if (err instanceof Anthropic.RateLimitError) return 'rate limited';
  if (err instanceof Anthropic.AuthenticationError) return 'authentication failed (check ANTHROPIC_API_KEY)';
  if (err instanceof Anthropic.APIConnectionError) return 'could not reach the API';
  if (err instanceof Anthropic.APIError) return `API error ${err.status ?? ''}`.trim();
  return failure('unexpected error', err);
}

export class AnthropicBrain implements SharkBrain {
  readonly provider = 'anthropic' as const;
  readonly #client: Anthropic;

  constructor(
    readonly model: string,
    opts: { apiKey: string | null; timeoutMs: number; client?: Anthropic },
  ) {
    // No retries: the next tick is the retry. Without an explicit key the SDK resolves credentials itself.
    this.#client = opts.client ?? new Anthropic({ ...(opts.apiKey ? { apiKey: opts.apiKey } : {}), maxRetries: 0, timeout: opts.timeoutMs });
  }

  async decide(summaryJson: string): Promise<BrainDecision> {
    try {
      return readDecision(await this.#client.beta.messages.create(decisionRequest(this.model, summaryJson)));
    } catch (err) {
      return { call: null, reason: describe(err) };
    }
  }

  async checkRumor(text: string): Promise<RumorVerdict> {
    try {
      const message = await this.#client.beta.messages.parse(rumorCheckRequest(this.model, text));
      if (message.stop_reason === 'refusal') return { fiction: false, reason: 'the reviewer declined' };
      return message.parsed_output ?? { fiction: false, reason: 'no verdict' };
    } catch (err) {
      return { fiction: false, reason: describe(err) };
    }
  }
}

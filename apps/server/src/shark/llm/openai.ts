/**
 * LLM_PROVIDER=openai (PRP §6: the provider is pluggable). Same prompt, same
 * strict tool schemas and the same validation afterwards as the Claude
 * provider; only the wire format differs. LLM_MODEL is required: there is no
 * default OpenAI model.
 */
import OpenAI from 'openai';
import { failure, type BrainDecision, type RumorVerdict, type SharkBrain } from '../brain.ts';
import { RUMOR_CHECK_PROMPT, RUMOR_VERDICT_JSON_SCHEMA, RumorVerdictSchema, SHARK_SYSTEM_PROMPT, TOOL_SPECS } from './prompt.ts';

export function openAiDecisionRequest(model: string, summaryJson: string): OpenAI.Chat.ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    messages: [
      { role: 'system', content: SHARK_SYSTEM_PROMPT },
      { role: 'user', content: `Game state (JSON):\n${summaryJson}\n\nChoose your move for this turn: call exactly one tool.` },
    ],
    tools: TOOL_SPECS.map((t) => ({
      type: 'function' as const,
      function: { name: t.name, description: t.description, parameters: t.schema, strict: true },
    })),
    tool_choice: 'required',
    parallel_tool_calls: false,
  };
}

export function readOpenAiDecision(completion: Pick<OpenAI.Chat.ChatCompletion, 'choices'>): BrainDecision {
  const choice = completion.choices[0];
  if (!choice) return { call: null, reason: 'no choice returned' };
  if (choice.message.refusal) return { call: null, reason: 'the model declined this turn' };
  const call = choice.message.tool_calls?.find((c) => c.type === 'function');
  if (!call || call.type !== 'function') return { call: null, reason: 'the model called no tool' };
  try {
    const args = JSON.parse(call.function.arguments) as unknown;
    return { call: { ...(args && typeof args === 'object' ? args : {}), tool: call.function.name }, reason: 'openai' };
  } catch {
    return { call: null, reason: 'tool arguments were not valid JSON' };
  }
}

function describe(err: unknown): string {
  if (err instanceof OpenAI.APIConnectionTimeoutError) return 'the request timed out';
  if (err instanceof OpenAI.RateLimitError) return 'rate limited';
  if (err instanceof OpenAI.AuthenticationError) return 'authentication failed (check OPENAI_API_KEY)';
  if (err instanceof OpenAI.APIConnectionError) return 'could not reach the API';
  if (err instanceof OpenAI.APIError) return `API error ${err.status ?? ''}`.trim();
  return failure('unexpected error', err);
}

export class OpenAiBrain implements SharkBrain {
  readonly provider = 'openai' as const;
  readonly #client: OpenAI;

  constructor(
    readonly model: string,
    opts: { apiKey: string | null; timeoutMs: number; client?: OpenAI },
  ) {
    this.#client = opts.client ?? new OpenAI({ ...(opts.apiKey ? { apiKey: opts.apiKey } : {}), maxRetries: 0, timeout: opts.timeoutMs });
  }

  async decide(summaryJson: string): Promise<BrainDecision> {
    try {
      return readOpenAiDecision(await this.#client.chat.completions.create(openAiDecisionRequest(this.model, summaryJson)));
    } catch (err) {
      return { call: null, reason: describe(err) };
    }
  }

  async checkRumor(text: string): Promise<RumorVerdict> {
    try {
      const completion = await this.#client.chat.completions.create({
        model: this.model,
        messages: [
          { role: 'system', content: RUMOR_CHECK_PROMPT },
          { role: 'user', content: `Rumor: ${JSON.stringify(text)}` },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'verdict', schema: RUMOR_VERDICT_JSON_SCHEMA, strict: true } },
      });
      const content = completion.choices[0]?.message.content;
      if (!content) return { fiction: false, reason: 'no verdict' };
      const parsed = RumorVerdictSchema.safeParse(JSON.parse(content));
      return parsed.success ? parsed.data : { fiction: false, reason: 'malformed verdict' };
    } catch (err) {
      return { fiction: false, reason: describe(err) };
    }
  }
}

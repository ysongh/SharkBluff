/**
 * The Shark's decision source in LLM mode (PRP §6). A provider turns one
 * tick's summary into exactly one raw tool call, and checks that a rumor is
 * pure in-game fiction. Nothing it returns is trusted: tool calls are
 * validated again by tools.ts (zod), amounts are clamped by core, and rumors
 * pass rumorFilter.ts before the self-check is even asked.
 */
export interface BrainDecision {
  /** `{tool, ...args}` exactly as the model produced it, or null when there was none. */
  call: unknown;
  /** Why there is no call (logged with the resulting `wait`), or the provider name. */
  reason: string;
}

export interface RumorVerdict {
  fiction: boolean;
  reason: string;
}

export interface SharkBrain {
  readonly provider: 'anthropic' | 'openai';
  readonly model: string;
  /** One decision from the summary (JSON text). Never throws: failures come back as `call: null`. */
  decide(summaryJson: string): Promise<BrainDecision>;
  /** PRP §6 "LLM self-check": is this rumor fiction about this game only? Never throws: failure means not fiction. */
  checkRumor(text: string): Promise<RumorVerdict>;
}

/** A short, log-safe description of a provider failure (never includes keys or request bodies). */
export const failure = (what: string, err: unknown): string => `${what}: ${String((err as Error)?.message ?? err).slice(0, 160)}`;

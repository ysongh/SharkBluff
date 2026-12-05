import type { LlmConfig } from '../../config.ts';
import type { SharkBrain } from '../brain.ts';
import { AnthropicBrain } from './anthropic.ts';
import { OpenAiBrain } from './openai.ts';

/** The provider named by LLM_PROVIDER (PRP §6: anthropic | openai). */
export function createBrain(cfg: LlmConfig): SharkBrain {
  const opts = { apiKey: cfg.apiKey, timeoutMs: cfg.timeoutMs };
  return cfg.provider === 'anthropic' ? new AnthropicBrain(cfg.model, opts) : new OpenAiBrain(cfg.model, opts);
}

export { summaryJson } from './prompt.ts';
export { parseToolCall } from '../tools.ts';

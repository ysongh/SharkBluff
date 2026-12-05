/**
 * The Shark's tools (PRP §6). Every decision, scripted or (Phase 4) from an
 * LLM, is validated against this schema; invalid output becomes `wait`.
 * Numeric limits are enforced again when a tool runs (core clamps).
 */
import { z } from 'zod';

const diamText = z.string().regex(/^\d+(\.\d{1,2})?$/);
const hbarText = z.string().regex(/^\d+(\.\d{1,8})?$/);

export const ToolCallSchema = z.discriminatedUnion('tool', [
  z.object({
    tool: z.literal('plan'),
    intent: z.enum(['shakeout', 'real_exit']),
    horizonSeconds: z.number().int().min(20).max(900),
    note: z.string().max(200),
  }),
  z.object({ tool: z.literal('dump'), tokens: diamText }),
  z.object({ tool: z.literal('buy'), hbar: hbarText }),
  z.object({ tool: z.literal('rumor'), text: z.string().min(1).max(200) }),
  z.object({
    tool: z.literal('offer'),
    player: z.string().regex(/^\d+$/),
    tokens: diamText,
    priceHbarPerToken: hbarText,
    ttlSeconds: z.number().int().min(15).max(300),
  }),
  z.object({ tool: z.literal('wait'), reason: z.string().max(200).optional() }),
]);

export type ToolCall = z.infer<typeof ToolCallSchema>;

export function parseToolCall(raw: unknown): { call: ToolCall; valid: boolean } {
  const parsed = ToolCallSchema.safeParse(raw);
  return parsed.success ? { call: parsed.data, valid: true } : { call: { tool: 'wait', reason: 'invalid tool call' }, valid: false };
}

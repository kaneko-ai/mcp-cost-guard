import type { ToolDef } from './types';

/**
 * Deterministic token estimator.
 *
 * We deliberately do NOT ship a provider tokenizer: every vendor uses a
 * different one (and Anthropic documents that its newer tokenizer yields ~30%
 * more tokens for the same text). Instead we use the widely used
 * "1 token ~= 4 characters" rule of thumb, applied to the exact JSON that a
 * client serialises for each tool. Treat results as +/- 30% estimates.
 */
export const CHARS_PER_TOKEN = 4;

const toolTokenCache = new WeakMap<ToolDef, number>();

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** Serialise a tool the way clients send it to the model (name + description + JSON schema). */
export function serializeTool(tool: ToolDef): string {
  return JSON.stringify({
    name: tool.name,
    description: tool.description ?? '',
    input_schema: tool.inputSchema ?? { type: 'object', properties: {} },
  });
}

export function estimateToolTokens(tool: ToolDef): number {
  const frozen = Object.isFrozen(tool);
  if (frozen) {
    const hit = toolTokenCache.get(tool);
    if (hit !== undefined) return hit;
  }
  const tokens = estimateTokens(serializeTool(tool));
  if (frozen) toolTokenCache.set(tool, tokens);
  return tokens;
}

export function estimateToolsTokens(tools: ToolDef[]): number {
  let sum = 0;
  for (let i = 0; i < tools.length; i++) sum += estimateToolTokens(tools[i]);
  return sum;
}

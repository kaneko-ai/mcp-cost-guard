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
  return estimateTokens(serializeTool(tool));
}

export function estimateToolsTokens(tools: ToolDef[]): number {
  let sum = 0;
  for (const t of tools) sum += estimateToolTokens(t);
  return sum;
}

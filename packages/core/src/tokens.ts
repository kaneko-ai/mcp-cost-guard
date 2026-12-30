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
const frozenSchemaJsonCache = new WeakMap<object, string>();
const DEFAULT_SCHEMA_JSON = '{"type":"object","properties":{}}';
const TOOL_WRAPPER_OVERHEAD = 40; // '{"name":'.length + ',"description":'.length + ',"input_schema":'.length + '}'.length

/** Exact UTF-16 length of JSON.stringify(s), matching V8 escaping rules without allocating a string. */
function jsonQuotedStringLength(s: string): number {
  const n = s.length;
  let len = n + 2;
  for (let i = 0; i < n; i++) {
    const ch = s.charCodeAt(i);
    if (ch >= 0x20 && ch !== 0x22 && ch !== 0x5c && (ch < 0xd800 || ch > 0xdfff)) {
      continue;
    }
    if (ch === 0x22 || ch === 0x5c || ch === 0x08 || ch === 0x09 || ch === 0x0a || ch === 0x0c || ch === 0x0d) {
      len += 1;
    } else if (ch < 0x20) {
      len += 5;
    } else if (ch <= 0xdbff) {
      if (i + 1 < n) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i++;
          continue;
        }
      }
      len += 5;
    } else {
      len += 5;
    }
  }
  return len;
}

/** Return JSON.stringify(schema), memoized via caller cache or WeakMap for frozen objects. */
export function getCachedSchemaJson(schema: unknown, schemaCache?: WeakMap<object, string>): string {
  if (schema !== null && typeof schema === 'object') {
    if (schemaCache) {
      const hit = schemaCache.get(schema);
      if (hit !== undefined) return hit;
    } else if (Object.isFrozen(schema)) {
      const hit = frozenSchemaJsonCache.get(schema);
      if (hit !== undefined) return hit;
    }
    const json = JSON.stringify(schema);
    if (schemaCache) schemaCache.set(schema, json);
    else if (Object.isFrozen(schema)) frozenSchemaJsonCache.set(schema, json);
    return json;
  }
  return JSON.stringify(schema) ?? 'null';
}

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

export function estimateToolTokens(tool: ToolDef, schemaCache?: WeakMap<object, string>): number {
  const frozen = Object.isFrozen(tool);
  if (frozen) {
    const hit = toolTokenCache.get(tool);
    if (hit !== undefined) return hit;
  }
  let tokens: number;
  if (typeof tool.name === 'string' && (tool.description === undefined || typeof tool.description === 'string')) {
    const schema = tool.inputSchema;
    const schemaLen =
      schema === undefined || schema === null
        ? DEFAULT_SCHEMA_JSON.length
        : getCachedSchemaJson(schema, schemaCache).length;
    const desc = tool.description ?? '';
    const totalLen = TOOL_WRAPPER_OVERHEAD + jsonQuotedStringLength(tool.name) + jsonQuotedStringLength(desc) + schemaLen;
    tokens = Math.ceil(totalLen / CHARS_PER_TOKEN);
  } else {
    tokens = estimateTokens(serializeTool(tool));
  }
  if (frozen) toolTokenCache.set(tool, tokens);
  return tokens;
}

export function estimateToolsTokens(tools: ToolDef[], schemaCache?: WeakMap<object, string>): number {
  let sum = 0;
  for (let i = 0; i < tools.length; i++) sum += estimateToolTokens(tools[i], schemaCache);
  return sum;
}

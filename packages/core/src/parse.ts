import { offsetToLineCol, stripJsonc } from './jsonc';
import type { ConfigFormat, ParseIssue, ParseResult, ServerEntry, ToolDef, Transport } from './types';

/** Hard limits keep the parser safe against pathological pastes. */
export const MAX_INPUT_BYTES = 2_000_000;
export const MAX_SERVERS = 500;
export const MAX_TOOLS_PER_SERVER = 2_000;
export const MAX_DEPTH = 64;

/** Max bracket nesting depth outside of strings (linear scan, no recursion). */
export function nestingDepth(text: string): number {
  let depth = 0;
  let max = 0;
  let inString = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const ch = text.charCodeAt(i);
    if (inString) {
      if (ch === 92 /* \\ */) i++;
      else if (ch === 34 /* " */) inString = false;
      continue;
    }
    if (ch === 34 /* " */) inString = true;
    else if (ch === 123 /* { */ || ch === 91 /* [ */) {
      depth++;
      if (depth > max) max = depth;
    } else if (ch === 125 /* } */ || ch === 93 /* ] */) {
      if (depth > 0) depth--;
    }
  }
  return max;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function isObject(v: unknown): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function looksLikeServer(v: unknown): boolean {
  return isObject(v) && (typeof v.command === 'string' || typeof v.url === 'string' || typeof v.serverUrl === 'string');
}

function jsonErrorIssue(err: unknown, text: string): ParseIssue {
  const msg = err instanceof Error ? err.message : String(err);
  const pos = /position (\d+)/.exec(msg);
  const lc = /line (\d+) column (\d+)/.exec(msg);
  if (lc) return { message: `Invalid JSON: ${msg}`, line: Number(lc[1]), column: Number(lc[2]) };
  if (pos) {
    const { line, column } = offsetToLineCol(text, Number(pos[1]));
    return { message: `Invalid JSON: ${msg}`, line, column };
  }
  return { message: `Invalid JSON: ${msg}` };
}

/** Browser-safe UTF-8 byte length counter (no Node Buffer dependency). */
export function utf8ByteLength(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
          continue;
        }
      }
      bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

function toStringRecord(v: unknown, field: string, server: string, warnings: ParseIssue[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (v === undefined || v === null) return out;
  if (!isObject(v)) {
    warnings.push({ message: `Server "${server}": "${field}" should be an object; ignored.` });
    return out;
  }
  for (const [k, val] of Object.entries(v)) {
    const strVal = typeof val === 'string' ? val : JSON.stringify(val);
    // Define as enumerable own property so "__proto__" neither mutates Object.prototype
    // nor gets silently swallowed by Object.prototype.__proto__ setter (bypassing MCG002/004/005).
    Object.defineProperty(out, k, {
      value: strVal,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return out;
}

function toTools(v: unknown, server: string, warnings: ParseIssue[]): ToolDef[] | undefined {
  if (v === undefined) return undefined;
  // Accept either a bare array or a full tools/list result {"tools":[...]}.
  const arr = Array.isArray(v) ? v : isObject(v) && Array.isArray(v.tools) ? v.tools : null;
  if (!arr) {
    warnings.push({ message: `Server "${server}": "tools" should be an array of tool definitions; ignored.` });
    return undefined;
  }
  const tools: ToolDef[] = [];
  for (const t of arr.slice(0, MAX_TOOLS_PER_SERVER)) {
    if (!isObject(t) || typeof t.name !== 'string') {
      warnings.push({ message: `Server "${server}": skipped a tool without a string "name".` });
      continue;
    }
    tools.push({
      name: t.name,
      description: typeof t.description === 'string' ? t.description : undefined,
      inputSchema: t.inputSchema ?? t.input_schema ?? t.parameters,
    });
  }
  if (arr.length > MAX_TOOLS_PER_SERVER) {
    warnings.push({ message: `Server "${server}": only the first ${MAX_TOOLS_PER_SERVER} tools were analysed.` });
  }
  return tools;
}

function normalizeServer(name: string, raw: Record<string, Json>, warnings: ParseIssue[]): ServerEntry {
  const url = typeof raw.url === 'string' ? raw.url : typeof raw.serverUrl === 'string' ? raw.serverUrl : undefined;
  const command = typeof raw.command === 'string' ? raw.command : undefined;
  let args: string[] = [];
  if (Array.isArray(raw.args)) {
    args = raw.args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a)));
  } else if (typeof raw.args === 'string') {
    args = raw.args.split(/\s+/).filter(Boolean);
    warnings.push({ message: `Server "${name}": "args" should be an array; split the string on whitespace.` });
  } else if (raw.args !== undefined) {
    warnings.push({ message: `Server "${name}": "args" should be an array; ignored.` });
  }
  let transport: Transport = 'unknown';
  const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : typeof raw.transport === 'string' ? raw.transport.toLowerCase() : '';
  if (type === 'stdio' || (!type && command)) transport = 'stdio';
  else if (type === 'sse') transport = 'sse';
  else if (type === 'http' || type === 'streamable-http' || type === 'streamablehttp' || (!type && url)) transport = 'http';
  if (!command && !url) {
    warnings.push({ message: `Server "${name}": has neither "command" nor "url".` });
  }
  return {
    name,
    transport,
    command,
    args,
    env: toStringRecord(raw.env, 'env', name, warnings),
    url,
    headers: toStringRecord(raw.headers, 'headers', name, warnings),
    tools: toTools(raw.tools, name, warnings),
    disabled: raw.disabled === true || raw.enabled === false,
  };
}

/**
 * Parse any of the common MCP client config shapes:
 *  - { "mcpServers": {...} }            Claude Desktop, Cursor, Windsurf, Claude Code
 *  - { "servers": {...} }               VS Code .vscode/mcp.json
 *  - { "mcp": { "servers": {...} } }    VS Code settings.json
 *  - { "<name>": { "command": ... } }   bare server map
 * Never throws; malformed input yields ok=false with positioned errors.
 */
export function parseConfig(input: string): ParseResult {
  const errors: ParseIssue[] = [];
  const warnings: ParseIssue[] = [];
  if (typeof input !== 'string') {
    return { ok: false, servers: [], errors: [{ message: 'Input must be a string.' }], warnings };
  }
  if (input.length > MAX_INPUT_BYTES || (input.length * 3 > MAX_INPUT_BYTES && utf8ByteLength(input) > MAX_INPUT_BYTES)) {
    return {
      ok: false,
      servers: [],
      errors: [{ message: `Input is larger than ${MAX_INPUT_BYTES} bytes.` }],
      warnings,
    };
  }
  const text = input.replace(/^\uFEFF/, '');
  if (text.trim() === '') {
    return { ok: true, format: 'empty', servers: [], errors, warnings };
  }
  let data: unknown;
  const cleaned = stripJsonc(text);
  if (nestingDepth(cleaned) > MAX_DEPTH) {
    return {
      ok: false,
      servers: [],
      errors: [{ message: `JSON is nested deeper than ${MAX_DEPTH} levels; refusing to analyse.` }],
      warnings,
    };
  }
  try {
    data = JSON.parse(cleaned);
  } catch (err) {
    return { ok: false, servers: [], errors: [jsonErrorIssue(err, cleaned)], warnings };
  }
  if (!isObject(data)) {
    return {
      ok: false,
      servers: [],
      errors: [{ message: 'Top-level JSON must be an object (e.g. {"mcpServers": {...}}).' }],
      warnings,
    };
  }

  let map: Record<string, Json> | null = null;
  let format: ConfigFormat = 'bare-map';
  if (isObject(data.mcpServers)) {
    map = data.mcpServers;
    format = 'mcpServers';
  } else if (isObject(data.servers)) {
    map = data.servers;
    format = 'vscode-servers';
  } else if (isObject(data.mcp) && isObject(data.mcp.servers)) {
    map = data.mcp.servers;
    format = 'vscode-settings';
  } else if (Object.values(data).some(looksLikeServer)) {
    map = data;
    format = 'bare-map';
  } else if ('mcpServers' in data || 'servers' in data) {
    errors.push({ message: '"mcpServers" / "servers" must be an object keyed by server name.' });
    return { ok: false, servers: [], errors, warnings };
  } else {
    errors.push({
      message: 'No MCP servers found. Expected "mcpServers", "servers", "mcp.servers", or a map of server objects.',
    });
    return { ok: false, servers: [], errors, warnings };
  }

  const servers: ServerEntry[] = [];
  const entries = Object.entries(map);
  if (entries.length > MAX_SERVERS) {
    warnings.push({ message: `Only the first ${MAX_SERVERS} servers were analysed.` });
  }
  for (const [name, raw] of entries.slice(0, MAX_SERVERS)) {
    if (!isObject(raw)) {
      warnings.push({ message: `Server "${name}" is not an object; skipped.` });
      continue;
    }
    servers.push(normalizeServer(name, raw, warnings));
  }
  return { ok: true, format, servers, errors, warnings };
}

import { describe, expect, it } from 'vitest';
import { stripJsonc } from '../src/jsonc';
import { MAX_INPUT_BYTES, parseConfig } from '../src/parse';
import { estimateTokens, estimateToolTokens, serializeTool } from '../src/tokens';

describe('estimateTokens', () => {
  it('uses ceil(chars / 4)', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('a')).toBe(1);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    expect(estimateTokens('x'.repeat(4000))).toBe(1000);
  });

  it('serialises tools deterministically with defaults', () => {
    const s = serializeTool({ name: 't' });
    expect(s).toBe('{"name":"t","description":"","input_schema":{"type":"object","properties":{}}}');
    expect(estimateToolTokens({ name: 't' })).toBe(Math.ceil(s.length / 4));
  });
});

describe('stripJsonc', () => {
  it('removes comments and trailing commas but not string contents', () => {
    const src = `{
      // comment
      "url": "https://example.com/a//b", /* block */
      "args": ["a", "b",],
    }`;
    const out = JSON.parse(stripJsonc(src));
    expect(out).toEqual({ url: 'https://example.com/a//b', args: ['a', 'b'] });
  });

  it('handles escaped quotes inside strings', () => {
    expect(JSON.parse(stripJsonc('{"a":"he said \\"// not a comment\\"",}'))).toEqual({ a: 'he said "// not a comment"' });
  });

  it('tolerates an unterminated block comment without hanging', () => {
    expect(() => stripJsonc('{"a":1 /* never closed')).not.toThrow();
  });
});

describe('parseConfig formats', () => {
  it('mcpServers (Claude Desktop / Cursor)', () => {
    const r = parseConfig('{"mcpServers":{"fs":{"command":"npx","args":["x"]}}}');
    expect(r.ok).toBe(true);
    expect(r.format).toBe('mcpServers');
    expect(r.servers[0]).toMatchObject({ name: 'fs', transport: 'stdio', command: 'npx', args: ['x'] });
  });

  it('VS Code .vscode/mcp.json "servers"', () => {
    const r = parseConfig('{"servers":{"gh":{"type":"http","url":"https://x.example/mcp"}}}');
    expect(r.format).toBe('vscode-servers');
    expect(r.servers[0].transport).toBe('http');
  });

  it('VS Code settings.json "mcp.servers"', () => {
    const r = parseConfig('{"editor.fontSize":12,"mcp":{"servers":{"a":{"command":"node","args":["s.js"]}}}}');
    expect(r.format).toBe('vscode-settings');
    expect(r.servers).toHaveLength(1);
  });

  it('bare server map', () => {
    const r = parseConfig('{"a":{"command":"node"},"b":{"url":"https://x.example"}}');
    expect(r.format).toBe('bare-map');
    expect(r.servers.map((s) => s.name)).toEqual(['a', 'b']);
  });

  it('sse transport and serverUrl alias', () => {
    const r = parseConfig('{"mcpServers":{"a":{"type":"sse","serverUrl":"https://x.example/sse"}}}');
    expect(r.servers[0]).toMatchObject({ transport: 'sse', url: 'https://x.example/sse' });
  });

  it('disabled servers are flagged', () => {
    const r = parseConfig('{"mcpServers":{"a":{"command":"x","disabled":true},"b":{"command":"y","enabled":false}}}');
    expect(r.servers.every((s) => s.disabled)).toBe(true);
  });

  it('accepts attached tools as array or tools/list result', () => {
    const a = parseConfig('{"mcpServers":{"a":{"command":"x","tools":[{"name":"t1"},{"name":"t2","input_schema":{}}]}}}');
    expect(a.servers[0].tools?.map((t) => t.name)).toEqual(['t1', 't2']);
    const b = parseConfig('{"mcpServers":{"a":{"command":"x","tools":{"tools":[{"name":"t1"}]}}}}');
    expect(b.servers[0].tools).toHaveLength(1);
  });

  it('strips a UTF-8 BOM', () => {
    expect(parseConfig('\uFEFF{"mcpServers":{}}').ok).toBe(true);
  });

  it('empty input is ok with zero servers', () => {
    const r = parseConfig('   \n  ');
    expect(r).toMatchObject({ ok: true, format: 'empty', servers: [] });
  });
});

describe('parseConfig malformed input', () => {
  it('reports line and column for syntax errors', () => {
    const r = parseConfig('{\n  "mcpServers": {\n    "a": { "command": "x" \n  }\n');
    expect(r.ok).toBe(false);
    expect(r.errors[0].message).toMatch(/Invalid JSON/);
    expect(r.errors[0].line).toBeGreaterThanOrEqual(1);
  });

  it.each([['[]'], ['42'], ['"str"'], ['null'], ['true']])('rejects non-object top level %s', (src) => {
    const r = parseConfig(src);
    expect(r.ok).toBe(false);
    expect(r.servers).toEqual([]);
  });

  it('rejects mcpServers that is not an object', () => {
    expect(parseConfig('{"mcpServers":[1,2]}').ok).toBe(false);
    expect(parseConfig('{"mcpServers":"x"}').ok).toBe(false);
  });

  it('rejects objects with no servers', () => {
    expect(parseConfig('{"foo":{"bar":1}}').ok).toBe(false);
  });

  it('skips non-object server entries with a warning', () => {
    const r = parseConfig('{"mcpServers":{"a":1,"b":null,"c":{"command":"x"}}}');
    expect(r.ok).toBe(true);
    expect(r.servers.map((s) => s.name)).toEqual(['c']);
    expect(r.warnings.length).toBe(2);
  });

  it('coerces odd field types with warnings instead of crashing', () => {
    const r = parseConfig('{"mcpServers":{"a":{"command":"x","args":"-y pkg","env":[1],"headers":"h","tools":"t"}}}');
    expect(r.ok).toBe(true);
    expect(r.servers[0].args).toEqual(['-y', 'pkg']);
    expect(r.servers[0].env).toEqual({});
    expect(r.servers[0].tools).toBeUndefined();
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it('stringifies non-string env values and args', () => {
    const r = parseConfig('{"mcpServers":{"a":{"command":"x","args":[1,true,{"k":1}],"env":{"PORT":8080}}}}');
    expect(r.servers[0].args).toEqual(['1', 'true', '{"k":1}']);
    expect(r.servers[0].env.PORT).toBe('8080');
  });

  it('enforces the input size limit', () => {
    const r = parseConfig(' '.repeat(MAX_INPUT_BYTES + 1));
    expect(r.ok).toBe(false);
  });

  it('non-string input does not throw', () => {
    expect(parseConfig(undefined as unknown as string).ok).toBe(false);
  });
});

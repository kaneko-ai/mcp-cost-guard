import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../scripts/bench-corpus.mjs');
const tempDirs: string[] = [];

function runBench(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('bench:corpus universal MCP benchmark harness', () => {
  it('passes --check on the 20-fixture default corpus with 100% reproducibility', () => {
    const r = runBench(['--check']);
    expect(r.code, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as {
      tokenizer: string;
      chars_per_token: number;
      reproducibility_pct: number;
      check_passed: boolean;
      summary: {
        fixture_count: number;
        unique_sha256_count: number;
        unique_signature_count: number;
        tools_min: number;
        tools_max: number;
        max_nesting_depth: number;
        max_description_chars: number;
        total_array_schemas: number;
      };
      entries: Array<{
        id: string;
        file: string;
        tokenizer: string;
        schema_tokens: number;
        payload_tokens: number;
      }>;
    };

    expect(data.check_passed).toBe(true);
    expect(data.tokenizer).toBe('deterministic_chars_div_4_ceil_v1');
    expect(data.chars_per_token).toBe(4);
    expect(data.reproducibility_pct).toBe(100);
    expect(data.summary.fixture_count).toBe(20);
    expect(data.summary.unique_sha256_count).toBe(20);
    expect(data.summary.unique_signature_count).toBe(20);
    expect(data.summary.tools_min).toBe(3);
    expect(data.summary.tools_max).toBe(100);
    expect(data.summary.max_nesting_depth).toBeGreaterThanOrEqual(14);
    expect(data.summary.max_description_chars).toBeGreaterThanOrEqual(800);
    expect(data.summary.total_array_schemas).toBeGreaterThanOrEqual(20);
    expect(data.entries).toHaveLength(20);
    for (const e of data.entries) {
      expect(e.tokenizer).toBe('deterministic_chars_div_4_ceil_v1');
      expect(Number.isInteger(e.schema_tokens) && e.schema_tokens > 0).toBe(true);
      expect(Number.isInteger(e.payload_tokens) && e.payload_tokens > 0).toBe(true);
      expect(e.file.startsWith('fixtures/mcp-corpus-20/')).toBe(true);
    }
  });

  it('measures arbitrary raw tools/list and JSON-RPC result.tools files with schema/payload separation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcg-custom-bench-'));
    tempDirs.push(dir);
    const rawFile = join(dir, 'raw-tools.json');
    const rpcFile = join(dir, 'rpc-tools.json');
    const tools = [
      {
        name: 'ping',
        description: 'Health check endpoint',
        inputSchema: { type: 'object', properties: { host: { type: 'string' } }, required: ['host'] },
      },
    ];
    writeFileSync(rawFile, JSON.stringify({ tools }, null, 2));
    writeFileSync(rpcFile, JSON.stringify({ jsonrpc: '2.0', id: 42, result: { tools, nextCursor: null } }, null, 2));

    const r = runBench(['--input', rawFile, '--input', rpcFile, '--check']);
    expect(r.code, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as {
      entries: Array<{ id: string; format: string; schema_tokens: number; payload_tokens: number }>;
    };
    expect(data.entries).toHaveLength(2);
    const rawEntry = data.entries.find((e) => e.id === 'raw-tools')!;
    const rpcEntry = data.entries.find((e) => e.id === 'rpc-tools')!;
    expect(rawEntry.format).toBe('tools-list');
    expect(rpcEntry.format).toBe('tools-list');
    // Same tool definition => identical schema_tokens; RPC envelope adds payload_tokens.
    expect(rawEntry.schema_tokens).toBe(rpcEntry.schema_tokens);
    expect(rpcEntry.payload_tokens).toBeGreaterThan(rawEntry.payload_tokens);
  });

  it('fails closed on --check when corpus has fewer than 20 fixtures or duplicates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcg-bad-corpus-'));
    tempDirs.push(dir);
    const sample = JSON.stringify({
      tools: [{ name: 'only_one', description: 'Single tool', inputSchema: { type: 'object', properties: {} } }],
    });
    writeFileSync(join(dir, 'a.json'), sample);
    writeFileSync(join(dir, 'b.json'), sample);

    const r = runBench(['--corpus', dir, '--check']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('expected 20 fixtures');
    expect(r.stderr).toContain('unique sha256');
  });
});

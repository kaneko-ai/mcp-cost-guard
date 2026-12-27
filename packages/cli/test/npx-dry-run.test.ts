import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../scripts/npx-dry-run.mjs');
const tempDirs: string[] = [];

function runHarness(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('npx dry-run harness against 20-fixture MCP corpus', () => {
  it('passes --check with 100% reproducibility, 100% core parity, and clean tarball manifest', () => {
    const r = runHarness(['--build', '--check']);
    expect(r.code, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as {
      check_passed: boolean;
      npx_shim_verified: boolean;
      fixture_count: number;
      reproducibility_pct: number;
      core_parity_pct: number;
      tarball_files: string[];
      digest_sha256: string;
    };
    expect(data.check_passed).toBe(true);
    expect(data.npx_shim_verified).toBe(true);
    expect(data.fixture_count).toBe(20);
    expect(data.reproducibility_pct).toBe(100);
    expect(data.core_parity_pct).toBe(100);
    expect(data.digest_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(data.tarball_files).toContain('bin/mcp-cost-guard.mjs');
    expect(data.tarball_files).toContain('AGENT_DOCS.md');
    expect(data.tarball_files).toContain('llms.txt');
    expect(data.tarball_files.some((f) => f.startsWith('src/') || f.startsWith('packages/') || f.startsWith('fixtures/'))).toBe(false);
  }, 60_000);

  it('renders a table summarizing all 20 fixtures and 100% reproducibility', () => {
    const r = runHarness(['--build', '--check', '--format', 'table']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain('01-minimal-fs-3');
    expect(r.stdout).toContain('20-monolith-mega-100');
    expect(r.stdout).toContain('repro: 100%');
    expect(r.stdout).toContain('parity: 100%');
  }, 60_000);

  it('fails closed when pointed at an incomplete corpus directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcg-npx-bad-'));
    tempDirs.push(dir);
    writeFileSync(
      join(dir, 'single.json'),
      JSON.stringify({ tools: [{ name: 'only', description: 'One tool', inputSchema: { type: 'object', properties: {} } }] }),
    );
    const r = runHarness(['--build', '--corpus', dir, '--check']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('expected at least 20 fixtures');
  }, 60_000);
});

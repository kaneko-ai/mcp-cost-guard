import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type CliIO } from '../src/cli';
import { DOCS, findDocs, getDoc } from '../src/docs';

function runCli(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    readFile: () => {
      throw new Error('ENOENT');
    },
    readStdin: () => '',
    isTTY: false,
  };
  const code = main(argv, io);
  return { code, out: out.join(''), err: err.join('') };
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'bin') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|mjs|js)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('CLI cold-start discoverability (vgpu rule)', () => {
  it('--help advertises every top-level command and flag', () => {
    const r = runCli(['--help']);
    expect(r.code).toBe(0);
    for (const cmd of ['audit', 'models', 'docs', '--help', '--version']) {
      expect(r.out).toContain(cmd);
    }
    for (const opt of ['--model', '--requests', '--days', '--cache', '--json', '--fail-on', '--max-monthly', '--no-color']) {
      expect(r.out).toContain(opt);
    }
  });

  it('--help advertises exit codes 0, 1, and 2', () => {
    const r = runCli(['--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Exit codes');
    expect(r.out).toMatch(/\b0\s+success/);
    expect(r.out).toMatch(/\b1\s+gate failed/);
    expect(r.out).toMatch(/\b2\s+usage error/);
  });

  it('--help advertises Fail-Closed behavior and points to docs cat fail-closed', () => {
    const r = runCli(['--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Fail-closed');
    expect(r.out).toContain('docs cat fail-closed');
  });

  it('--help lists every bundled doc topic id', () => {
    const r = runCli(['--help']);
    expect(r.code).toBe(0);
    for (const d of DOCS) expect(r.out).toContain(d.id);
  });

  it('audit --help exits 0 and explains options, exit codes, and fail-closed link', () => {
    const r = runCli(['audit', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('--max-monthly');
    expect(r.out).toContain('Exit codes:');
    expect(r.out).toContain('fail-closed');
  });

  it('models --help exits 0 and documents verification_status', () => {
    const r = runCli(['models', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('verification_status');
    expect(r.out).toContain('needs_human_verification');
  });

  it('docs --help exits 0 and lists find, cat, and all topics', () => {
    const r = runCli(['docs', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('find <query>');
    expect(r.out).toContain('cat <topic>');
    for (const d of DOCS) expect(r.out).toContain(d.id);
  });

  it('models command displays verification_status for all 12 rows', () => {
    const r = runCli(['models']);
    expect(r.code).toBe(0);
    const dataRows = r.out.trim().split('\n').slice(1);
    expect(dataRows).toHaveLength(12);
    for (const row of dataRows) {
      expect(row).toContain('verified');
      expect(row).not.toContain('needs_human_verification');
    }
  });

  it('docs find reaches fail-closed topic from natural queries', () => {
    expect(findDocs('fail-closed')[0].id).toBe('fail-closed');
    expect(findDocs('budget_exceeded')[0].id).toBe('fail-closed');
    expect(findDocs('corrupted pricing').map((d) => d.id)).toContain('fail-closed');
    expect(findDocs('concurrency')[0].id).toBe('fail-closed');
  });

  it('docs cat fail-closed documents every Fail-Closed condition', () => {
    const r = runCli(['docs', 'cat', 'fail-closed']);
    expect(r.code).toBe(0);
    for (const term of [
      'budget_exceeded',
      'unknown_model',
      'invalid_tokens',
      'corrupted_pricing',
      'invalid_budget',
      'pico-USD',
      'Limit + 1 token',
      'interceptAsync',
    ]) {
      expect(r.out).toContain(term);
    }
  });

  it('docs cat pricing documents schema v2 verification fields', () => {
    const r = runCli(['docs', 'cat', 'pricing']);
    expect(r.code).toBe(0);
    for (const field of ['schema_version 2', 'per 1M tokens', 'cache_write', 'as_of', 'verification_status', 'source_url']) {
      expect(r.out).toContain(field);
    }
  });

  it('docs cat rules covers MCG001 through MCG008 including URL userinfo and __proto__', () => {
    const body = getDoc('rules')!.body;
    for (let i = 1; i <= 8; i++) expect(body).toContain(`MCG00${i}`);
    expect(body).toContain('URL userinfo');
    expect(body).toContain('__proto__');
  });

  it('docs cat ci documents exit codes 0, 1, 2 and pico-USD --max-monthly', () => {
    const r = runCli(['docs', 'cat', 'ci']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('--max-monthly');
    expect(r.out).toContain('pico-USD');
    expect(r.out).toMatch(/^\s*0\s+/m);
    expect(r.out).toMatch(/^\s*1\s+/m);
    expect(r.out).toMatch(/^\s*2\s+/m);
  });

  it('zero empty or bare swallowing catch blocks exist across packages/, src/, and scripts/', () => {
    const root = resolve(__dirname, '../../..');
    const files = [
      ...collectSourceFiles(join(root, 'packages')),
      ...collectSourceFiles(join(root, 'src')),
      ...collectSourceFiles(join(root, 'scripts')),
    ];
    expect(files.length).toBeGreaterThanOrEqual(15);
    const bareCatchRe = /\bcatch\s*\{/;
    const emptyCatchRe = /\bcatch\s*\([^)]*\)\s*\{\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\}/;
    const violations: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      if (bareCatchRe.test(text)) violations.push(`bare catch: ${file}`);
      if (emptyCatchRe.test(text)) violations.push(`empty catch: ${file}`);
    }
    expect(violations).toEqual([]);
  });
});

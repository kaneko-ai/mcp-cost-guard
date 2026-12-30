import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../scripts/check-ascii-oss.mjs');
const tempDirs: string[] = [];

function runGate(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

function makeRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mcg-ascii-'));
  tempDirs.push(dir);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, body, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('check-ascii-oss hygiene gate (sakoku rule)', () => {
  it('passes cleanly on the repository with 0 hits', () => {
    const r = runGate([]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('0 hits');
  });

  it('passes on pure ASCII docs and allowlisted typography in cli.ts', () => {
    const dir = makeRepo({
      'README.md': '# English OSS\nAll ASCII text.\n',
      'packages/cli/src/cli.ts': 'export const sep = " \u00b7 ";\n',
    });
    const r = runGate(['--root', dir, '--skip-cli']);
    expect(r.code, r.out).toBe(0);
  });

  it.each([
    ['Hiragana', '\u3042'],
    ['Katakana', '\u30a2'],
    ['Kanji', '\u65e5\u672c'],
    ['Fullwidth punctuation', '\uff01'],
    ['Fullwidth latin', '\uff21'],
  ])('fails closed when %s leaks into English OSS docs or code', (_label, ch) => {
    const dir = makeRepo({
      'README.md': `# Tool\nUnexpected char: ${ch}\n`,
    });
    const r = runGate(['--root', dir, '--skip-cli']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('[cjk-fullwidth]');
  });

  it('fails closed on non-allowlisted symbols in AGENT_DOCS.md', () => {
    const dir = makeRepo({
      'AGENT_DOCS.md': '# Agent Docs\nSymbol: \u00d7\n',
    });
    const r = runGate(['--root', dir, '--skip-cli']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('[non-ascii]');
  });
});

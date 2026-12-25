import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const OPSEC = resolve(__dirname, '../../../scripts/opsec-check.mjs');
const dirs: string[] = [];

function repoWith(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'mcg-opsec-'));
  dirs.push(d);
  execFileSync('git', ['init', '-q'], { cwd: d });
  for (const [f, c] of Object.entries(files)) writeFileSync(join(d, f), c);
  return d;
}

function run(cwd: string) {
  const r = spawnSync(process.execPath, [OPSEC], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const b64 = (s: string) => Buffer.from(s, 'base64').toString('utf8');

describe('OPSEC gate detects leaks (self-test)', () => {
  it('passes on a clean repo', () => {
    expect(run(repoWith({ 'a.md': 'MCP Cost Guard, plain English text.\n' })).code).toBe(0);
  });

  it.each([
    ['local macOS path', 'path: /' + 'Users/someone/project\n', 'local-path'],
    ['local Windows path', 'C:\\' + 'Users\\someone\\x\n', 'local-path'],
    ['email', 'contact: someone' + '@' + 'mail.test.org\n', 'email'],
    ['researcher id', 'id ' + ['0000', '0002', '1825', '0097'].join('-') + '\n', 'researcher-id'],
    ['CJK text', 'title: ' + String.fromCharCode(0x65e5, 0x672c) + '\n', 'cjk-text'],
    ['cross brand', 'see ' + b64('c2lsaWNvbmJlbmNo') + ' for more\n', 'banned-token'],
    ['banned license', 'license: ' + b64('TUlUTkM=') + '-1.0\n', 'banned-token'],
    ['banned model ref', 'built on ' + b64('R2VtbWE=') + ' 4\n', 'banned-model-ref'],
  ])('flags %s', (_name, content, rule) => {
    const r = run(repoWith({ 'leak.txt': content }));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`[${rule}]`);
  });

  it('allows example.com addresses used in fixtures', () => {
    expect(run(repoWith({ 'a.md': 'user' + '@' + 'example.com\n' })).code).toBe(0);
  });
});

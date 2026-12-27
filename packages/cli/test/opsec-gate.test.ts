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
    ['local POSIX home path', 'path: /' + 'home/someone/project\n', 'local-path'],
    ['local Windows path', 'C:\\' + 'Users\\someone\\x\n', 'local-path'],
    ['email', 'contact: someone' + '@' + 'mail.test.org\n', 'email'],
    ['researcher id', 'id ' + ['0000', '0002', '1825', '0097'].join('-') + '\n', 'researcher-id'],
    ['CJK text', 'title: ' + String.fromCharCode(0x65e5, 0x672c) + '\n', 'cjk-text'],
    ['cross brand', 'see ' + b64('c2lsaWNvbmJlbmNo') + ' for more\n', 'banned-token'],
    ['external brand 1', 'see ' + b64('bW9uZXlmb3J3YXJk') + '\n', 'banned-token'],
    ['external brand 2', 'see ' + b64('eHNlcnZlcg==') + '\n', 'banned-token'],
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

  it('flags banned token in real commit author name or message', () => {
    const d = repoWith({ 'a.md': 'clean\n' });
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: b64('QWlUb29sTGFi'),
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'MCP Cost Guard',
      GIT_COMMITTER_EMAIL: 'bot@example.com',
    };
    execFileSync('git', ['add', 'a.md'], { cwd: d });
    execFileSync('git', ['commit', '-q', '-m', 'chore: test'], { cwd: d, env });
    const r = run(d);
    expect(r.code).toBe(1);
    expect(r.out).toContain('[banned-token]');
  });

  it('skips only synthetic GitHub PR preview merge commits on clean history', () => {
    const d = repoWith({ 'a.md': 'clean\n' });
    const cleanEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'MCP Cost Guard',
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'MCP Cost Guard',
      GIT_COMMITTER_EMAIL: 'bot@example.com',
    };
    execFileSync('git', ['add', 'a.md'], { cwd: d });
    execFileSync('git', ['commit', '-q', '-m', 'feat: base'], { cwd: d, env: cleanEnv });
    const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).trim();
    execFileSync('git', ['checkout', '-q', '-b', 'topic'], { cwd: d });
    writeFileSync(join(d, 'b.md'), 'clean topic\n');
    execFileSync('git', ['add', 'b.md'], { cwd: d });
    execFileSync('git', ['commit', '-q', '-m', 'feat: topic'], { cwd: d, env: cleanEnv });
    const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).trim();
    execFileSync('git', ['checkout', '-q', '-B', 'pr-merge', baseSha], { cwd: d });
    const mergeEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: b64('QWlUb29sTGFi'),
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'GitHub',
      GIT_COMMITTER_EMAIL: 'noreply' + '@' + 'github.com',
    };
    execFileSync('git', ['merge', '-q', '--no-ff', '-m', `Merge ${headSha} into ${baseSha}`, 'topic'], { cwd: d, env: mergeEnv });
    const r = run(d);
    expect(r.code).toBe(0);
  });

  it.each([
    ['cross brand hyphen 5', 'see ' + b64('c2l0ZS1mYWN0b3J5') + '\n'],
    ['cross brand hyphen 6', 'see ' + b64('cGVzdC1xdW90ZQ==') + '\n'],
    ['cross brand word token', 'sold on ' + b64('Ym9vdGg=') + ' today\n'],
  ])('flags %s', (_name, content) => {
    const r = run(repoWith({ 'leak.txt': content }));
    expect(r.code).toBe(1);
    expect(r.out).toContain('[banned-token]');
  });

  it('exempts GitHub web PR merge author/subject while scanning merge body fail-closed', () => {
    const d = repoWith({ 'a.md': 'clean\n' });
    const cleanEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'MCP Cost Guard',
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'MCP Cost Guard',
      GIT_COMMITTER_EMAIL: 'bot@example.com',
    };
    execFileSync('git', ['add', 'a.md'], { cwd: d });
    execFileSync('git', ['commit', '-q', '-m', 'feat: base'], { cwd: d, env: cleanEnv });
    const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).trim();
    execFileSync('git', ['checkout', '-q', '-b', 'topic'], { cwd: d });
    writeFileSync(join(d, 'b.md'), 'clean topic\n');
    execFileSync('git', ['add', 'b.md'], { cwd: d });
    execFileSync('git', ['commit', '-q', '-m', 'feat: topic'], { cwd: d, env: cleanEnv });
    execFileSync('git', ['checkout', '-q', '-B', 'main', baseSha], { cwd: d });
    const mergeEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: b64('QWlUb29sTGFi'),
      GIT_AUTHOR_EMAIL: 'bot@example.com',
      GIT_COMMITTER_NAME: 'GitHub',
      GIT_COMMITTER_EMAIL: 'noreply' + '@' + 'github.com',
    };
    const owner = b64('a2FuZWtv') + '-ai';
    execFileSync('git', ['merge', '-q', '--no-ff', '-m', `Merge pull request #1 from ${owner}/feat/topic`, 'topic'], {
      cwd: d,
      env: mergeEnv,
    });
    expect(run(d).code).toBe(0);

    // Body leak inside a GitHub web PR merge commit MUST still fail.
    execFileSync('git', ['reset', '-q', '--hard', baseSha], { cwd: d });
    execFileSync(
      'git',
      ['merge', '-q', '--no-ff', '-m', `Merge pull request #2 from ${owner}/feat/topic`, '-m', `leaked ${b64('c2lsaWNvbmJlbmNo')}`, 'topic'],
      { cwd: d, env: mergeEnv },
    );
    const bad = run(d);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('[banned-token]');
  });

  it.each([
    ['monid live secret', 'token=monid_live_abcdef123456\n', 'monid-secret'], // opsec-allow: rule-fixture
    ['api key leak', 'key=ghp_A1b2C3d4E5f6G7h8I9j0K1\n', 'api-key-leak'], // opsec-allow: rule-fixture
    ['affiliate shorturl', 'buy https://bit.ly/promo123\n', 'affiliate-shorturl'], // opsec-allow: rule-fixture
    ['banned scraper', 'url https://fxtwitter.com/example_user/status/1\n', 'banned-scraper'], // opsec-allow: rule-fixture
    ['x post url', 'src https://x.com/example_user/status/123456\n', 'x-post-url'], // opsec-allow: rule-fixture
    ['social handle', 'author: @example_handle\n', 'social-handle'], // opsec-allow: rule-fixture
    ['named enterprise', 'method: ' + b64('a2V5ZW5jZQ==') + ' style\n', 'named-enterprise'], // opsec-allow: rule-fixture
  ])('flags %s', (_name, content, rule) => {
    const r = run(repoWith({ 'leak.txt': content }));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`[${rule}]`);
  });

  it('allows benign CSS/JSDoc/npm @ tokens', () => {
    expect(run(repoWith({ 'a.css': '@tailwind base;\n@layer components {}\n' })).code).toBe(0);
    expect(run(repoWith({ 'b.md': 'install pkg@latest or @types/node\n' })).code).toBe(0);
  });
});

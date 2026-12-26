import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../scripts/lint-dist.mjs');
const KIT = resolve(__dirname, '../../../docs/show_hn_kit.md');
const dirs: string[] = [];

const b64 = (s: string) => Buffer.from(s, 'base64').toString('utf8');

function runLint(filePath: string) {
  const r = spawnSync(process.execPath, [SCRIPT, '--file', filePath], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

function makeFixture(overrides: Partial<Record<'heading' | 'title' | 'showHn' | 'x1' | 'x2' | 'reddit' | 'extra', string>> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'mcg-lint-dist-'));
  dirs.push(dir);
  const content = `# Launch Kit

## ${overrides.heading ?? '2026-12-28 Mobile 1-Tap Launch TOP 3 (1 Show HN + 2 English X Posts)'}

Title: \`${overrides.title ?? 'Show HN: MCP Cost Guard - Estimate tool-schema token tax'}\`

<!-- channel:show-hn-top -->
\`\`\`text
${overrides.showHn ?? 'I built MCP Cost Guard to calculate static per-request token cost offline.\nReproduce: node bin/mcp-cost-guard.mjs audit examples/bloated-40.json'}
\`\`\`

<!-- channel:x-post-1 -->
\`\`\`text
${overrides.x1 ?? 'Measured MCP fixtures show 3 tools at 536 tok/req versus 40 tools at 20,679 tok/req before any user message arrives.'}
\`\`\`

<!-- channel:x-post-2 -->
\`\`\`text
${overrides.x2 ?? 'Run static security audits against cursor configs locally with integer pico-USD monthly caps and exit code 1 gating.'}
\`\`\`

## Reddit

<!-- channel:reddit -->
\`\`\`text
${overrides.reddit ?? 'Baseline context grows rapidly when servers register dozens of verbose JSON schemas on every loop iteration.\n\nDisclosure: I am the author of MCP Cost Guard.'}
\`\`\`

${overrides.extra ?? ''}
`;
  const path = join(dir, 'kit.md');
  writeFileSync(path, content);
  return path;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('lint:dist quarantine gate', () => {
  it('passes cleanly on docs/show_hn_kit.md', () => {
    const r = runLint(KIT);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('lint:dist passed');
  });

  it.each([
    ['brand spaced', b64('QXV0b1Rvb2wgTGFi')],
    ['marketplace word', b64('Qk9PVEg=')],
    ['brand 3', b64('U2lsaWNvbkJlbmNo')],
    ['brand 2', b64('c29udG9rdQ==')],
    ['brand 1', b64('aGF5YW1paHlv')],
    ['cross brand 5', b64('c2l0ZS1mYWN0b3J5')],
    ['cross brand 6', b64('cGVzdC1xdW90ZQ==')],
    ['personal token', b64('a2FuZWtv')],
  ])('rejects banned cross-brand or personal token: %s', (_label, tok) => {
    const r = runLint(makeFixture({ extra: `Mentioning ${tok} here.` }));
    expect(r.code).toBe(1);
    expect(r.out).toContain('[banned-token]');
  });

  it('rejects email, local path, and CJK text', () => {
    expect(runLint(makeFixture({ extra: 'contact person' + '@' + 'corp.test.org' })).code).toBe(1);
    expect(runLint(makeFixture({ extra: '/' + 'Users/dev/secret' })).code).toBe(1);
    expect(runLint(makeFixture({ extra: String.fromCharCode(0x65e5, 0x672c) })).code).toBe(1);
  });

  it('rejects missing pinned TOP 3 header, oversized title, and X post exceeding 250 weight', () => {
    expect(runLint(makeFixture({ heading: 'Overview' })).code).toBe(1);
    expect(runLint(makeFixture({ title: 'Show HN: ' + 'a'.repeat(80) })).code).toBe(1);
    expect(runLint(makeFixture({ x1: 'x'.repeat(250) })).code).toBe(0);
    expect(runLint(makeFixture({ x1: 'x'.repeat(251) })).code).toBe(1);
  });

  it('enforces Show HN authorship, repro command, zero hype, zero emoji, zero exclamation marks', () => {
    expect(runLint(makeFixture({ showHn: 'Check out mcp-cost-guard audit examples/lean.json' })).code).toBe(1);
    expect(runLint(makeFixture({ showHn: 'I built a calculator without commands.' })).code).toBe(1);
    expect(runLint(makeFixture({ showHn: 'I built a revolutionary tool! node bin/mcp-cost-guard.mjs audit a.json' })).code).toBe(1);
    expect(runLint(makeFixture({ showHn: 'I built a tool \u{1F680} node bin/mcp-cost-guard.mjs audit a.json' })).code).toBe(1);
  });

  it('enforces Reddit findings-first opening and explicit author disclosure', () => {
    expect(runLint(makeFixture({ reddit: 'I built a tool.\n\nDisclosure: I am the author.' })).code).toBe(1);
    expect(runLint(makeFixture({ reddit: 'Empirical note on schema bloat across turns.' })).code).toBe(1);
  });

  it('rejects cross-channel copy-pasted sentences', () => {
    const shared = 'Every enabled server injects its full JSON schema into every single turn of the agent loop.';
    const r = runLint(
      makeFixture({
        showHn: `I built MCP Cost Guard. ${shared} Run mcp-cost-guard audit examples/lean.json`,
        reddit: `${shared} Here are measured observations.\n\nDisclosure: I am the author.`,
      }),
    );
    expect(r.code).toBe(1);
    expect(r.out).toContain('copy-paste');
  });

  it('quarantines jp-bio-data to <= 1 natural line outside Show HN', () => {
    expect(runLint(makeFixture({ extra: 'Compatible with jp-bio-data Apify pipelines.' })).code).toBe(0);
    expect(runLint(makeFixture({ extra: 'Line 1 jp-bio-data.\nLine 2 jp-bio-data.' })).code).toBe(1);
    expect(runLint(makeFixture({ showHn: 'I built MCP Cost Guard for jp-bio-data via mcp-cost-guard audit a.json' })).code).toBe(1);
  });
});

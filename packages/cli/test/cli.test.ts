import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../../src/data/presets';
import { main, parseAuditArgs, type CliIO } from '../src/cli';
import { findDocs, getDoc, DOCS } from '../src/docs';

function io(files: Record<string, string> = {}, stdin = '') {
  const out: string[] = [];
  const err: string[] = [];
  const x: CliIO = {
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    readFile: (p) => {
      if (!(p in files)) throw new Error('ENOENT: no such file');
      return files[p];
    },
    readStdin: () => stdin,
    isTTY: false,
  };
  return { x, out: () => out.join(''), err: () => err.join('') };
}

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.text;

describe('cli: help, version, models', () => {
  it('prints help with no args and exits 0', () => {
    const t = io();
    expect(main([], t.x)).toBe(0);
    expect(t.out()).toContain('mcp-cost-guard audit <file|->');
  });

  it('--version', () => {
    const t = io();
    expect(main(['--version'], t.x)).toBe(0);
    expect(t.out().trim()).toMatch(/^\d+\.\d+\.\d+|0\.0\.0-dev$/);
  });

  it('models lists every pricing row with source and date', () => {
    const t = io();
    expect(main(['models'], t.x)).toBe(0);
    expect(t.out()).toContain('claude-sonnet-5.6');
    expect(t.out()).toContain('https://platform.claude.com/docs/en/about-claude/pricing');
    expect(t.out()).toContain('2026-12-25');
  });

  it('unknown command exits 2', () => {
    const t = io();
    expect(main(['frobnicate'], t.x)).toBe(2);
    expect(t.err()).toContain('unknown command');
  });
});

describe('cli: audit', () => {
  it('renders a text report with cost, servers, findings and formula', () => {
    const t = io({ 'cfg.json': preset('bloated') });
    expect(main(['audit', 'cfg.json'], t.x)).toBe(0);
    const o = t.out();
    expect(o).toMatch(/Monthly tool-schema cost: \$[\d,]+\.\d\d/);
    expect(o).toContain('Overlap');
    expect(o).toContain('How this was calculated');
    expect(o).not.toContain('\x1b['); // no colour when not a TTY
  });

  it('reads stdin with "-"', () => {
    const t = io({}, preset('lean'));
    expect(main(['audit', '-'], t.x)).toBe(0);
    expect(t.out()).toContain('3/3 active servers');
  });

  it('--json emits a parseable report with the same numbers as the engine', () => {
    const t = io({ 'c.json': preset('lean') });
    expect(main(['audit', 'c.json', '--json', '--model', 'gpt-6.2-sol', '--requests', '100', '--days', '20', '--cache', '0.5'], t.x)).toBe(0);
    const j = JSON.parse(t.out());
    expect(j.tool).toBe('mcp-cost-guard');
    expect(j.options).toMatchObject({ modelKey: 'gpt-6.2-sol', requestsPerDay: 100, daysPerMonth: 20, cacheHitRate: 0.5 });
    const T = j.totals.overheadTokens;
    expect(j.cost.monthlyUsd).toBeCloseTo((T * (0.5 * 2 + 0.5 * 0.1) * 100 * 20) / 1e6, 9);
  });

  it('--fail-on high exits 1 on the risky preset and 0 on the lean one', () => {
    const t1 = io({ r: preset('risky') });
    expect(main(['audit', 'r', '--fail-on', 'high'], t1.x)).toBe(1);
    const t2 = io({ l: preset('lean') });
    expect(main(['audit', 'l', '--fail-on', 'low'], t2.x)).toBe(0);
  });

  it('never prints a raw secret from the risky preset', () => {
    const t = io({ r: preset('risky') });
    main(['audit', 'r', '--json'], t.x);
    expect(t.out()).not.toMatch(/ghp_[A-Za-z0-9]{20,}/);
    expect(t.out()).not.toContain('not-a-real-pass');
  });

  it('--max-monthly fails when over budget', () => {
    const t = io({ b: preset('bloated') });
    expect(main(['audit', 'b', '--max-monthly', '1'], t.x)).toBe(1);
    expect(t.err()).toContain('budget exceeded');
    const t2 = io({ b: preset('bloated') });
    expect(main(['audit', 'b', '--max-monthly=100000'], t2.x)).toBe(0);
  });

  it('exit 2 for missing file, malformed JSON, bad flags', () => {
    expect(main(['audit', 'nope.json'], io().x)).toBe(2);
    const bad = io({ b: '{"mcpServers": {' });
    expect(main(['audit', 'b'], bad.x)).toBe(2);
    expect(bad.err()).toContain('Invalid JSON');
    expect(main(['audit'], io().x)).toBe(2);
    expect(main(['audit', 'x', '--cache', '5'], io({ x: '{}' }).x)).toBe(2);
    expect(main(['audit', 'x', '--model', 'nope'], io({ x: '{}' }).x)).toBe(2);
    expect(main(['audit', 'x', '--fail-on', 'critical'], io({ x: '{}' }).x)).toBe(2);
    expect(main(['audit', 'x', '--requests', '-3'], io({ x: '{}' }).x)).toBe(2);
    expect(main(['audit', 'x', '--wat'], io({ x: '{}' }).x)).toBe(2);
  });

  it('parseAuditArgs supports --flag=value', () => {
    expect(parseAuditArgs(['f', '--requests=50', '--cache=0.25'], false)).toMatchObject({ file: 'f', requests: 50, cache: 0.25 });
  });

  it('defaults to the documented model (claude-sonnet-5.6)', () => {
    expect(parseAuditArgs(['f'], false).model).toBe('claude-sonnet-5.6');
  });

  it('examples/*.json stay identical to the web presets', async () => {
    const { readFileSync } = await import('node:fs');
    for (const id of ['minimal-3', 'ide-12', 'bloated-40', 'bloated', 'lean']) {
      const file = readFileSync(new URL(`../../../examples/${id}.json`, import.meta.url), 'utf8');
      expect(file).toBe(PRESETS.find((p) => p.id === id)!.text);
    }
  });
});

describe('cli: docs', () => {
  it('docs lists topics', () => {
    const t = io();
    expect(main(['docs'], t.x)).toBe(0);
    for (const d of DOCS) expect(t.out()).toContain(d.id);
  });

  it('docs find ranks the obvious topic first', () => {
    expect(findDocs('caching')[0].id).toBe('caching');
    expect(findDocs('exit code')[0].id).toBe('ci');
    expect(findDocs('zzzz-no-match')).toEqual([]);
    const t = io();
    expect(main(['docs', 'find', 'secret'], t.x)).toBe(0);
    expect(t.out()).toContain('rules');
  });

  it('docs cat prints a topic and rejects unknown ones', () => {
    const t = io();
    expect(main(['docs', 'cat', 'method'], t.x)).toBe(0);
    expect(t.out()).toContain('P_eff');
    expect(main(['docs', 'cat', 'nope'], io().x)).toBe(2);
    expect(getDoc('RULES')?.id).toBe('rules');
  });

  it('every rule id used by the engine is documented', () => {
    const rules = getDoc('rules')!.body;
    for (let i = 1; i <= 8; i++) expect(rules).toContain(`MCG00${i}`);
  });

  it('bare docs prints full offline reference including flags, exit codes, 2027-01-12 cutover, and CI snippet', () => {
    const t = io();
    expect(main(['docs'], t.x)).toBe(0);
    const out = t.out();
    expect(out).toContain('mcp-cost-guard audit <file|->');
    expect(out).toContain('--max-monthly');
    expect(out).toContain('Exit Codes');
    expect(out).toContain('2027-01-12');
    expect(out).toContain('gemini-helium');
    expect(out).toContain('GitHub Actions');
  });

  it('docs --list and docs <topic> work offline and reject unknown topics', () => {
    const listRes = io();
    expect(main(['docs', '--list'], listRes.x)).toBe(0);
    for (const d of DOCS) expect(listRes.out()).toContain(d.id);

    const directPricing = io();
    expect(main(['docs', 'pricing'], directPricing.x)).toBe(0);
    expect(directPricing.out()).toContain('2027-01-12');
    expect(directPricing.out()).toContain('gemini-4-carbon');
    expect(directPricing.out()).toContain('gemini-4-neon');

    const directBad = io();
    expect(main(['docs', 'does-not-exist'], directBad.x)).toBe(2);
  });
});

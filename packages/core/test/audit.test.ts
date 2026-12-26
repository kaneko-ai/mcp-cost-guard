import { describe, expect, it } from 'vitest';
import { getPreset, PRESETS } from '../../../src/data/presets';
import { audit } from '../src/audit';
import { defaultCatalog, defaultData } from '../src/data';
import { analyzeRedundancy } from '../src/redundancy';
import { parseConfig } from '../src/parse';
import { sizeServer } from '../src/catalog';

const OPTS = { modelKey: 'claude-sonnet-5.6', requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0 };

describe('catalog sizing', () => {
  it('exact tools override catalog estimates', () => {
    const r = parseConfig('{"mcpServers":{"fs":{"command":"npx","args":["@modelcontextprotocol/server-filesystem@1.0.0"],"tools":[{"name":"a"}]}}}');
    const z = sizeServer(r.servers[0], defaultCatalog);
    expect(z.basis).toBe('exact-tools');
    expect(z.tools).toBe(1);
    expect(z.profileId).toBe('filesystem');
  });

  it('unknown servers fall back to the default profile', () => {
    const r = parseConfig('{"mcpServers":{"x":{"command":"node","args":["./my.js"]}}}');
    const z = sizeServer(r.servers[0], defaultCatalog);
    expect(z.basis).toBe('default-estimate');
    expect(z.tokens).toBe(defaultCatalog.default_profile.est_tools * defaultCatalog.default_profile.est_tokens_per_tool);
  });

  it('longest pattern wins (mcp/github is not mcp/git)', () => {
    const r = parseConfig('{"mcpServers":{"x":{"command":"docker","args":["run","mcp/github:1.0"]}}}');
    expect(sizeServer(r.servers[0], defaultCatalog).profileId).toBe('github');
  });
});

describe('redundancy', () => {
  it('detects duplicate packages and keeps the largest', () => {
    const r = parseConfig(
      JSON.stringify({
        mcpServers: {
          a: { command: 'npx', args: ['@modelcontextprotocol/server-memory@1.0.0'] },
          b: { command: 'npx', args: ['@modelcontextprotocol/server-memory@1.0.0'] },
        },
      }),
    );
    const sizes = r.servers.map((s) => sizeServer(s, defaultCatalog));
    const rep = analyzeRedundancy(r.servers, sizes, defaultCatalog);
    expect(rep.groups).toHaveLength(1);
    expect(rep.groups[0].kind).toBe('duplicate-package');
    expect(rep.groups[0].removable).toEqual(['b']);
    expect(rep.redundantTokens).toBe(sizes[1].tokens);
  });

  it('detects category overlap (puppeteer + playwright) and removes the smaller', () => {
    const r = parseConfig(
      JSON.stringify({
        mcpServers: {
          pw: { command: 'npx', args: ['@playwright/mcp@1.0.0'] },
          pp: { command: 'npx', args: ['@modelcontextprotocol/server-puppeteer@1.0.0'] },
        },
      }),
    );
    const sizes = r.servers.map((s) => sizeServer(s, defaultCatalog));
    const rep = analyzeRedundancy(r.servers, sizes, defaultCatalog);
    expect(rep.groups[0]).toMatchObject({ kind: 'category-overlap', key: 'browser-automation', removable: ['pp'] });
  });

  it('counts duplicate tool names across servers with attached tool lists', () => {
    const r = parseConfig(
      JSON.stringify({
        mcpServers: {
          a: { command: 'x', tools: [{ name: 'search' }, { name: 'a_only' }] },
          b: { command: 'y', tools: [{ name: 'search' }] },
        },
      }),
    );
    const sizes = r.servers.map((s) => sizeServer(s, defaultCatalog));
    const rep = analyzeRedundancy(r.servers, sizes, defaultCatalog);
    expect(rep.groups.find((g) => g.kind === 'duplicate-tool-name')?.key).toBe('search');
    expect(rep.redundantTools).toBe(1);
  });

  it('disabled servers are ignored', () => {
    const r = parseConfig(
      JSON.stringify({
        mcpServers: {
          pw: { command: 'npx', args: ['@playwright/mcp@1.0.0'] },
          pp: { command: 'npx', args: ['@modelcontextprotocol/server-puppeteer@1.0.0'], disabled: true },
        },
      }),
    );
    const sizes = r.servers.map((s) => sizeServer(s, defaultCatalog));
    expect(analyzeRedundancy(r.servers, sizes, defaultCatalog).groups).toEqual([]);
  });
});

describe('audit on presets', () => {
  it('includes 3 measured tools/list presets plus 3 config presets', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['minimal-3', 'ide-12', 'bloated-40', 'lean', 'bloated', 'risky']);
    const r3 = audit(getPreset('minimal-3')!.text, OPTS, defaultData);
    const r12 = audit(getPreset('ide-12')!.text, OPTS, defaultData);
    const r40 = audit(getPreset('bloated-40')!.text, OPTS, defaultData);
    expect(r3.sizes[0].basis).toBe('exact-tools');
    expect(r12.sizes[0].basis).toBe('exact-tools');
    expect(r40.sizes[0].basis).toBe('exact-tools');
    expect([r3.totals.tools, r12.totals.tools, r40.totals.tools]).toEqual([3, 12, 40]);
    expect(r3.cost!.monthlyUsd).toBeLessThan(r12.cost!.monthlyUsd);
    expect(r12.cost!.monthlyUsd).toBeLessThan(r40.cost!.monthlyUsd);
    expect(r3.findings).toEqual([]);
    expect(r12.findings).toEqual([]);
    expect(r40.findings).toEqual([]);
  });

  it('bloated preset: 12 servers, overlap groups, >40 tools, savings > 0', () => {
    const r = audit(getPreset('bloated')!.text, OPTS, defaultData);
    expect(r.parse.ok).toBe(true);
    expect(r.totals.servers).toBe(12);
    expect(r.redundancy.groups.map((g) => g.key).sort()).toEqual(['browser-automation', 'filesystem', 'web-fetch', 'web-search']);
    expect(r.totals.tools).toBeGreaterThan(40);
    expect(r.findings.some((f) => f.ruleId === 'MCG008')).toBe(true);
    expect(r.cost!.monthlyRedundantUsd).toBeGreaterThan(0);
    expect(r.severityCounts.high).toBe(0);
  });

  it('lean preset: no findings at all', () => {
    const r = audit(getPreset('lean')!.text, OPTS, defaultData);
    expect(r.totals.servers).toBe(3);
    expect(r.findings).toEqual([]);
    expect(r.redundancy.groups).toEqual([]);
  });

  it('risky preset triggers every per-server rule family', () => {
    const r = audit(getPreset('risky')!.text, OPTS, defaultData);
    const rules = new Set(r.findings.map((f) => f.ruleId));
    for (const id of ['MCG001', 'MCG002', 'MCG003', 'MCG004', 'MCG005', 'MCG006', 'MCG007']) expect(rules).toContain(id);
    expect(r.severityCounts.high).toBeGreaterThanOrEqual(6);
    // findings are sorted high -> low
    const order = { high: 0, medium: 1, low: 2, info: 3 } as const;
    for (let i = 1; i < r.findings.length; i++) {
      expect(order[r.findings[i - 1].severity]).toBeLessThanOrEqual(order[r.findings[i].severity]);
    }
  });

  it('cost is the exact product of documented terms', () => {
    const r = audit(getPreset('bloated')!.text, OPTS, defaultData);
    const sonnet = defaultData.pricing.models.find((m) => m.key === 'claude-sonnet-5.6')!;
    const T = r.totals.schemaTokens + (sonnet.tool_system_prompt_tokens ?? 0);
    expect(r.cost!.overheadTokens).toBe(T);
    expect(r.cost!.monthlyUsd).toBeCloseTo((T * 2 * 200 * 30) / 1_000_000, 9);
    expect(r.costByModel).toHaveLength(defaultData.pricing.models.length);
    expect(r.formula.length).toBeGreaterThanOrEqual(6);
  });

  it('system prompt tokens are not charged when there are zero tools', () => {
    const r = audit('{"mcpServers":{}}', OPTS, defaultData);
    expect(r.totals.overheadTokens).toBe(0);
    expect(r.cost!.monthlyUsd).toBe(0);
  });

  it('unknown model key falls back to the first model', () => {
    const r = audit('{"mcpServers":{}}', { ...OPTS, modelKey: 'nope' }, defaultData);
    expect(r.options.modelKey).toBe(defaultData.pricing.models[0].key);
  });

  it('is deterministic', () => {
    const t = getPreset('risky')!.text;
    expect(JSON.stringify(audit(t, OPTS, defaultData))).toBe(JSON.stringify(audit(t, OPTS, defaultData)));
  });
});

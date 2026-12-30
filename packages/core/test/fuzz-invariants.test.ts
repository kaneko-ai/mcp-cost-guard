import { describe, expect, it, vi } from 'vitest';
import { audit } from '../src/audit';
import { evaluateMonthlyBudget, McpBudgetGuard } from '../src/budget';
import {
  computeCost,
  computeTokenUsageCost,
  MAX_TOKENS_PER_CHANNEL,
  normalizeCostOptions,
} from '../src/cost';
import { defaultData, defaultPricing } from '../src/data';
import { MAX_DEPTH, parseConfig } from '../src/parse';
import {
  compilePricingTable,
  findModel,
  getCurrentUtcIsoDate,
  isValidIsoDate,
  resolvePricingEntry,
  resolvePricingTable,
} from '../src/pricing';
import type { AuditOptions, CostOptions, TokenUsage } from '../src/types';

const SEED = 0xc05760a4;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertFiniteReport(report: ReturnType<typeof audit>): void {
  expect(Number.isFinite(report.totals.schemaTokens)).toBe(true);
  expect(Number.isFinite(report.totals.systemPromptTokens)).toBe(true);
  expect(Number.isFinite(report.totals.overheadTokens)).toBe(true);
  if (report.cost) {
    expect(Number.isFinite(report.cost.effectiveInputPricePer1M)).toBe(true);
    expect(Number.isFinite(report.cost.perRequestUsd)).toBe(true);
    expect(Number.isFinite(report.cost.dailyUsd)).toBe(true);
    expect(Number.isFinite(report.cost.monthlyUsd)).toBe(true);
    expect(Number.isFinite(report.cost.monthlyRedundantUsd)).toBe(true);
    expect(Number.isFinite(report.cost.monthlyTokens)).toBe(true);
    expect(report.cost.monthlyUsd).toBeGreaterThanOrEqual(0);
    expect(report.cost.perRequestUsd).toBeGreaterThanOrEqual(0);
  }
  for (const row of report.costByModel) {
    expect(Number.isFinite(row.monthlyUsd)).toBe(true);
    expect(Number.isFinite(row.perRequestUsd)).toBe(true);
    expect(Number.isFinite(row.dailyUsd)).toBe(true);
    expect(Number.isFinite(row.monthlyRedundantUsd)).toBe(true);
    expect(row.monthlyUsd).toBeGreaterThanOrEqual(0);
  }
}

describe('Bombadil defensive fuzzing and boundary invariants (1,280 deterministic cases)', () => {
  it('Category 1 (320 cases): corrupted JSON, deep nesting 1..150, control/surrogate chars, and prototype keys', () => {
    const rng = mulberry32(SEED ^ 0x1111);
    const guard = new McpBudgetGuard({ budgetUsd: 50, pricingTable: defaultPricing });
    const dangerousKeys = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty'];
    const badChars = [
      '\u0000',
      '\u0007',
      '\u000b',
      '\u000c',
      '\u001b',
      '\u001f',
      '\u200b',
      '\u202e',
      '\ufeff',
      '\ud800',
      '\udc00',
      '\udfff',
      '\\u0000',
      '\\ud800',
      '\ud83d',
    ];
    const marker = '__mcg_fuzz_polluted__';
    let executed = 0;

    // 1a. Exact nesting sweep 1..150 (150 cases)
    for (let d = 1; d <= 150; d++) {
      const payload = '['.repeat(d) + ']'.repeat(d);
      const parsed = parseConfig(payload);
      const rpc = guard.interceptJsonRpc(payload);
      if (d > MAX_DEPTH) {
        expect(parsed.ok).toBe(false);
        expect(rpc.allowed).toBe(false);
        expect(rpc.reason).toBe('nesting_too_deep');
      } else {
        expect(rpc.allowed).toBe(false);
        expect(rpc.reason).toBe('invalid_payload');
      }
      const rep = audit(payload, { modelKey: 'claude-sonnet-5.6' }, defaultData);
      assertFiniteReport(rep);
      executed++;
    }

    // 1b. Malformed JSON, JSONC comments, lone surrogates, control chars, prototype keys (170 cases)
    for (let i = 0; i < 170; i++) {
      const key = dangerousKeys[Math.floor(rng() * dangerousKeys.length)];
      const ch = badChars[Math.floor(rng() * badChars.length)];
      const variant = i % 5;
      let input: string;
      if (variant === 0) {
        input = `{"mcpServers":{"${key}":{"command":"node${ch}","args":["s.js",],"env":{"${key}":"val${ch}"}} /* unclosed`;
      } else if (variant === 1) {
        input = `{"${key}":{"${marker}":"yes"},"mcpServers":{"${key}":{"command":"npx","args":["-y","pkg${ch}"],"headers":{"${key}":"sk-ant-${'a'.repeat(24)}"}}}}`;
      } else if (variant === 2) {
        input = `{"tools":[{"name":"t_${i}${ch}","description":"desc ${ch}","inputSchema":{"${key}":{"${marker}":1},"nested":{"a":1,}}}]}`;
      } else if (variant === 3) {
        const cut = 1 + Math.floor(rng() * 18);
        input = `{"mcpServers":{"a":{"command":"node","args":["${ch}"]}}}`.slice(0, cut);
      } else {
        input = `{"jsonrpc":"2.0","id":${i},"method":"tools/call","params":{"model":"claude-sonnet-5.6","usage":{"inputTokens":${1 + (i % 50)}},"${key}":{"${marker}":true}}}`;
      }

      const parsed = parseConfig(input);
      expect(typeof parsed.ok).toBe('boolean');
      const rep = audit(input, { modelKey: 'claude-sonnet-5.6' }, defaultData);
      assertFiniteReport(rep);
      const dec = guard.interceptJsonRpc(input);
      expect(typeof dec.allowed).toBe('boolean');
      expect(({} as Record<string, unknown>)[marker]).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, marker)).toBe(false);
      executed++;
    }

    expect(executed).toBe(320);
  });

  it('Category 2a (200 cases): numeric extremes and non-numbers across all 4 token channels', () => {
    const guard = new McpBudgetGuard({ budgetUsd: 1_000_000, pricingTable: defaultPricing });
    const channels: (keyof TokenUsage)[] = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];
    const extremeValues: unknown[] = [
      -1,
      -MAX_TOKENS_PER_CHANNEL,
      -0,
      0,
      0.5,
      1,
      MAX_TOKENS_PER_CHANNEL,
      MAX_TOKENS_PER_CHANNEL + 1,
      Number.MAX_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER + 2,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1e308,
      1e500,
      '100',
      'abc',
      '',
      null,
      true,
      false,
      {},
      [],
      10n,
      Symbol('tok'),
    ];
    let executed = 0;

    for (let i = 0; i < 100; i++) {
      const ch = channels[i % 4];
      const val = extremeValues[i % extremeValues.length];
      const usage = { [ch]: val } as TokenUsage;
      const valid = typeof val === 'number' && Number.isInteger(val) && val >= 0 && !Object.is(val, -0) && val <= MAX_TOKENS_PER_CHANNEL;
      const costRes = computeTokenUsageCost(usage, 'claude-sonnet-5.6', defaultPricing);
      expect(costRes.ok).toBe(valid);
      if (costRes.ok) {
        expect(Number.isFinite(costRes.totalUsd)).toBe(true);
        expect(costRes.totalPicoUsd).toBeGreaterThanOrEqual(0n);
      } else {
        expect(costRes.reason).toBe('invalid_tokens');
      }
      const guardRes = guard.evaluateUsage('claude-sonnet-5.6', usage);
      expect(guardRes.allowed).toBe(valid);
      if (!valid) expect(guardRes.reason).toBe('invalid_tokens');
      executed += 2;
    }

    expect(executed).toBe(200);
  });

  it('Category 2b (120 cases): nullish, BigInt, Symbol, string, -0, and non-finite options hardening', () => {
    const rng = mulberry32(SEED ^ 0x2222);
    const extremeValues: unknown[] = [
      -1,
      -0,
      0,
      0.5,
      Number.MAX_SAFE_INTEGER,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1e500,
      '100',
      null,
      10n,
      Symbol('b'),
    ];
    const badOptionsList: unknown[] = [
      null,
      undefined,
      { requestsPerDay: -10, daysPerMonth: -5, cacheHitRate: -0.5 },
      { requestsPerDay: -0, daysPerMonth: -0, cacheHitRate: -0 },
      { requestsPerDay: Number.NaN, daysPerMonth: Number.NaN, cacheHitRate: Number.NaN },
      { requestsPerDay: Number.POSITIVE_INFINITY, daysPerMonth: Number.POSITIVE_INFINITY, cacheHitRate: Number.POSITIVE_INFINITY },
      { requestsPerDay: Number.NEGATIVE_INFINITY, daysPerMonth: Number.NEGATIVE_INFINITY, cacheHitRate: Number.NEGATIVE_INFINITY },
      { requestsPerDay: 'bad', daysPerMonth: '30x', cacheHitRate: 'abc' },
      { requestsPerDay: 10n, daysPerMonth: 30n, cacheHitRate: 1n },
      { requestsPerDay: Symbol('r'), daysPerMonth: Symbol('d'), cacheHitRate: Symbol('c') },
      { requestsPerDay: Number.MAX_SAFE_INTEGER, daysPerMonth: Number.MAX_SAFE_INTEGER, cacheHitRate: 1e500 },
      { requestsPerDay: 1.9, daysPerMonth: 29.8, cacheHitRate: 0.9999999 },
    ];
    const sampleCfg = '{"tools":[{"name":"ping","description":"ok","inputSchema":{"type":"object"}}]}';
    let executed = 0;

    for (let i = 0; i < 120; i++) {
      const opt = badOptionsList[i % badOptionsList.length] as Partial<AuditOptions>;
      const norm = normalizeCostOptions(opt as Partial<CostOptions>);
      expect(Number.isFinite(norm.requestsPerDay) && !Object.is(norm.requestsPerDay, -0)).toBe(true);
      expect(Number.isFinite(norm.daysPerMonth) && !Object.is(norm.daysPerMonth, -0)).toBe(true);
      expect(Number.isFinite(norm.cacheHitRate) && !Object.is(norm.cacheHitRate, -0)).toBe(true);
      expect(norm.cacheHitRate).toBeGreaterThanOrEqual(0);
      expect(norm.cacheHitRate).toBeLessThanOrEqual(1);

      const rep = audit(sampleCfg, opt, defaultData);
      assertFiniteReport(rep);

      const c = computeCost(1000 + Math.floor(rng() * 5000), 100, defaultPricing.models[0], opt as Partial<CostOptions>);
      expect(Number.isFinite(c.monthlyUsd)).toBe(true);
      expect(Number.isFinite(c.perRequestUsd)).toBe(true);

      const badBudget = extremeValues[i % extremeValues.length] as number;
      const bRes = evaluateMonthlyBudget(rep, badBudget, defaultPricing);
      expect(typeof bRes.allowed).toBe('boolean');

      const nullGuard = new McpBudgetGuard(i % 2 === 0 ? (null as never) : { budgetUsd: badBudget, pricingTable: defaultPricing });
      expect(typeof nullGuard.evaluateUsage('claude-sonnet-5.6', { inputTokens: 1 }).allowed).toBe('boolean');
      executed++;
    }

    expect(executed).toBe(120);
  });

  it('Category 3 (320 cases): 2027-01-11/12 UTC cutover, timezone offsets, leap years, and invalid dates', () => {
    const rng = mulberry32(SEED ^ 0x3333);
    const carbon = defaultPricing.models.find((m) => m.key === 'gemini-4-carbon')!;
    const neon = defaultPricing.models.find((m) => m.key === 'gemini-4-neon')!;
    const offsets = ['Z', '+00:00', '+09:00', '-08:00', '+14:00', '-12:00', '+05:30', '-03:30'];
    const invalidDates: unknown[] = [
      '',
      ' ',
      '2026-02-29',
      '2027-02-29',
      '2027-04-31',
      '2027-13-01',
      '2027-00-10',
      '2027-1-12',
      '2027/01/12',
      '2027-01-12T00:00:00Z',
      'not-a-date',
      null,
      undefined,
      12345,
      '9999-99-99',
      '2027-01-12 ',
    ];
    let executed = 0;

    // 3a. Exact cutover window sweep around 2027-01-11T23:59:59Z / 2027-01-12T00:00:00Z (160 cases)
    vi.useFakeTimers();
    try {
      const cutoverMs = Date.parse('2027-01-12T00:00:00.000Z');
      for (let i = 0; i < 160; i++) {
        const deltaSec = (i - 80) * (i % 7 === 0 ? 1 : 900);
        const tsMs = cutoverMs + deltaSec * 1000;
        const instant = new Date(tsMs);
        vi.setSystemTime(instant);
        const expectedDate = instant.toISOString().slice(0, 10);
        expect(getCurrentUtcIsoDate()).toBe(expectedDate);
        expect(getCurrentUtcIsoDate(instant)).toBe(expectedDate);

        const isPost = expectedDate >= '2027-01-12';
        const resolvedC = resolvePricingEntry(carbon);
        const resolvedN = resolvePricingEntry(neon);
        expect(resolvedC.cache_write_per_1m_usd).toBe(isPost ? 5 : null);
        expect(resolvedN.cache_write_per_1m_usd).toBe(isPost ? 3.75 : null);

        const costC = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-carbon', defaultPricing);
        expect(costC.ok).toBe(true);
        if (costC.ok) {
          expect(costC.totalUsd).toBe(isPost ? 5 : 4);
        }
        executed++;
      }
    } finally {
      vi.useRealTimers();
    }

    // 3b. Mixed timezone timestamp strings & invalid date rejection (160 cases)
    for (let i = 0; i < 160; i++) {
      if (i < 80) {
        const off = offsets[i % offsets.length];
        const hh = String(Math.floor(rng() * 24)).padStart(2, '0');
        const mm = String(Math.floor(rng() * 60)).padStart(2, '0');
        const day = i % 2 === 0 ? '11' : '12';
        const stamp = `2027-01-${day}T${hh}:${mm}:59${off}`;
        const parsed = new Date(stamp);
        const utcDay = getCurrentUtcIsoDate(parsed);
        expect(isValidIsoDate(utcDay)).toBe(true);
        expect(resolvePricingEntry(carbon, utcDay).cache_write_per_1m_usd).toBe(utcDay >= '2027-01-12' ? 5 : null);
        // Full timestamp string must NOT be accepted where YYYY-MM-DD is required.
        expect(isValidIsoDate(stamp)).toBe(false);
        expect(compilePricingTable(defaultPricing, stamp).valid).toBe(false);
      } else if (i < 150) {
        const bad = invalidDates[i % invalidDates.length] as string;
        if (bad !== undefined) {
          expect(isValidIsoDate(bad)).toBe(false);
          expect(compilePricingTable(defaultPricing, bad).valid).toBe(false);
          const res = computeTokenUsageCost({ inputTokens: 10 }, 'gemini-4-carbon', defaultPricing, { effectiveDate: bad });
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.reason).toBe('corrupted_pricing');
        } else {
          expect(isValidIsoDate(bad)).toBe(false);
        }
      } else {
        // Invalid Date instances and leap-day 2028-02-29
        if (i % 2 === 0) {
          expect(() => getCurrentUtcIsoDate(new Date(Number.NaN))).not.toThrow();
          expect(getCurrentUtcIsoDate(new Date(Number.NaN))).toBe('');
        } else {
          expect(isValidIsoDate('2028-02-29')).toBe(true);
          expect(resolvePricingEntry(carbon, '2028-02-29').cache_write_per_1m_usd).toBe(5);
        }
      }
      executed++;
    }

    expect(executed).toBe(320);
  });

  it('Category 4 (320 cases): unknown, empty, mixed-case, homoglyph models and gemini-helium quarantine', () => {
    const rng = mulberry32(SEED ^ 0x4444);
    const guard = new McpBudgetGuard({ budgetUsd: 100, pricingTable: defaultPricing });
    const baseModels = defaultPricing.models.map((m) => m.key);
    const badSeeds = [
      '',
      ' ',
      '\t',
      '\n',
      'unknown-model',
      '__proto__',
      'constructor',
      'toString',
      'valueOf',
      'CLAUDE-SONNET-5.6',
      'Claude-Sonnet-5.6',
      'GEMINI-4-CARBON',
      'Gemini-4-Neon',
      'claude-sonnet-5.6 ',
      ' claude-sonnet-5.6',
      'claude-sonnet-5.6\u0000',
      '\u0441laude-sonnet-5.6',
      'gpt-6.2-s\u03bf' + 'l',
      'gemini-4-\u0441arbon',
      'MODEL_DOES_NOT_EXIST',
    ];
    const cfg = '{"tools":[{"name":"echo","description":"Echo text","inputSchema":{"type":"object","properties":{}}}]}';
    let executed = 0;

    for (let i = 0; i < 320; i++) {
      let key: string;
      if (i < 280) {
        if (i < badSeeds.length) {
          key = badSeeds[i];
        } else {
          const base = baseModels[Math.floor(rng() * baseModels.length)];
          const mode = i % 5;
          if (mode === 0) key = base.toUpperCase();
          else if (mode === 1) key = base.split('').map((c, idx) => (idx % 2 === 0 ? c.toUpperCase() : c)).join('');
          else if (mode === 2) key = ` ${base} `;
          else if (mode === 3) key = `${base}-v${i}`;
          else key = `x_${i}_${base.replace('e', '\u0435')}`;
        }
        expect(findModel(defaultPricing, key)).toBeUndefined();
        const costRes = computeTokenUsageCost({ inputTokens: 100 }, key, defaultPricing);
        expect(costRes.ok).toBe(false);
        if (!costRes.ok) expect(costRes.reason).toBe('unknown_model');
        const gRes = guard.evaluateUsage(key, { inputTokens: 100 });
        expect(gRes.allowed).toBe(false);
        expect(gRes.reason).toBe('unknown_model');

        // audit() conservatively falls back to defaultPricing.models[0] without throwing or NaN
        const rep = audit(cfg, { modelKey: key, requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0.5 }, defaultData);
        assertFiniteReport(rep);
        expect(rep.options.modelKey).toBe(defaultPricing.models[0].key);
        expect(rep.cost?.modelKey).toBe(defaultPricing.models[0].key);

        // evaluateMonthlyBudget fails closed if report carries spoofed modelKey
        const tampered = { ...rep, cost: rep.cost ? { ...rep.cost, modelKey: key } : null, options: { ...rep.options, modelKey: key } };
        const mb = evaluateMonthlyBudget(tampered, 1000, defaultPricing);
        expect(mb.allowed).toBe(false);
        expect(mb.reason).toBe('unknown_model');
      } else {
        // Verify gemini-helium conservative fallback and quarantine across pre/post 2027-01-12 dates
        const date = i % 2 === 0 ? '2027-01-11' : '2027-01-12';
        const tbl = resolvePricingTable(defaultPricing, date);
        const h = tbl.models.find((m) => m.key === 'gemini-helium')!;
        expect(h.cached_input_per_1m_usd).toBeNull();
        expect(h.cache_write_per_1m_usd).toBeNull();
        expect(h.pending_approvals?.every((p) => p.approved === false)).toBe(true);
        const hc = computeTokenUsageCost({ cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 }, 'gemini-helium', defaultPricing, { effectiveDate: date });
        expect(hc.ok).toBe(true);
        if (hc.ok) {
          expect(hc.totalUsd).toBe(3); // $1.50/1M + $1.50/1M conservative fallback
        }
      }
      executed++;
    }

    expect(guard.spentPico).toBe(0n);
    expect(executed).toBe(320);
  });
});

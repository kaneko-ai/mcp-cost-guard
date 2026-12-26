import { describe, expect, it } from 'vitest';
import { computeCost, effectiveInputPrice, formatUsd, normalizeCostOptions, roundUsd } from '../src/cost';
import type { PricingEntry } from '../src/types';

const P: PricingEntry = {
  key: 'test-model',
  model: 'Test Model',
  provider: 'Test',
  unit: 'per 1M tokens',
  input_per_1m_usd: 2,
  output_per_1m_usd: 10,
  cached_input_per_1m_usd: 0.1,
  cache_write_per_1m_usd: 2.5,
  tool_system_prompt_tokens: null,
  source_url: 'https://example.com/pricing',
  fetched_at: '2026-12-25',
  as_of: '2026-12-26',
  verification_status: 'verified',
};

describe('computeCost exact math', () => {
  it('10,000 tokens at $2/1M, 200 req/day, 30 days = $120.00/month', () => {
    const c = computeCost(10_000, 0, P, { requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0 });
    expect(c.perRequestUsd).toBeCloseTo(0.02, 12);
    expect(c.dailyUsd).toBeCloseTo(4, 12);
    expect(c.monthlyUsd).toBeCloseTo(120, 10);
    expect(c.monthlyTokens).toBe(60_000_000);
    expect(roundUsd(c.monthlyUsd)).toBe(120);
  });

  it('50% cache hit blends input and cached price: P_eff = 1.05', () => {
    expect(effectiveInputPrice(P, 0.5)).toBeCloseTo(1.05, 12);
    const c = computeCost(10_000, 0, P, { requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0.5 });
    expect(c.monthlyUsd).toBeCloseTo(63, 10);
  });

  it('100% cache hit uses only the cached price', () => {
    expect(effectiveInputPrice(P, 1)).toBeCloseTo(0.1, 12);
    const c = computeCost(1_000_000, 0, P, { requestsPerDay: 1, daysPerMonth: 1, cacheHitRate: 1 });
    expect(c.monthlyUsd).toBeCloseTo(0.1, 12);
  });

  it('falls back to full input price when cached price is null', () => {
    const noCache = { ...P, cached_input_per_1m_usd: null };
    expect(effectiveInputPrice(noCache, 1)).toBe(2);
    expect(effectiveInputPrice(noCache, 0.37)).toBeCloseTo(2, 12);
  });

  it('1,000,000 tokens x 1 request x 1 day equals the list price exactly', () => {
    const c = computeCost(1_000_000, 0, P, { requestsPerDay: 1, daysPerMonth: 1, cacheHitRate: 0 });
    expect(c.monthlyUsd).toBe(2);
  });

  it('redundant cost is proportional and capped at total', () => {
    const c = computeCost(10_000, 2_500, P, { requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0 });
    expect(c.monthlyRedundantUsd).toBeCloseTo(30, 10);
    const capped = computeCost(10_000, 99_999, P, { requestsPerDay: 200, daysPerMonth: 30, cacheHitRate: 0 });
    expect(capped.monthlyRedundantUsd).toBeCloseTo(capped.monthlyUsd, 10);
  });
});

describe('computeCost boundaries', () => {
  it('zero tokens => zero cost', () => {
    const c = computeCost(0, 0, P, { requestsPerDay: 1000, daysPerMonth: 30, cacheHitRate: 0 });
    expect(c.monthlyUsd).toBe(0);
    expect(c.perRequestUsd).toBe(0);
  });

  it('zero requests or zero days => zero cost', () => {
    expect(computeCost(5000, 0, P, { requestsPerDay: 0, daysPerMonth: 30, cacheHitRate: 0 }).monthlyUsd).toBe(0);
    expect(computeCost(5000, 0, P, { requestsPerDay: 10, daysPerMonth: 0, cacheHitRate: 0 }).monthlyUsd).toBe(0);
  });

  it('negative, NaN and Infinity inputs are clamped, never NaN', () => {
    const c = computeCost(Number.NaN, -5, P, { requestsPerDay: -10, daysPerMonth: Number.POSITIVE_INFINITY, cacheHitRate: Number.NaN });
    expect(c.monthlyUsd).toBe(0);
    expect(Number.isFinite(c.perRequestUsd)).toBe(true);
    const neg = computeCost(-1000, 0, P, { requestsPerDay: 10, daysPerMonth: 30, cacheHitRate: 0 });
    expect(neg.overheadTokens).toBe(0);
  });

  it('cache hit rate outside [0,1] is clamped', () => {
    expect(normalizeCostOptions({ cacheHitRate: 1.7 }).cacheHitRate).toBe(1);
    expect(normalizeCostOptions({ cacheHitRate: -0.2 }).cacheHitRate).toBe(0);
  });

  it('days per month clamps to 31 and requests to 1,000,000', () => {
    const o = normalizeCostOptions({ daysPerMonth: 400, requestsPerDay: 5e9 });
    expect(o.daysPerMonth).toBe(31);
    expect(o.requestsPerDay).toBe(1_000_000);
  });

  it('fractional tokens and requests are floored deterministically', () => {
    const c = computeCost(999.9, 0, P, { requestsPerDay: 10.9, daysPerMonth: 30.9, cacheHitRate: 0 });
    expect(c.overheadTokens).toBe(999);
    expect(c.monthlyTokens).toBe(999 * 10 * 30);
  });

  it('defaults are applied when options are missing', () => {
    const c = computeCost(10_000, 0, P, {});
    expect(c.monthlyUsd).toBeCloseTo(120, 10); // 200 req/day, 30 days, no cache
  });
});

describe('rounding and formatting', () => {
  it('roundUsd rounds half up despite float noise', () => {
    expect(roundUsd(1.005)).toBe(1.01);
    expect(roundUsd(2.675)).toBe(2.68);
    expect(roundUsd(0.125, 2)).toBe(0.13);
    expect(roundUsd(-1.005)).toBe(-1.01);
    expect(roundUsd(Number.NaN)).toBe(0);
  });

  it('formatUsd shows cents, thousands separators, and sub-cent precision', () => {
    expect(formatUsd(1234.5)).toBe('$1,234.50');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.0042)).toBe('$0.0042');
    expect(formatUsd(Number.NaN)).toBe('$0.00');
  });
});

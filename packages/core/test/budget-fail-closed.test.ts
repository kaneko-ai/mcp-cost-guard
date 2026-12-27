import { describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { evaluateMonthlyBudget, McpBudgetGuard } from '../src/budget';
import {
  computeTokenUsageCost,
  picoToMicroCeil,
  picoToMicroRound,
  picoToUsd,
  ratePer1MToPicoPerToken,
  usdToPico,
} from '../src/cost';
import { defaultData, defaultPricing } from '../src/data';
import { resolvePricingEntry } from '../src/pricing';
import type { PricingTable } from '../src/types';

function makeCorruptedPricing(): PricingTable {
  const clone = structuredClone(defaultPricing) as PricingTable;
  clone.models[0].input_per_1m_usd = Number.NaN;
  return clone;
}

describe('exact integer pico-USD math and 100M token overflow prevention', () => {
  it('eliminates IEEE 754 float drift on decimal addition (0.1 + 0.2 === 0.3)', () => {
    const a = usdToPico(0.1);
    const b = usdToPico(0.2);
    const c = usdToPico(0.3);
    expect(a + b).toBe(c);
    expect(picoToUsd(a + b)).toBe(0.3);
  });

  it('converts micro-USD rounding modes deterministically', () => {
    expect(picoToMicroCeil(1n)).toBe(1n);
    expect(picoToMicroCeil(1_000_000n)).toBe(1n);
    expect(picoToMicroCeil(1_000_001n)).toBe(2n);
    expect(picoToMicroRound(1_499_999n)).toBe(1n);
    expect(picoToMicroRound(1_500_000n)).toBe(2n);
  });

  it.each(defaultPricing.models.map((m) => [m.key, m] as const))(
    '%s computes exact 4-channel cost at 100M tokens per channel without overflow',
    (key, m) => {
      const resolved = resolvePricingEntry(m);
      const tokens = 100_000_000;
      const res = computeTokenUsageCost(
        { inputTokens: tokens, outputTokens: tokens, cacheReadTokens: tokens, cacheWriteTokens: tokens },
        key,
        defaultPricing,
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const expectedIn = 100n * BigInt(Math.round(resolved.input_per_1m_usd * 1_000_000)) * 1_000_000n;
      const expectedOut = 100n * BigInt(Math.round(resolved.output_per_1m_usd * 1_000_000)) * 1_000_000n;
      const expectedCr = 100n * BigInt(Math.round((resolved.cached_input_per_1m_usd ?? resolved.input_per_1m_usd) * 1_000_000)) * 1_000_000n;
      const expectedCw = 100n * BigInt(Math.round((resolved.cache_write_per_1m_usd ?? resolved.input_per_1m_usd) * 1_000_000)) * 1_000_000n;
      expect(res.inputPicoUsd).toBe(expectedIn);
      expect(res.outputPicoUsd).toBe(expectedOut);
      expect(res.cacheReadPicoUsd).toBe(expectedCr);
      expect(res.cacheWritePicoUsd).toBe(expectedCw);
      expect(res.totalPicoUsd).toBe(expectedIn + expectedOut + expectedCr + expectedCw);
    },
  );

  it('rejects negative, NaN, Infinity, fractional, and oversized token values', () => {
    for (const bad of [-1, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, 1_000_000_001]) {
      const res = computeTokenUsageCost({ inputTokens: bad }, 'claude-sonnet-5.6', defaultPricing);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toBe('invalid_tokens');
    }
  });
});

describe('Fail-Closed budget enforcement across all 12 models', () => {
  it.each(defaultPricing.models.map((m) => [m.key, m] as const))(
    '%s allows exact budget limit and blocks limit + 1 cached token',
    (key, m) => {
      const baseTokens = 1_000_000;
      const cachedRate = m.cached_input_per_1m_usd ?? m.input_per_1m_usd;
      const exactBudgetUsd = cachedRate;
      const guard = new McpBudgetGuard({ budgetUsd: exactBudgetUsd, pricingTable: defaultPricing });

      const exact = guard.evaluateUsage(key, { cacheReadTokens: baseTokens });
      expect(exact.allowed).toBe(true);
      expect(exact.remainingPicoUsd).toBe(0n);

      const plusOne = guard.evaluateUsage(key, { cacheReadTokens: 1 });
      expect(plusOne.allowed).toBe(false);
      expect(plusOne.reason).toBe('budget_exceeded');
      expect(plusOne.costPicoUsd).toBe(ratePer1MToPicoPerToken(cachedRate));
      expect(plusOne.costPicoUsd).toBeGreaterThan(0n);
    },
  );

  it('blocks exact limit + 1 token in a single request on cheapest $0.01/1M cached rate (10,000 pico-USD)', () => {
    const guard = new McpBudgetGuard({ budgetUsd: 0.01, pricingTable: defaultPricing });
    const over = guard.evaluateUsage('claude-haiku-5.5', { cacheReadTokens: 1_000_001 });
    expect(over.allowed).toBe(false);
    expect(over.reason).toBe('budget_exceeded');
    expect(over.costPicoUsd).toBe(10_000_010_000n);
    expect(guard.spentPico).toBe(0n);
  });

  it('blocks unknown model names fail-closed', () => {
    const guard = new McpBudgetGuard({ budgetUsd: 1000, pricingTable: defaultPricing });
    const r = guard.evaluateUsage('nonexistent-model', { inputTokens: 100 });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('unknown_model');
  });

  it('blocks corrupted pricing tables fail-closed', () => {
    const bad = makeCorruptedPricing();
    const guard = new McpBudgetGuard({ budgetUsd: 1000, pricingTable: bad });
    const r = guard.evaluateUsage('claude-sonnet-5.6', { inputTokens: 100 });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('corrupted_pricing');
  });

  it('evaluateMonthlyBudget allows exact monthly cost and blocks corrupted pricing or NaN budget', () => {
    const cfg = JSON.stringify({
      mcpServers: {
        s: { command: 'node', args: ['a.js'], tools: [{ name: 't', description: 'd'.repeat(100) }] },
      },
    });
    const rep = audit(cfg, { modelKey: 'claude-sonnet-5.6', requestsPerDay: 100, daysPerMonth: 30, cacheHitRate: 0 }, defaultData);
    expect(evaluateMonthlyBudget(rep, rep.cost!.monthlyUsd, defaultPricing).allowed).toBe(true);
    expect(evaluateMonthlyBudget(rep, Number.NaN, defaultPricing)).toMatchObject({ allowed: false, reason: 'invalid_budget' });
    expect(evaluateMonthlyBudget(rep, 100_000, makeCorruptedPricing())).toMatchObject({ allowed: false, reason: 'corrupted_pricing' });
    const badParse = audit('{bad', { modelKey: 'claude-sonnet-5.6' }, defaultData);
    expect(evaluateMonthlyBudget(badParse, 100_000, defaultPricing)).toMatchObject({ allowed: false, reason: 'parse_failed' });
  });
});

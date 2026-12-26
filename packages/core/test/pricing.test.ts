import { describe, expect, it } from 'vitest';
import pricing from '../../../src/data/model_pricing.json';
import { validatePricing } from '../src/pricing';
import type { PricingTable } from '../src/types';

const table = pricing as PricingTable;

describe('model_pricing.json integrity (CI gate)', () => {
  it('passes the validator with zero issues', () => {
    expect(validatePricing(table)).toEqual([]);
  });

  it.each(table.models.map((m) => [m.key, m] as const))('%s has source_url and fetched_at', (_k, m) => {
    expect(m.source_url).toMatch(/^https:\/\//);
    expect(m.fetched_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof m.input_per_1m_usd).toBe('number');
    expect(typeof m.output_per_1m_usd).toBe('number');
  });

  it('every source_url points at an official provider domain', () => {
    const official = ['platform.claude.com', 'developers.openai.com', 'ai.google.dev'];
    for (const m of table.models) {
      expect(official).toContain(new URL(m.source_url).hostname);
    }
  });

  it('fetched_at is not in the future relative to the table build date', () => {
    for (const m of table.models) {
      expect(Date.parse(m.fetched_at)).toBeLessThanOrEqual(Date.parse('2027-12-31'));
    }
  });

  it('spot-checks transcribed values against the official pages (2026-12-25)', () => {
    const byKey = Object.fromEntries(table.models.map((m) => [m.key, m]));
    expect([byKey['claude-sonnet-5.6'].input_per_1m_usd, byKey['claude-sonnet-5.6'].output_per_1m_usd]).toEqual([2, 10]);
    expect(byKey['claude-opus-5.6'].cached_input_per_1m_usd).toBe(0.2);
    expect(byKey['claude-opus-5.6'].tool_system_prompt_tokens).toBe(285);
    expect([byKey['gpt-6.2-sol'].input_per_1m_usd, byKey['gpt-6.2-sol'].cached_input_per_1m_usd]).toEqual([2, 0.1]);
    expect([byKey['gemini-4-carbon'].input_per_1m_usd, byKey['gemini-4-carbon'].output_per_1m_usd]).toEqual([4, 20]);
  });
});

describe('validatePricing rejects bad entries', () => {
  const good = table.models[0];
  const run = (patch: Record<string, unknown>) =>
    validatePricing({ ...table, models: [{ ...good, ...patch } as never] }).map((i) => i.problem);

  it('missing source_url fails', () => {
    expect(run({ source_url: undefined })).toContain('source_url must be an https URL');
    expect(run({ source_url: '' })).toContain('source_url must be an https URL');
    expect(run({ source_url: 'http://insecure.example.com' })).toContain('source_url must be an https URL');
  });

  it('missing or malformed fetched_at fails', () => {
    expect(run({ fetched_at: undefined })).toContain('fetched_at must be an ISO date (YYYY-MM-DD)');
    expect(run({ fetched_at: 'yesterday' })).toContain('fetched_at must be an ISO date (YYYY-MM-DD)');
    expect(run({ fetched_at: '2026-13-45' })).toContain('fetched_at must be an ISO date (YYYY-MM-DD)');
  });

  it('negative / non-numeric prices fail', () => {
    expect(run({ input_per_1m_usd: -1 })).toContain('input_per_1m_usd must be a finite number >= 0');
    expect(run({ output_per_1m_usd: '10' })).toContain('output_per_1m_usd must be a finite number >= 0');
    expect(run({ input_per_1m_usd: Number.NaN })).toContain('input_per_1m_usd must be a finite number >= 0');
  });

  it('cached price above input price fails', () => {
    expect(run({ cached_input_per_1m_usd: 999 })).toContain('cached_input_per_1m_usd must not exceed input_per_1m_usd');
  });

  it('duplicate keys and empty tables fail', () => {
    expect(validatePricing({ ...table, models: [good, good] }).map((i) => i.problem)).toContain('duplicate key');
    expect(validatePricing({ ...table, models: [] }).map((i) => i.problem)).toContain('models must be a non-empty array');
  });

  it('rejects calendar-invalid ISO dates, bad unit, missing cache_write, invalid verification_status, and missing as_of', () => {
    expect(run({ fetched_at: '2026-02-29' })).toContain('fetched_at must be an ISO date (YYYY-MM-DD)');
    expect(run({ fetched_at: '2026-02-31' })).toContain('fetched_at must be an ISO date (YYYY-MM-DD)');
    expect(run({ as_of: undefined })).toContain('as_of must be an ISO date (YYYY-MM-DD)');
    expect(run({ as_of: '2026-02-29' })).toContain('as_of must be an ISO date (YYYY-MM-DD)');
    expect(run({ unit: 'per 1K tokens' })).toContain('unit must be "per 1M tokens"');
    expect(run({ cache_write_per_1m_usd: undefined })).toContain('cache_write_per_1m_usd must be null or a finite number >= 0');
    expect(run({ cache_write_per_1m_usd: -0.5 })).toContain('cache_write_per_1m_usd must be null or a finite number in [0, 10000]');
    expect(run({ cache_write_per_1m_usd: Number.POSITIVE_INFINITY })).toContain('cache_write_per_1m_usd must be null or a finite number in [0, 10000]');
    expect(run({ verification_status: 'guessed' })).toContain('verification_status must be "verified" or "needs_human_verification"');
  });

  it('rejects URLs with embedded credentials', () => {
    expect(run({ source_url: 'https://user:pass' + '@platform.claude.com/pricing' })).toContain('source_url must be an https URL');
  });

  it('rejects cache_write below cached_input_per_1m_usd and bad table metadata', () => {
    expect(run({ cached_input_per_1m_usd: 1, cache_write_per_1m_usd: 0.5 })).toContain(
      'cache_write_per_1m_usd must not be less than cached_input_per_1m_usd',
    );
    expect(validatePricing({ ...table, currency: 'EUR' }).map((i) => i.problem)).toContain('currency must be "USD"');
    expect(validatePricing({ ...table, unit: 'per 1K tokens' }).map((i) => i.problem)).toContain('unit must be "per 1M tokens"');
    expect(validatePricing({ ...table, schema_version: 0 }).map((i) => i.problem)).toContain('schema_version must be a positive integer');
  });

  it('enforces exactly 12 models with 9 verified and 3 needs_human_verification', () => {
    expect(table.models).toHaveLength(12);
    expect(table.models.filter((m) => m.verification_status === 'verified')).toHaveLength(9);
    expect(table.models.filter((m) => m.verification_status === 'needs_human_verification').map((m) => m.key)).toEqual([
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-helium',
    ]);
  });

  it('verifies every model has explicit unit, cache_write_per_1m_usd, as_of, and verification_status', () => {
    for (const m of table.models) {
      expect(m.unit).toBe('per 1M tokens');
      expect(m.cache_write_per_1m_usd === null || (typeof m.cache_write_per_1m_usd === 'number' && m.cache_write_per_1m_usd >= 0)).toBe(true);
      expect(m.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(['verified', 'needs_human_verification']).toContain(m.verification_status);
    }
  });
});

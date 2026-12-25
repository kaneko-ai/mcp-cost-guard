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
    expect(validatePricing({ ...table, models: [] }).length).toBe(1);
  });
});

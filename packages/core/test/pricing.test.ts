import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pricing from '../../../src/data/model_pricing.json';
import { McpBudgetGuard } from '../src/budget';
import { computeTokenUsageCost, effectiveInputPrice } from '../src/cost';
import { defaultPricing } from '../src/data';
import {
  APPROVAL_PENDING_TAG,
  GOOGLE_CACHE_WRITE_CUTOVER_DATE,
  GOOGLE_CACHE_WRITE_MULTIPLIER,
  compilePricingTable,
  findModel,
  resolvePricingEntry,
  resolvePricingTable,
  validatePricing,
} from '../src/pricing';
import type { PricingTable } from '../src/types';

const table = pricing as PricingTable;
const VERIFICATION_JSON = resolve(__dirname, '../../../audit/pricing-verification-2026-12-27.json');
const APPROVALS_SCRIPT = resolve(__dirname, '../../../scripts/check-pricing-approvals.mjs');
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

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
    const official = ['platform.claude.com', 'developers.openai.com', 'ai.google.dev', 'aistudio.google.com'];
    for (const m of table.models) {
      expect(official).toContain(new URL(m.source_url).hostname);
    }
  });

  it('fetched_at is not in the future relative to the table build date', () => {
    for (const m of table.models) {
      expect(Date.parse(m.fetched_at)).toBeLessThanOrEqual(Date.parse('2027-12-31'));
    }
  });

  it('spot-checks transcribed values against the official pages (2026-12-27)', () => {
    const byKey = Object.fromEntries(table.models.map((m) => [m.key, m]));
    expect([byKey['claude-sonnet-5.6'].input_per_1m_usd, byKey['claude-sonnet-5.6'].output_per_1m_usd]).toEqual([2, 10]);
    expect(byKey['claude-opus-5.6'].cached_input_per_1m_usd).toBe(0.2);
    expect(byKey['claude-opus-5.6'].tool_system_prompt_tokens).toBe(285);
    expect([byKey['gpt-6.2-sol'].input_per_1m_usd, byKey['gpt-6.2-sol'].cached_input_per_1m_usd]).toEqual([2, 0.1]);
    expect([byKey['gemini-4-carbon'].input_per_1m_usd, byKey['gemini-4-carbon'].output_per_1m_usd]).toEqual([4, 20]);
    expect(byKey['gemini-helium'].cached_input_per_1m_usd).toBeNull();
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

  it('enforces exactly 12 models with 12 verified and 0 needs_human_verification', () => {
    expect(table.models).toHaveLength(12);
    expect(table.models.filter((m) => m.verification_status === 'verified')).toHaveLength(12);
    expect(table.models.filter((m) => m.verification_status === 'needs_human_verification')).toHaveLength(0);
  });

  it('verifies audit/pricing-verification-2026-12-27.json matches bundled Google rows', () => {
    const rec = JSON.parse(readFileSync(VERIFICATION_JSON, 'utf8')) as {
      status: string;
      verification_date: string;
      unit: string;
      models: Array<{
        model_id: string;
        official_url: string;
        fetched_at: string;
        unit: string;
        input_per_1m_usd: number;
        output_per_1m_usd: number;
        cached_input_per_1m_usd: number | null;
        cache_write_per_1m_usd: number | null;
      }>;
    };
    expect(rec.status).toBe('VERIFIED_PRIMARY_SOURCE');
    expect(rec.verification_date).toBe('2026-12-27');
    expect(rec.unit).toBe('USD / 1M tok');
    expect(rec.models.map((m) => m.model_id)).toEqual(['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium']);
    const byKey = Object.fromEntries(table.models.map((m) => [m.key, m]));
    for (const row of rec.models) {
      const m = byKey[row.model_id];
      expect(m).toBeDefined();
      expect(row.official_url).toBe(m.source_url);
      expect(row.fetched_at).toBe(m.fetched_at);
      expect(row.unit).toBe('USD / 1M tok');
      expect(row.input_per_1m_usd).toBe(m.input_per_1m_usd);
      expect(row.output_per_1m_usd).toBe(m.output_per_1m_usd);
      expect(row.cached_input_per_1m_usd).toBe(m.cached_input_per_1m_usd);
      expect(row.cache_write_per_1m_usd).toBe(m.cache_write_per_1m_usd);
    }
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

describe('2027-01-12 Google 1.25x cache-write effectiveDate engine', () => {
  it('switches gemini-4-carbon and gemini-4-neon exactly between 2027-01-11 and 2027-01-12', () => {
    expect(GOOGLE_CACHE_WRITE_CUTOVER_DATE).toBe('2027-01-12');
    expect(GOOGLE_CACHE_WRITE_MULTIPLIER).toBe(1.25);

    const beforeCarbon = findModel(defaultPricing, 'gemini-4-carbon', '2027-01-11')!;
    const afterCarbon = findModel(defaultPricing, 'gemini-4-carbon', '2027-01-12')!;
    const beforeNeon = findModel(defaultPricing, 'gemini-4-neon', '2027-01-11')!;
    const afterNeon = findModel(defaultPricing, 'gemini-4-neon', '2027-01-12')!;

    expect(beforeCarbon.cache_write_per_1m_usd).toBeNull();
    expect(afterCarbon.cache_write_per_1m_usd).toBe(5);
    expect(beforeNeon.cache_write_per_1m_usd).toBeNull();
    expect(afterNeon.cache_write_per_1m_usd).toBe(3.75);

    const carbonPre = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-carbon', defaultPricing, { effectiveDate: '2027-01-11' });
    const carbonPost = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-carbon', defaultPricing, { effectiveDate: '2027-01-12' });
    const neonPre = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-neon', defaultPricing, { effectiveDate: '2027-01-11' });
    const neonPost = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-neon', defaultPricing, { effectiveDate: '2027-01-12' });

    expect(carbonPre.ok && carbonPre.cacheWritePicoUsd).toBe(4_000_000_000_000n);
    expect(carbonPre.ok && carbonPre.totalUsd).toBe(4);
    expect(carbonPost.ok && carbonPost.cacheWritePicoUsd).toBe(5_000_000_000_000n);
    expect(carbonPost.ok && carbonPost.totalUsd).toBe(5);

    expect(neonPre.ok && neonPre.cacheWritePicoUsd).toBe(3_000_000_000_000n);
    expect(neonPre.ok && neonPre.totalUsd).toBe(3);
    expect(neonPost.ok && neonPost.cacheWritePicoUsd).toBe(3_750_000_000_000n);
    expect(neonPost.ok && neonPost.totalUsd).toBe(3.75);
  });

  it('keeps pre/post non-boundary dates stable and leaves non-scheduled models unchanged', () => {
    expect(findModel(defaultPricing, 'gemini-4-carbon', '2026-12-27')!.cache_write_per_1m_usd).toBeNull();
    expect(findModel(defaultPricing, 'gemini-4-carbon', '2027-01-13')!.cache_write_per_1m_usd).toBe(5);
    expect(findModel(defaultPricing, 'gemini-4-neon', '2027-12-31')!.cache_write_per_1m_usd).toBe(3.75);

    const resolvedPre = resolvePricingTable(defaultPricing, '2027-01-11');
    const resolvedPost = resolvePricingTable(defaultPricing, '2027-01-12');
    for (const key of ['claude-sonnet-5.6', 'claude-opus-5.6', 'gpt-6.2-sol', 'gemini-helium']) {
      const a = resolvedPre.models.find((m) => m.key === key)!;
      const b = resolvedPost.models.find((m) => m.key === key)!;
      expect(b.input_per_1m_usd).toBe(a.input_per_1m_usd);
      expect(b.output_per_1m_usd).toBe(a.output_per_1m_usd);
      expect(b.cached_input_per_1m_usd).toBe(a.cached_input_per_1m_usd);
      expect(b.cache_write_per_1m_usd).toBe(a.cache_write_per_1m_usd);
    }
  });

  it('rolls over automatically at 2027-01-12T00:00:00.000Z when effectiveDate is omitted', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-01-11T23:59:59.999Z'));
      const c1 = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-carbon', defaultPricing);
      const n1 = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-neon', defaultPricing);
      expect(c1.ok && c1.totalUsd).toBe(4);
      expect(n1.ok && n1.totalUsd).toBe(3);

      vi.advanceTimersByTime(1);
      const c2 = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-carbon', defaultPricing);
      const n2 = computeTokenUsageCost({ cacheWriteTokens: 1_000_000 }, 'gemini-4-neon', defaultPricing);
      expect(c2.ok && c2.totalUsd).toBe(5);
      expect(n2.ok && n2.totalUsd).toBe(3.75);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces McpBudgetGuard cutover boundaries and ignores untrusted JSON-RPC effectiveDate', () => {
    const preGuard = new McpBudgetGuard({ budgetUsd: 4, pricingTable: defaultPricing, effectiveDate: '2027-01-11' });
    const preOk = preGuard.evaluateUsage('gemini-4-carbon', { cacheWriteTokens: 1_000_000 });
    expect(preOk.allowed).toBe(true);
    expect(preOk.remainingPicoUsd).toBe(0n);

    const postGuard4 = new McpBudgetGuard({ budgetUsd: 4, pricingTable: defaultPricing, effectiveDate: '2027-01-12' });
    const postDenied = postGuard4.evaluateUsage('gemini-4-carbon', { cacheWriteTokens: 1_000_000 });
    expect(postDenied.allowed).toBe(false);
    expect(postDenied.reason).toBe('budget_exceeded');
    expect(postDenied.costPicoUsd).toBe(5_000_000_000_000n);

    const spoofAttempt = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        model: 'gemini-4-carbon',
        effectiveDate: '2027-01-11',
        usage: { cacheWriteTokens: 1_000_000 },
      },
    });
    const spoofRes = postGuard4.interceptJsonRpc(spoofAttempt);
    expect(spoofRes.allowed).toBe(false);
    expect(spoofRes.reason).toBe('budget_exceeded');
    expect(spoofRes.costPicoUsd).toBe(5_000_000_000_000n);

    const postGuard5 = new McpBudgetGuard({ budgetUsd: 5, pricingTable: defaultPricing, effectiveDate: '2027-01-12' });
    expect(postGuard5.evaluateUsage('gemini-4-carbon', { cacheWriteTokens: 1_000_000 }).allowed).toBe(true);
    const plusOne = postGuard5.evaluateUsage('gemini-4-carbon', { cacheWriteTokens: 1 });
    expect(plusOne.allowed).toBe(false);
    expect(plusOne.reason).toBe('budget_exceeded');
    expect(plusOne.costPicoUsd).toBe(5_000_000n);
  });

  it('supports multiplier-only scheduled_rates without IEEE-754 float drift', () => {
    const base = {
      ...table.models[0],
      key: 'mult-only',
      input_per_1m_usd: 1.5,
      output_per_1m_usd: 7.5,
      cached_input_per_1m_usd: 0.075,
      cache_write_per_1m_usd: null,
      scheduled_rates: [
        {
          effective_date: '2027-01-12',
          cache_write_input_multiplier: 1.25,
        },
      ],
    };
    const customTable: PricingTable = { ...table, models: [base] };
    expect(validatePricing(customTable)).toEqual([]);
    expect(resolvePricingEntry(base, '2027-01-11').cache_write_per_1m_usd).toBeNull();
    expect(resolvePricingEntry(base, '2027-01-12').cache_write_per_1m_usd).toBe(1.875);
  });

  it('fails closed on invalid effectiveDate and malformed scheduled_rates', () => {
    for (const badDate of ['2027-02-29', '2027-1-12', '', 'not-a-date']) {
      expect(compilePricingTable(defaultPricing, badDate).valid).toBe(false);
      const res = computeTokenUsageCost({ inputTokens: 100 }, 'gemini-4-carbon', defaultPricing, { effectiveDate: badDate });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toBe('corrupted_pricing');
      expect(() => resolvePricingEntry(defaultPricing.models[0], badDate)).toThrow(RangeError);
    }

    const base = table.models.find((m) => m.key === 'gemini-4-carbon')!;
    const runSched = (scheduled_rates: unknown) =>
      validatePricing({ ...table, models: [{ ...base, scheduled_rates } as never] }).map((i) => i.problem);

    expect(
      runSched([
        { effective_date: '2027-01-12', cache_write_per_1m_usd: 5 },
        { effective_date: '2027-01-11', cache_write_per_1m_usd: 4 },
      ]),
    ).toContain('scheduled_rates effective_date values must be strictly ascending and unique');
    expect(
      runSched([
        { effective_date: '2027-01-12', cache_write_per_1m_usd: 5 },
        { effective_date: '2027-01-12', cache_write_per_1m_usd: 6 },
      ]),
    ).toContain('scheduled_rates effective_date values must be strictly ascending and unique');
    expect(
      runSched([{ effective_date: '2027-01-12', cache_write_input_multiplier: 1.25, cache_write_per_1m_usd: 4.5 }]),
    ).toContain('scheduled cache_write_per_1m_usd must match input_per_1m_usd * cache_write_input_multiplier');
    expect(runSched([{ effective_date: '2027-01-12', cache_write_per_1m_usd: -1 }])).toContain(
      'scheduled cache_write_per_1m_usd must be null or a finite number in [0, 10000]',
    );
  });
});

describe('pending_approvals quarantine and CI check', () => {
  it('isolates gemini-helium $0.075 cached_input and $1.875 scheduled cache-write with conservative $1.50/1M fallback', () => {
    const helium = defaultPricing.models.find((m) => m.key === 'gemini-helium')!;
    expect(helium.cached_input_per_1m_usd).toBeNull();
    expect(helium.cache_write_per_1m_usd).toBeNull();
    expect(helium.scheduled_rates).toBeUndefined();
    expect(helium.pending_approvals).toHaveLength(2);

    for (const p of helium.pending_approvals!) {
      expect(p.approved).toBe(false);
      expect(p.comment).toContain(APPROVAL_PENDING_TAG);
    }
    expect(helium.pending_approvals!.map((p) => [p.field, p.candidate_value_per_1m_usd])).toEqual([
      ['cached_input_per_1m_usd', 0.075],
      ['scheduled_cache_write_per_1m_usd', 1.875],
    ]);

    expect(effectiveInputPrice(helium, 1)).toBe(1.5);
    const usage = computeTokenUsageCost({ cacheReadTokens: 1_000_000 }, 'gemini-helium', defaultPricing);
    expect(usage.ok && usage.cacheReadPicoUsd).toBe(1_500_000_000_000n);
    expect(usage.ok && usage.totalUsd).toBe(1.5);
  });

  it('rejects unapproved leaks, missing APPROVAL_PENDING tags, and unmigrated approved=true entries', () => {
    const helium = table.models.find((m) => m.key === 'gemini-helium')!;
    const runHelium = (patch: Record<string, unknown>) =>
      validatePricing({ ...table, models: [{ ...helium, ...patch } as never] }).map((i) => i.problem);

    expect(runHelium({ cached_input_per_1m_usd: 0.075 })).toContain(
      'unapproved pending cached_input_per_1m_usd must not be active while approved=false',
    );
    expect(
      runHelium({
        scheduled_rates: [{ effective_date: '2027-01-12', cache_write_per_1m_usd: 1.875 }],
      }),
    ).toContain('unapproved pending scheduled_cache_write_per_1m_usd must not leak into scheduled_rates while approved=false');
    expect(
      runHelium({
        pending_approvals: [
          {
            field: 'cached_input_per_1m_usd',
            candidate_value_per_1m_usd: 0.075,
            approved: false,
            comment: 'Missing approval tag',
          },
        ],
      }),
    ).toContain(`unapproved pending_approvals entry must carry "${APPROVAL_PENDING_TAG}" comment`);
    expect(
      runHelium({
        pending_approvals: [
          {
            field: 'cached_input_per_1m_usd',
            candidate_value_per_1m_usd: 0.075,
            approved: true,
            comment: 'Approved but not migrated',
          },
        ],
      }),
    ).toContain('approved pending_approvals entry must be promoted to active pricing field and removed from pending_approvals');
  });

  it('passes scripts/check-pricing-approvals.mjs on live repo and fails closed on leaks', () => {
    const ok = spawnSync(process.execPath, [APPROVALS_SCRIPT], { encoding: 'utf8' });
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    expect(ok.stdout).toContain('0 leaks');

    const dir = mkdtempSync(join(tmpdir(), 'mcg-approvals-'));
    tempDirs.push(dir);
    const leaked = structuredClone(table);
    const helium = leaked.models.find((m) => m.key === 'gemini-helium')!;
    helium.cached_input_per_1m_usd = 0.075;
    const leakedPath = join(dir, 'pricing.json');
    const todoPath = join(dir, 'todo.md');
    writeFileSync(leakedPath, JSON.stringify(leaked, null, 2));
    writeFileSync(todoPath, '- [ ] Human review sign-off on `gemini-helium` candidate `0.075`\n');

    const bad = spawnSync(process.execPath, [APPROVALS_SCRIPT, '--pricing', leakedPath, '--todo', todoPath], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('is active while approved=false');
  });
});

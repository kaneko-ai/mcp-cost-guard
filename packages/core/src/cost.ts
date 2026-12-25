import type { CostBreakdown, CostOptions, PricingEntry } from './types';

export const DEFAULT_COST_OPTIONS: CostOptions = {
  requestsPerDay: 200,
  daysPerMonth: 30,
  cacheHitRate: 0,
};

export const LIMITS = {
  maxRequestsPerDay: 1_000_000,
  maxDaysPerMonth: 31,
};

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

/** Sanitise user-supplied options: NaN/negative/oversized values are clamped, never thrown. */
export function normalizeCostOptions(o: Partial<CostOptions>): CostOptions {
  return {
    requestsPerDay: clamp(Math.floor(o.requestsPerDay ?? DEFAULT_COST_OPTIONS.requestsPerDay), 0, LIMITS.maxRequestsPerDay),
    daysPerMonth: clamp(Math.floor(o.daysPerMonth ?? DEFAULT_COST_OPTIONS.daysPerMonth), 0, LIMITS.maxDaysPerMonth),
    cacheHitRate: clamp(o.cacheHitRate ?? DEFAULT_COST_OPTIONS.cacheHitRate, 0, 1),
  };
}

/**
 * Blended per-1M input price for tool-definition tokens:
 *   P_eff = (1 - h) * P_input + h * P_cached
 * If the provider page lists no cached price, P_cached falls back to P_input.
 * (Cache-write surcharges are ignored; see docs "caching" for why.)
 */
export function effectiveInputPrice(p: PricingEntry, cacheHitRate: number): number {
  const h = clamp(cacheHitRate, 0, 1);
  const cached = p.cached_input_per_1m_usd ?? p.input_per_1m_usd;
  return (1 - h) * p.input_per_1m_usd + h * cached;
}

/**
 * Monthly cost of carrying `overheadTokens` of tool definitions on every request:
 *   per_request = T * P_eff / 1,000,000
 *   monthly     = per_request * requests_per_day * days_per_month
 */
export function computeCost(
  overheadTokens: number,
  redundantTokens: number,
  pricing: PricingEntry,
  options: Partial<CostOptions>,
): CostBreakdown {
  const o = normalizeCostOptions(options);
  const T = Math.max(0, Math.floor(Number.isFinite(overheadTokens) ? overheadTokens : 0));
  const R = Math.min(T, Math.max(0, Math.floor(Number.isFinite(redundantTokens) ? redundantTokens : 0)));
  const pEff = effectiveInputPrice(pricing, o.cacheHitRate);
  const perRequestUsd = (T * pEff) / 1_000_000;
  const dailyUsd = perRequestUsd * o.requestsPerDay;
  const monthlyUsd = dailyUsd * o.daysPerMonth;
  const monthlyRedundantUsd = ((R * pEff) / 1_000_000) * o.requestsPerDay * o.daysPerMonth;
  return {
    modelKey: pricing.key,
    model: pricing.model,
    provider: pricing.provider,
    overheadTokens: T,
    effectiveInputPricePer1M: pEff,
    perRequestUsd,
    dailyUsd,
    monthlyUsd,
    monthlyRedundantUsd,
    monthlyTokens: T * o.requestsPerDay * o.daysPerMonth,
    source_url: pricing.source_url,
    fetched_at: pricing.fetched_at,
  };
}

/** Round half away from zero to `digits` decimals, robust to binary float noise. */
export function roundUsd(x: number, digits = 2): number {
  if (!Number.isFinite(x)) return 0;
  const f = 10 ** digits;
  const r = Math.round(Math.abs(x) * f + 1e-9) / f;
  return x < 0 ? -r : r;
}

export function formatUsd(x: number): string {
  const v = Number.isFinite(x) ? x : 0;
  if (v !== 0 && Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  return `$${roundUsd(v, 2).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatInt(n: number): string {
  return Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-US');
}

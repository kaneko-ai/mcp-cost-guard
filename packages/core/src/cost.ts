import { compilePricingTable, type CompiledModelEntry } from './pricing';
import type { CostBreakdown, CostOptions, PricingEntry, PricingEvalOptions, PricingTable, TokenUsage } from './types';

export const PICO_PER_USD = 1_000_000_000_000n;
export const PICO_PER_MICRO_USD = 1_000_000n;
export const MAX_TOKENS_PER_CHANNEL = 1_000_000_000;
export const MAX_USD_FOR_PICO = 1_000_000_000;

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
  if (typeof n !== 'number' || Number.isNaN(n)) return lo;
  if (n === Number.POSITIVE_INFINITY) return hi;
  if (n === Number.NEGATIVE_INFINITY) return lo;
  const clamped = Math.min(hi, Math.max(lo, n));
  return clamped === 0 ? 0 : clamped;
}

function decimalToScaledBigInt(n: number, scaleDigits: number, round: 'floor' | 'ceil'): bigint {
  const s = n.toString();
  const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) {
    throw new RangeError(`Cannot parse non-negative decimal "${s}"`);
  }
  const intPart = m[1];
  const fracPart = m[2] ?? '';
  const exp = m[3] ? Number(m[3]) : 0;
  const digits = BigInt(intPart + fracPart);
  const shift = exp - fracPart.length + scaleDigits;
  if (shift >= 0) {
    return digits * 10n ** BigInt(shift);
  }
  const div = 10n ** BigInt(-shift);
  const q = digits / div;
  const rem = digits % div;
  if (round === 'ceil' && rem > 0n) return q + 1n;
  return q;
}

/**
 * Convert a non-negative finite USD value to exact integer pico-USD (1 USD = 1e12 pico-USD).
 * Floors sub-pico fractions conservatively so budgets never grant more than specified.
 */
export function usdToPico(usd: number): bigint {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0 || Object.is(usd, -0) || usd > MAX_USD_FOR_PICO) {
    throw new RangeError(`Invalid USD amount: ${String(usd)}`);
  }
  if (usd === 0) return 0n;
  return decimalToScaledBigInt(usd, 12, 'floor');
}

/** Convert a per-1M-tokens USD price to integer pico-USD per single token (rounds up sub-pico remainders). */
export function ratePer1MToPicoPerToken(ratePer1M: number): bigint {
  if (typeof ratePer1M !== 'number' || !Number.isFinite(ratePer1M) || ratePer1M < 0 || ratePer1M > MAX_USD_FOR_PICO) {
    throw new RangeError(`Invalid per-1M rate: ${String(ratePer1M)}`);
  }
  if (ratePer1M === 0) return 0n;
  return decimalToScaledBigInt(ratePer1M, 6, 'ceil');
}

/** Convert pico-USD to integer micro-USD, rounding up any remainder (Fail-Closed). */
export function picoToMicroCeil(pico: bigint): bigint {
  if (pico <= 0n) return 0n;
  return (pico + PICO_PER_MICRO_USD - 1n) / PICO_PER_MICRO_USD;
}

/** Convert pico-USD to integer micro-USD, rounding half away from zero. */
export function picoToMicroRound(pico: bigint): bigint {
  if (pico < 0n) return -picoToMicroRound(-pico);
  return (pico + PICO_PER_MICRO_USD / 2n) / PICO_PER_MICRO_USD;
}

/** Convert exact integer pico-USD to a JS number in USD. */
export function picoToUsd(pico: bigint): number {
  const neg = pico < 0n;
  const abs = neg ? -pico : pico;
  const whole = abs / PICO_PER_USD;
  const frac = abs % PICO_PER_USD;
  const val = Number(whole) + Number(frac) / 1e12;
  return neg ? -val : val;
}

function toNumberOrDefault(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

/** Sanitise user-supplied options: nullish/non-number/NaN/negative/oversized values are clamped, never thrown. */
export function normalizeCostOptions(o: Partial<CostOptions>): CostOptions {
  const safe = o && typeof o === 'object' ? o : {};
  const reqRaw = toNumberOrDefault(safe.requestsPerDay, DEFAULT_COST_OPTIONS.requestsPerDay);
  const daysRaw = toNumberOrDefault(safe.daysPerMonth, DEFAULT_COST_OPTIONS.daysPerMonth);
  const cacheRaw = toNumberOrDefault(safe.cacheHitRate, DEFAULT_COST_OPTIONS.cacheHitRate);
  return {
    requestsPerDay: clamp(Math.floor(reqRaw), 0, LIMITS.maxRequestsPerDay),
    daysPerMonth: clamp(Math.floor(daysRaw), 0, LIMITS.maxDaysPerMonth),
    cacheHitRate: clamp(cacheRaw, 0, 1),
  };
}

/**
 * Blended per-1M input price for tool-definition tokens:
 *   P_eff = (1 - h) * P_input + h * P_cached
 * If the provider page lists no cached price, P_cached falls back to P_input.
 * (Cache-write surcharges are ignored in the steady-state estimate; see docs "caching".)
 */
export function effectiveInputPrice(p: PricingEntry, cacheHitRate: number): number {
  const h = clamp(cacheHitRate, 0, 1);
  const cached = p.cached_input_per_1m_usd ?? p.input_per_1m_usd;
  return (1 - h) * p.input_per_1m_usd + h * cached;
}

const CACHE_RATE_DENOM = 1_000_000n;

function effectiveInputPicoFromCompiled(c: CompiledModelEntry, cacheHitRate: number): { num: bigint; denom: bigint } {
  if (cacheHitRate <= 0) return { num: c.inPico, denom: 1n };
  if (cacheHitRate >= 1) return { num: c.crPico, denom: 1n };
  const hScaled = BigInt(Math.round(cacheHitRate * 1_000_000));
  if (hScaled === 0n) return { num: c.inPico, denom: 1n };
  if (hScaled === CACHE_RATE_DENOM) return { num: c.crPico, denom: 1n };
  const num = (CACHE_RATE_DENOM - hScaled) * c.inPico + hScaled * c.crPico;
  return { num, denom: CACHE_RATE_DENOM };
}

function effectiveInputPicoPerToken(p: PricingEntry, cacheHitRate: number): { num: bigint; denom: bigint } {
  const h = clamp(cacheHitRate, 0, 1);
  if (h === 0) return { num: ratePer1MToPicoPerToken(p.input_per_1m_usd), denom: 1n };
  if (h === 1) return { num: ratePer1MToPicoPerToken(p.cached_input_per_1m_usd ?? p.input_per_1m_usd), denom: 1n };
  const hScaled = BigInt(Math.round(h * 1_000_000));
  const inPico = ratePer1MToPicoPerToken(p.input_per_1m_usd);
  const cachedPico = ratePer1MToPicoPerToken(p.cached_input_per_1m_usd ?? p.input_per_1m_usd);
  const num = (CACHE_RATE_DENOM - hScaled) * inPico + hScaled * cachedPico;
  return { num, denom: CACHE_RATE_DENOM };
}

function divCeil(num: bigint, denom: bigint): bigint {
  if (num <= 0n) return 0n;
  if (denom === 1n) return num;
  return (num + denom - 1n) / denom;
}

/**
 * Exact integer pico-USD monthly cost calculation using optional precompiled rates.
 */
export function computeMonthlyPicoUsdFromRates(
  overheadTokens: number,
  compiled: CompiledModelEntry,
  options: Partial<CostOptions>,
): bigint {
  const o = normalizeCostOptions(options);
  const T = BigInt(Math.max(0, Math.floor(Number.isFinite(overheadTokens) ? overheadTokens : 0)));
  const { num, denom } = effectiveInputPicoFromCompiled(compiled, o.cacheHitRate);
  return divCeil(T * num * BigInt(o.requestsPerDay) * BigInt(o.daysPerMonth), denom);
}

/**
 * Exact integer pico-USD monthly cost calculation (Fail-Closed on invalid pricing entries).
 */
export function computeMonthlyPicoUsd(
  overheadTokens: number,
  pricing: PricingEntry,
  options: Partial<CostOptions>,
): bigint {
  const o = normalizeCostOptions(options);
  const T = BigInt(Math.max(0, Math.floor(Number.isFinite(overheadTokens) ? overheadTokens : 0)));
  const { num, denom } = effectiveInputPicoPerToken(pricing, o.cacheHitRate);
  return divCeil(T * num * BigInt(o.requestsPerDay) * BigInt(o.daysPerMonth), denom);
}

function safeIntPicoToUsd(p: number): number {
  const whole = Math.floor(p / 1e12);
  return whole + (p - whole * 1e12) / 1e12;
}

/** Internal fast path for audit() when rates are already compiled. */
export function computeCostCompiled(
  overheadTokens: number,
  redundantTokens: number,
  compiled: CompiledModelEntry,
  o: CostOptions,
): CostBreakdown {
  const pricing = compiled.entry;
  const T = Math.max(0, Math.floor(Number.isFinite(overheadTokens) ? overheadTokens : 0));
  const R = Math.min(T, Math.max(0, Math.floor(Number.isFinite(redundantTokens) ? redundantTokens : 0)));
  const pEff = effectiveInputPrice(pricing, o.cacheHitRate);
  const h = o.cacheHitRate;
  const req = o.requestsPerDay;
  const days = o.daysPerMonth;
  const reqDaysNum = req * days;

  if (h <= 0 || h >= 1) {
    const rateNum = h <= 0 ? compiled.inPicoNum : compiled.crPicoNum;
    const maxFactor = Math.max(1, req, reqDaysNum);
    if (T * rateNum <= Number.MAX_SAFE_INTEGER / maxFactor && T * reqDaysNum <= Number.MAX_SAFE_INTEGER) {
      const perReqNum = T * rateNum;
      return {
        modelKey: pricing.key,
        model: pricing.model,
        provider: pricing.provider,
        overheadTokens: T,
        effectiveInputPricePer1M: pEff,
        perRequestUsd: safeIntPicoToUsd(perReqNum),
        dailyUsd: safeIntPicoToUsd(perReqNum * req),
        monthlyUsd: safeIntPicoToUsd(perReqNum * reqDaysNum),
        monthlyRedundantUsd: safeIntPicoToUsd(R * rateNum * reqDaysNum),
        monthlyTokens: T * reqDaysNum,
        source_url: pricing.source_url,
        fetched_at: pricing.fetched_at,
      };
    }
  }

  const { num, denom } = effectiveInputPicoFromCompiled(compiled, h);
  const bigT = BigInt(T);
  const bigR = BigInt(R);
  const bigReq = BigInt(req);
  const bigDays = BigInt(days);
  const reqDays = bigReq * bigDays;

  let perReqPico: bigint;
  let dailyPico: bigint;
  let monthlyPico: bigint;
  let monthlyRedundantPico: bigint;
  if (denom === 1n) {
    perReqPico = bigT * num;
    dailyPico = perReqPico * bigReq;
    monthlyPico = perReqPico * reqDays;
    monthlyRedundantPico = bigR * num * reqDays;
  } else {
    const half = denom / 2n;
    const tNum = bigT * num;
    perReqPico = (tNum + half) / denom;
    dailyPico = (tNum * bigReq + half) / denom;
    monthlyPico = (tNum * reqDays + half) / denom;
    monthlyRedundantPico = (bigR * num * reqDays + half) / denom;
  }

  const monthlyTokensBig = bigT * reqDays;
  const monthlyTokens = monthlyTokensBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(monthlyTokensBig);

  return {
    modelKey: pricing.key,
    model: pricing.model,
    provider: pricing.provider,
    overheadTokens: T,
    effectiveInputPricePer1M: pEff,
    perRequestUsd: picoToUsd(perReqPico),
    dailyUsd: picoToUsd(dailyPico),
    monthlyUsd: picoToUsd(monthlyPico),
    monthlyRedundantUsd: picoToUsd(monthlyRedundantPico),
    monthlyTokens,
    source_url: pricing.source_url,
    fetched_at: pricing.fetched_at,
  };
}

/**
 * Monthly cost of carrying `overheadTokens` of tool definitions on every request:
 *   per_request = T * P_eff / 1,000,000
 *   monthly     = per_request * requests_per_day * days_per_month
 * Uses integer BigInt pico-USD internally to prevent overflow and float drift.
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
  const { num, denom } = effectiveInputPicoPerToken(pricing, o.cacheHitRate);
  const bigT = BigInt(T);
  const bigR = BigInt(R);
  const bigReq = BigInt(o.requestsPerDay);
  const bigDays = BigInt(o.daysPerMonth);

  const perReqPico = (bigT * num + denom / 2n) / denom;
  const dailyPico = (bigT * num * bigReq + denom / 2n) / denom;
  const monthlyPico = (bigT * num * bigReq * bigDays + denom / 2n) / denom;
  const monthlyRedundantPico = (bigR * num * bigReq * bigDays + denom / 2n) / denom;

  const monthlyTokensBig = bigT * bigReq * bigDays;
  const monthlyTokens = monthlyTokensBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(monthlyTokensBig);

  return {
    modelKey: pricing.key,
    model: pricing.model,
    provider: pricing.provider,
    overheadTokens: T,
    effectiveInputPricePer1M: pEff,
    perRequestUsd: picoToUsd(perReqPico),
    dailyUsd: picoToUsd(dailyPico),
    monthlyUsd: picoToUsd(monthlyPico),
    monthlyRedundantUsd: picoToUsd(monthlyRedundantPico),
    monthlyTokens,
    source_url: pricing.source_url,
    fetched_at: pricing.fetched_at,
  };
}

export type TokenUsageErrorReason = 'corrupted_pricing' | 'unknown_model' | 'invalid_tokens';

export type TokenUsageCostResult =
  | {
      ok: true;
      modelKey: string;
      inputPicoUsd: bigint;
      outputPicoUsd: bigint;
      cacheReadPicoUsd: bigint;
      cacheWritePicoUsd: bigint;
      totalPicoUsd: bigint;
      totalMicroUsdCeil: bigint;
      totalUsd: number;
      verificationStatus: PricingEntry['verification_status'];
    }
  | {
      ok: false;
      reason: TokenUsageErrorReason;
      detail: string;
    };

function isValidTokenCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    !Object.is(value, -0) &&
    value <= MAX_TOKENS_PER_CHANNEL
  );
}

/**
 * Exact 4-channel usage cost calculation in integer pico-USD (Fail-Closed).
 * Uses exact JS safe-integer multiplication when within entry.maxSafeTokensPerChannel,
 * seamlessly falling back to BigInt for arbitrarily large token counts.
 */
export function computeTokenUsageCost(
  usage: TokenUsage,
  modelKey: string,
  pricingTable: PricingTable,
  options?: PricingEvalOptions,
): TokenUsageCostResult {
  if (options !== undefined && (typeof options !== 'object' || options === null || Array.isArray(options))) {
    return {
      ok: false,
      reason: 'corrupted_pricing',
      detail: 'options must be an object',
    };
  }
  const compiled = compilePricingTable(pricingTable, options?.effectiveDate);
  if (!compiled.valid) {
    const first = compiled.issues[0];
    return {
      ok: false,
      reason: 'corrupted_pricing',
      detail: `pricing validation failed (${compiled.issues.length} issue(s)): ${first.key}: ${first.problem}`,
    };
  }
  const c = typeof modelKey === 'string' && modelKey.length > 0 ? compiled.byKey.get(modelKey) : undefined;
  if (!c) {
    return {
      ok: false,
      reason: 'unknown_model',
      detail: `unknown model "${String(modelKey)}"`,
    };
  }
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
    return { ok: false, reason: 'invalid_tokens', detail: 'usage must be a plain object' };
  }

  const rawIn = usage.inputTokens;
  const rawOut = usage.outputTokens;
  const rawCr = usage.cacheReadTokens;
  const rawCw = usage.cacheWriteTokens;

  const tIn = rawIn === undefined ? 0 : rawIn;
  if (!isValidTokenCount(tIn)) return { ok: false, reason: 'invalid_tokens', detail: `inputTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tOut = rawOut === undefined ? 0 : rawOut;
  if (!isValidTokenCount(tOut)) return { ok: false, reason: 'invalid_tokens', detail: `outputTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tCr = rawCr === undefined ? 0 : rawCr;
  if (!isValidTokenCount(tCr)) return { ok: false, reason: 'invalid_tokens', detail: `cacheReadTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tCw = rawCw === undefined ? 0 : rawCw;
  if (!isValidTokenCount(tCw)) return { ok: false, reason: 'invalid_tokens', detail: `cacheWriteTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };

  const lim = c.maxSafeTokensPerChannel;
  if (tIn <= lim && tOut <= lim && tCr <= lim && tCw <= lim) {
    const inNum = tIn * c.inPicoNum;
    const outNum = tOut * c.outPicoNum;
    const crNum = tCr * c.crPicoNum;
    const cwNum = tCw * c.cwPicoNum;
    const totalNum = inNum + outNum + crNum + cwNum;
    const totalPicoUsd = BigInt(totalNum);
    return {
      ok: true,
      modelKey: c.entry.key,
      inputPicoUsd: BigInt(inNum),
      outputPicoUsd: BigInt(outNum),
      cacheReadPicoUsd: BigInt(crNum),
      cacheWritePicoUsd: BigInt(cwNum),
      totalPicoUsd,
      totalMicroUsdCeil: picoToMicroCeil(totalPicoUsd),
      totalUsd: totalNum / 1e12,
      verificationStatus: c.entry.verification_status,
    };
  }

  const inputPicoUsd = BigInt(tIn) * c.inPico;
  const outputPicoUsd = BigInt(tOut) * c.outPico;
  const cacheReadPicoUsd = BigInt(tCr) * c.crPico;
  const cacheWritePicoUsd = BigInt(tCw) * c.cwPico;
  const totalPicoUsd = inputPicoUsd + outputPicoUsd + cacheReadPicoUsd + cacheWritePicoUsd;

  return {
    ok: true,
    modelKey: c.entry.key,
    inputPicoUsd,
    outputPicoUsd,
    cacheReadPicoUsd,
    cacheWritePicoUsd,
    totalPicoUsd,
    totalMicroUsdCeil: picoToMicroCeil(totalPicoUsd),
    totalUsd: picoToUsd(totalPicoUsd),
    verificationStatus: c.entry.verification_status,
  };
}

/** Fast internal total-only pico-USD evaluator using an already compiled pricing table. */
export function computeTokenUsageTotalPicoCompiled(
  usage: TokenUsage,
  modelKey: string,
  compiled: ReturnType<typeof compilePricingTable>,
): { ok: true; totalPicoUsd: bigint } | { ok: false; reason: TokenUsageErrorReason; detail: string } {
  if (!compiled.valid) {
    const first = compiled.issues[0];
    return {
      ok: false,
      reason: 'corrupted_pricing',
      detail: `pricing validation failed (${compiled.issues.length} issue(s)): ${first.key}: ${first.problem}`,
    };
  }
  const c = typeof modelKey === 'string' && modelKey.length > 0 ? compiled.byKey.get(modelKey) : undefined;
  if (!c) {
    return { ok: false, reason: 'unknown_model', detail: `unknown model "${String(modelKey)}"` };
  }
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
    return { ok: false, reason: 'invalid_tokens', detail: 'usage must be a plain object' };
  }
  const tIn = usage.inputTokens === undefined ? 0 : usage.inputTokens;
  if (!isValidTokenCount(tIn)) return { ok: false, reason: 'invalid_tokens', detail: `inputTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tOut = usage.outputTokens === undefined ? 0 : usage.outputTokens;
  if (!isValidTokenCount(tOut)) return { ok: false, reason: 'invalid_tokens', detail: `outputTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tCr = usage.cacheReadTokens === undefined ? 0 : usage.cacheReadTokens;
  if (!isValidTokenCount(tCr)) return { ok: false, reason: 'invalid_tokens', detail: `cacheReadTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };
  const tCw = usage.cacheWriteTokens === undefined ? 0 : usage.cacheWriteTokens;
  if (!isValidTokenCount(tCw)) return { ok: false, reason: 'invalid_tokens', detail: `cacheWriteTokens must be an integer in [0, ${MAX_TOKENS_PER_CHANNEL}]` };

  const lim = c.maxSafeTokensPerChannel;
  if (tIn <= lim && tOut <= lim && tCr <= lim && tCw <= lim) {
    return { ok: true, totalPicoUsd: BigInt(tIn * c.inPicoNum + tOut * c.outPicoNum + tCr * c.crPicoNum + tCw * c.cwPicoNum) };
  }
  return {
    ok: true,
    totalPicoUsd: BigInt(tIn) * c.inPico + BigInt(tOut) * c.outPico + BigInt(tCr) * c.crPico + BigInt(tCw) * c.cwPico,
  };
}

/** Fast internal total-only pico-USD evaluator used by McpBudgetGuard (avoids per-channel BigInt allocations). */
export function computeTokenUsageTotalPico(
  usage: TokenUsage,
  modelKey: string,
  pricingTable: PricingTable,
  options?: PricingEvalOptions,
): { ok: true; totalPicoUsd: bigint } | { ok: false; reason: TokenUsageErrorReason; detail: string } {
  if (options !== undefined && (typeof options !== 'object' || options === null || Array.isArray(options))) {
    return {
      ok: false,
      reason: 'corrupted_pricing',
      detail: 'options must be an object',
    };
  }
  return computeTokenUsageTotalPicoCompiled(usage, modelKey, compilePricingTable(pricingTable, options?.effectiveDate));
}

/** Round half away from zero to `digits` decimals, robust to binary float noise. */
export function roundUsd(x: number, digits = 2): number {
  if (!Number.isFinite(x)) return 0;
  const f = 10 ** digits;
  const r = Math.round(Math.abs(x) * f + 1e-9) / f;
  return x < 0 ? -r : r;
}

/** Fast ASCII en-US integer grouping without Intl/toLocaleString overhead. */
function formatGroupedDigits(digits: string): string {
  const len = digits.length;
  if (len <= 3) return digits;
  const first = len % 3 || 3;
  let out = digits.slice(0, first);
  for (let i = first; i < len; i += 3) {
    out += ',' + digits.slice(i, i + 3);
  }
  return out;
}

export function formatUsd(x: number): string {
  const v = Number.isFinite(x) ? x : 0;
  if (v !== 0 && Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  const rounded = roundUsd(v, 2);
  const neg = rounded < 0;
  const fixed = Math.abs(rounded).toFixed(2);
  const dot = fixed.indexOf('.');
  return `${neg ? '$-' : '$'}${formatGroupedDigits(fixed.slice(0, dot))}${fixed.slice(dot)}`;
}

export function formatInt(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  if (v === 0) return '0';
  return v < 0 ? `-${formatGroupedDigits(String(-v))}` : formatGroupedDigits(String(v));
}

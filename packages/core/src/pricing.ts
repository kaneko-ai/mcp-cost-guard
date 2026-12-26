import type { PricingEntry, PricingTable } from './types';

export interface PricingIssue {
  key: string;
  problem: string;
}

export const REQUIRED_CURRENCY = 'USD';
export const REQUIRED_UNIT = 'per 1M tokens';
export const MAX_PRICE_PER_1M_USD = 10_000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_VERIFICATION_STATUS = new Set(['verified', 'needs_human_verification']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidPrice(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_PRICE_PER_1M_USD;
}

/** Strict calendar-valid YYYY-MM-DD check (rejects 2026-02-29, 2026-02-31, 2026-13-45). */
export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00.000Z`);
  if (Number.isNaN(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === s;
}

function isValidHttpsUrl(s: unknown): s is string {
  if (typeof s !== 'string' || !s || /\s/.test(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname.length > 0 && u.username === '' && u.password === '';
  } catch (err) {
    if (err instanceof TypeError) return false;
    throw err;
  }
}

/**
 * Validate the pricing table strictly. Returns a list of problems (empty = valid).
 * CI and Fail-Closed budget guards reject any table with one or more issues.
 */
export function validatePricing(table: PricingTable): PricingIssue[] {
  const issues: PricingIssue[] = [];
  if (!isPlainObject(table)) {
    return [{ key: '(table)', problem: 'pricing table must be an object' }];
  }
  if (!Number.isInteger(table.schema_version) || table.schema_version < 1) {
    issues.push({ key: '(table)', problem: 'schema_version must be a positive integer' });
  }
  if (table.currency !== REQUIRED_CURRENCY) {
    issues.push({ key: '(table)', problem: `currency must be "${REQUIRED_CURRENCY}"` });
  }
  if (table.unit !== REQUIRED_UNIT) {
    issues.push({ key: '(table)', problem: `unit must be "${REQUIRED_UNIT}"` });
  }
  if (!Array.isArray(table.models) || table.models.length === 0) {
    issues.push({ key: '(table)', problem: 'models must be a non-empty array' });
    return issues;
  }
  const seen = new Set<string>();
  for (const raw of table.models as unknown[]) {
    if (!isPlainObject(raw)) {
      issues.push({ key: '(invalid entry)', problem: 'model entry must be an object' });
      continue;
    }
    const m = raw as Partial<PricingEntry>;
    const key = typeof m.key === 'string' && m.key.trim() === m.key && m.key.length > 0 ? m.key : '(missing key)';
    if (key === '(missing key)') issues.push({ key, problem: 'missing key' });
    if (seen.has(key)) issues.push({ key, problem: 'duplicate key' });
    seen.add(key);
    if (typeof m.model !== 'string' || !m.model) issues.push({ key, problem: 'missing model' });
    if (typeof m.provider !== 'string' || !m.provider) issues.push({ key, problem: 'missing provider' });
    if (m.unit !== REQUIRED_UNIT) issues.push({ key, problem: `unit must be "${REQUIRED_UNIT}"` });

    const inputOk = isValidPrice(m.input_per_1m_usd);
    if (typeof m.input_per_1m_usd !== 'number' || !Number.isFinite(m.input_per_1m_usd) || m.input_per_1m_usd < 0) {
      issues.push({ key, problem: 'input_per_1m_usd must be a finite number >= 0' });
    } else if (m.input_per_1m_usd > MAX_PRICE_PER_1M_USD) {
      issues.push({ key, problem: `input_per_1m_usd must be <= ${MAX_PRICE_PER_1M_USD}` });
    }
    if (typeof m.output_per_1m_usd !== 'number' || !Number.isFinite(m.output_per_1m_usd) || m.output_per_1m_usd < 0) {
      issues.push({ key, problem: 'output_per_1m_usd must be a finite number >= 0' });
    } else if (m.output_per_1m_usd > MAX_PRICE_PER_1M_USD) {
      issues.push({ key, problem: `output_per_1m_usd must be <= ${MAX_PRICE_PER_1M_USD}` });
    }

    const cachedRaw = Object.hasOwn(raw, 'cached_input_per_1m_usd') ? m.cached_input_per_1m_usd : undefined;
    let cachedNum: number | null = null;
    if (cachedRaw === undefined) {
      issues.push({ key, problem: 'cached_input_per_1m_usd must be null or a finite number >= 0' });
    } else if (cachedRaw !== null) {
      if (!isValidPrice(cachedRaw)) {
        issues.push({ key, problem: 'cached_input_per_1m_usd must be null or a finite number >= 0' });
      } else {
        cachedNum = cachedRaw;
        if (inputOk && cachedRaw > m.input_per_1m_usd!) {
          issues.push({ key, problem: 'cached_input_per_1m_usd must not exceed input_per_1m_usd' });
        }
      }
    }

    const writeRaw = Object.hasOwn(raw, 'cache_write_per_1m_usd') ? m.cache_write_per_1m_usd : undefined;
    if (writeRaw === undefined) {
      issues.push({ key, problem: 'cache_write_per_1m_usd must be null or a finite number >= 0' });
    } else if (writeRaw !== null) {
      if (!isValidPrice(writeRaw)) {
        issues.push({ key, problem: `cache_write_per_1m_usd must be null or a finite number in [0, ${MAX_PRICE_PER_1M_USD}]` });
      } else if (cachedNum !== null && writeRaw < cachedNum) {
        issues.push({ key, problem: 'cache_write_per_1m_usd must not be less than cached_input_per_1m_usd' });
      }
    }

    if (m.tool_system_prompt_tokens !== null && m.tool_system_prompt_tokens !== undefined) {
      if (!Number.isInteger(m.tool_system_prompt_tokens) || m.tool_system_prompt_tokens < 0) {
        issues.push({ key, problem: 'tool_system_prompt_tokens must be null or a non-negative integer' });
      }
    }
    if (!isValidHttpsUrl(m.source_url)) {
      issues.push({ key, problem: 'source_url must be an https URL' });
    }
    if (!isValidIsoDate(m.fetched_at)) {
      issues.push({ key, problem: 'fetched_at must be an ISO date (YYYY-MM-DD)' });
    }
    if (!isValidIsoDate(m.as_of)) {
      issues.push({ key, problem: 'as_of must be an ISO date (YYYY-MM-DD)' });
    }
    if (typeof m.verification_status !== 'string' || !VALID_VERIFICATION_STATUS.has(m.verification_status)) {
      issues.push({ key, problem: 'verification_status must be "verified" or "needs_human_verification"' });
    }
  }
  return issues;
}

function decimalToPicoPerToken(ratePer1M: number): bigint {
  if (ratePer1M === 0) return 0n;
  const s = ratePer1M.toString();
  const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) throw new RangeError(`Cannot parse non-negative decimal "${s}"`);
  const digits = BigInt(m[1] + (m[2] ?? ''));
  const exp = m[3] ? Number(m[3]) : 0;
  const shift = exp - (m[2]?.length ?? 0) + 6;
  if (shift >= 0) return digits * 10n ** BigInt(shift);
  const div = 10n ** BigInt(-shift);
  const q = digits / div;
  return digits % div > 0n ? q + 1n : q;
}

export interface CompiledModelEntry {
  entry: PricingEntry;
  inPico: bigint;
  outPico: bigint;
  crPico: bigint;
  cwPico: bigint;
  inPicoNum: number;
  outPicoNum: number;
  crPicoNum: number;
  cwPicoNum: number;
  maxSafeTokensPerChannel: number;
}

export interface CompiledPricingTable {
  issues: PricingIssue[];
  valid: boolean;
  byKey: Map<string, CompiledModelEntry>;
}

const compiledCache = new WeakMap<PricingTable, CompiledPricingTable>();

function isDeepFrozenPricing(table: PricingTable): boolean {
  if (!isPlainObject(table) || !Object.isFrozen(table)) return false;
  if (!Array.isArray(table.models) || !Object.isFrozen(table.models)) return false;
  for (let i = 0; i < table.models.length; i++) {
    const m = table.models[i];
    if (!m || typeof m !== 'object' || !Object.isFrozen(m)) return false;
  }
  return true;
}

/**
 * Validate and compile a pricing table into O(1) lookup Map with precomputed pico-USD rates.
 * Results are cached via WeakMap ONLY when the table, models array, and every entry are frozen.
 */
export function compilePricingTable(table: PricingTable): CompiledPricingTable {
  if (!table || typeof table !== 'object') {
    return { issues: [{ key: '(table)', problem: 'pricing table must be an object' }], valid: false, byKey: new Map() };
  }
  const hit = compiledCache.get(table);
  if (hit) return hit;
  const cacheable = isDeepFrozenPricing(table);
  const issues = validatePricing(table);
  const byKey = new Map<string, CompiledModelEntry>();
  if (issues.length === 0) {
    for (let i = 0; i < table.models.length; i++) {
      const entry = table.models[i];
      const inPico = decimalToPicoPerToken(entry.input_per_1m_usd);
      const outPico = decimalToPicoPerToken(entry.output_per_1m_usd);
      const crPico = decimalToPicoPerToken(entry.cached_input_per_1m_usd ?? entry.input_per_1m_usd);
      const cwPico = decimalToPicoPerToken(entry.cache_write_per_1m_usd ?? entry.input_per_1m_usd);
      const maxPico = inPico > outPico ? (inPico > crPico ? (inPico > cwPico ? inPico : cwPico) : (crPico > cwPico ? crPico : cwPico)) : (outPico > crPico ? (outPico > cwPico ? outPico : cwPico) : (crPico > cwPico ? crPico : cwPico));
      const maxRateNum = Number(maxPico);
      const maxSafeTokensPerChannel = maxRateNum > 0 && Number.isSafeInteger(maxRateNum)
        ? Math.floor(Number.MAX_SAFE_INTEGER / (4 * maxRateNum))
        : 0;
      byKey.set(entry.key, {
        entry,
        inPico,
        outPico,
        crPico,
        cwPico,
        inPicoNum: Number(inPico),
        outPicoNum: Number(outPico),
        crPicoNum: Number(crPico),
        cwPicoNum: Number(cwPico),
        maxSafeTokensPerChannel,
      });
    }
  }
  const compiled: CompiledPricingTable = { issues, valid: issues.length === 0, byKey };
  if (cacheable) compiledCache.set(table, compiled);
  return compiled;
}

export function findModel(table: PricingTable, key: string): PricingEntry | undefined {
  if (typeof key !== 'string' || key.length === 0 || !table || typeof table !== 'object') return undefined;
  const hit = compiledCache.get(table);
  if (hit && hit.valid) return hit.byKey.get(key)?.entry;
  if (!Array.isArray(table.models)) return undefined;
  return table.models.find((m) => m && typeof m.key === 'string' && m.key === key);
}

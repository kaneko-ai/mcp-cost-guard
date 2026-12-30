import type { PendingApprovalField, PendingPriceApproval, PricingEntry, PricingTable, ScheduledPricingOverride } from './types';

export interface PricingIssue {
  key: string;
  problem: string;
}

export const REQUIRED_CURRENCY = 'USD';
export const REQUIRED_UNIT = 'per 1M tokens';
export const MAX_PRICE_PER_1M_USD = 10_000;
export const GOOGLE_CACHE_WRITE_CUTOVER_DATE = '2027-01-12';
export const GOOGLE_CACHE_WRITE_MULTIPLIER = 1.25;
export const APPROVAL_PENDING_TAG = '[APPROVAL_PENDING approved=false]';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_VERIFICATION_STATUS = new Set(['verified', 'needs_human_verification']);
const MAX_CACHE_WRITE_MULTIPLIER = 100;
const VALID_PENDING_FIELDS = new Set<PendingApprovalField>([
  'input_per_1m_usd',
  'output_per_1m_usd',
  'cached_input_per_1m_usd',
  'cache_write_per_1m_usd',
  'scheduled_cache_write_per_1m_usd',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidPrice(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_PRICE_PER_1M_USD;
}

function parseNonNegativeDecimal(n: number): { digits: bigint; exp10: number } {
  const s = n.toString();
  const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) throw new RangeError(`Cannot parse non-negative decimal "${s}"`);
  const frac = m[2] ?? '';
  const exp = m[3] ? Number(m[3]) : 0;
  return {
    digits: BigInt(m[1] + frac),
    exp10: exp - frac.length,
  };
}

function formatScaledBigInt(digits: bigint, exp10: number): string {
  if (digits === 0n) return '0';
  if (exp10 >= 0) return `${digits.toString()}${'0'.repeat(exp10)}`;
  const raw = digits.toString();
  const fracLen = -exp10;
  if (raw.length <= fracLen) {
    return `0.${'0'.repeat(fracLen - raw.length)}${raw}`;
  }
  const split = raw.length - fracLen;
  return `${raw.slice(0, split)}.${raw.slice(split)}`;
}

/** Exact non-negative decimal multiplication without IEEE-754 binary float drift. */
function multiplyRateExact(baseRate: number, multiplier: number): number {
  if (baseRate === 0 || multiplier === 0) return 0;
  const a = parseNonNegativeDecimal(baseRate);
  const b = parseNonNegativeDecimal(multiplier);
  return Number(formatScaledBigInt(a.digits * b.digits, a.exp10 + b.exp10));
}

let cachedUtcDay = -1;
let cachedUtcDateStr = '';
const MS_PER_UTC_DAY = 86_400_000;

/** Current UTC calendar date formatted as YYYY-MM-DD (returns '' for invalid Date inputs). */
export function getCurrentUtcIsoDate(now?: Date): string {
  if (now !== undefined) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
    return now.toISOString().slice(0, 10);
  }
  const day = Math.floor(Date.now() / MS_PER_UTC_DAY);
  if (day !== cachedUtcDay) {
    cachedUtcDay = day;
    cachedUtcDateStr = new Date(day * MS_PER_UTC_DAY).toISOString().slice(0, 10);
  }
  return cachedUtcDateStr;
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

function validateScheduledRates(
  rawSchedule: unknown,
  key: string,
  baseInput: number | null,
  baseOutput: number | null,
  baseCached: number | null,
  baseWrite: number | null,
  issues: PricingIssue[],
): void {
  if (rawSchedule === undefined) return;
  if (!Array.isArray(rawSchedule)) {
    issues.push({ key, problem: 'scheduled_rates must be an array' });
    return;
  }

  let prevDate: string | null = null;
  let effInput = baseInput;
  let effOutput = baseOutput;
  let effCached = baseCached;
  let effWrite = baseWrite;

  for (let i = 0; i < rawSchedule.length; i++) {
    const rawItem = rawSchedule[i];
    if (!isPlainObject(rawItem)) {
      issues.push({ key, problem: `scheduled_rates[${i}] must be an object` });
      continue;
    }
    const s = rawItem as Partial<ScheduledPricingOverride>;
    if (!isValidIsoDate(s.effective_date)) {
      issues.push({ key, problem: 'scheduled effective_date must be an ISO date (YYYY-MM-DD)' });
      continue;
    }
    if (prevDate !== null && s.effective_date <= prevDate) {
      issues.push({ key, problem: 'scheduled_rates effective_date values must be strictly ascending and unique' });
    }
    prevDate = s.effective_date;

    const hasInput = Object.hasOwn(rawItem, 'input_per_1m_usd') && s.input_per_1m_usd !== undefined;
    const hasOutput = Object.hasOwn(rawItem, 'output_per_1m_usd') && s.output_per_1m_usd !== undefined;
    const hasCached = Object.hasOwn(rawItem, 'cached_input_per_1m_usd') && s.cached_input_per_1m_usd !== undefined;
    const hasWrite = Object.hasOwn(rawItem, 'cache_write_per_1m_usd') && s.cache_write_per_1m_usd !== undefined;
    const hasMult = Object.hasOwn(rawItem, 'cache_write_input_multiplier') && s.cache_write_input_multiplier !== undefined;

    if (!hasInput && !hasOutput && !hasCached && !hasWrite && !hasMult) {
      issues.push({ key, problem: `scheduled_rates[${i}] must specify at least one rate override or multiplier` });
      continue;
    }

    if (hasInput) {
      if (!isValidPrice(s.input_per_1m_usd)) {
        issues.push({ key, problem: 'scheduled input_per_1m_usd must be a finite number in [0, 10000]' });
        effInput = null;
      } else {
        effInput = s.input_per_1m_usd;
      }
    }

    if (hasOutput) {
      if (!isValidPrice(s.output_per_1m_usd)) {
        issues.push({ key, problem: 'scheduled output_per_1m_usd must be a finite number in [0, 10000]' });
        effOutput = null;
      } else {
        effOutput = s.output_per_1m_usd;
      }
    }

    if (hasCached) {
      if (s.cached_input_per_1m_usd === null) {
        effCached = null;
      } else if (!isValidPrice(s.cached_input_per_1m_usd)) {
        issues.push({ key, problem: 'scheduled cached_input_per_1m_usd must be null or a finite number in [0, 10000]' });
        effCached = null;
      } else {
        effCached = s.cached_input_per_1m_usd;
      }
    }

    let multNum: number | null = null;
    if (hasMult) {
      if (
        typeof s.cache_write_input_multiplier !== 'number' ||
        !Number.isFinite(s.cache_write_input_multiplier) ||
        s.cache_write_input_multiplier <= 0 ||
        s.cache_write_input_multiplier > MAX_CACHE_WRITE_MULTIPLIER
      ) {
        issues.push({
          key,
          problem: `scheduled cache_write_input_multiplier must be a finite number in (0, ${MAX_CACHE_WRITE_MULTIPLIER}]`,
        });
      } else {
        multNum = s.cache_write_input_multiplier;
      }
    }

    if (hasWrite) {
      if (s.cache_write_per_1m_usd === null) {
        if (multNum !== null) {
          issues.push({ key, problem: 'scheduled cache_write_per_1m_usd cannot be null when cache_write_input_multiplier is set' });
        }
        effWrite = null;
      } else if (!isValidPrice(s.cache_write_per_1m_usd)) {
        issues.push({ key, problem: `scheduled cache_write_per_1m_usd must be null or a finite number in [0, ${MAX_PRICE_PER_1M_USD}]` });
        effWrite = null;
      } else {
        effWrite = s.cache_write_per_1m_usd;
        if (multNum !== null && effInput !== null) {
          const expected = multiplyRateExact(effInput, multNum);
          if (Math.abs(effWrite - expected) > 1e-9) {
            issues.push({
              key,
              problem: 'scheduled cache_write_per_1m_usd must match input_per_1m_usd * cache_write_input_multiplier',
            });
          }
        }
      }
    } else if (multNum !== null && effInput !== null) {
      const computedWrite = multiplyRateExact(effInput, multNum);
      if (!isValidPrice(computedWrite)) {
        issues.push({ key, problem: `scheduled cache_write_per_1m_usd must be null or a finite number in [0, ${MAX_PRICE_PER_1M_USD}]` });
        effWrite = null;
      } else {
        effWrite = computedWrite;
      }
    }

    if (effInput !== null && effCached !== null && effCached > effInput) {
      issues.push({ key, problem: 'scheduled cached_input_per_1m_usd must not exceed input_per_1m_usd' });
    }
    if (effWrite !== null && effCached !== null && effWrite < effCached) {
      issues.push({ key, problem: 'scheduled cache_write_per_1m_usd must not be less than cached_input_per_1m_usd' });
    }
    if (effOutput !== null && !isValidPrice(effOutput)) {
      issues.push({ key, problem: 'scheduled output_per_1m_usd must be a finite number in [0, 10000]' });
    }
  }
}

function validatePendingApprovals(
  rawPending: unknown,
  entry: Partial<PricingEntry>,
  key: string,
  inputOk: boolean,
  issues: PricingIssue[],
): void {
  if (rawPending === undefined) return;
  if (!Array.isArray(rawPending)) {
    issues.push({ key, problem: 'pending_approvals must be an array' });
    return;
  }

  const seen = new Set<string>();
  const schedule = Array.isArray(entry.scheduled_rates) ? entry.scheduled_rates : [];

  for (let i = 0; i < rawPending.length; i++) {
    const rawItem = rawPending[i];
    if (!isPlainObject(rawItem)) {
      issues.push({ key, problem: `pending_approvals[${i}] must be an object` });
      continue;
    }
    const p = rawItem as Partial<PendingPriceApproval>;
    if (typeof p.field !== 'string' || !VALID_PENDING_FIELDS.has(p.field as PendingApprovalField)) {
      issues.push({ key, problem: `pending_approvals[${i}] field must be a valid pricing field` });
      continue;
    }
    if (p.field === 'scheduled_cache_write_per_1m_usd') {
      if (!isValidIsoDate(p.effective_date)) {
        issues.push({ key, problem: 'pending scheduled_cache_write_per_1m_usd requires an ISO effective_date (YYYY-MM-DD)' });
      }
    } else if (p.effective_date !== undefined && !isValidIsoDate(p.effective_date)) {
      issues.push({ key, problem: 'pending effective_date must be an ISO date (YYYY-MM-DD)' });
    }

    const dedupeKey = `${p.field}@${p.effective_date ?? ''}`;
    if (seen.has(dedupeKey)) {
      issues.push({ key, problem: 'duplicate pending_approvals entry' });
    }
    seen.add(dedupeKey);

    if (!isValidPrice(p.candidate_value_per_1m_usd)) {
      issues.push({ key, problem: `pending candidate_value_per_1m_usd must be a finite number in [0, ${MAX_PRICE_PER_1M_USD}]` });
    } else if (p.field === 'cached_input_per_1m_usd' && inputOk && p.candidate_value_per_1m_usd > entry.input_per_1m_usd!) {
      issues.push({ key, problem: 'pending cached_input_per_1m_usd must not exceed input_per_1m_usd' });
    }

    if (typeof p.approved !== 'boolean') {
      issues.push({ key, problem: 'pending_approvals approved flag must be a boolean' });
      continue;
    }
    if (p.approved === true) {
      issues.push({
        key,
        problem: 'approved pending_approvals entry must be promoted to active pricing field and removed from pending_approvals',
      });
      continue;
    }
    if (typeof p.comment !== 'string' || !p.comment.includes(APPROVAL_PENDING_TAG)) {
      issues.push({
        key,
        problem: `unapproved pending_approvals entry must carry "${APPROVAL_PENDING_TAG}" comment`,
      });
    }

    const cand = p.candidate_value_per_1m_usd;
    if (p.field === 'cached_input_per_1m_usd') {
      if (entry.cached_input_per_1m_usd === cand) {
        issues.push({ key, problem: 'unapproved pending cached_input_per_1m_usd must not be active while approved=false' });
      }
      if (schedule.some((s) => s && typeof s === 'object' && s.cached_input_per_1m_usd === cand)) {
        issues.push({ key, problem: 'unapproved pending cached_input_per_1m_usd must not be active while approved=false' });
      }
    } else if (p.field === 'cache_write_per_1m_usd') {
      if (entry.cache_write_per_1m_usd === cand) {
        issues.push({ key, problem: 'unapproved pending cache_write_per_1m_usd must not be active while approved=false' });
      }
    } else if (p.field === 'input_per_1m_usd') {
      if (entry.input_per_1m_usd === cand) {
        issues.push({ key, problem: 'unapproved pending input_per_1m_usd must not be active while approved=false' });
      }
    } else if (p.field === 'output_per_1m_usd') {
      if (entry.output_per_1m_usd === cand) {
        issues.push({ key, problem: 'unapproved pending output_per_1m_usd must not be active while approved=false' });
      }
    } else if (p.field === 'scheduled_cache_write_per_1m_usd' && p.effective_date) {
      const leaked = schedule.some(
        (s) =>
          s &&
          typeof s === 'object' &&
          s.effective_date === p.effective_date &&
          (s.cache_write_per_1m_usd !== undefined || s.cache_write_input_multiplier !== undefined),
      );
      if (leaked) {
        issues.push({
          key,
          problem: 'unapproved pending scheduled_cache_write_per_1m_usd must not leak into scheduled_rates while approved=false',
        });
      }
    }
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
    const outputOk = isValidPrice(m.output_per_1m_usd);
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
    let writeNum: number | null = null;
    if (writeRaw === undefined) {
      issues.push({ key, problem: 'cache_write_per_1m_usd must be null or a finite number >= 0' });
    } else if (writeRaw !== null) {
      if (!isValidPrice(writeRaw)) {
        issues.push({ key, problem: `cache_write_per_1m_usd must be null or a finite number in [0, ${MAX_PRICE_PER_1M_USD}]` });
      } else {
        writeNum = writeRaw;
        if (cachedNum !== null && writeRaw < cachedNum) {
          issues.push({ key, problem: 'cache_write_per_1m_usd must not be less than cached_input_per_1m_usd' });
        }
      }
    }

    validateScheduledRates(
      Object.hasOwn(raw, 'scheduled_rates') ? raw.scheduled_rates : undefined,
      key,
      inputOk ? m.input_per_1m_usd! : null,
      outputOk ? m.output_per_1m_usd! : null,
      cachedNum,
      writeNum,
      issues,
    );

    validatePendingApprovals(
      Object.hasOwn(raw, 'pending_approvals') ? raw.pending_approvals : undefined,
      { ...m, cached_input_per_1m_usd: cachedNum, cache_write_per_1m_usd: writeNum },
      key,
      inputOk,
      issues,
    );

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

/**
 * Resolve a PricingEntry's active rates for an inclusive UTC ISO date (YYYY-MM-DD).
 * Defaults to the current UTC date when `effectiveDate` is omitted.
 */
export function resolvePricingEntry(entry: PricingEntry, effectiveDate?: string): PricingEntry {
  const date = effectiveDate === undefined ? getCurrentUtcIsoDate() : effectiveDate;
  if (!isValidIsoDate(date)) {
    throw new RangeError(`Invalid effectiveDate "${String(date)}"`);
  }
  const schedule = entry.scheduled_rates;
  if (!Array.isArray(schedule) || schedule.length === 0) return entry;

  let resolvedInput = entry.input_per_1m_usd;
  let resolvedOutput = entry.output_per_1m_usd;
  let resolvedCached = entry.cached_input_per_1m_usd;
  let resolvedWrite = entry.cache_write_per_1m_usd;
  let changed = false;

  for (let i = 0; i < schedule.length; i++) {
    const s = schedule[i];
    if (!s || typeof s !== 'object' || s.effective_date > date) continue;
    changed = true;
    if (Object.hasOwn(s, 'input_per_1m_usd') && s.input_per_1m_usd !== undefined) {
      resolvedInput = s.input_per_1m_usd;
    }
    if (Object.hasOwn(s, 'output_per_1m_usd') && s.output_per_1m_usd !== undefined) {
      resolvedOutput = s.output_per_1m_usd;
    }
    if (Object.hasOwn(s, 'cached_input_per_1m_usd') && s.cached_input_per_1m_usd !== undefined) {
      resolvedCached = s.cached_input_per_1m_usd;
    }
    if (Object.hasOwn(s, 'cache_write_per_1m_usd') && s.cache_write_per_1m_usd !== undefined) {
      resolvedWrite = s.cache_write_per_1m_usd;
    } else if (s.cache_write_input_multiplier !== undefined) {
      resolvedWrite = multiplyRateExact(resolvedInput, s.cache_write_input_multiplier);
    }
  }

  if (!changed) return entry;
  return {
    ...entry,
    input_per_1m_usd: resolvedInput,
    output_per_1m_usd: resolvedOutput,
    cached_input_per_1m_usd: resolvedCached,
    cache_write_per_1m_usd: resolvedWrite,
  };
}

/** Resolve all model entries in a PricingTable for an inclusive UTC ISO date (YYYY-MM-DD). */
export function resolvePricingTable(table: PricingTable, effectiveDate?: string): PricingTable {
  const date = effectiveDate === undefined ? getCurrentUtcIsoDate() : effectiveDate;
  if (!isValidIsoDate(date)) {
    throw new RangeError(`Invalid effectiveDate "${String(date)}"`);
  }
  return {
    ...table,
    models: table.models.map((entry) => resolvePricingEntry(entry, date)),
  };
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

const compiledCache = new WeakMap<PricingTable, Map<string, CompiledPricingTable>>();

function isDeepFrozenArrayOfObjects(val: unknown): boolean {
  if (!Array.isArray(val) || !Object.isFrozen(val)) return false;
  for (let i = 0; i < val.length; i++) {
    const item = val[i];
    if (!item || typeof item !== 'object' || !Object.isFrozen(item)) return false;
  }
  return true;
}

function isDeepFrozenPricing(table: PricingTable): boolean {
  if (!isPlainObject(table) || !Object.isFrozen(table)) return false;
  if (!Array.isArray(table.models) || !Object.isFrozen(table.models)) return false;
  for (let i = 0; i < table.models.length; i++) {
    const m = table.models[i];
    if (!m || typeof m !== 'object' || !Object.isFrozen(m)) return false;
    if (m.scheduled_rates !== undefined && !isDeepFrozenArrayOfObjects(m.scheduled_rates)) return false;
    if (m.pending_approvals !== undefined && !isDeepFrozenArrayOfObjects(m.pending_approvals)) return false;
  }
  return true;
}

/**
 * Validate and compile a pricing table into O(1) lookup Map with precomputed pico-USD rates
 * resolved for `effectiveDate` (defaults to current UTC date YYYY-MM-DD).
 * Results are cached via WeakMap keyed by (table, effectiveDate) ONLY when deeply frozen.
 */
export function compilePricingTable(table: PricingTable, effectiveDate?: string): CompiledPricingTable {
  if (!table || typeof table !== 'object') {
    return { issues: [{ key: '(table)', problem: 'pricing table must be an object' }], valid: false, byKey: new Map() };
  }
  const date = effectiveDate === undefined ? getCurrentUtcIsoDate() : effectiveDate;
  if (!isValidIsoDate(date)) {
    return {
      issues: [{ key: '(effectiveDate)', problem: 'effectiveDate must be a calendar-valid ISO date (YYYY-MM-DD)' }],
      valid: false,
      byKey: new Map(),
    };
  }
  const byDate = compiledCache.get(table);
  const hit = byDate?.get(date);
  if (hit) return hit;

  const cacheable = isDeepFrozenPricing(table);
  const issues = validatePricing(table);
  const byKey = new Map<string, CompiledModelEntry>();
  if (issues.length === 0) {
    for (let i = 0; i < table.models.length; i++) {
      const entry = resolvePricingEntry(table.models[i], date);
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
  if (cacheable) {
    let map = byDate;
    if (!map) {
      map = new Map<string, CompiledPricingTable>();
      compiledCache.set(table, map);
    }
    map.set(date, compiled);
  }
  return compiled;
}

export function findModel(table: PricingTable, key: string, effectiveDate?: string): PricingEntry | undefined {
  if (typeof key !== 'string' || key.length === 0 || !table || typeof table !== 'object') return undefined;
  if (effectiveDate !== undefined) {
    const compiled = compilePricingTable(table, effectiveDate);
    if (!compiled.valid) return undefined;
    return compiled.byKey.get(key)?.entry;
  }
  const date = getCurrentUtcIsoDate();
  const hit = compiledCache.get(table)?.get(date);
  if (hit && hit.valid) return hit.byKey.get(key)?.entry;
  if (!Array.isArray(table.models)) return undefined;
  const raw = table.models.find((m) => m && typeof m.key === 'string' && m.key === key);
  return raw ? resolvePricingEntry(raw, date) : undefined;
}

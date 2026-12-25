import type { PricingEntry, PricingTable } from './types';

export interface PricingIssue {
  key: string;
  problem: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isNonNegativeFinite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/**
 * Validate the pricing table. Returns a list of problems (empty = valid).
 * CI fails if any entry lacks a source_url or fetched_at.
 */
export function validatePricing(table: PricingTable): PricingIssue[] {
  const issues: PricingIssue[] = [];
  if (!table || !Array.isArray(table.models) || table.models.length === 0) {
    return [{ key: '(table)', problem: 'models must be a non-empty array' }];
  }
  const seen = new Set<string>();
  for (const m of table.models as Partial<PricingEntry>[]) {
    const key = typeof m.key === 'string' && m.key ? m.key : '(missing key)';
    if (key === '(missing key)') issues.push({ key, problem: 'missing key' });
    if (seen.has(key)) issues.push({ key, problem: 'duplicate key' });
    seen.add(key);
    if (typeof m.model !== 'string' || !m.model) issues.push({ key, problem: 'missing model' });
    if (typeof m.provider !== 'string' || !m.provider) issues.push({ key, problem: 'missing provider' });
    if (!isNonNegativeFinite(m.input_per_1m_usd)) issues.push({ key, problem: 'input_per_1m_usd must be a finite number >= 0' });
    if (!isNonNegativeFinite(m.output_per_1m_usd)) issues.push({ key, problem: 'output_per_1m_usd must be a finite number >= 0' });
    if (m.cached_input_per_1m_usd !== null && m.cached_input_per_1m_usd !== undefined) {
      if (!isNonNegativeFinite(m.cached_input_per_1m_usd)) {
        issues.push({ key, problem: 'cached_input_per_1m_usd must be null or a finite number >= 0' });
      } else if (isNonNegativeFinite(m.input_per_1m_usd) && m.cached_input_per_1m_usd > m.input_per_1m_usd) {
        issues.push({ key, problem: 'cached_input_per_1m_usd must not exceed input_per_1m_usd' });
      }
    }
    if (m.tool_system_prompt_tokens !== null && m.tool_system_prompt_tokens !== undefined) {
      if (!Number.isInteger(m.tool_system_prompt_tokens) || m.tool_system_prompt_tokens < 0) {
        issues.push({ key, problem: 'tool_system_prompt_tokens must be null or a non-negative integer' });
      }
    }
    if (typeof m.source_url !== 'string' || !/^https:\/\/[^\s]+$/.test(m.source_url)) {
      issues.push({ key, problem: 'source_url must be an https URL' });
    }
    if (typeof m.fetched_at !== 'string' || !ISO_DATE.test(m.fetched_at) || Number.isNaN(Date.parse(m.fetched_at))) {
      issues.push({ key, problem: 'fetched_at must be an ISO date (YYYY-MM-DD)' });
    }
  }
  return issues;
}

export function findModel(table: PricingTable, key: string): PricingEntry | undefined {
  return table.models.find((m) => m.key === key);
}

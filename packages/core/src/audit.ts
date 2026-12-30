import { sizeServer } from './catalog';
import { computeCost, computeCostCompiled, formatInt, formatUsd, normalizeCostOptions } from './cost';
import { parseConfig } from './parse';
import { compilePricingTable, findModel } from './pricing';
import { analyzeRedundancy } from './redundancy';
import { scanAll } from './security';
import { CHARS_PER_TOKEN } from './tokens';
import type {
  AuditOptions,
  AuditReport,
  CostBreakdown,
  Finding,
  FormulaStep,
  PricingTable,
  ServerCatalog,
  Severity,
} from './types';

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

function asciiCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortFindings(findings: Finding[]): Finding[] {
  if (findings.length <= 1) return findings.slice();
  return [...findings].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      asciiCompare(a.ruleId, b.ruleId) ||
      a.server.localeCompare(b.server) ||
      a.title.localeCompare(b.title),
  );
}

export interface AuditData {
  pricing: PricingTable;
  catalog: ServerCatalog;
}

/**
 * Run the full audit. Pure and deterministic; never throws on user input.
 */
export function audit(input: string, options: Partial<AuditOptions>, data: AuditData): AuditReport {
  const rawOptions = options && typeof options === 'object' ? options : {};
  const costOpts = normalizeCostOptions(rawOptions);
  const compiledPricing = compilePricingTable(data.pricing);
  const requestedModelKey = typeof rawOptions.modelKey === 'string' && rawOptions.modelKey.length > 0 ? rawOptions.modelKey : undefined;
  const selectedCompiled = compiledPricing.valid
    ? (requestedModelKey && compiledPricing.byKey.get(requestedModelKey)) || compiledPricing.byKey.get(data.pricing.models[0].key)
    : undefined;
  const selected = selectedCompiled
    ? selectedCompiled.entry
    : (requestedModelKey && findModel(data.pricing, requestedModelKey)) || data.pricing.models[0];
  const modelKey = selected.key;
  const opts: AuditOptions = { ...costOpts, modelKey };

  const parse = parseConfig(input);
  let hasExactTools = false;
  for (let i = 0; i < parse.servers.length; i++) {
    const t = parse.servers[i].tools;
    if (t && t.length > 0) {
      hasExactTools = true;
      break;
    }
  }
  const schemaCache = hasExactTools ? new WeakMap<object, string>() : undefined;
  const sizes = new Array(parse.servers.length);
  for (let i = 0; i < parse.servers.length; i++) {
    sizes[i] = sizeServer(parse.servers[i], data.catalog, schemaCache);
  }
  const active = sizes.filter((z) => !z.disabled);
  let schemaTokens = 0;
  let tools = 0;
  for (let i = 0; i < active.length; i++) {
    schemaTokens += active[i].tokens;
    tools += active[i].tools;
  }
  const redundancy = analyzeRedundancy(parse.servers, sizes, data.catalog);
  const findings = sortFindings(scanAll(parse.servers, sizes, schemaCache));

  const models = data.pricing.models;
  const costByModel: CostBreakdown[] = new Array(models.length);
  let cost: CostBreakdown | null = null;
  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const sys = tools > 0 ? (m.tool_system_prompt_tokens ?? 0) : 0;
    const cm = compiledPricing.valid ? compiledPricing.byKey.get(m.key) : undefined;
    const cb = cm
      ? computeCostCompiled(schemaTokens + sys, redundancy.redundantTokens, cm, costOpts)
      : computeCost(schemaTokens + sys, redundancy.redundantTokens, m, costOpts);
    costByModel[i] = cb;
    if (m.key === modelKey) cost = cb;
  }
  const systemPromptTokens = tools > 0 ? (selected.tool_system_prompt_tokens ?? 0) : 0;

  const severityCounts: Record<Severity, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (let i = 0; i < findings.length; i++) severityCounts[findings[i].severity]++;

  const formula: FormulaStep[] = [];
  if (cost) {
    const exact = active.filter((z) => z.basis === 'exact-tools').length;
    const pIn = selected.input_per_1m_usd;
    const pC = selected.cached_input_per_1m_usd ?? selected.input_per_1m_usd;
    formula.push(
      {
        label: 'Tool-schema tokens (T_schema)',
        expression:
          `Σ per server: exact tools → ceil(len(JSON(tool)) / ${CHARS_PER_TOKEN}); otherwise est_tools × est_tokens_per_tool` +
          ` (${exact}/${active.length} servers exact)`,
        value: `${formatInt(schemaTokens)} tokens`,
      },
      {
        label: 'Provider tool system prompt (T_sys)',
        expression: selected.tool_system_prompt_tokens === null ? 'not documented for this model → 0' : `documented by ${selected.provider}`,
        value: `${formatInt(systemPromptTokens)} tokens`,
      },
      {
        label: 'Overhead per request (T)',
        expression: 'T = T_schema + T_sys',
        value: `${formatInt(cost.overheadTokens)} tokens`,
      },
      {
        label: 'Effective input price (P_eff)',
        expression: `(1 − ${costOpts.cacheHitRate}) × $${pIn} + ${costOpts.cacheHitRate} × $${pC}  per 1M`,
        value: `$${cost.effectiveInputPricePer1M.toFixed(4)} / 1M`,
      },
      {
        label: 'Cost per request',
        expression: `T × P_eff / 1,000,000`,
        value: formatUsd(cost.perRequestUsd),
      },
      {
        label: 'Monthly cost',
        expression: `per_request × ${formatInt(costOpts.requestsPerDay)} requests/day × ${costOpts.daysPerMonth} days`,
        value: formatUsd(cost.monthlyUsd),
      },
      {
        label: 'Of which redundant',
        expression: `${formatInt(redundancy.redundantTokens)} redundant tokens × P_eff × requests × days`,
        value: formatUsd(cost.monthlyRedundantUsd),
      },
    );
  }

  return {
    parse,
    sizes,
    totals: {
      servers: sizes.length,
      activeServers: active.length,
      tools,
      schemaTokens,
      systemPromptTokens,
      overheadTokens: schemaTokens + systemPromptTokens,
    },
    cost,
    costByModel,
    redundancy,
    findings,
    severityCounts,
    formula,
    options: opts,
  };
}

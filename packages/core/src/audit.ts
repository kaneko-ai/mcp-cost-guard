import { sizeServer } from './catalog';
import { computeCost, formatInt, formatUsd, normalizeCostOptions } from './cost';
import { parseConfig } from './parse';
import { findModel } from './pricing';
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

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.ruleId.localeCompare(b.ruleId) ||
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
  const costOpts = normalizeCostOptions(options);
  const modelKey = options.modelKey && findModel(data.pricing, options.modelKey) ? options.modelKey : data.pricing.models[0].key;
  const opts: AuditOptions = { ...costOpts, modelKey };

  const parse = parseConfig(input);
  const sizes = parse.servers.map((s) => sizeServer(s, data.catalog));
  const active = sizes.filter((z) => !z.disabled);
  const schemaTokens = active.reduce((a, z) => a + z.tokens, 0);
  const tools = active.reduce((a, z) => a + z.tools, 0);
  const redundancy = analyzeRedundancy(parse.servers, sizes, data.catalog);
  const findings = sortFindings(scanAll(parse.servers, sizes));

  const costFor = (key: string): CostBreakdown => {
    const p = findModel(data.pricing, key)!;
    const sys = tools > 0 ? (p.tool_system_prompt_tokens ?? 0) : 0;
    return computeCost(schemaTokens + sys, redundancy.redundantTokens, p, costOpts);
  };
  const costByModel = data.pricing.models.map((m) => costFor(m.key));
  const cost = costByModel.find((c) => c.modelKey === modelKey) ?? null;
  const selected = findModel(data.pricing, modelKey)!;
  const systemPromptTokens = tools > 0 ? (selected.tool_system_prompt_tokens ?? 0) : 0;

  const severityCounts: Record<Severity, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) severityCounts[f.severity]++;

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

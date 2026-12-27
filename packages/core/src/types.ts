/**
 * Shared types for the MCP Cost Guard audit engine.
 * The engine is pure and deterministic: same input text + options => same report.
 */

export type Severity = 'high' | 'medium' | 'low' | 'info';

export type Transport = 'stdio' | 'http' | 'sse' | 'unknown';

/** A single tool definition as returned by an MCP `tools/list` call. */
export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

/** Normalized server entry, independent of the client config format. */
export interface ServerEntry {
  name: string;
  transport: Transport;
  command?: string;
  args: string[];
  env: Record<string, string>;
  url?: string;
  headers: Record<string, string>;
  /** Real tool definitions, if the user attached a tools/list dump. */
  tools?: ToolDef[];
  disabled: boolean;
}

export type ConfigFormat =
  | 'mcpServers'
  | 'vscode-servers'
  | 'vscode-settings'
  | 'bare-map'
  | 'tools-list'
  | 'empty';

export interface ParseIssue {
  message: string;
  line?: number;
  column?: number;
}

export interface ParseResult {
  ok: boolean;
  format?: ConfigFormat;
  servers: ServerEntry[];
  errors: ParseIssue[];
  warnings: ParseIssue[];
}

export type PriceUnit = 'per 1M tokens';

export type VerificationStatus = 'verified' | 'needs_human_verification';

export interface ScheduledPricingOverride {
  /** Inclusive UTC ISO date (YYYY-MM-DD) when this scheduled rate override takes effect. */
  effective_date: string;
  /** Optional multiplier applied to resolved input_per_1m_usd for cache_write_per_1m_usd (e.g. 1.25). */
  cache_write_input_multiplier?: number;
  input_per_1m_usd?: number;
  output_per_1m_usd?: number;
  cached_input_per_1m_usd?: number | null;
  cache_write_per_1m_usd?: number | null;
  note?: string;
}

export interface PricingEvalOptions {
  /** Inclusive UTC ISO date (YYYY-MM-DD) used to resolve scheduled_rates; defaults to current UTC date. */
  effectiveDate?: string;
}

export type PendingApprovalField =
  | 'input_per_1m_usd'
  | 'output_per_1m_usd'
  | 'cached_input_per_1m_usd'
  | 'cache_write_per_1m_usd'
  | 'scheduled_cache_write_per_1m_usd';

export interface PendingPriceApproval {
  field: PendingApprovalField;
  candidate_value_per_1m_usd: number;
  effective_date?: string;
  approved: boolean;
  /** Must include "[APPROVAL_PENDING approved=false]" while unapproved. */
  comment: string;
}

export interface PricingEntry {
  key: string;
  model: string;
  provider: string;
  unit: PriceUnit;
  input_per_1m_usd: number;
  output_per_1m_usd: number;
  cached_input_per_1m_usd: number | null;
  cache_write_per_1m_usd: number | null;
  scheduled_rates?: ScheduledPricingOverride[];
  pending_approvals?: PendingPriceApproval[];
  tool_system_prompt_tokens: number | null;
  tier_note?: string;
  source_url: string;
  fetched_at: string;
  as_of: string;
  verification_status: VerificationStatus;
}

export interface PricingTable {
  schema_version: number;
  currency: string;
  unit: string;
  notes?: string;
  models: PricingEntry[];
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface CatalogProfile {
  id: string;
  label: string;
  match: string[];
  categories: string[];
  est_tools: number;
  est_tokens_per_tool: number;
}

export interface ServerCatalog {
  schema_version: number;
  notes?: string;
  default_profile: { est_tools: number; est_tokens_per_tool: number };
  servers: CatalogProfile[];
  overlap_categories: string[];
}

export type SizeBasis = 'exact-tools' | 'catalog-estimate' | 'default-estimate';

export interface ServerSize {
  name: string;
  profileId: string | null;
  label: string;
  categories: string[];
  basis: SizeBasis;
  tools: number;
  tokens: number;
  disabled: boolean;
}

export interface Finding {
  ruleId: string;
  severity: Severity;
  server: string;
  title: string;
  detail: string;
  /** Short evidence snippet. Secrets are always redacted. */
  evidence?: string;
  fix: string;
}

export interface RedundancyGroup {
  kind: 'duplicate-package' | 'category-overlap' | 'duplicate-tool-name';
  key: string;
  servers: string[];
  /** Servers suggested for removal (keeps the largest one in each group). */
  removable: string[];
  redundantTools: number;
  redundantTokens: number;
}

export interface RedundancyReport {
  groups: RedundancyGroup[];
  redundantTools: number;
  redundantTokens: number;
}

export interface CostOptions {
  /** API requests per day that carry the tool definitions (each agent step = 1 request). */
  requestsPerDay: number;
  /** Billing days per month. */
  daysPerMonth: number;
  /** Fraction (0..1) of tool-definition tokens served from the prompt cache. */
  cacheHitRate: number;
}

export interface CostBreakdown {
  modelKey: string;
  model: string;
  provider: string;
  overheadTokens: number;
  effectiveInputPricePer1M: number;
  perRequestUsd: number;
  dailyUsd: number;
  monthlyUsd: number;
  monthlyRedundantUsd: number;
  monthlyTokens: number;
  source_url: string;
  fetched_at: string;
}

export interface FormulaStep {
  label: string;
  expression: string;
  value: string;
}

export interface AuditOptions extends CostOptions {
  modelKey: string;
}

export interface AuditReport {
  parse: ParseResult;
  sizes: ServerSize[];
  totals: {
    servers: number;
    activeServers: number;
    tools: number;
    schemaTokens: number;
    systemPromptTokens: number;
    overheadTokens: number;
  };
  cost: CostBreakdown | null;
  costByModel: CostBreakdown[];
  redundancy: RedundancyReport;
  findings: Finding[];
  severityCounts: Record<Severity, number>;
  formula: FormulaStep[];
  options: AuditOptions;
}

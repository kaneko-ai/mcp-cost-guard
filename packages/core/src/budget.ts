import { computeMonthlyPicoUsdFromRates, computeTokenUsageTotalPicoCompiled, usdToPico } from './cost';
import { MAX_DEPTH, nestingDepth, parsedExceedsDepth, utf8ByteLength } from './parse';
import { compilePricingTable } from './pricing';
import type { AuditReport, PricingEvalOptions, PricingTable, TokenUsage } from './types';

export const DEFAULT_MAX_PAYLOAD_BYTES = 1_048_576;
export const DEFAULT_MAX_BATCH_SIZE = 32;

export type BudgetDenialReason =
  | 'corrupted_pricing'
  | 'unknown_model'
  | 'invalid_budget'
  | 'invalid_tokens'
  | 'budget_exceeded'
  | 'invalid_payload'
  | 'payload_too_large'
  | 'nesting_too_deep'
  | 'batch_too_large'
  | 'parse_failed';

export interface BudgetDecision {
  allowed: boolean;
  reason: BudgetDenialReason | null;
  detail: string;
  costPicoUsd: bigint;
  spentPicoUsd: bigint;
  remainingPicoUsd: bigint;
  budgetPicoUsd: bigint;
}

export interface MonthlyBudgetResult {
  allowed: boolean;
  reason: BudgetDenialReason | null;
  detail: string;
  monthlyPicoUsd: bigint;
  budgetPicoUsd: bigint;
}

export interface McpBudgetGuardOptions {
  budgetUsd: number;
  pricingTable: PricingTable;
  maxPayloadBytes?: number;
  maxBatchSize?: number;
  /** Optional pinned UTC ISO date (YYYY-MM-DD) for scheduled_rates resolution; never read from JSON-RPC payloads. */
  effectiveDate?: string;
}

function safeUsdToPico(usd: unknown): bigint | null {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0 || Object.is(usd, -0)) return null;
  try {
    return usdToPico(usd);
  } catch (err) {
    if (err instanceof RangeError) return null;
    throw err;
  }
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Fail-Closed evaluator for CLI `--max-monthly` and programmatic monthly gates.
 * Denies on corrupted pricing tables, unknown models, invalid budgets, parse errors,
 * non-finite costs, or monthlyPicoUsd > budgetPicoUsd.
 */
export function evaluateMonthlyBudget(
  report: AuditReport,
  maxMonthlyUsd: number,
  pricingTable: PricingTable,
): MonthlyBudgetResult {
  const budgetPicoUsd = safeUsdToPico(maxMonthlyUsd);
  if (budgetPicoUsd === null) {
    return {
      allowed: false,
      reason: 'invalid_budget',
      detail: `invalid monthly budget "${String(maxMonthlyUsd)}"`,
      monthlyPicoUsd: 0n,
      budgetPicoUsd: 0n,
    };
  }
  const compiled = compilePricingTable(pricingTable);
  if (!compiled.valid) {
    return {
      allowed: false,
      reason: 'corrupted_pricing',
      detail: `pricing table invalid: ${compiled.issues[0].key}: ${compiled.issues[0].problem}`,
      monthlyPicoUsd: 0n,
      budgetPicoUsd,
    };
  }
  if (!report || !report.parse || !report.parse.ok) {
    return {
      allowed: false,
      reason: 'parse_failed',
      detail: 'config parse failed; refusing to approve budget',
      monthlyPicoUsd: 0n,
      budgetPicoUsd,
    };
  }
  const modelKey = report.cost?.modelKey ?? report.options?.modelKey;
  const entry = typeof modelKey === 'string' && modelKey.length > 0 ? compiled.byKey.get(modelKey) : undefined;
  if (!entry) {
    return {
      allowed: false,
      reason: 'unknown_model',
      detail: `unknown model "${String(modelKey)}"`,
      monthlyPicoUsd: 0n,
      budgetPicoUsd,
    };
  }
  if (!report.cost || !Number.isFinite(report.cost.monthlyUsd) || report.cost.monthlyUsd < 0) {
    return {
      allowed: false,
      reason: 'invalid_tokens',
      detail: 'missing or non-finite monthly cost estimate',
      monthlyPicoUsd: 0n,
      budgetPicoUsd,
    };
  }
  const monthlyPicoUsd = computeMonthlyPicoUsdFromRates(report.totals.overheadTokens, entry, report.options);
  if (monthlyPicoUsd > budgetPicoUsd) {
    return {
      allowed: false,
      reason: 'budget_exceeded',
      detail: `estimated monthly cost exceeds budget`,
      monthlyPicoUsd,
      budgetPicoUsd,
    };
  }
  return {
    allowed: true,
    reason: null,
    detail: 'within budget',
    monthlyPicoUsd,
    budgetPicoUsd,
  };
}

function extractUsageFromRpcMessage(
  msg: Record<string, unknown>,
  defaultModelKey: string | undefined,
): { ok: true; modelKey: string; usage: TokenUsage } | { ok: false; reason: BudgetDenialReason; detail: string } {
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || msg.method.length === 0) {
    return { ok: false, reason: 'invalid_payload', detail: 'expected JSON-RPC 2.0 request with string method' };
  }
  const params = msg.params === undefined ? {} : msg.params;
  if (!isPlainRecord(params)) {
    return { ok: false, reason: 'invalid_payload', detail: 'JSON-RPC params must be an object' };
  }
  const rawModel = Object.hasOwn(params, 'model') ? params.model : defaultModelKey;
  if (typeof rawModel !== 'string' || rawModel.length === 0) {
    return { ok: false, reason: 'unknown_model', detail: 'missing model key' };
  }
  const rawUsage = Object.hasOwn(params, 'usage') ? params.usage : {};
  if (!isPlainRecord(rawUsage)) {
    return { ok: false, reason: 'invalid_tokens', detail: 'params.usage must be an object' };
  }
  return {
    ok: true,
    modelKey: rawModel,
    usage: {
      inputTokens: Object.hasOwn(rawUsage, 'inputTokens') ? (rawUsage.inputTokens as number) : undefined,
      outputTokens: Object.hasOwn(rawUsage, 'outputTokens') ? (rawUsage.outputTokens as number) : undefined,
      cacheReadTokens: Object.hasOwn(rawUsage, 'cacheReadTokens') ? (rawUsage.cacheReadTokens as number) : undefined,
      cacheWriteTokens: Object.hasOwn(rawUsage, 'cacheWriteTokens') ? (rawUsage.cacheWriteTokens as number) : undefined,
    },
  };
}

/**
 * Stateful, synchronous-reservation Fail-Closed budget guard for MCP JSON-RPC calls.
 * Because JavaScript executes synchronously between awaits, reserving spend before
 * awaiting an async handler prevents Promise.all TOCTOU budget overshoot.
 */
export class McpBudgetGuard {
  private readonly pricingTable: PricingTable;
  private readonly budgetPicoUsd: bigint | null;
  private readonly maxPayloadBytes: number;
  private readonly maxBatchSize: number;
  private readonly effectiveDate?: string;
  private spentPicoUsd: bigint = 0n;

  constructor(options: McpBudgetGuardOptions) {
    const safeOpts = options && typeof options === 'object' ? options : ({} as Partial<McpBudgetGuardOptions>);
    this.pricingTable = safeOpts.pricingTable as PricingTable;
    this.budgetPicoUsd = safeUsdToPico(safeOpts.budgetUsd);
    this.maxPayloadBytes =
      typeof safeOpts.maxPayloadBytes === 'number' && Number.isInteger(safeOpts.maxPayloadBytes) && safeOpts.maxPayloadBytes > 0
        ? safeOpts.maxPayloadBytes
        : DEFAULT_MAX_PAYLOAD_BYTES;
    this.maxBatchSize =
      typeof safeOpts.maxBatchSize === 'number' && Number.isInteger(safeOpts.maxBatchSize) && safeOpts.maxBatchSize > 0
        ? safeOpts.maxBatchSize
        : DEFAULT_MAX_BATCH_SIZE;
    this.effectiveDate = safeOpts.effectiveDate;
  }

  get spentPico(): bigint {
    return this.spentPicoUsd;
  }

  get budgetPico(): bigint {
    return this.budgetPicoUsd ?? 0n;
  }

  get remainingPico(): bigint {
    if (this.budgetPicoUsd === null) return 0n;
    return this.budgetPicoUsd > this.spentPicoUsd ? this.budgetPicoUsd - this.spentPicoUsd : 0n;
  }

  private deny(reason: BudgetDenialReason, detail: string, costPicoUsd = 0n): BudgetDecision {
    const b = this.budgetPicoUsd ?? 0n;
    return {
      allowed: false,
      reason,
      detail,
      costPicoUsd,
      spentPicoUsd: this.spentPicoUsd,
      remainingPicoUsd: b > this.spentPicoUsd ? b - this.spentPicoUsd : 0n,
      budgetPicoUsd: b,
    };
  }

  /**
   * Evaluate and atomically reserve usage cost if within budget.
   */
  evaluateUsage(modelKey: string, usage: TokenUsage, evalOptions?: PricingEvalOptions): BudgetDecision {
    if (this.budgetPicoUsd === null) {
      return this.deny('invalid_budget', 'guard configured with invalid budget');
    }
    const compiled = compilePricingTable(this.pricingTable, evalOptions?.effectiveDate ?? this.effectiveDate);
    const cost = computeTokenUsageTotalPicoCompiled(usage, modelKey, compiled);
    if (!cost.ok) {
      return this.deny(cost.reason, cost.detail);
    }
    const projected = this.spentPicoUsd + cost.totalPicoUsd;
    if (projected > this.budgetPicoUsd) {
      return this.deny('budget_exceeded', `projected spend exceeds budget`, cost.totalPicoUsd);
    }
    this.spentPicoUsd = projected;
    return {
      allowed: true,
      reason: null,
      detail: 'allowed',
      costPicoUsd: cost.totalPicoUsd,
      spentPicoUsd: this.spentPicoUsd,
      remainingPicoUsd: this.budgetPicoUsd - this.spentPicoUsd,
      budgetPicoUsd: this.budgetPicoUsd,
    };
  }

  /**
   * Intercept a single or batched JSON-RPC 2.0 MCP message string Fail-Closed.
   * Atomically reserves the total batch cost only if every item passes validation and total fits budget.
   */
  interceptJsonRpc(rawPayload: string, defaultModelKey?: string): BudgetDecision {
    if (this.budgetPicoUsd === null) {
      return this.deny('invalid_budget', 'guard configured with invalid budget');
    }
    if (typeof rawPayload !== 'string' || rawPayload.length === 0) {
      return this.deny('invalid_payload', 'payload must be a non-empty JSON string');
    }
    if (rawPayload.length > this.maxPayloadBytes || (rawPayload.length * 3 > this.maxPayloadBytes && utf8ByteLength(rawPayload) > this.maxPayloadBytes)) {
      return this.deny('payload_too_large', `payload exceeds ${this.maxPayloadBytes} bytes`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawPayload);
    } catch (err) {
      if (err instanceof SyntaxError) {
        if (nestingDepth(rawPayload) > MAX_DEPTH) {
          return this.deny('nesting_too_deep', `JSON nesting depth exceeds ${MAX_DEPTH}`);
        }
        return this.deny('invalid_payload', `invalid JSON: ${err.message}`);
      }
      throw err;
    }
    if (parsedExceedsDepth(parsed, MAX_DEPTH)) {
      return this.deny('nesting_too_deep', `JSON nesting depth exceeds ${MAX_DEPTH}`);
    }

    const items = Array.isArray(parsed) ? parsed : [parsed];
    if (items.length === 0) {
      return this.deny('invalid_payload', 'JSON-RPC batch must not be empty');
    }
    if (items.length > this.maxBatchSize) {
      return this.deny('batch_too_large', `batch size ${items.length} exceeds ${this.maxBatchSize}`);
    }

    const compiled = compilePricingTable(this.pricingTable, this.effectiveDate);
    let batchCostPico = 0n;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!isPlainRecord(item)) {
        return this.deny('invalid_payload', 'JSON-RPC message must be an object');
      }
      const extracted = extractUsageFromRpcMessage(item, defaultModelKey);
      if (!extracted.ok) {
        return this.deny(extracted.reason, extracted.detail);
      }
      const cost = computeTokenUsageTotalPicoCompiled(extracted.usage, extracted.modelKey, compiled);
      if (!cost.ok) {
        return this.deny(cost.reason, cost.detail);
      }
      batchCostPico += cost.totalPicoUsd;
    }

    const projected = this.spentPicoUsd + batchCostPico;
    if (projected > this.budgetPicoUsd) {
      return this.deny('budget_exceeded', 'projected spend exceeds budget', batchCostPico);
    }
    this.spentPicoUsd = projected;
    return {
      allowed: true,
      reason: null,
      detail: 'allowed',
      costPicoUsd: batchCostPico,
      spentPicoUsd: this.spentPicoUsd,
      remainingPicoUsd: this.budgetPicoUsd - this.spentPicoUsd,
      budgetPicoUsd: this.budgetPicoUsd,
    };
  }

  /**
   * Async wrapper that atomically reserves spend before awaiting `handler`.
   * Prevents concurrent Promise.all requests from exceeding budget via TOCTOU races.
   */
  async interceptAsync<T>(
    rawPayload: string,
    handler: () => Promise<T>,
    defaultModelKey?: string,
  ): Promise<{ decision: BudgetDecision; value?: T }> {
    const decision = this.interceptJsonRpc(rawPayload, defaultModelKey);
    if (!decision.allowed) {
      return { decision };
    }
    const value = await handler();
    return { decision, value };
  }
}

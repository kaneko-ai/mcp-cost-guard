#!/usr/bin/env node
/**
 * Deterministic 10,000-request hot-path benchmark (N=5 median).
 * Measures MCP JSON-RPC interception, 4-channel pico-USD cost calculation,
 * formatting, and config audit + Fail-Closed monthly budget checks.
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKLOAD_TOTAL = 10_000;
const INTERCEPT_COUNT = 6_000;
const COST_COUNT = 3_000;
const AUDIT_COUNT = 1_000;
const RUNS = 5;

function parseArgs(argv) {
  let out = '';
  let baseline = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) out = argv[++i];
    else if (argv[i] === '--baseline' && argv[i + 1]) baseline = argv[++i];
  }
  if (!out) {
    throw new Error('Usage: node scripts/bench-hotpath.mjs --out <file> [--baseline <file>]');
  }
  return { out, baseline };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function buildFixtures(models) {
  const r = mulberry32(0x5eed1234);
  const modelKeys = models.map((m) => m.key);
  const rpcPayloads = new Array(INTERCEPT_COUNT);
  for (let i = 0; i < INTERCEPT_COUNT; i++) {
    let model = modelKeys[i % modelKeys.length];
    let inputTokens = 100 + Math.floor(r() * 5_000);
    let outputTokens = 50 + Math.floor(r() * 1_500);
    let cacheReadTokens = Math.floor(r() * 4_000);
    let cacheWriteTokens = Math.floor(r() * 500);
    if (i % 97 === 0) model = 'unknown-spoofed-model';
    else if (i % 131 === 0) inputTokens = -10;
    const method = i % 2 === 0 ? 'tools/call' : 'sampling/createMessage';
    rpcPayloads[i] = JSON.stringify({
      jsonrpc: '2.0',
      id: i + 1,
      method,
      params: {
        model,
        name: 'lookup_record',
        arguments: { query: `item-${i}`, limit: 10 },
        usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
      },
    });
  }

  const costCases = new Array(COST_COUNT);
  for (let i = 0; i < COST_COUNT; i++) {
    costCases[i] = {
      modelKey: modelKeys[i % modelKeys.length],
      usage: {
        inputTokens: 200 + Math.floor(r() * 50_000),
        outputTokens: 100 + Math.floor(r() * 10_000),
        cacheReadTokens: Math.floor(r() * 20_000),
        cacheWriteTokens: Math.floor(r() * 2_000),
      },
    };
  }

  const baseCleanCfg = JSON.stringify({
    mcpServers: {
      fs: {
        command: 'npx',
        args: ['@modelcontextprotocol/server-filesystem@1.0.0', '/workspace/project'],
        tools: [
          {
            name: 'read_file',
            description: 'Read a text file inside the project workspace.',
            inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
          },
          {
            name: 'list_dir',
            description: 'List directory entries inside the project workspace.',
            inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
          },
        ],
      },
      git: {
        command: 'uvx',
        args: ['mcp-server-git==1.0.0', '--repository', '.'],
      },
      docs: {
        type: 'http',
        url: 'https://docs.example.com/mcp',
        headers: { Authorization: '${env:DOCS_TOKEN}' },
      },
    },
  });

  const baseJsoncCfg = `{
    // editor config sample
    "mcpServers": {
      "playwright": {
        "command": "npx",
        "args": ["@playwright/mcp@0.1.0"],
      },
      "fetch": {
        "command": "uvx",
        "args": ["mcp-server-fetch==0.6.0"],
      },
    }
  }`;

  const auditCases = new Array(AUDIT_COUNT);
  for (let i = 0; i < AUDIT_COUNT; i++) {
    auditCases[i] = {
      text: i % 5 === 0 ? baseJsoncCfg : baseCleanCfg,
      modelKey: modelKeys[i % modelKeys.length],
      requestsPerDay: 100 + (i % 400),
      daysPerMonth: 30,
      cacheHitRate: (i % 10) / 10,
      maxMonthlyUsd: i % 3 === 0 ? 10 : 500,
    };
  }

  return { rpcPayloads, costCases, auditCases };
}

function measureJsonParseFloor(rpcPayloads, auditCases) {
  // Warmup
  for (let i = 0; i < rpcPayloads.length; i++) JSON.parse(rpcPayloads[i]);
  const samples = [];
  for (let run = 0; run < RUNS; run++) {
    const t0 = process.hrtime.bigint();
    let checksum = 0;
    for (let i = 0; i < rpcPayloads.length; i++) {
      const obj = JSON.parse(rpcPayloads[i]);
      checksum += obj.id;
    }
    for (let i = 0; i < auditCases.length; i++) {
      if (auditCases[i].text.startsWith('{"mcpServers"')) {
        const obj = JSON.parse(auditCases[i].text);
        checksum += Object.keys(obj.mcpServers).length;
      }
    }
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
    if (checksum < 0) throw new Error('unreachable');
    samples.push(round3(elapsedMs));
  }
  return { samples_ms: samples, median_ms: round3(median(samples)) };
}

function runWorkload(core, fixtures, recordDigest) {
  const hash = recordDigest ? createHash('sha256') : null;
  const guard = new core.McpBudgetGuard({ budgetUsd: 500, pricingTable: core.defaultPricing });

  const t0 = process.hrtime.bigint();
  for (let i = 0; i < fixtures.rpcPayloads.length; i++) {
    const d = guard.interceptJsonRpc(fixtures.rpcPayloads[i]);
    if (hash) {
      hash.update(`${d.allowed ? 1 : 0}|${d.reason ?? ''}|${d.costPicoUsd}|${d.spentPicoUsd}\n`);
    }
  }
  const t1 = process.hrtime.bigint();

  for (let i = 0; i < fixtures.costCases.length; i++) {
    const c = fixtures.costCases[i];
    const r = core.computeTokenUsageCost(c.usage, c.modelKey, core.defaultPricing);
    if (r.ok) {
      const fu = core.formatUsd(r.totalUsd);
      const fi = core.formatInt(c.usage.inputTokens ?? 0);
      if (hash) hash.update(`C|${r.totalPicoUsd}|${fu}|${fi}\n`);
    } else if (hash) {
      hash.update(`E|${r.reason}\n`);
    }
  }
  const t2 = process.hrtime.bigint();

  for (let i = 0; i < fixtures.auditCases.length; i++) {
    const a = fixtures.auditCases[i];
    const rep = core.audit(
      a.text,
      {
        modelKey: a.modelKey,
        requestsPerDay: a.requestsPerDay,
        daysPerMonth: a.daysPerMonth,
        cacheHitRate: a.cacheHitRate,
      },
      core.defaultData,
    );
    const budget = core.evaluateMonthlyBudget(rep, a.maxMonthlyUsd, core.defaultPricing);
    const fu = core.formatUsd(rep.cost ? rep.cost.monthlyUsd : 0);
    if (hash) {
      hash.update(`A|${rep.totals.overheadTokens}|${rep.findings.length}|${budget.allowed ? 1 : 0}|${budget.reason ?? ''}|${fu}\n`);
    }
  }
  const t3 = process.hrtime.bigint();

  const interceptMs = Number(t1 - t0) / 1e6;
  const costFormatMs = Number(t2 - t1) / 1e6;
  const auditBudgetMs = Number(t3 - t2) / 1e6;
  const totalMs = Number(t3 - t0) / 1e6;

  return {
    totalMs,
    interceptMs,
    costFormatMs,
    auditBudgetMs,
    digest: hash ? hash.digest('hex') : null,
  };
}

async function main() {
  const { out, baseline } = parseArgs(process.argv.slice(2));
  const tempDir = mkdtempSync(join(tmpdir(), 'mcg-bench-'));
  const bundlePath = join(tempDir, 'mcg-core.mjs');
  try {
    await build({
      entryPoints: [resolve('packages/core/src/index.ts')],
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      outfile: bundlePath,
      logLevel: 'warning',
    });
    const core = await import(pathToFileURL(bundlePath).href);
    const fixtures = buildFixtures(core.defaultPricing.models);
    const floor = measureJsonParseFloor(fixtures.rpcPayloads, fixtures.auditCases);

    // Warmup run (with digest capture)
    const warm = runWorkload(core, fixtures, true);

    const samples = [];
    const interceptSamples = [];
    const costSamples = [];
    const auditSamples = [];
    for (let i = 0; i < RUNS; i++) {
      const res = runWorkload(core, fixtures, false);
      samples.push(round3(res.totalMs));
      interceptSamples.push(round3(res.interceptMs));
      costSamples.push(round3(res.costFormatMs));
      auditSamples.push(round3(res.auditBudgetMs));
    }

    const med = round3(median(samples));
    const report = {
      schema_version: 1,
      timestamp_utc: new Date().toISOString(),
      node_version: process.version,
      runs: RUNS,
      workload_requests: WORKLOAD_TOTAL,
      breakdown_counts: {
        jsonrpc_intercept: INTERCEPT_COUNT,
        cost_and_format: COST_COUNT,
        audit_and_budget: AUDIT_COUNT,
      },
      samples_ms: samples,
      median_ms: med,
      min_ms: round3(Math.min(...samples)),
      max_ms: round3(Math.max(...samples)),
      ops_per_sec: Math.round((WORKLOAD_TOTAL / med) * 1000),
      stage_medians_ms: {
        jsonrpc_intercept: round3(median(interceptSamples)),
        cost_and_format: round3(median(costSamples)),
        audit_and_budget: round3(median(auditSamples)),
      },
      json_parse_floor: floor,
      output_digest_sha256: warm.digest,
    };

    if (baseline) {
      const baseJson = JSON.parse(readFileSync(baseline, 'utf8'));
      const diffCount = baseJson.output_digest_sha256 === report.output_digest_sha256 ? 0 : 1;
      report.comparison = {
        baseline_file: baseline,
        baseline_median_ms: baseJson.median_ms,
        speedup_factor: Number((baseJson.median_ms / med).toFixed(2)),
        diff_count: diffCount,
        parity_status: diffCount === 0 ? '0-DIFF_PASS' : 'MISMATCH_FAIL',
      };
      if (diffCount !== 0) {
        writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
        throw new Error(
          `Output digest mismatch! baseline=${baseJson.output_digest_sha256} after=${report.output_digest_sha256}`,
        );
      }
    }

    writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

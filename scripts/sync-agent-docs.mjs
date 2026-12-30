#!/usr/bin/env node
/**
 * Single-SSOT generator and diff=0 verifier for AGENT_DOCS.md, llms.txt, and public/llms.txt.
 *
 * Usage:
 *   node scripts/sync-agent-docs.mjs          # write AGENT_DOCS.md, llms.txt, public/llms.txt
 *   node scripts/sync-agent-docs.mjs --check  # exit 1 if any file drifts from live runtime SSOT
 */
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const CHECK_MODE = process.argv.includes('--check') || process.env.npm_config_check === 'true';

const BUDGET_DENIAL_REASONS = [
  'batch_too_large',
  'budget_exceeded',
  'corrupted_pricing',
  'invalid_budget',
  'invalid_payload',
  'invalid_tokens',
  'nesting_too_deep',
  'parse_failed',
  'payload_too_large',
  'unknown_model',
];

const CONFIG_FORMATS = [
  'bare-map',
  'empty',
  'mcpServers',
  'tools-list',
  'vscode-servers',
  'vscode-settings',
];

const EXIT_CODES = [0, 1, 2];

const RULE_SUMMARIES = {
  MCG001: 'unpinned `npx`/`bunx`/`pnpx`/`npm exec`/`pnpm dlx`/`uvx`/`pipx`/`docker` package or image',
  MCG002: 'plaintext secrets (API keys, tokens, DB URLs, Bearer, URL query/fragment/userinfo credentials; redacted in output)',
  MCG003: 'broad filesystem roots (`/`, `//`, `~`, home, system dirs, dot/dotdot traversal, `--root=` flags)',
  MCG004: 'invisible Unicode (zero-width, bidi, TAG, U+061C, U+206A-U+206F, variation selectors) and non-ASCII executable args',
  MCG005: 'instruction-injection phrasing in names/descriptions/metadata',
  MCG006: 'unencrypted remote `http://` or `ws://` endpoint (loopback allowed; malformed fails closed)',
  MCG007: 'shell wrapper (`bash -c`, `sh -c`, `curl | sh`)',
  MCG008: 'more than 40 active tools loaded on every request',
};

function runCli(mainFn, argv, files = {}) {
  const out = [];
  const err = [];
  const code = mainFn(argv, {
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    readFile: (p) => {
      if (!(p in files)) throw new Error('ENOENT');
      return files[p];
    },
    readStdin: () => '',
    isTTY: false,
  });
  return { code, out: out.join(''), err: err.join('') };
}

function sortedKeys(obj) {
  return Object.keys(obj).sort();
}

async function loadSsot(tempDir) {
  const bundlePath = join(tempDir, 'ssot-bundle.mjs');
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const coreIdx = resolve(ROOT, 'packages/core/src/index.ts').split(sep).join('/');
  const coreParse = resolve(ROOT, 'packages/core/src/parse.ts').split(sep).join('/');
  const cliSrc = resolve(ROOT, 'packages/cli/src/cli.ts').split(sep).join('/');
  const docsSrc = resolve(ROOT, 'packages/cli/src/docs.ts').split(sep).join('/');
  const presetsSrc = resolve(ROOT, 'src/data/presets.ts').split(sep).join('/');

  await build({
    stdin: {
      contents: [
        `export { DEFAULT_MAX_BATCH_SIZE, DEFAULT_MAX_PAYLOAD_BYTES, MAX_INPUT_BYTES, MAX_SERVERS, RULES, audit, defaultData, defaultPricing } from ${JSON.stringify(coreIdx)};`,
        `export { MAX_DEPTH, MAX_TOOLS_PER_SERVER } from ${JSON.stringify(coreParse)};`,
        `export { main } from ${JSON.stringify(cliSrc)};`,
        `export { DOCS } from ${JSON.stringify(docsSrc)};`,
        `export { PRESETS } from ${JSON.stringify(presetsSrc)};`,
      ].join('\n'),
      resolveDir: ROOT,
      sourcefile: 'ssot-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    outfile: bundlePath,
    define: { __VERSION__: JSON.stringify(pkg.version) },
    logLevel: 'warning',
  });
  return import(pathToFileURL(bundlePath).href);
}

function buildContract(ssot) {
  const bloated = ssot.PRESETS.find((p) => p.id === 'bloated').text;
  const risky = ssot.PRESETS.find((p) => p.id === 'risky').text;
  const cliBloated = runCli(ssot.main, ['audit', 'bloated.json', '--json'], { 'bloated.json': bloated });
  const cliRisky = runCli(ssot.main, ['audit', 'risky.json', '--json'], { 'risky.json': risky });
  if (cliBloated.code !== 0 || cliRisky.code !== 0) {
    throw new Error('Failed to run CLI on built-in presets while deriving SSOT contract.');
  }
  const jsonBloated = JSON.parse(cliBloated.out);
  const jsonRisky = JSON.parse(cliRisky.out);
  const coreReport = ssot.audit(bloated, { modelKey: 'claude-sonnet-5.6' }, ssot.defaultData);

  return {
    cliAuditJsonKeys: sortedKeys(jsonBloated),
    coreAuditReportKeys: sortedKeys(coreReport),
    totalsKeys: sortedKeys(jsonBloated.totals),
    serverSizeKeys: sortedKeys(jsonBloated.sizes[0]),
    costBreakdownKeys: sortedKeys(jsonBloated.cost),
    redundancyKeys: sortedKeys(jsonBloated.redundancy),
    redundancyGroupKeys: sortedKeys(jsonBloated.redundancy.groups[0]),
    findingKeys: sortedKeys(jsonRisky.findings[0]),
    formulaStepKeys: sortedKeys(jsonBloated.formula[0]),
    optionsKeys: sortedKeys(jsonBloated.options),
    exitCodes: EXIT_CODES,
    configFormats: CONFIG_FORMATS,
    limits: {
      MAX_INPUT_BYTES: ssot.MAX_INPUT_BYTES,
      MAX_SERVERS: ssot.MAX_SERVERS,
      MAX_TOOLS_PER_SERVER: ssot.MAX_TOOLS_PER_SERVER,
      MAX_DEPTH: ssot.MAX_DEPTH,
      DEFAULT_MAX_PAYLOAD_BYTES: ssot.DEFAULT_MAX_PAYLOAD_BYTES,
      DEFAULT_MAX_BATCH_SIZE: ssot.DEFAULT_MAX_BATCH_SIZE,
    },
    securityRules: Object.values(ssot.RULES).sort(),
    budgetDenialReasons: BUDGET_DENIAL_REASONS,
    presetIds: ssot.PRESETS.map((p) => p.id).sort(),
    docsTopics: ssot.DOCS.map((d) => d.id).sort(),
    models: ssot.defaultPricing.models.map((m) => m.key).sort(),
  };
}

function renderContractJson(contract) {
  return JSON.stringify(contract, null, 2)
    .replace('"exitCodes": [\n    0,\n    1,\n    2\n  ]', '"exitCodes": [0, 1, 2]');
}

function renderAgentDocs(contract, modelCount) {
  return `# MCP Cost Guard - Agent Documentation

Plaintext technical reference co-located with source code (Vercel \`vgpu\` D6 discoverability convention) so automated coding agents can inspect commands, exit codes, limits, security rules, and exact JSON schemas using only \`ls\`, \`find\`, \`grep\`, and \`cat\`.

## 1. Repository Layout

- \`bin/mcp-cost-guard.mjs\` - Built zero-dependency CLI bundle (generated by \`npm run build\` / \`npm run build:cli\`).
- \`packages/core/src/index.ts\` - Pure TypeScript audit, parsing, pricing, cost, redundancy, security, and Fail-Closed budget guard engine.
- \`packages/cli/src/cli.ts\` - CLI argument parser, text/JSON renderers, and exit code handling.
- \`packages/cli/src/docs.ts\` - Offline built-in documentation topics (\`mcp-cost-guard docs\`).
- \`src/main.ts\` - Static Vite client-side web tool (\`connect-src 'none'\`, zero backend).
- \`src/data/model_pricing.json\` - Canonical pricing table (schema v2, ${modelCount} models, credential-free HTTPS \`source_url\`, strict calendar-valid \`fetched_at\` and \`as_of\`, \`verification_status\`, \`scheduled_rates\` with \`effectiveDate\` cutover, and \`pending_approvals\` quarantine enforced by \`npm run check:pricing\`).
- \`src/data/server_catalog.json\` - Heuristic server size catalog (25 profiles + overlap categories).
- \`src/data/presets.ts\` - 3 measured exact \`tools/list\` presets (\`minimal-3\`, \`ide-12\`, \`bloated-40\`) and 3 config audit presets (\`lean\`, \`bloated\`, \`risky\`).
- \`examples/\` - Byte-identical JSON fixtures matching web presets (\`minimal-3.json\`, \`ide-12.json\`, \`bloated-40.json\`, \`lean.json\`, \`bloated.json\`).
- \`fixtures/mcp-corpus-20/\` - 20 unique synthetic MCP \`tools/list\` and config fixtures (3 to 100 tools) measured by \`npm run bench:corpus -- --check\` and \`npm run check:npx\`.
- \`scripts/npx-dry-run.mjs\` - Offline \`npm pack\` + isolated \`npx --no-install\` dry-run harness (\`npm run check:npx\`) verifying 100% 20-fixture reproducibility and core parity.
- \`THIRD_PARTY_LICENSES.md\` - Deterministic direct + transitive dependency license report generated by \`npm run licenses:generate\` and verified at \`diff=0\` by \`npm run check:licenses\`.
- \`scripts/sync-agent-docs.mjs\` - Single-SSOT generator and \`diff=0\` CI checker (\`npm run check:docs\`) for \`AGENT_DOCS.md\`, \`llms.txt\`, and \`public/llms.txt\`.
- \`llms.txt\` / \`public/llms.txt\` - Concise machine-readable index served at \`/llms.txt\` (byte-identical).

## 2. CLI Commands and Flags

\`\`\`
mcp-cost-guard audit <file|-> [options]
mcp-cost-guard models
mcp-cost-guard docs [--list | <topic> | find <query> | cat <topic>]
mcp-cost-guard <command> --help
mcp-cost-guard --help | --version
\`\`\`

Audit flags (defaults shown):

| Flag | Value | Default | Behavior |
| --- | --- | --- | --- |
| \`--model\` | \`<key>\` | \`claude-sonnet-5.6\` | Pricing row key from \`mcp-cost-guard models\`. |
| \`--requests\` | \`<n>\` | \`200\` | API requests per day carrying tool definitions. |
| \`--days\` | \`<n>\` | \`30\` | Billing days per month. |
| \`--cache\` | \`<0..1>\` | \`0\` | Prompt-cache hit rate fraction on tool schemas. |
| \`--json\` | flag | false | Emit machine-readable JSON report on stdout. |
| \`--fail-on\` | \`high\\|medium\\|low\` | unset | Exit \`1\` if any finding severity >= threshold. |
| \`--max-monthly\` | \`<usd>\` | unset | Exit \`1\` if monthly estimate > budget (Fail-Closed pico-USD). |
| \`--no-color\` | flag | false | Disable ANSI escape codes. |

Dev verification harnesses:

\`\`\`
npm run bench:corpus -- --check [--format json|table] [--input <path>]
npm run check:npx [-- --format json|table]
npm run check:pricing
npm run check:licenses
\`\`\`

## 3. Exit Codes

| Code | Meaning |
| --- | --- |
| \`0\` | Success (no finding >= \`--fail-on\`, within \`--max-monthly\`, or help/version/models/docs output). |
| \`1\` | Gate failed (\`--fail-on\` severity threshold met or \`--max-monthly\` Fail-Closed denial). |
| \`2\` | Usage error, unknown command/flag/model/topic, unreadable file, or invalid/oversized/deeply-nested JSON. |

## 4. Machine-Verifiable JSON Schema Contract

The JSON block below is generated from live runtime exports by \`scripts/sync-agent-docs.mjs\` and verified in CI (\`diff=0\`) by \`packages/cli/test/agent-docs-parity.test.ts\` and \`npm run check:docs\`.

<!-- AGENT_SCHEMA_CONTRACT_START -->
\`\`\`json
${renderContractJson(contract)}
\`\`\`
<!-- AGENT_SCHEMA_CONTRACT_END -->

## 5. Core Programmatic API (\`packages/core/src/index.ts\`)

- \`audit(input, options, data)\` -> \`AuditReport\` (pure, deterministic, never throws on untrusted input).
- \`parseConfig(input)\` -> \`ParseResult\` (accepts \`mcpServers\`, \`vscode-servers\`, \`vscode-settings\`, \`bare-map\`, \`tools-list\`, and \`empty\`, plus JSONC comments and trailing commas).
- \`resolvePricingEntry(entry, effectiveDate?)\` / \`resolvePricingTable(table, effectiveDate?)\` -> UTC ISO \`effectiveDate\` resolver applying \`scheduled_rates\` (e.g., \`2027-01-12\` Google \`1.25x\` cache-write surcharge on \`gemini-4-carbon\` and \`gemini-4-neon\`) while leaving \`pending_approvals\` (\`[APPROVAL_PENDING approved=false]\`) quarantined.
- \`computeTokenUsageCost(usage, modelKey, pricingTable, options?)\` -> exact 4-channel integer pico-USD calculation (Fail-Closed).
- \`evaluateMonthlyBudget(report, maxMonthlyUsd, pricingTable)\` -> exact integer pico-USD monthly gate evaluator.
- \`McpBudgetGuard\` -> stateful budget guard with \`evaluateUsage()\`, \`interceptJsonRpc()\`, and synchronous-reservation \`interceptAsync()\` (pinned \`effectiveDate\`, ignores untrusted payload dates).

## 6. Static Web Tool (\`index.html\`, \`src/main.ts\`)

- Runs 100% client-side with CSP \`connect-src 'none'\`.
- Boots with measured 40-tool \`tools/list\` preset (\`bloated-40\`) and renders an instant 3-way comparison table (\`minimal-3\`, \`ide-12\`, \`bloated-40\`).
- Accepts pasted \`mcpServers\`, VS Code \`servers\`/\`mcp.servers\`, bare maps, or direct MCP \`tools/list\` JSON payloads.
- All user-derived strings pass through \`esc()\` and \`trunc()\`; URLs validate through \`new URL()\`.
`;
}

function renderLlmsTxt(contract, modelCount) {
  const ruleLines = contract.securityRules.map((id) => `- \`${id}\`: ${RULE_SUMMARIES[id]}`).join('\n');
  const keysLine = contract.cliAuditJsonKeys.map((k) => `\`${k}\``).join(', ');
  const topicsLine = ['quickstart', 'method', 'exact', 'caching', 'pricing', 'rules', 'ci', 'fail-closed', 'limits']
    .filter((t) => contract.docsTopics.includes(t))
    .map((t) => `\`${t}\``)
    .join(', ');

  return `# MCP Cost Guard (llms.txt)

> Deterministic, offline CLI and client-side web tool estimating MCP tool-schema token overhead, monthly API cost, server overlap, and static security risks. Zero runtime dependencies. CSP connect-src 'none'.

Full agent reference and machine-verifiable JSON contract: AGENT_DOCS.md

## Commands

- \`mcp-cost-guard audit <file|-> [--model <key>] [--requests <n>] [--days <n>] [--cache <0..1>] [--json] [--fail-on high|medium|low] [--max-monthly <usd>] [--no-color]\`
- \`mcp-cost-guard models\`
- \`mcp-cost-guard docs [--list | <topic> | find <query> | cat <topic>]\`
- \`mcp-cost-guard --help\` | \`mcp-cost-guard --version\`
- \`npm run bench:corpus -- --check\` (20-fixture synthetic MCP corpus benchmark, 3-100 tools)
- \`npm run check:npx\` (offline \`npm pack\` + isolated \`npx --no-install\` 20-fixture dry-run harness)

## Exit Codes

- \`0\`: success (within \`--fail-on\` and \`--max-monthly\`, or help/version/models/docs)
- \`1\`: gate failed (\`--fail-on\` severity triggered or \`--max-monthly\` Fail-Closed pico-USD denial)
- \`2\`: usage error, unknown command/flag/model/topic, unreadable file, or invalid/oversized/deeply-nested JSON

## Audit \`--json\` Top-Level Keys

${keysLine}

## Accepted Input Formats

\`mcpServers\`, \`vscode-servers\`, \`vscode-settings\`, \`bare-map\`, \`tools-list\` (raw \`{"tools":[...]}\` or JSON-RPC \`result.tools\`), \`empty\`. JSONC comments and trailing commas supported.
Limits: ${contract.limits.MAX_INPUT_BYTES} UTF-8 bytes (\`MAX_INPUT_BYTES\`), ${contract.limits.MAX_SERVERS} servers (\`MAX_SERVERS\`), ${contract.limits.MAX_TOOLS_PER_SERVER} tools/server (\`MAX_TOOLS_PER_SERVER\`), nesting depth ${contract.limits.MAX_DEPTH} (\`MAX_DEPTH\`).

## Security Rules

${ruleLines}

## Built-in Presets & Examples

- Measured \`tools/list\`: \`minimal-3\` (\`examples/minimal-3.json\`), \`ide-12\` (\`examples/ide-12.json\`), \`bloated-40\` (\`examples/bloated-40.json\`)
- Config audits: \`lean\` (\`examples/lean.json\`), \`bloated\` (\`examples/bloated.json\`), \`risky\`
- Benchmark corpus: \`fixtures/mcp-corpus-20/\` (20 unique fixtures, 3-100 tools)

## Key Source Paths

- CLI bundle: \`bin/mcp-cost-guard.mjs\`
- CLI source: \`packages/cli/src/cli.ts\`, \`packages/cli/src/docs.ts\`
- Core engine: \`packages/core/src/index.ts\` (\`audit\`, \`parseConfig\`, \`resolvePricingEntry\`, \`resolvePricingTable\`, \`computeTokenUsageCost\`, \`evaluateMonthlyBudget\`, \`McpBudgetGuard\`)
- Web tool: \`index.html\`, \`src/main.ts\`, \`src/data/presets.ts\`
- Pricing data: \`src/data/model_pricing.json\` (schema_version 2, ${modelCount} models, \`verification_status\`, \`scheduled_rates\`, \`pending_approvals\` quarantine)
- Third-party licenses: \`THIRD_PARTY_LICENSES.md\` (\`npm run check:licenses\` / \`npm run licenses:generate\`)
- SSOT sync gate: \`scripts/sync-agent-docs.mjs\` (\`npm run check:docs\`)
- Docs topics: ${topicsLine}
`;
}

async function main() {
  const tempDir = mkdtempSync(join(tmpdir(), 'mcg-docs-ssot-'));
  try {
    const ssot = await loadSsot(tempDir);
    const contract = buildContract(ssot);
    const modelCount = ssot.defaultPricing.models.length;
    const expectedFiles = [
      ['AGENT_DOCS.md', renderAgentDocs(contract, modelCount)],
      ['llms.txt', renderLlmsTxt(contract, modelCount)],
      ['public/llms.txt', renderLlmsTxt(contract, modelCount)],
    ];

    if (CHECK_MODE) {
      const drifts = [];
      for (const [relPath, expected] of expectedFiles) {
        const actual = readFileSync(resolve(ROOT, relPath), 'utf8');
        if (actual !== expected) drifts.push(relPath);
      }
      if (drifts.length > 0) {
        console.error(`docs SSOT check FAILED: drift in ${drifts.join(', ')}. Run "node scripts/sync-agent-docs.mjs".`);
        process.exit(1);
      }
      console.log('docs SSOT check passed: AGENT_DOCS.md, llms.txt, public/llms.txt match live runtime (diff=0).');
      return;
    }

    for (const [relPath, content] of expectedFiles) {
      writeFileSync(resolve(ROOT, relPath), content, 'utf8');
    }
    console.log('docs SSOT synced: AGENT_DOCS.md, llms.txt, public/llms.txt updated.');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

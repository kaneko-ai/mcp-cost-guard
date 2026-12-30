#!/usr/bin/env node
/**
 * Universal MCP tools/list & config corpus benchmark harness (`npm run bench:corpus`).
 * Zero external runtime dependencies, zero network access, deterministic output.
 *
 * Usage:
 *   node scripts/bench-corpus.mjs [--corpus <dir>] [--input <path> ...]
 *     [--model <key>] [--requests <n>] [--days <n>] [--format json|table]
 *     [--out <file>] [--check]
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOKENIZER_ID = 'deterministic_chars_div_4_ceil_v1';
const DEFAULT_CORPUS_DIR = 'fixtures/mcp-corpus-20';
const DEFAULT_MODEL = 'claude-sonnet-5.6';
const DEFAULT_REQUESTS = 200;
const DEFAULT_DAYS = 30;
const EXPECTED_DEFAULT_COUNT = 20;

function parseArgs(argv) {
  let corpus = DEFAULT_CORPUS_DIR;
  let model = DEFAULT_MODEL;
  let requests = DEFAULT_REQUESTS;
  let days = DEFAULT_DAYS;
  let format = 'json';
  let out = '';
  let check = process.env.npm_config_check === 'true';
  const inputs = [];

  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--check') {
      check = true;
    } else if (t === '--corpus' && argv[i + 1]) {
      corpus = argv[++i];
    } else if (t.startsWith('--corpus=')) {
      corpus = t.slice('--corpus='.length);
    } else if (t === '--input' && argv[i + 1]) {
      inputs.push(argv[++i]);
    } else if (t.startsWith('--input=')) {
      inputs.push(t.slice('--input='.length));
    } else if (t === '--model' && argv[i + 1]) {
      model = argv[++i];
    } else if (t.startsWith('--model=')) {
      model = t.slice('--model='.length);
    } else if (t === '--requests' && argv[i + 1]) {
      requests = Number(argv[++i]);
    } else if (t.startsWith('--requests=')) {
      requests = Number(t.slice('--requests='.length));
    } else if (t === '--days' && argv[i + 1]) {
      days = Number(argv[++i]);
    } else if (t.startsWith('--days=')) {
      days = Number(t.slice('--days='.length));
    } else if (t === '--format' && argv[i + 1]) {
      format = argv[++i];
    } else if (t.startsWith('--format=')) {
      format = t.slice('--format='.length);
    } else if (t === '--out' && argv[i + 1]) {
      out = argv[++i];
    } else if (t.startsWith('--out=')) {
      out = t.slice('--out='.length);
    } else if (t.startsWith('-')) {
      throw new Error(`Unknown flag: ${t}`);
    } else {
      inputs.push(t);
    }
  }

  if (!Number.isFinite(requests) || requests < 0) throw new Error(`Invalid --requests: ${requests}`);
  if (!Number.isFinite(days) || days < 0) throw new Error(`Invalid --days: ${days}`);
  if (format !== 'json' && format !== 'table') throw new Error(`Invalid --format: ${format} (expected json or table)`);

  return { corpus, inputs, model, requests, days, format, out, check };
}

function safeDisplayPath(absPath) {
  const rel = relative(process.cwd(), absPath);
  if (!rel || rel.startsWith('..')) return basename(absPath);
  return rel.split(sep).join('/');
}

function collectJsonFiles(targetPath) {
  const abs = resolve(process.cwd(), targetPath);
  const st = statSync(abs);
  if (st.isFile()) return [abs];
  if (st.isDirectory()) {
    return readdirSync(abs)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => join(abs, name));
  }
  throw new Error(`Unsupported input path: ${targetPath}`);
}

function countArraySchemas(node) {
  if (node === null || typeof node !== 'object') return 0;
  if (Array.isArray(node)) {
    let sum = 0;
    for (let i = 0; i < node.length; i++) sum += countArraySchemas(node[i]);
    return sum;
  }
  let count = node.type === 'array' || (Array.isArray(node.type) && node.type.includes('array')) ? 1 : 0;
  for (const val of Object.values(node)) {
    count += countArraySchemas(val);
  }
  return count;
}

function quantile(sortedValues, q) {
  if (sortedValues.length === 0) return 0;
  const pos = (sortedValues.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedValues[lo];
  const weight = pos - lo;
  return Math.round((sortedValues[lo] * (1 - weight) + sortedValues[hi] * weight) * 100) / 100;
}

function statsFor(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((acc, v) => acc + v, 0);
  return {
    total,
    min: sorted[0] ?? 0,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function roundUsd4(n) {
  return Math.round(n * 10_000) / 10_000;
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function evaluateFiles(core, files, opts) {
  const entries = [];
  for (const absPath of files) {
    const rawText = readFileSync(absPath, 'utf8');
    const textNoBom = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
    let cleaned = textNoBom;
    let parsedRaw = null;
    try {
      parsedRaw = JSON.parse(textNoBom);
    } catch (firstErr) {
      void firstErr;
      cleaned = core.stripJsonc(textNoBom);
    }
    const report = core.audit(
      rawText,
      { modelKey: opts.model, requestsPerDay: opts.requests, daysPerMonth: opts.days, cacheHitRate: 0 },
      core.defaultData,
    );
    const reportCached90 = core.audit(
      rawText,
      { modelKey: opts.model, requestsPerDay: opts.requests, daysPerMonth: opts.days, cacheHitRate: 0.9 },
      core.defaultData,
    );

    let compactJson = '';
    if (report.parse.ok) {
      compactJson = JSON.stringify(parsedRaw !== null ? parsedRaw : JSON.parse(cleaned));
    }

    let maxDescriptionChars = 0;
    let arraySchemaCount = 0;
    let allActiveExact = report.parse.ok && report.sizes.some((z) => !z.disabled);
    const canonicalTools = [];
    for (const s of report.parse.servers) {
      if (s.disabled) continue;
      if (Array.isArray(s.tools)) {
        for (const t of s.tools) {
          const descLen = typeof t.description === 'string' ? t.description.length : 0;
          if (descLen > maxDescriptionChars) maxDescriptionChars = descLen;
          arraySchemaCount += countArraySchemas(t.inputSchema);
          canonicalTools.push(`${s.name}:${t.name}:${JSON.stringify(t.inputSchema ?? null)}`);
        }
      }
    }
    for (const z of report.sizes) {
      if (!z.disabled && z.basis !== 'exact-tools') {
        allActiveExact = false;
      }
    }

    entries.push({
      id: basename(absPath, '.json'),
      file: safeDisplayPath(absPath),
      sha256: sha256Hex(rawText),
      signature_sha256: sha256Hex(canonicalTools.join('\n')),
      format: report.parse.ok ? report.parse.format : 'invalid',
      parse_ok: report.parse.ok,
      all_active_exact: allActiveExact,
      active_servers: report.totals.activeServers,
      tools_count: report.totals.tools,
      tokenizer: TOKENIZER_ID,
      schema_tokens: report.totals.schemaTokens,
      payload_tokens: core.estimateTokens(compactJson),
      system_prompt_tokens: report.totals.systemPromptTokens,
      overhead_tokens: report.totals.overheadTokens,
      raw_bytes: core.utf8ByteLength(rawText),
      compact_bytes: core.utf8ByteLength(compactJson),
      max_nesting_depth: core.nestingDepth(cleaned),
      max_description_chars: maxDescriptionChars,
      array_schema_count: arraySchemaCount,
      monthly_usd_uncached: roundUsd4(report.cost ? report.cost.monthlyUsd : 0),
      monthly_usd_cached_90: roundUsd4(reportCached90.cost ? reportCached90.cost.monthlyUsd : 0),
      findings_count: report.findings.length,
    });
  }

  const digest = sha256Hex(JSON.stringify(entries));
  const summary = {
    fixture_count: entries.length,
    unique_sha256_count: new Set(entries.map((e) => e.sha256)).size,
    unique_signature_count: new Set(entries.map((e) => `${e.tools_count}:${e.schema_tokens}:${e.payload_tokens}:${e.signature_sha256}`)).size,
    tools_min: entries.length ? Math.min(...entries.map((e) => e.tools_count)) : 0,
    tools_max: entries.length ? Math.max(...entries.map((e) => e.tools_count)) : 0,
    tools_median: quantile(entries.map((e) => e.tools_count).sort((a, b) => a - b), 0.5),
    schema_tokens: statsFor(entries.map((e) => e.schema_tokens)),
    payload_tokens: statsFor(entries.map((e) => e.payload_tokens)),
    max_nesting_depth: entries.length ? Math.max(...entries.map((e) => e.max_nesting_depth)) : 0,
    max_description_chars: entries.length ? Math.max(...entries.map((e) => e.max_description_chars)) : 0,
    total_array_schemas: entries.reduce((acc, e) => acc + e.array_schema_count, 0),
    deterministic_digest_sha256: digest,
  };

  return { entries, summary };
}

function renderTable(payload) {
  const lines = [
    `tokenizer: ${payload.tokenizer} (chars_per_token=${payload.chars_per_token}) | model: ${payload.model} | fixtures: ${payload.summary.fixture_count}`,
    'id                              tools  schema_tok  payload_tok  depth  desc_max  arrays  $/mo(0%)  $/mo(90%)',
  ];
  for (const e of payload.entries) {
    lines.push(
      `${e.id.padEnd(31)} ${String(e.tools_count).padStart(5)}  ${String(e.schema_tokens).padStart(10)}  ${String(e.payload_tokens).padStart(11)}  ${String(e.max_nesting_depth).padStart(5)}  ${String(e.max_description_chars).padStart(8)}  ${String(e.array_schema_count).padStart(6)}  ${e.monthly_usd_uncached.toFixed(2).padStart(8)}  ${e.monthly_usd_cached_90.toFixed(2).padStart(9)}`,
    );
  }
  lines.push(
    `digest: ${payload.summary.deterministic_digest_sha256} | unique: ${payload.summary.unique_sha256_count}/${payload.summary.fixture_count} | repro: ${payload.reproducibility_pct}%`,
  );
  return lines.join('\n') + '\n';
}

function verifyChecks(pass1, pass2, isCustomInput) {
  const errors = [];
  if (pass1.summary.deterministic_digest_sha256 !== pass2.summary.deterministic_digest_sha256) {
    errors.push('reproducibility: digest mismatch across repeated run');
  }
  if (JSON.stringify(pass1.entries) !== JSON.stringify(pass2.entries)) {
    errors.push('reproducibility: entries mismatch across repeated run');
  }
  if (pass1.summary.fixture_count === 0) {
    errors.push('corpus: zero JSON fixtures found');
  }
  if (!isCustomInput) {
    if (pass1.summary.fixture_count !== EXPECTED_DEFAULT_COUNT) {
      errors.push(`corpus: expected ${EXPECTED_DEFAULT_COUNT} fixtures, got ${pass1.summary.fixture_count}`);
    }
    if (pass1.summary.unique_sha256_count !== EXPECTED_DEFAULT_COUNT) {
      errors.push(`uniqueness: expected ${EXPECTED_DEFAULT_COUNT} unique sha256 hashes, got ${pass1.summary.unique_sha256_count}`);
    }
    if (pass1.summary.unique_signature_count !== EXPECTED_DEFAULT_COUNT) {
      errors.push(`uniqueness: expected ${EXPECTED_DEFAULT_COUNT} unique tool signatures, got ${pass1.summary.unique_signature_count}`);
    }
    if (pass1.summary.tools_min !== 3) {
      errors.push(`distribution: expected tools_min=3, got ${pass1.summary.tools_min}`);
    }
    if (pass1.summary.tools_max !== 100) {
      errors.push(`distribution: expected tools_max=100, got ${pass1.summary.tools_max}`);
    }
    if (pass1.summary.max_nesting_depth < 14) {
      errors.push(`distribution: expected max_nesting_depth>=14, got ${pass1.summary.max_nesting_depth}`);
    }
    if (pass1.summary.max_description_chars < 800) {
      errors.push(`distribution: expected max_description_chars>=800, got ${pass1.summary.max_description_chars}`);
    }
    if (pass1.summary.total_array_schemas < 20) {
      errors.push(`distribution: expected total_array_schemas>=20, got ${pass1.summary.total_array_schemas}`);
    }
  } else {
    if (pass1.summary.unique_sha256_count !== pass1.summary.fixture_count) {
      errors.push(`uniqueness: duplicate files detected (${pass1.summary.unique_sha256_count}/${pass1.summary.fixture_count})`);
    }
  }

  for (const e of pass1.entries) {
    if (!e.parse_ok) errors.push(`fixture ${e.id}: parse failed`);
    if (!e.all_active_exact) errors.push(`fixture ${e.id}: active server missing exact tools array`);
    if (e.tokenizer !== TOKENIZER_ID) errors.push(`fixture ${e.id}: unexpected tokenizer "${e.tokenizer}"`);
    if (!Number.isInteger(e.schema_tokens) || e.schema_tokens <= 0) {
      errors.push(`fixture ${e.id}: invalid schema_tokens=${e.schema_tokens}`);
    }
    if (!Number.isInteger(e.payload_tokens) || e.payload_tokens <= 0) {
      errors.push(`fixture ${e.id}: invalid payload_tokens=${e.payload_tokens}`);
    }
  }
  return errors;
}

async function loadCoreBundle(tempDir) {
  const bundlePath = join(tempDir, 'mcg-corpus-core.mjs');
  const indexEntry = resolve('packages/core/src/index.ts').split(sep).join('/');
  const parseEntry = resolve('packages/core/src/parse.ts').split(sep).join('/');
  await build({
    stdin: {
      contents: [
        `export { audit, defaultData, estimateTokens, stripJsonc, CHARS_PER_TOKEN } from ${JSON.stringify(indexEntry)};`,
        `export { nestingDepth, utf8ByteLength } from ${JSON.stringify(parseEntry)};`,
      ].join('\n'),
      resolveDir: process.cwd(),
      sourcefile: 'corpus-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    outfile: bundlePath,
    logLevel: 'warning',
  });
  return import(pathToFileURL(bundlePath).href);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const isCustomInput = opts.inputs.length > 0;
  const targets = isCustomInput ? opts.inputs : [opts.corpus];
  const fileSet = new Set();
  for (const t of targets) {
    for (const f of collectJsonFiles(t)) fileSet.add(f);
  }
  const files = [...fileSet].sort();

  const tempDir = mkdtempSync(join(tmpdir(), 'mcg-corpus-'));
  try {
    const core = await loadCoreBundle(tempDir);
    if (!core.defaultData.pricing.models.some((m) => m.key === opts.model)) {
      throw new Error(`Unknown model "${opts.model}".`);
    }

    const pass1 = evaluateFiles(core, files, opts);
    const pass2 = opts.check ? evaluateFiles(core, files, opts) : pass1;
    const errors = opts.check ? verifyChecks(pass1, pass2, isCustomInput) : [];
    const reproPct = pass1.summary.deterministic_digest_sha256 === pass2.summary.deterministic_digest_sha256 ? 100 : 0;

    const payload = {
      schema_version: 1,
      tokenizer: TOKENIZER_ID,
      chars_per_token: core.CHARS_PER_TOKEN,
      model: opts.model,
      requests_per_day: opts.requests,
      days_per_month: opts.days,
      reproducibility_pct: reproPct,
      check_passed: errors.length === 0,
      summary: pass1.summary,
      entries: pass1.entries,
    };

    const output = opts.format === 'table' ? renderTable(payload) : JSON.stringify(payload, null, 2) + '\n';
    if (opts.out) {
      writeFileSync(resolve(process.cwd(), opts.out), output, 'utf8');
    }
    if (opts.check && errors.length > 0) {
      process.stderr.write(`bench:corpus --check FAILED (${errors.length} issue(s)):\n`);
      for (const e of errors) process.stderr.write(`  - ${e}\n`);
      process.exit(1);
    }
    process.stdout.write(output);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

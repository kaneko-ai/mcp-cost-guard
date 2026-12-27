#!/usr/bin/env node
/**
 * Offline npx dry-run execution harness.
 *
 * Packs the publishable npm tarball via `npm pack`, verifies the manifest has no leaked
 * dev/internal paths, extracts it into an isolated temp directory with zero installed
 * dependencies, validates real `npx --no-install` shim invocation and Fail-Closed exit
 * codes (0/1/2), and executes the unpacked CLI across the 20-fixture synthetic MCP corpus
 * for two passes to verify 100% reproducibility and exact parity with bench-corpus.mjs.
 *
 * Usage:
 *   node scripts/npx-dry-run.mjs [--check] [--build] [--format json|table] [--corpus <dir>] [--model <key>]
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const REQUIRED_FILES = [
  'package.json',
  'bin/mcp-cost-guard.mjs',
  'README.md',
  'AGENT_DOCS.md',
  'llms.txt',
  'LICENSE',
];
const FORBIDDEN_PREFIXES = ['src/', 'packages/', 'scripts/', 'audit/', 'tests/', 'fixtures/', '.env'];
const DEFAULT_CORPUS = 'fixtures/mcp-corpus-20';
const DEFAULT_MODEL = 'claude-sonnet-5.6';
const EXPECTED_DEFAULT_COUNT = 20;

function asciiCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256Hex(s) {
  return createHash('sha256').update(s).digest('hex');
}

function roundUsd4(n) {
  return Math.round((Number.isFinite(n) ? n : 0) * 10000) / 10000;
}

function parseArgs(argv) {
  const opts = {
    check: false,
    build: false,
    format: 'json',
    corpus: DEFAULT_CORPUS,
    model: DEFAULT_MODEL,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--build') {
      opts.build = true;
    } else if (arg === '--format' && argv[i + 1]) {
      opts.format = argv[++i];
    } else if (arg.startsWith('--format=')) {
      opts.format = arg.slice('--format='.length);
    } else if (arg === '--corpus' && argv[i + 1]) {
      opts.corpus = argv[++i];
    } else if (arg.startsWith('--corpus=')) {
      opts.corpus = arg.slice('--corpus='.length);
    } else if (arg === '--model' && argv[i + 1]) {
      opts.model = argv[++i];
    } else if (arg.startsWith('--model=')) {
      opts.model = arg.slice('--model='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (opts.format !== 'json' && opts.format !== 'table') {
    throw new Error(`Invalid --format "${opts.format}" (expected json or table)`);
  }
  return opts;
}

function collectJsonFiles(dir) {
  const abs = resolve(process.cwd(), dir);
  if (!existsSync(abs)) {
    throw new Error(`Corpus directory does not exist: ${dir}`);
  }
  const files = readdirSync(abs)
    .filter((name) => name.endsWith('.json'))
    .sort(asciiCompare)
    .map((name) => join(abs, name));
  return files;
}

function runCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...opts,
  });
  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error,
  };
}

function runCorpusPass(binPath, files, model) {
  const entries = [];
  const errors = [];
  for (const file of files) {
    const id = basename(file, '.json');
    const r0 = runCmd(process.execPath, [binPath, 'audit', file, '--model', model, '--cache', '0', '--json', '--no-color']);
    if (r0.status !== 0) {
      errors.push(`fixture ${id}: cache=0 exited ${r0.status} (${r0.stderr.trim()})`);
      continue;
    }
    const r90 = runCmd(process.execPath, [binPath, 'audit', file, '--model', model, '--cache', '0.9', '--json', '--no-color']);
    if (r90.status !== 0) {
      errors.push(`fixture ${id}: cache=0.9 exited ${r90.status} (${r90.stderr.trim()})`);
      continue;
    }
    const j0 = JSON.parse(r0.stdout);
    const j90 = JSON.parse(r90.stdout);
    entries.push({
      id,
      format: j0.format,
      tools_count: j0.totals.tools,
      schema_tokens: j0.totals.schemaTokens,
      system_prompt_tokens: j0.totals.systemPromptTokens,
      overhead_tokens: j0.totals.overheadTokens,
      monthly_usd_uncached: roundUsd4(j0.cost ? j0.cost.monthlyUsd : 0),
      monthly_usd_cached_90: roundUsd4(j90.cost ? j90.cost.monthlyUsd : 0),
      findings_count: j0.findings.length,
    });
  }
  const digest = sha256Hex(JSON.stringify(entries));
  return { entries, digest, errors };
}

function renderTable(payload) {
  const lines = [
    `npx dry-run | model: ${payload.model} | fixtures: ${payload.fixture_count} | tarball: ${payload.tarball_files.length} files | shim: ${payload.npx_shim_verified ? 'ok' : 'fail'}`,
    'id                              tools  schema_tok  overhead_tok  $/mo(0%)  $/mo(90%)  findings',
  ];
  for (const e of payload.entries) {
    lines.push(
      `${e.id.padEnd(31)} ${String(e.tools_count).padStart(5)}  ${String(e.schema_tokens).padStart(10)}  ${String(e.overhead_tokens).padStart(12)}  ${e.monthly_usd_uncached.toFixed(2).padStart(8)}  ${e.monthly_usd_cached_90.toFixed(2).padStart(9)}  ${String(e.findings_count).padStart(8)}`,
    );
  }
  lines.push(
    `digest: ${payload.digest_sha256} | repro: ${payload.reproducibility_pct}% | parity: ${payload.core_parity_pct}%`,
  );
  return lines.join('\n') + '\n';
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const binSrc = join(root, 'bin', 'mcp-cost-guard.mjs');
  const errors = [];

  if (opts.build || (!opts.check && !existsSync(binSrc))) {
    const built = runCmd(process.execPath, [join(root, 'scripts', 'build-cli.mjs')], { cwd: root });
    if (built.status !== 0) {
      throw new Error(`CLI build failed: ${built.stderr || built.stdout}`);
    }
  }
  if (!existsSync(binSrc)) {
    throw new Error('Missing bin/mcp-cost-guard.mjs. Run "npm run build" or pass --build.');
  }
  const binHead = readFileSync(binSrc, 'utf8').slice(0, 64);
  if (!binHead.startsWith('#!/usr/bin/env node')) {
    errors.push('bin/mcp-cost-guard.mjs must start with "#!/usr/bin/env node"');
  }

  const isDefaultCorpus = resolve(root, opts.corpus) === resolve(root, DEFAULT_CORPUS);
  const files = collectJsonFiles(opts.corpus);
  if (files.length === 0) {
    errors.push(`corpus: zero JSON fixtures found in ${opts.corpus}`);
  } else if (isDefaultCorpus && files.length !== EXPECTED_DEFAULT_COUNT) {
    errors.push(`corpus: expected ${EXPECTED_DEFAULT_COUNT} fixtures in ${opts.corpus}, got ${files.length}`);
  } else if (!isDefaultCorpus && files.length < EXPECTED_DEFAULT_COUNT) {
    errors.push(`corpus: expected at least ${EXPECTED_DEFAULT_COUNT} fixtures, got ${files.length}`);
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'mcg-npx-dryrun-'));
  try {
    const packDir = join(tempDir, 'pack');
    const execDir = join(tempDir, 'exec');
    const pkgDest = join(execDir, 'node_modules', 'mcp-cost-guard');
    const binDir = join(execDir, 'node_modules', '.bin');
    mkdirSync(packDir, { recursive: true });
    mkdirSync(pkgDest, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    const packRes = runCmd('npm', ['pack', '--json', '--loglevel=error', '--pack-destination', packDir], { cwd: root });
    if (packRes.status !== 0) {
      throw new Error(`npm pack failed: ${packRes.stderr || packRes.stdout}`);
    }
    const packInfo = JSON.parse(packRes.stdout);
    const packEntries = Array.isArray(packInfo)
      ? packInfo
      : packInfo && typeof packInfo === 'object'
        ? Object.values(packInfo)
        : [];
    if (packEntries.length === 0 || !packEntries[0] || typeof packEntries[0] !== 'object') {
      throw new Error('npm pack --json returned empty manifest');
    }
    const manifest = packEntries[0];
    const expectedTgz = `mcp-cost-guard-${pkg.version}.tgz`;
    const tarballName = manifest.filename;
    if (tarballName !== expectedTgz) {
      errors.push(`tarball: expected ${expectedTgz}, got ${tarballName}`);
    }
    const tarballFiles = (manifest.files ?? []).map((f) => f.path).sort(asciiCompare);
    for (const req of REQUIRED_FILES) {
      if (!tarballFiles.includes(req)) {
        errors.push(`tarball: missing required file ${req}`);
      }
    }
    for (const f of tarballFiles) {
      if (FORBIDDEN_PREFIXES.some((prefix) => f === prefix || f.startsWith(prefix))) {
        errors.push(`tarball: forbidden internal/dev file leaked (${f})`);
      }
    }

    const tgzPath = join(packDir, tarballName);
    const untar = runCmd('tar', ['-xzf', tgzPath, '-C', pkgDest, '--strip-components=1']);
    if (untar.status !== 0) {
      throw new Error(`tar extraction failed: ${untar.stderr}`);
    }

    const unpackedBin = join(pkgDest, 'bin', 'mcp-cost-guard.mjs');
    chmodSync(unpackedBin, 0o755);
    const shimBin = join(binDir, 'mcp-cost-guard');
    symlinkSync('../mcp-cost-guard/bin/mcp-cost-guard.mjs', shimBin);

    // 1. Real npx --no-install shim checks + Fail-Closed exit codes (0/1/2).
    let npxShimVerified = true;
    const verRes = runCmd('npx', ['--no-install', 'mcp-cost-guard', '--version'], { cwd: execDir });
    if (verRes.status !== 0 || verRes.stdout.trim() !== pkg.version) {
      npxShimVerified = false;
      errors.push(`npx --version failed: status=${verRes.status} stdout="${verRes.stdout.trim()}"`);
    }
    const modelsRes = runCmd('npx', ['--no-install', 'mcp-cost-guard', 'models'], { cwd: execDir });
    if (modelsRes.status !== 0 || !modelsRes.stdout.includes('claude-sonnet-5.6')) {
      npxShimVerified = false;
      errors.push(`npx models failed: status=${modelsRes.status}`);
    }

    const stdinInput = JSON.stringify({
      tools: [{ name: 'ping', description: 'Check health', inputSchema: { type: 'object', properties: {} } }],
    });
    const stdinOk = runCmd(process.execPath, [shimBin, 'audit', '-', '--no-color'], { cwd: execDir, input: stdinInput });
    if (stdinOk.status !== 0) {
      errors.push(`stdin audit expected exit 0, got ${stdinOk.status}`);
    }
    const overBudget = runCmd(process.execPath, [shimBin, 'audit', '-', '--max-monthly', '0.0001', '--no-color'], {
      cwd: execDir,
      input: stdinInput,
    });
    if (overBudget.status !== 1) {
      errors.push(`fail-closed --max-monthly expected exit 1, got ${overBudget.status}`);
    }
    const badJson = runCmd(process.execPath, [shimBin, 'audit', '-', '--no-color'], { cwd: execDir, input: '{broken' });
    if (badJson.status !== 2) {
      errors.push(`malformed JSON expected exit 2, got ${badJson.status}`);
    }

    // 2. Two full passes over the corpus for 100% reproducibility.
    const pass1 = runCorpusPass(shimBin, files, opts.model);
    const pass2 = runCorpusPass(shimBin, files, opts.model);
    errors.push(...pass1.errors, ...pass2.errors);
    const reproMatches = pass1.entries.length > 0 && pass1.digest === pass2.digest;
    const reproducibilityPct = reproMatches ? 100 : 0;
    if (!reproMatches) {
      errors.push(`reproducibility: pass1 digest ${pass1.digest} !== pass2 digest ${pass2.digest}`);
    }

    // 3. Exact parity against scripts/bench-corpus.mjs on the same corpus.
    let coreParityMatches = 0;
    const benchArgs = [join(root, 'scripts', 'bench-corpus.mjs'), '--corpus', opts.corpus, '--model', opts.model];
    if (isDefaultCorpus) benchArgs.push('--check');
    const benchRes = runCmd(process.execPath, benchArgs, { cwd: root });
    if (benchRes.status !== 0) {
      errors.push(`bench-corpus parity run failed (status=${benchRes.status}): ${benchRes.stderr.trim()}`);
    } else {
      const benchData = JSON.parse(benchRes.stdout);
      const benchById = new Map((benchData.entries ?? []).map((e) => [e.id, e]));
      for (const e of pass1.entries) {
        const b = benchById.get(e.id);
        if (!b) {
          errors.push(`parity: fixture ${e.id} missing from bench-corpus output`);
          continue;
        }
        const ok =
          e.tools_count === b.tools_count &&
          e.schema_tokens === b.schema_tokens &&
          e.monthly_usd_uncached === b.monthly_usd_uncached &&
          e.monthly_usd_cached_90 === b.monthly_usd_cached_90 &&
          e.findings_count === b.findings_count;
        if (ok) {
          coreParityMatches++;
        } else {
          errors.push(`parity mismatch on ${e.id}: npx=${JSON.stringify(e)} vs bench=${JSON.stringify(b)}`);
        }
      }
    }
    const coreParityPct =
      pass1.entries.length > 0 ? Math.round((coreParityMatches / pass1.entries.length) * 10000) / 100 : 0;
    if (coreParityPct !== 100) {
      errors.push(`parity: expected 100% core parity, got ${coreParityPct}%`);
    }

    const payload = {
      schema_version: 1,
      package_version: pkg.version,
      model: opts.model,
      tarball: tarballName,
      tarball_files: tarballFiles,
      npx_shim_verified: npxShimVerified,
      fixture_count: pass1.entries.length,
      reproducibility_pct: reproducibilityPct,
      core_parity_pct: coreParityPct,
      digest_sha256: pass1.digest,
      check_passed: errors.length === 0,
      entries: pass1.entries,
    };

    const output = opts.format === 'table' ? renderTable(payload) : JSON.stringify(payload, null, 2) + '\n';
    if (opts.check && errors.length > 0) {
      process.stderr.write(`npx dry-run FAILED (${errors.length} issue(s)):\n`);
      for (const e of errors) process.stderr.write(`  - ${e}\n`);
      process.exit(1);
    }
    process.stdout.write(output);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main();

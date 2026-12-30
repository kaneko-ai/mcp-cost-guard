#!/usr/bin/env node
/**
 * Non-ASCII / CJK OSS hygiene gate (`sakoku` rule).
 * Scans packages/, English OSS markdown/text files, and live built CLI outputs.
 *
 * Zero tolerance: Hiragana, Katakana, CJK Ideographs, CJK punctuation, Fullwidth
 * forms, and Hangul in any scanned file or CLI output.
 *
 * Strict 7-bit ASCII: README.md, AGENT_DOCS.md, llms.txt, public/llms.txt,
 * packages/cli/src/docs.ts, docs/*.md, and CLI --help / models / docs outputs.
 *
 * Explicit minimal allowlist ONLY for existing formula/report typography symbols.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const FORBIDDEN_SCRIPT_RE =
  /[\u1100-\u11FF\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF01-\uFF64\uFF65-\uFF9F\uFFE0-\uFFEE]/;

const FILE_SYMBOL_ALLOWLIST = new Map([
  ['packages/cli/src/cli.ts', new Set(['\u00b7', '\u00d7', '\u2192'])],
  ['packages/core/src/audit.ts', new Set(['\u03a3', '\u2192', '\u00d7', '\u2212'])],
  ['packages/core/src/security.ts', new Set(['\u2026', '\u2014'])],
]);

const CLI_AUDIT_SYMBOL_ALLOWLIST = new Set(['\u00b7', '\u00d7', '\u2192', '\u03a3', '\u2212', '\u2026', '\u2014']);

const ROOT_ENGLISH_FILES = [
  'README.md',
  'AGENT_DOCS.md',
  'llms.txt',
  'public/llms.txt',
];

const TEXT_EXT_RE = /\.(ts|js|mjs|cjs|json|md|txt)$/i;

function parseArgs(argv) {
  let rootDir = process.cwd();
  let skipCli = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) rootDir = resolve(argv[++i]);
    else if (a.startsWith('--root=')) rootDir = resolve(a.slice('--root='.length));
    else if (a === '--skip-cli') skipCli = true;
    else throw new Error(`Unknown flag: ${a}`);
  }
  return { rootDir, skipCli };
}

function collectFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'assets') continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) collectFiles(full, out);
    else if (TEXT_EXT_RE.test(e.name)) out.push(full);
  }
  return out;
}

function toRelPosix(rootDir, absPath) {
  return relative(rootDir, absPath).split(sep).join('/');
}

function formatCodePoint(ch) {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

function scanText(label, text, allowSet, hits) {
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let col = 0;
    for (const ch of line) {
      col++;
      const cp = ch.codePointAt(0) ?? 0;
      if (cp <= 0x7f) continue;
      if (FORBIDDEN_SCRIPT_RE.test(ch)) {
        hits.push(`${label}:${li + 1}:${col} [cjk-fullwidth] ${formatCodePoint(ch)}`);
      } else if (!allowSet || !allowSet.has(ch)) {
        hits.push(`${label}:${li + 1}:${col} [non-ascii] ${formatCodePoint(ch)}`);
      }
    }
  }
}

function main() {
  const { rootDir, skipCli } = parseArgs(process.argv.slice(2));
  const files = new Set();

  for (const f of collectFiles(join(rootDir, 'packages'))) files.add(f);
  for (const f of collectFiles(join(rootDir, 'docs'))) files.add(f);
  for (const rel of ROOT_ENGLISH_FILES) {
    const abs = join(rootDir, rel);
    if (existsSync(abs)) files.add(abs);
  }

  const hits = [];
  let scannedFiles = 0;
  for (const abs of [...files].sort()) {
    const rel = toRelPosix(rootDir, abs);
    const allow = FILE_SYMBOL_ALLOWLIST.get(rel) ?? null;
    scanText(rel, readFileSync(abs, 'utf8'), allow, hits);
    scannedFiles++;
  }

  let cliChecks = 0;
  const binPath = join(rootDir, 'bin', 'mcp-cost-guard.mjs');
  if (!skipCli && existsSync(binPath)) {
    const commands = [
      { label: 'cli:--help', args: ['--help'], allow: null },
      { label: 'cli:models', args: ['models'], allow: null },
      { label: 'cli:docs', args: ['docs'], allow: null },
      { label: 'cli:docs --list', args: ['docs', '--list'], allow: null },
      { label: 'cli:docs pricing', args: ['docs', 'pricing'], allow: null },
      { label: 'cli:docs ci', args: ['docs', 'ci'], allow: null },
    ];
    const ex = join(rootDir, 'examples', 'bloated-40.json');
    if (existsSync(ex)) {
      commands.push({
        label: 'cli:audit examples/bloated-40.json',
        args: ['audit', ex, '--no-color'],
        allow: CLI_AUDIT_SYMBOL_ALLOWLIST,
      });
    }
    for (const c of commands) {
      const r = spawnSync(process.execPath, [binPath, ...c.args], { cwd: rootDir, encoding: 'utf8' });
      if (r.status !== 0) {
        hits.push(`${c.label}: unexpected exit status ${r.status}`);
        continue;
      }
      scanText(c.label, r.stdout + r.stderr, c.allow, hits);
      cliChecks++;
    }
  }

  if (hits.length > 0) {
    console.error(`ASCII OSS check FAILED: ${hits.length} hit(s)`);
    for (const h of hits) console.error('  ' + h);
    process.exit(1);
  }
  console.log(`ASCII OSS check passed: 0 hits across ${scannedFiles} files and ${cliChecks} CLI outputs.`);
}

main();

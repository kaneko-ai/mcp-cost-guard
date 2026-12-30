import { readFileSync } from 'node:fs';
import {
  audit,
  defaultData,
  evaluateMonthlyBudget,
  formatInt,
  formatUsd,
  type AuditReport,
  type Severity,
} from '../../core/src/index';
import { DOCS, findDocs, getDoc, renderOfflineDocsOverview } from './docs';

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : '0.0.0-dev';

export interface CliIO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  readFile: (path: string) => string;
  readStdin: () => string;
  isTTY: boolean;
}

const HELP = `mcp-cost-guard ${VERSION}
Estimate the per-request token overhead, monthly API cost, overlap and static
security risks of an MCP server config. Runs fully offline.

Usage
  mcp-cost-guard audit <file|-> [options]
  mcp-cost-guard models
  mcp-cost-guard docs [--list | <topic> | find <query> | cat <topic>]
  mcp-cost-guard <command> --help
  mcp-cost-guard --help | --version

Audit options
  --model <key>          pricing row to use (default: claude-sonnet-5.6; see "models")
  --requests <n>         API requests per day carrying the tool list (default: 200)
  --days <n>             billing days per month (default: 30)
  --cache <0..1>         prompt-cache hit rate on tool schemas (default: 0)
  --json                 machine-readable report on stdout
  --fail-on <severity>   exit 1 if any finding >= high|medium|low
  --max-monthly <usd>    exit 1 if monthly estimate > budget (Fail-Closed pico-USD)
  --no-color             disable ANSI colours

Exit codes
  0  success (no finding >= --fail-on and within --max-monthly)
  1  gate failed (--fail-on triggered or --max-monthly Fail-Closed denial)
  2  usage error, invalid flag, unreadable file, or unparseable JSON

Fail-closed
  Budget checks use exact integer pico-USD (1 USD = 1e12 pico-USD) and deny on
  limit + 1 token, unknown/spoofed models, negative/NaN/Infinity tokens, corrupted
  pricing tables, and invalid budgets. See: mcp-cost-guard docs cat fail-closed

Docs topics: ${DOCS.map((d) => d.id).join(', ')}
`;

const AUDIT_HELP = `Usage: mcp-cost-guard audit <file|-> [options]

Options:
  --model <key>          pricing row to use (default: claude-sonnet-5.6)
  --requests <n>         API requests per day (default: 200)
  --days <n>             billing days per month (default: 30)
  --cache <0..1>         prompt-cache hit rate (default: 0)
  --json                 machine-readable JSON report on stdout
  --fail-on <severity>   exit 1 if any finding >= high|medium|low
  --max-monthly <usd>    exit 1 if monthly cost > budget (Fail-Closed pico-USD)
  --no-color             disable ANSI colours
  -h, --help             show this help and exit 0

Exit codes: 0 ok | 1 gate failed | 2 usage/read/parse error
See also: mcp-cost-guard docs cat fail-closed
`;

const MODELS_HELP = `Usage: mcp-cost-guard models

Lists bundled model keys, provider, input/cached/output USD per 1M tokens,
fetched_at date, verification_status (verified | needs_human_verification),
and official source_url.

Exit codes: 0 ok | 2 usage error
See also: mcp-cost-guard docs cat pricing
`;

const DOCS_HELP = `Usage: mcp-cost-guard docs [--list | <topic> | find <query> | cat <topic>]

Subcommands:
  (no args)              print full offline CLI reference (commands, flags, exit codes, 2027-01-12 rules, CI)
  --list, list           list all built-in offline documentation topics
  <topic>                print a topic in full (shorthand for "docs cat <topic>")
  find <query>           search topics by keyword
  cat <topic>            print a topic in full
  -h, --help             show this help and exit 0

Topics: ${DOCS.map((d) => d.id).join(', ')}
Exit codes: 0 ok | 2 unknown subcommand or topic
`;

const SEV_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1, info: 0 };

class UsageError extends Error {}

interface AuditArgs {
  file: string;
  model?: string;
  requests?: number;
  days?: number;
  cache?: number;
  json: boolean;
  failOn?: Severity;
  maxMonthly?: number;
  color: boolean;
}

export const DEFAULT_MODEL = 'claude-sonnet-5.6';

function parseNumber(flag: string, v: string | undefined): number {
  if (v === undefined || v.trim() === '') throw new UsageError(`${flag} needs a value`);
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || Object.is(n, -0)) throw new UsageError(`${flag} must be a non-negative number, got "${v}"`);
  return n;
}

export function parseAuditArgs(argv: string[], isTTY: boolean): AuditArgs {
  const a: AuditArgs = { file: '', model: DEFAULT_MODEL, json: false, color: isTTY && !process.env.NO_COLOR };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    const [flag, inline] = t.startsWith('--') && t.includes('=') ? [t.slice(0, t.indexOf('=')), t.slice(t.indexOf('=') + 1)] : [t, undefined];
    const next = () => (inline !== undefined ? inline : argv[++i]);
    switch (flag) {
      case '--model': a.model = next(); if (!a.model) throw new UsageError('--model needs a value'); break;
      case '--requests': a.requests = parseNumber(flag, next()); break;
      case '--days': a.days = parseNumber(flag, next()); break;
      case '--cache': {
        a.cache = parseNumber(flag, next());
        if (a.cache > 1) throw new UsageError('--cache is a fraction between 0 and 1 (e.g. 0.8)');
        break;
      }
      case '--json': a.json = true; break;
      case '--no-color': a.color = false; break;
      case '--fail-on': {
        const v = next();
        if (v !== 'high' && v !== 'medium' && v !== 'low') throw new UsageError('--fail-on must be high, medium or low');
        a.failOn = v;
        break;
      }
      case '--max-monthly': a.maxMonthly = parseNumber(flag, next()); break;
      default:
        if (t.startsWith('-') && t !== '-') throw new UsageError(`unknown option ${t}`);
        if (a.file) throw new UsageError(`unexpected argument ${t}`);
        a.file = t;
    }
  }
  if (!a.file) throw new UsageError('audit needs a file path (or "-" for stdin)');
  if (a.model && !defaultData.pricing.models.some((m) => m.key === a.model)) {
    throw new UsageError(`unknown model "${a.model}". Run "mcp-cost-guard models" for the list.`);
  }
  return a;
}

function paint(on: boolean) {
  const w = (code: string) => (s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { bold: w('1'), dim: w('2'), red: w('31'), yellow: w('33'), blue: w('34') };
}

export function renderText(r: AuditReport, color: boolean): string {
  const c = paint(color);
  const out: string[] = [];
  const cost = r.cost!;
  out.push(c.bold('MCP Cost Guard report'));
  out.push(
    `${r.totals.activeServers}/${r.totals.servers} active servers · ${formatInt(r.totals.tools)} tools · ${formatInt(
      r.totals.overheadTokens,
    )} tokens added to every request`,
  );
  out.push('');
  out.push(`${c.bold('Monthly tool-schema cost:')} ${c.bold(formatUsd(cost.monthlyUsd))}  (${cost.model})`);
  out.push(
    c.dim(
      `  ${formatInt(r.options.requestsPerDay)} requests/day × ${r.options.daysPerMonth} days, ${Math.round(r.options.cacheHitRate * 100)}% cache hits, ` +
        `price read ${cost.fetched_at} from ${cost.source_url}`,
    ),
  );
  if (cost.monthlyRedundantUsd > 0) out.push(`  of which overlapping servers: ${formatUsd(cost.monthlyRedundantUsd)}`);
  out.push('');
  out.push(c.bold('Servers'));
  const sorted = [...r.sizes].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
  const w = Math.min(32, Math.max(6, ...sorted.map((z) => z.name.length)));
  for (const z of sorted) {
    const basis = z.basis === 'exact-tools' ? 'exact' : 'est. ';
    out.push(
      `  ${z.name.slice(0, w).padEnd(w)}  ${basis}  ${String(z.tools).padStart(4)} tools  ${formatInt(z.tokens).padStart(8)} tok${
        z.disabled ? c.dim('  (disabled)') : ''
      }`,
    );
  }
  if (r.redundancy.groups.length) {
    out.push('');
    out.push(c.bold('Overlap'));
    for (const g of r.redundancy.groups) {
      out.push(`  ${g.kind.padEnd(20)} ${g.key}: ${g.servers.join(', ')}${g.removable.length ? ` → consider removing ${g.removable.join(', ')}` : ''}`);
    }
  }
  out.push('');
  out.push(c.bold(`Findings (${r.severityCounts.high} high, ${r.severityCounts.medium} medium, ${r.severityCounts.low} low)`));
  if (!r.findings.length) out.push('  none');
  for (const f of r.findings) {
    const tag = f.severity === 'high' ? c.red('HIGH  ') : f.severity === 'medium' ? c.yellow('MEDIUM') : c.blue(f.severity.toUpperCase().padEnd(6));
    out.push(`  ${tag} ${f.ruleId} [${f.server}] ${f.title}`);
    if (f.evidence) out.push(c.dim(`         ${f.evidence}`));
    out.push(c.dim(`         fix: ${f.fix}`));
  }
  out.push('');
  out.push(c.bold('How this was calculated'));
  for (const s of r.formula) out.push(`  ${s.label.padEnd(36)} ${s.value.padStart(16)}   ${c.dim(s.expression)}`);
  return out.join('\n') + '\n';
}

function cmdModels(argv: string[], io: CliIO): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    io.stdout(MODELS_HELP);
    return 0;
  }
  io.stdout('key                  provider   input/1M  cached/1M  output/1M  read        status                    source\n');
  for (const m of defaultData.pricing.models) {
    io.stdout(
      `${m.key.padEnd(20)} ${m.provider.padEnd(10)} ${('$' + m.input_per_1m_usd).padStart(8)}  ${(m.cached_input_per_1m_usd === null ? '-' : '$' + m.cached_input_per_1m_usd).padStart(9)}  ${('$' + m.output_per_1m_usd).padStart(9)}  ${m.fetched_at}  ${m.verification_status.padEnd(24)}  ${m.source_url}\n`,
    );
  }
  return 0;
}

function cmdDocs(argv: string[], io: CliIO): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    io.stdout(DOCS_HELP);
    return 0;
  }
  const [sub, ...rest] = argv;
  if (!sub) {
    io.stdout(renderOfflineDocsOverview(VERSION));
    return 0;
  }
  if (sub === 'list' || sub === '--list') {
    for (const d of DOCS) io.stdout(`${d.id.padEnd(12)} ${d.title}\n`);
    io.stdout('\nmcp-cost-guard docs <topic>   |   mcp-cost-guard docs cat <topic>   |   mcp-cost-guard docs find <query>\n');
    return 0;
  }
  if (sub === 'find') {
    const q = rest.join(' ');
    if (!q) throw new UsageError('docs find needs a query');
    const hits = findDocs(q);
    if (!hits.length) {
      io.stdout(`no topics match "${q}"\n`);
      return 0;
    }
    for (const d of hits) io.stdout(`${d.id.padEnd(12)} ${d.title}\n`);
    return 0;
  }
  if (sub === 'cat') {
    const d = rest[0] ? getDoc(rest[0]) : undefined;
    if (!d) throw new UsageError(`unknown topic "${rest[0] ?? ''}". Topics: ${DOCS.map((x) => x.id).join(', ')}`);
    io.stdout(`${d.title}\n${'='.repeat(d.title.length)}\n\n${d.body}\n`);
    return 0;
  }
  if (rest.length === 0) {
    const direct = getDoc(sub);
    if (direct) {
      io.stdout(`${direct.title}\n${'='.repeat(direct.title.length)}\n\n${direct.body}\n`);
      return 0;
    }
  }
  throw new UsageError(`unknown docs subcommand "${sub}" (use --list, <topic>, find or cat)`);
}

function cmdAudit(argv: string[], io: CliIO): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    io.stdout(AUDIT_HELP);
    return 0;
  }
  const a = parseAuditArgs(argv, io.isTTY);
  let text: string;
  try {
    text = a.file === '-' ? io.readStdin() : io.readFile(a.file);
  } catch (e) {
    io.stderr(`error: cannot read ${a.file}: ${(e as Error).message}\n`);
    return 2;
  }
  const r = audit(text, { modelKey: a.model, requestsPerDay: a.requests, daysPerMonth: a.days, cacheHitRate: a.cache }, defaultData);
  if (!r.parse.ok) {
    const e = r.parse.errors[0];
    io.stderr(`error: ${e.message}${e.line ? ` (line ${e.line}, column ${e.column})` : ''}\n`);
    return 2;
  }
  if (a.json) {
    const { parse, ...rest } = r;
    io.stdout(JSON.stringify({ tool: 'mcp-cost-guard', version: VERSION, format: parse.format, warnings: parse.warnings, ...rest }, null, 2) + '\n');
  } else {
    for (const w of r.parse.warnings) io.stderr(`warning: ${w.message}\n`);
    io.stdout(renderText(r, a.color));
  }
  let code = 0;
  if (a.failOn && r.findings.some((f) => SEV_RANK[f.severity] >= SEV_RANK[a.failOn!])) code = 1;
  if (a.maxMonthly !== undefined) {
    const budgetCheck = evaluateMonthlyBudget(r, a.maxMonthly, defaultData.pricing);
    if (!budgetCheck.allowed) {
      const monthly = r.cost ? formatUsd(r.cost.monthlyUsd) : 'unknown';
      io.stderr(`budget exceeded (${budgetCheck.reason}): ${monthly} vs ${formatUsd(a.maxMonthly)} per month (${budgetCheck.detail})\n`);
      code = 1;
    }
  }
  return code;
}

export function main(argv: string[], io: CliIO): number {
  const [cmd, ...rest] = argv;
  try {
    if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
      io.stdout(HELP);
      return 0;
    }
    if (cmd === '--version' || cmd === '-v') {
      io.stdout(`${VERSION}\n`);
      return 0;
    }
    if (cmd === 'audit') return cmdAudit(rest, io);
    if (cmd === 'models') return cmdModels(rest, io);
    if (cmd === 'docs') return cmdDocs(rest, io);
    throw new UsageError(`unknown command "${cmd}"`);
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`error: ${e.message}\nRun "mcp-cost-guard --help" for usage.\n`);
      return 2;
    }
    throw e;
  }
}

export function nodeIO(): CliIO {
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    readFile: (p) => readFileSync(p, 'utf8'),
    readStdin: () => readFileSync(0, 'utf8'),
    isTTY: Boolean(process.stdout.isTTY),
  };
}

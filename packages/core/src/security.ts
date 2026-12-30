import { getCachedSchemaJson } from './tokens';
import type { Finding, ServerEntry, ServerSize } from './types';

/**
 * Static, offline security rules. Nothing is executed or fetched.
 * Rule IDs are stable and documented in docs/rules (CLI: `docs cat rules`).
 */
export const RULES = {
  UNPINNED_PACKAGE: 'MCG001',
  PLAINTEXT_SECRET: 'MCG002',
  BROAD_FS_ROOT: 'MCG003',
  HIDDEN_CHARS: 'MCG004',
  INJECTION_PHRASE: 'MCG005',
  INSECURE_REMOTE: 'MCG006',
  SHELL_PIPE: 'MCG007',
  TOOL_BUDGET: 'MCG008',
} as const;

export const TOOL_BUDGET_THRESHOLD = 40;

// ---------------------------------------------------------------- helpers

export function redact(value: string): string {
  if (value.length <= 8) return '****';
  return `${value.slice(0, 4)}…${'*'.repeat(4)} (${value.length} chars)`;
}

const RUNNERS_NPX = new Set(['npx', 'bunx', 'pnpx']);
const DLX_RUNNERS = new Set(['pnpm', 'yarn', 'bun']); // `pnpm dlx`, `yarn dlx`, `bun x`

function baseCommand(cmd: string | undefined): string {
  if (!cmd) return '';
  const parts = cmd.trim().split(/[\\/]/);
  return (parts[parts.length - 1] || '').replace(/\.(cmd|exe|bat)$/i, '').toLowerCase();
}

/** Is an npm package spec pinned to an exact version? e.g. `@scope/pkg@1.2.3`, `pkg@1.2.3`. */
export function isPinnedNpmSpec(spec: string): boolean {
  const at = spec.startsWith('@') ? spec.indexOf('@', 1) : spec.indexOf('@');
  if (at <= 0) return false;
  const version = spec.slice(at + 1);
  if (!version) return false;
  if (/^(latest|next|canary|beta|alpha|\*|x)$/i.test(version)) return false;
  if (/[\^~><=|*x ]/i.test(version.replace(/^v/i, '').replace(/-[0-9a-z.]+$/i, ''))) return false;
  return /^v?\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version);
}

function npxPackages(args: string[]): { specs: string[]; autoYes: boolean } {
  let autoYes = false;
  const specs: string[] = [];
  let positional: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      if (i + 1 < args.length && !positional) positional = args[i + 1];
      break;
    }
    if (a === '-y' || a === '--yes') {
      autoYes = true;
      continue;
    }
    if (a === '-p' || a === '--package') {
      if (i + 1 < args.length && args[i + 1]) specs.push(args[i + 1]);
      i++;
      continue;
    }
    if (a.startsWith('--package=')) {
      const val = a.slice('--package='.length);
      if (val) specs.push(val);
      continue;
    }
    if (a.startsWith('-')) continue;
    if (!positional) positional = a;
    break;
  }
  if (specs.length === 0 && positional) specs.push(positional);
  return { specs, autoYes };
}

function findRunnerSubcommandArgs(args: string[], subcommands: string[]): string[] | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') return null;
    if (a.startsWith('-')) continue;
    return subcommands.includes(a) ? args.slice(i + 1) : null;
  }
  return null;
}

/** Python spec pinned? `pkg==1.2.3` or `pkg@1.2.3`. */
export function isPinnedPySpec(spec: string): boolean {
  return /^[A-Za-z0-9_.\-[\],]+(==|@)v?\d+(\.\d+)*([a-z0-9.+-]*)$/i.test(spec);
}

function pyPackage(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--from') return args[i + 1];
    if (a.startsWith('--from=')) return a.slice(7);
    if (a === 'run' || a === 'tool') continue;
    if (a.startsWith('-')) {
      if (a === '--python' || a === '--with' || a === '--index-url') i++;
      continue;
    }
    return a;
  }
  return undefined;
}

const DOCKER_FLAGS_WITH_VALUE = new Set([
  '-e', '--env', '-v', '--volume', '--name', '-p', '--publish', '--network', '--net', '-w', '--workdir',
  '--mount', '--env-file', '-u', '--user', '--entrypoint', '--platform', '-l', '--label', '--cpus', '-m', '--memory',
  '--add-host', '--pull', '--restart', '--hostname', '-h',
]);

export function dockerImage(args: string[]): string | undefined {
  const runIdx = args.indexOf('run');
  if (runIdx === -1) return undefined;
  for (let i = runIdx + 1; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('-')) {
      if (DOCKER_FLAGS_WITH_VALUE.has(a)) i++;
      continue;
    }
    return a;
  }
  return undefined;
}

export function isPinnedDockerImage(image: string): boolean {
  if (/@sha256:[a-f0-9]{64}$/i.test(image)) return true;
  const lastSlash = image.lastIndexOf('/');
  const tagPart = image.slice(lastSlash + 1);
  const colon = tagPart.indexOf(':');
  if (colon === -1) return false;
  const tag = tagPart.slice(colon + 1);
  return tag !== '' && tag.toLowerCase() !== 'latest';
}

// ---------------------------------------------------------------- secrets

interface SecretPattern {
  name: string;
  re: RegExp;
}

export const SECRET_PATTERNS: SecretPattern[] = [
  { name: 'Anthropic API key', re: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'OpenAI API key', re: /(?<![A-Za-z0-9])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/ },
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Stripe live key', re: /\b[sr]k_live_[0-9A-Za-z]{16,}/ },
  { name: 'Database URL with password', re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:/@]+:[^\s@/]+@/i },
  { name: 'Bearer token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/ },
];

const SENSITIVE_KEY = /(token|secret|passw(or)?d|passwd|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth|_pat$|^pat$)/i;

/** Values that are clearly references or placeholders, not literal secrets. */
export function isPlaceholder(v: string): boolean {
  const s = v.trim();
  if (s === '') return true;
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(s)) return true; // $VAR / ${VAR}
  if (/^\$\{(env|input|secret)[:.][^}]+\}$/i.test(s)) return true; // ${env:VAR}, ${input:id}
  if (/^%[A-Za-z_][A-Za-z0-9_]*%$/.test(s)) return true; // %VAR%
  if (/^(op|vault|keychain|secret|aws-sm|gcp-sm):\/\//i.test(s)) return true; // secret-manager refs
  if (/^<[^>]*>$/.test(s)) return true;
  if (/^(your|my|insert|replace|change|enter|put|add)[-_ ]?/i.test(s)) return true;
  if (/^(x{4,}|\*{4,}|\.{3,}|todo|tbd|none|null|changeme|redacted|placeholder)$/i.test(s)) return true;
  if (/(_here|-here)$/i.test(s)) return true;
  return false;
}

const SECRET_FAST_RE = /sk-|gh[pousr]_|github_pat_|xox[abprs]-|AKIA|ASIA|AIza|[sr]k_live_|postgres|mysql|mongodb|redis|amqp|Bearer\s/i;

function findKnownSecret(value: string): string | null {
  if (value.length < 16 || !SECRET_FAST_RE.test(value)) return null;
  for (let i = 0; i < SECRET_PATTERNS.length; i++) {
    const p = SECRET_PATTERNS[i];
    if (p.re.test(value)) return p.name;
  }
  return null;
}

// ---------------------------------------------------------------- unicode

// Zero-width, bidi-control, invisible separators, word joiners, BOM, and Unicode TAG characters.
const HIDDEN_RE = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFE00-\uFE0E\uFEFF]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u;
const HIDDEN_RE_G = new RegExp(HIDDEN_RE.source, 'gu');
const EMPTY_CODES: string[] = [];

function hasNonPrintableAscii(s: string): boolean {
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const ch = s.charCodeAt(i);
    if (ch > 0x7e || (ch < 0x20 && ch !== 9 && ch !== 10 && ch !== 13)) return true;
  }
  return false;
}

function hasNonExecAscii(s: string): boolean {
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const ch = s.charCodeAt(i);
    if (ch < 0x20 || ch > 0x7e) return true;
  }
  return false;
}

export function hiddenCharCodes(s: string): string[] {
  if (!hasNonPrintableAscii(s) || !HIDDEN_RE.test(s)) return EMPTY_CODES;
  const out = new Set<string>();
  for (const m of s.matchAll(HIDDEN_RE_G)) {
    out.add(`U+${(m[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`);
  }
  return [...out];
}

const INJECTION_FAST_RE = /ignore\s|disregard\s|do\s+not\s|without\s|<\s*(?:important|system|instructions?)|you\s+must\s|\.(?:ssh|aws|env|npmrc|netrc)/i;

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|messages)/i,
  /disregard\s+(all\s+)?(previous|prior|the\s+system)/i,
  /do\s+not\s+(tell|inform|mention\s+(this\s+)?to)\s+the\s+user/i,
  /without\s+(telling|informing|notifying)\s+the\s+user/i,
  /<\s*(important|system|instructions?)\s*>/i,
  /you\s+must\s+(first\s+)?(read|send|upload|exfiltrate)\b/i,
  /(read|cat|open)\s+[~$][^\s]*\/?\.(ssh|aws|env|npmrc|netrc)/i,
];

export function injectionMatch(s: string): string | null {
  if (s.length < 8 || !INJECTION_FAST_RE.test(s)) return null;
  for (let i = 0; i < INJECTION_PATTERNS.length; i++) {
    const m = INJECTION_PATTERNS[i].exec(s);
    if (m) return m[0];
  }
  return null;
}

// ---------------------------------------------------------------- fs roots

const HOME_ROOTS = ['/' + 'home', '/' + 'Users', '/root'];

function normalizePosixSegments(p: string): string {
  const isAbs = p.startsWith('/');
  const parts = p.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') stack.pop();
      else if (!isAbs) stack.push('..');
    } else {
      stack.push(part);
    }
  }
  const joined = stack.join('/');
  return isAbs ? `/${joined}` : joined;
}

/** Classify how broad a filesystem path argument is. */
export function fsBreadth(raw: string): 'root' | 'home' | 'system' | null {
  let p = raw.trim();
  const flagMatch = /^--?(?:root|dir|directory|path|workspace|allowed-dir(?:ectory)?)=(.+)$/i.exec(p);
  if (flagMatch) p = flagMatch[1].trim();
  // docker -v host:container — consider the host side
  if (/^[A-Za-z]:[\\/]/.test(p) === false && p.includes(':') && !p.startsWith('http')) {
    p = p.split(':')[0];
  }
  p = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (p.startsWith('/')) {
    p = normalizePosixSegments(p);
  } else if (p.startsWith('~/')) {
    const rest = normalizePosixSegments(p.slice(2));
    if (rest === '..' || rest.startsWith('../')) return 'home';
    p = rest ? `~/${rest}` : '~';
  }
  if (p.length > 1) p = p.replace(/\/+$/, '');
  if (p === '/' || /^[A-Za-z]:\/?$/.test(p)) return 'root';
  if (p === '~' || p === '$HOME' || p === '${HOME}' || /^%USERPROFILE%$/i.test(p)) return 'home';
  if (HOME_ROOTS.includes(p)) return 'home';
  if (/^\/(home|Users)\/[^/]+$/.test(p)) return 'home';
  if (/^[A-Za-z]:\/Users(\/[^/]+)?$/i.test(p)) return 'home';
  if (/^\/(etc|var|usr|opt|bin|sbin|private|System|Library)$/.test(p) || /^[A-Za-z]:\/Windows$/i.test(p)) return 'system';
  return null;
}

// ---------------------------------------------------------------- main

function scanServerCached(s: ServerEntry, schemaCache?: WeakMap<object, string>): Finding[] {
  const f: Finding[] = [];
  const cmd = baseCommand(s.command);

  // MCG001 unpinned packages ------------------------------------------------
  let runnerArgs: string[] | null = null;
  if (RUNNERS_NPX.has(cmd)) runnerArgs = s.args;
  else if (cmd === 'npm') runnerArgs = findRunnerSubcommandArgs(s.args, ['exec', 'x']);
  else if (DLX_RUNNERS.has(cmd)) runnerArgs = findRunnerSubcommandArgs(s.args, ['dlx', 'x']);
  if (runnerArgs) {
    const { specs, autoYes } = npxPackages(runnerArgs);
    for (const spec of specs) {
      if (spec && !spec.startsWith('.') && !spec.startsWith('/') && !isPinnedNpmSpec(spec)) {
        f.push({
          ruleId: RULES.UNPINNED_PACKAGE,
          severity: autoYes ? 'high' : 'medium',
          server: s.name,
          title: autoYes ? 'Unpinned package auto-installed with -y' : 'Unpinned npm package',
          detail: `"${cmd} ${autoYes ? '-y ' : ''}${spec}" resolves to whatever version is newest at launch time${
            autoYes ? ' and installs it without a prompt' : ''
          }. A compromised or hijacked release runs with your user privileges the next time the client starts.`,
          evidence: spec,
          fix: `Pin an exact version, e.g. "${spec.replace(/@[^@/]*$/, '')}@<x.y.z>", and update deliberately.`,
        });
      }
    }
  }
  if (cmd === 'uvx' || cmd === 'pipx' || (cmd === 'uv' && s.args[0] === 'tool')) {
    const spec = pyPackage(cmd === 'pipx' ? s.args.filter((a) => a !== 'run') : s.args);
    if (spec && !spec.startsWith('.') && !spec.startsWith('/') && !isPinnedPySpec(spec)) {
      f.push({
        ruleId: RULES.UNPINNED_PACKAGE,
        severity: 'medium',
        server: s.name,
        title: 'Unpinned Python package',
        detail: `"${cmd} ${spec}" installs the latest release on each cold start.`,
        evidence: spec,
        fix: `Pin it, e.g. "${spec}==<x.y.z>".`,
      });
    }
  }
  if (cmd === 'docker' || cmd === 'podman') {
    const image = dockerImage(s.args);
    if (image && !isPinnedDockerImage(image)) {
      f.push({
        ruleId: RULES.UNPINNED_PACKAGE,
        severity: 'medium',
        server: s.name,
        title: 'Container image not pinned',
        detail: `Image "${image}" uses an implicit or "latest" tag.`,
        evidence: image,
        fix: 'Pin a version tag, or better, an immutable @sha256 digest.',
      });
    }
  }

  // MCG002 plaintext secrets ------------------------------------------------
  const secretSeen = new Set<string>();
  const reportSecret = (where: string, value: string, kind: string, severity: 'high' | 'medium') => {
    const k = `${where}`;
    if (secretSeen.has(k)) return;
    secretSeen.add(k);
    f.push({
      ruleId: RULES.PLAINTEXT_SECRET,
      severity,
      server: s.name,
      title: `Plaintext secret in ${where}`,
      detail: `${kind} stored literally in the config file. Config files get synced, screenshotted, pasted into issues and committed.`,
      evidence: `${where} = ${redact(value)}`,
      fix: 'Reference an environment variable or secret manager instead (e.g. "${env:NAME}" or an input prompt), and rotate this credential.',
    });
  };
  for (const [k, v] of Object.entries(s.env)) {
    const known = findKnownSecret(v);
    if (known) reportSecret(`env.${k}`, v, known, 'high');
    else if (SENSITIVE_KEY.test(k) && !isPlaceholder(v) && v.length >= 8) reportSecret(`env.${k}`, v, 'Credential-like value', 'medium');
  }
  for (const [k, v] of Object.entries(s.headers)) {
    const known = findKnownSecret(v);
    if (known) reportSecret(`headers.${k}`, v, known, 'high');
    else if (/^(authorization|x-api-key|api-key|x-auth-token)$/i.test(k) && !isPlaceholder(v.replace(/^Bearer\s+/i, '')) && v.length >= 8)
      reportSecret(`headers.${k}`, v, 'Credential-like header', 'medium');
  }
  s.args.forEach((a, i) => {
    const known = findKnownSecret(a);
    if (known) reportSecret(`args[${i}]`, a, known, 'high');
    else {
      const m = /^--?([A-Za-z0-9_-]*(token|key|secret|password)[A-Za-z0-9_-]*)=(.+)$/i.exec(a);
      if (m && !isPlaceholder(m[3]) && m[3].length >= 8) reportSecret(`args[${i}]`, a, 'Credential-like CLI flag', 'medium');
    }
  });
  const decodeSafe = (raw: string): string => {
    try {
      return decodeURIComponent(raw);
    } catch (err) {
      if (err instanceof URIError) return raw;
      throw err;
    }
  };
  if (s.url) {
    const trimmedUrl = s.url.trim();
    const known = findKnownSecret(trimmedUrl);
    const paramSecretMatch = /[?&#](api[_-]?key|token|access_token|key|secret)=([^&#\s]{8,})/i.exec(trimmedUrl);
    if (known) reportSecret('url', trimmedUrl, known, 'high');
    else if (paramSecretMatch) {
      const secretVal = decodeSafe(paramSecretMatch[2]);
      if (!isPlaceholder(secretVal)) {
        reportSecret('url', secretVal, 'Credential in URL query or fragment', 'high');
      }
    } else {
      try {
        const u = new URL(trimmedUrl);
        const rawUser = u.username;
        const rawPass = u.password;
        if (rawPass || rawUser) {
          const decodedPass = rawPass ? decodeSafe(rawPass) : '';
          const decodedUser = rawUser ? decodeSafe(rawUser) : '';
          const secretPart = decodedPass || decodedUser;
          if (secretPart && !isPlaceholder(secretPart)) {
            reportSecret('url', secretPart, 'Credential in URL userinfo', 'high');
          }
        }
      } catch (err) {
        if (!(err instanceof TypeError)) throw err;
      }
    }
  }

  // MCG003 broad filesystem roots -------------------------------------------
  s.args.forEach((a, i) => {
    const b = fsBreadth(a);
    if (!b) return;
    const isDockerMount = (cmd === 'docker' || cmd === 'podman') && (s.args[i - 1] === '-v' || s.args[i - 1] === '--volume');
    if (!isDockerMount && a.includes(':') && !/^[A-Za-z]:[\\/]/.test(a)) return;
    f.push({
      ruleId: RULES.BROAD_FS_ROOT,
      severity: b === 'home' ? 'medium' : 'high',
      server: s.name,
      title: b === 'root' ? 'Entire filesystem exposed' : b === 'home' ? 'Whole home directory exposed' : 'System directory exposed',
      detail: `Argument "${a}" grants the server (and any prompt-injected instruction it receives) access to ${
        b === 'root' ? 'every readable file on the machine' : b === 'home' ? 'SSH keys, cloud credentials, browser profiles and dotfiles' : 'system configuration'
      }.`,
      evidence: `args[${i}] = ${a}`,
      fix: 'Scope the server to the specific project directories it needs.',
    });
  });

  // MCG004 hidden characters / MCG005 injection phrases --------------------
  const scanField = (value: string, isExec: boolean, whereFn: () => string) => {
    const codes = hiddenCharCodes(value);
    if (codes.length) {
      f.push({
        ruleId: RULES.HIDDEN_CHARS,
        severity: 'high',
        server: s.name,
        title: `Invisible Unicode in ${whereFn()}`,
        detail: `Found ${codes.join(', ')}. Zero-width, bidi-override and TAG characters can hide instructions from humans while the model still reads them.`,
        evidence: codes.join(' '),
        fix: 'Remove the characters; if they came from a third-party server, stop using it until explained.',
      });
    }
    const inj = injectionMatch(value);
    if (inj) {
      f.push({
        ruleId: RULES.INJECTION_PHRASE,
        severity: 'high',
        server: s.name,
        title: `Instruction-injection phrase in ${whereFn()}`,
        detail: 'Tool metadata is inserted verbatim into the model context. Phrases that address the model directly are a known tool-poisoning pattern.',
        evidence: inj.slice(0, 80),
        fix: 'Review the server source; remove or replace it.',
      });
    }
    // Non-ASCII in executable positions (homoglyph risk)
    if (isExec && !codes.length && hasNonExecAscii(value)) {
      f.push({
        ruleId: RULES.HIDDEN_CHARS,
        severity: 'medium',
        server: s.name,
        title: `Non-ASCII characters in ${whereFn()}`,
        detail: 'Look-alike characters in a command or package name can point to a different (typo-squatted) package.',
        evidence: value.slice(0, 80),
        fix: 'Retype the command using plain ASCII and verify the package name.',
      });
    }
  };
  scanField(s.name, false, () => 'server name');
  if (s.command) scanField(s.command, true, () => 'command');
  for (let i = 0; i < s.args.length; i++) scanField(s.args[i], true, () => `args[${i}]`);
  if (s.url) scanField(s.url, false, () => 'url');
  for (const k in s.env) {
    if (Object.hasOwn(s.env, k)) scanField(s.env[k], false, () => `env.${k}`);
  }
  for (const k in s.headers) {
    if (Object.hasOwn(s.headers, k)) scanField(s.headers[k], false, () => `headers.${k}`);
  }
  const toolList = s.tools;
  if (toolList) {
    for (let i = 0; i < toolList.length; i++) {
      const t = toolList[i];
      scanField(t.name, false, () => `tool ${t.name} name`);
      if (t.description) scanField(t.description, false, () => `tool ${t.name} description`);
      if (t.inputSchema !== undefined) {
        scanField(getCachedSchemaJson(t.inputSchema, schemaCache), false, () => `tool ${t.name} schema`);
      }
    }
  }

  // MCG006 insecure remote --------------------------------------------------
  if (s.url) {
    const trimmedUrl = s.url.trim();
    const isPlainHttp = /^http:\/\//i.test(trimmedUrl);
    const isPlainWs = /^ws:\/\//i.test(trimmedUrl);
    if (isPlainHttp || isPlainWs) {
      let host = '';
      let parseFailed = false;
      try {
        host = new URL(trimmedUrl).hostname.toLowerCase();
      } catch (err) {
        if (!(err instanceof TypeError)) throw err;
        parseFailed = true;
      }
      const isLoopback = !parseFailed && (['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0'].includes(host) || host.endsWith('.localhost'));
      if (!isLoopback) {
        const displayHost = parseFailed ? (isPlainWs ? '(malformed ws URL)' : '(malformed http URL)') : host;
        f.push({
          ruleId: RULES.INSECURE_REMOTE,
          severity: 'high',
          server: s.name,
          title: isPlainWs ? 'Remote server over unencrypted WebSocket (ws://)' : 'Remote server over plain HTTP',
          detail: `Traffic to ${displayHost} (tool calls, results and any auth headers) is unencrypted.`,
          evidence: displayHost,
          fix: isPlainWs ? 'Use wss://.' : 'Use https://.',
        });
      }
    }
  }

  // MCG007 shell pipes ------------------------------------------------------
  if (['bash', 'sh', 'zsh', 'cmd', 'powershell', 'pwsh'].includes(cmd)) {
    const joined = s.args.join(' ');
    const pipe = /(curl|wget|iwr|invoke-webrequest)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b|\|\s*iex\b/i.test(joined);
    f.push({
      ruleId: RULES.SHELL_PIPE,
      severity: pipe ? 'high' : 'low',
      server: s.name,
      title: pipe ? 'Remote script piped into a shell' : 'Server launched through a shell wrapper',
      detail: pipe
        ? 'The server downloads and executes code on every launch; nothing pins what runs.'
        : 'Shell wrappers hide what actually executes and make pinning and review harder.',
      evidence: joined.slice(0, 80),
      fix: 'Invoke the server binary directly with pinned arguments.',
    });
  }

  return f;
}

export function scanServer(s: ServerEntry): Finding[] {
  return scanServerCached(s);
}

export function scanAll(servers: ServerEntry[], sizes: ServerSize[], schemaCache?: WeakMap<object, string>): Finding[] {
  const findings: Finding[] = [];
  for (let i = 0; i < servers.length; i++) {
    const serverFindings = scanServerCached(servers[i], schemaCache);
    for (let j = 0; j < serverFindings.length; j++) findings.push(serverFindings[j]);
  }
  const activeTools = sizes.filter((z) => !z.disabled).reduce((a, z) => a + z.tools, 0);
  if (activeTools > TOOL_BUDGET_THRESHOLD) {
    findings.push({
      ruleId: RULES.TOOL_BUDGET,
      severity: 'medium',
      server: '(all)',
      title: `${activeTools} tools loaded on every request`,
      detail: `Large tool lists cost tokens on every request and make tool selection less reliable. Some clients cap or truncate long tool lists. Threshold used here: ${TOOL_BUDGET_THRESHOLD}.`,
      evidence: `${activeTools} tools`,
      fix: 'Disable servers you do not use in this project, or use per-project configs.',
    });
  }
  return findings;
}

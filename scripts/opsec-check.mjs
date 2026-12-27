#!/usr/bin/env node
/**
 * OPSEC / brand-leak gate. Exits 1 if any tracked (or untracked, non-ignored) file
 * - or any commit author/message - contains personal identifiers, local paths,
 * cross-brand references, banned license identifiers, CJK text, emails, researcher IDs
 * or private keys.
 *
 * The banned tokens are stored base64-encoded so this script does not match itself.
 */
import { execSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Brand, personal and affiliation tokens (case-insensitive, base64 to avoid self-hits).
const BANNED_TOKENS = [
  'aGF5YW1paHlv', // brand 1
  'c29udG9rdQ==', // brand 2
  'c2lsaWNvbmJlbmNo', // brand 3
  'YXV0b3Rvb2wgbGFi', // brand 4 (spaced)
  'YXV0b3Rvb2xsYWI=', // brand 4 (joined)
  'YWl0b29sbGFi', // brand 4 variant
  'bW9uZXlmb3J3YXJk', // external brand 1
  'eHNlcnZlcg==', // external brand 2
  'c2l0ZS1mYWN0b3J5', // cross brand 5 (hyphen)
  'c2l0ZV9mYWN0b3J5', // cross brand 5 (underscore)
  'cGVzdC1xdW90ZQ==', // cross brand 6 (hyphen)
  'cGVzdF9xdW90ZQ==', // cross brand 6 (underscore)
  'a2FuZWtv', // personal name
  'b3JjaWQ=', // researcher id
  'dW5pdmVyc2l0eQ==', // affiliation
  'TUlUTkM=', // banned license id
].map(b64);

const BANNED_WORD_TOKENS = [
  'Ym9vdGg=', // cross brand word-boundary token
].map(b64);

const RULES = [
  ...BANNED_TOKENS.map((t) => ({ id: 'banned-token', re: new RegExp(esc(t), 'i') })),
  ...BANNED_WORD_TOKENS.map((t) => ({ id: 'banned-token', re: new RegExp(`\\b${esc(t)}\\b`, 'i') })),
  { id: 'banned-model-ref', re: new RegExp(b64('Z2VtbWE=') + '[\\s_-]*4', 'i') },
  { id: 'local-path', re: new RegExp(esc('/' + 'Users/')) },
  { id: 'local-path', re: new RegExp(esc('C:\\' + 'Users\\'), 'i') },
  { id: 'local-path', re: new RegExp(esc('/' + 'home/')) },
  { id: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/ },
  { id: 'researcher-id', re: /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/ },
  { id: 'cjk-text', re: /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/ },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'monid-secret', re: /monid_(?:live|test|sk|pk|key)_[A-Za-z0-9_-]{6,}/i }, // opsec-allow: rule-fixture
  { id: 'api-key-leak', re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:ant-|proj-|live-)[A-Za-z0-9_-]{16,}|AIzaSy[A-Za-z0-9_-]{25,}|xai-[A-Za-z0-9_-]{16,})/ }, // opsec-allow: rule-fixture
  { id: 'affiliate-shorturl', re: /\b(?:a8\.net|px\.a8\.net|amzn\.to\/|bit\.ly\/|tinyurl\.com\/|t\.co\/|hb\.afl\.rakuten)/i }, // opsec-allow: rule-fixture
  { id: 'banned-scraper', re: /\b(?:fxtwitter\.com|vxtwitter\.com|fixupx\.com)/i }, // opsec-allow: rule-fixture
  { id: 'x-post-url', re: /https?:\/\/(?:www\.|mobile\.|publish\.)?(?:x|twitter)\.com\/\S+/i }, // opsec-allow: rule-fixture
  { id: 'social-handle', re: /(?<![A-Za-z0-9._%+-])@([A-Za-z0-9_]{2,15})\b(?!(?:[/-]|\.[A-Za-z]{2,}))/ }, // opsec-allow: rule-fixture
  { id: 'named-enterprise', re: new RegExp(b64('a2V5ZW5jZQ=='), 'i') }, // opsec-allow: rule-fixture (forbidden third-party enterprise name, base64 to keep repo grep=0)
];

// Emails that are allowed because they are not personal (none by default).
const EMAIL_ALLOW = [/@example\.(com|org|net|internal|dev)\b/i];

// Explicitly allowlisted fixture-definition files for `// opsec-allow: rule-fixture` lines.
const FIXTURE_ALLOW_FILES = new Set([
  'scripts/opsec-check.mjs',
  'packages/cli/test/opsec-gate.test.ts',
  'scripts/fetch-primary-sources.mjs',
]);
const FIXTURE_ALLOW_MARKER = 'opsec-allow: rule-fixture';
const FIXTURE_EXEMPT_RULES = new Set([
  'monid-secret',
  'api-key-leak',
  'affiliate-shorturl',
  'banned-scraper',
  'x-post-url',
  'social-handle',
  'named-enterprise',
]);

// Benign code, CSS at-rule, JSDoc tag, and npm dist-tag tokens after '@'.
const HANDLE_ALLOW = new Set([
  'tailwind', 'layer', 'apply', 'media', 'keyframes', 'charset', 'import', 'supports', 'page',
  'type', 'typedef', 'param', 'returns', 'return', 'throws', 'template', 'see', 'example',
  'deprecated', 'internal', 'override', 'readonly', 'default', 'latest', 'next', 'beta',
  'alpha', 'canary', 'sha256',
]);

const SKIP_FILES = new Set(['package-lock.json']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|zip|gz|bundle|pdf)$/i;
const SYNTHETIC_PR_MERGE_RE = /^Merge [0-9a-f]{40} into [0-9a-f]{40}$/;
const GITHUB_WEB_PR_MERGE_RE = /^Merge pull request #\d+ from \S+$/;

function isMissingOrDirError(err) {
  const code = err && typeof err === 'object' ? err.code : undefined;
  return code === 'ENOENT' || code === 'EISDIR';
}

function files() {
  const out = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

function hasGitHead() {
  try {
    execSync('git rev-parse --verify HEAD', { stdio: ['ignore', 'ignore', 'ignore'] });
    return true;
  } catch (err) {
    const status = err && typeof err === 'object' ? err.status : undefined;
    if (status === 128) return false;
    throw err;
  }
}

const GITHUB_NOREPLY_EMAIL = 'noreply' + '@' + 'github.com';

function isSyntheticGitHubPrMerge(parents, committerName, committerEmail, subject, body) {
  const parentList = parents.trim().split(/\s+/).filter(Boolean);
  return (
    parentList.length === 2 &&
    committerName === 'GitHub' &&
    committerEmail === GITHUB_NOREPLY_EMAIL &&
    SYNTHETIC_PR_MERGE_RE.test(subject.trim()) &&
    body.trim() === ''
  );
}

function isGitHubWebPrMerge(parents, committerName, committerEmail, subject) {
  const parentList = parents.trim().split(/\s+/).filter(Boolean);
  return (
    parentList.length === 2 &&
    committerName === 'GitHub' &&
    committerEmail === GITHUB_NOREPLY_EMAIL &&
    GITHUB_WEB_PR_MERGE_RE.test(subject.trim())
  );
}

const hits = [];
const allFiles = files();

for (const f of allFiles) {
  if (SKIP_FILES.has(f) || BINARY.test(f)) continue;
  let text;
  try {
    if (statSync(f).size > 5_000_000) continue;
    text = readFileSync(f, 'utf8');
  } catch (err) {
    if (isMissingOrDirError(err)) continue;
    throw err;
  }
  const allowFixtureLines = FIXTURE_ALLOW_FILES.has(f);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const isMarkedFixture = allowFixtureLines && line.includes(FIXTURE_ALLOW_MARKER);
    for (const r of RULES) {
      if (isMarkedFixture && FIXTURE_EXEMPT_RULES.has(r.id)) continue;
      const m = r.re.exec(line);
      if (!m) continue;
      if (r.id === 'email' && EMAIL_ALLOW.some((a) => a.test(m[0]))) continue;
      if (r.id === 'social-handle' && HANDLE_ALLOW.has((m[1] ?? '').toLowerCase())) continue;
      hits.push(`${f}:${i + 1}  [${r.id}]  ${line.trim().slice(0, 120)}`);
    }
  });
}

// package-lock.json: only check for local paths and banned tokens (it legitimately has many '@').
try {
  const lock = readFileSync('package-lock.json', 'utf8');
  for (const r of RULES.filter((x) => x.id !== 'email' && x.id !== 'researcher-id' && x.id !== 'social-handle')) {
    if (r.re.test(lock)) hits.push(`package-lock.json  [${r.id}]`);
  }
} catch (err) {
  if (!isMissingOrDirError(err)) throw err;
}

// Commit metadata: author names, committer names, and messages.
// Skip GitHub synthetic PR merge previews; for GitHub web UI PR merge commits,
// skip only authorName/committerName/subject while still scanning body fail-closed.
if (hasGitHead()) {
  const rawLog = execSync('git log --format=%H%x1f%P%x1f%an%x1f%cn%x1f%ce%x1f%s%x1f%b%x1e', { encoding: 'utf8' });
  const records = rawLog.split('\x1e');
  for (const rec of records) {
    const trimmed = rec.replace(/^\r?\n/, '');
    if (!trimmed) continue;
    const parts = trimmed.split('\x1f');
    const [sha = '', parents = '', authorName = '', committerName = '', committerEmail = '', subject = '', body = ''] = parts;
    if (isSyntheticGitHubPrMerge(parents, committerName, committerEmail, subject, body)) {
      continue;
    }
    const payload = isGitHubWebPrMerge(parents, committerName, committerEmail, subject)
      ? body
      : [authorName, committerName, subject, body].join('\n');
    for (const r of RULES.filter((x) => x.id !== 'email')) {
      const m = r.re.exec(payload);
      if (m) hits.push(`git log ${sha.slice(0, 7)}  [${r.id}]  ${m[0]}`);
    }
  }
}

if (hits.length) {
  console.error(`OPSEC check FAILED: ${hits.length} hit(s)`);
  for (const h of hits) console.error('  ' + h);
  process.exit(1);
}
console.log(`OPSEC check passed: 0 hits across ${allFiles.length} files and git history.`);

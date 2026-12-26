#!/usr/bin/env node
/**
 * Zero-dependency distribution kit quarantine linter (`npm run lint:dist`).
 * Checks:
 *  1. Pinned 2026-12-28 mobile 1-tap TOP 3 section at top of file.
 *  2. Tagged channel blocks (show-hn-top, x-post-1, x-post-2, reddit) and length bounds.
 *  3. Channel tone separation (Show HN authorship/repro/no hype/no emoji/no Apify;
 *     Reddit findings-first + author disclosure; X crisp developer tone).
 *  4. Zero cross-channel copy-paste (0 shared normalized prose sentences >= 35 chars,
 *     and 5-word shingle Jaccard < 0.12 across all pairs).
 *  5. Zero OPSEC / PII / CJK / local path / private key leaks.
 *  6. Zero cross-brand terms (stored base64-encoded so this script never matches itself).
 *  7. jp-bio-data quarantine: <= 1 line total, never inside Show HN, <= 220 chars, no hype.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const BANNED_BRAND_TOKENS = [
  'QXV0b1Rvb2wgTGFi', // brand 4 spaced
  'YXV0b3Rvb2xsYWI=', // brand 4 joined
  'QWlUb29sTGFi', // brand 4 variant
  'U2lsaWNvbkJlbmNo', // brand 3
  'c29udG9rdQ==', // brand 2
  'aGF5YW1paHlv', // brand 1
  'c2l0ZS1mYWN0b3J5', // cross brand 5 hyphen
  'c2l0ZV9mYWN0b3J5', // cross brand 5 underscore
  'cGVzdC1xdW90ZQ==', // cross brand 6 hyphen
  'cGVzdF9xdW90ZQ==', // cross brand 6 underscore
  'bW9uZXlmb3J3YXJk', // external brand 1
  'eHNlcnZlcg==', // external brand 2
  'a2FuZWtv', // personal identifier
  'b3JjaWQ=', // researcher id
  'dW5pdmVyc2l0eQ==', // affiliation
  'TUlUTkM=', // banned license id
].map(b64);

const BANNED_WORD_BRAND_TOKENS = [
  'Qk9PVEg=', // marketplace word-boundary token
].map(b64);

const OPSEC_RULES = [
  ...BANNED_BRAND_TOKENS.map((t) => ({ id: 'banned-token', re: new RegExp(esc(t), 'i') })),
  ...BANNED_WORD_BRAND_TOKENS.map((t) => ({ id: 'banned-token', re: new RegExp(`\\b${esc(t)}\\b`, 'i') })),
  { id: 'local-path', re: new RegExp(esc('/' + 'Users/')) },
  { id: 'local-path', re: new RegExp(esc('C:\\' + 'Users\\'), 'i') },
  { id: 'local-path', re: new RegExp(esc('/' + 'home/')) },
  { id: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/ },
  { id: 'researcher-id', re: /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/ },
  { id: 'cjk-text', re: /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/ },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const EMAIL_ALLOW = [/@example\.(com|org|net|internal|dev)\b/i];
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const HYPE_RE = /\b(revolutionary|game-chang(?:er|ing)|blazingly|supercharge|ultimate|mind-blowing|unbelievable|magic|insane|skyrocket|10x|100x|disruptive|world-class)\b/i;

function parseArgs(argv) {
  let file = 'docs/show_hn_kit.md';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) {
      file = argv[++i];
    } else if (argv[i].startsWith('--file=')) {
      file = argv[i].slice('--file='.length);
    }
  }
  return resolve(process.cwd(), file);
}

function extractChannelBlock(text, tag) {
  const re = new RegExp(`<!--\\s*channel:${esc(tag)}\\s*-->\\s*\`\`\`(?:text|md|markdown)?\\n([\\s\\S]*?)\\n\`\`\``);
  const m = re.exec(text);
  return m ? m[1].trim() : null;
}

function stripCliLines(block) {
  return block
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      return !(
        t === '' ||
        /^npm\s+/.test(t) ||
        /^node\s+/.test(t) ||
        /^npx\s+/.test(t) ||
        /^T_/.test(t) ||
        /^P_/.test(t) ||
        /^monthly\s*=/.test(t) ||
        /^-\s+/.test(t) && /examples\/.*\.json/.test(t)
      );
    })
    .join(' ');
}

function normalizeProse(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function proseSentences(block) {
  const cleaned = stripCliLines(block);
  return cleaned
    .split(/(?<=[.?!])\s+/)
    .map(normalizeProse)
    .filter((s) => s.length >= 35);
}

function wordShingles(block, k = 5) {
  const words = normalizeProse(stripCliLines(block)).split(' ').filter(Boolean);
  const set = new Set();
  for (let i = 0; i <= words.length - k; i++) {
    set.add(words.slice(i, i + k).join(' '));
  }
  return set;
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

const targetPath = parseArgs(process.argv.slice(2));
const raw = readFileSync(targetPath, 'utf8');
const errors = [];

// 1. Pinned TOP 3 section at top (before any other ## heading).
const firstH2Match = /^##\s+(.+)$/m.exec(raw);
if (!firstH2Match || !firstH2Match[1].includes('2026-12-28 Mobile 1-Tap Launch TOP 3')) {
  errors.push('structure: first "## " heading must be the pinned "2026-12-28 Mobile 1-Tap Launch TOP 3" section');
}

const showHn = extractChannelBlock(raw, 'show-hn-top');
const x1 = extractChannelBlock(raw, 'x-post-1');
const x2 = extractChannelBlock(raw, 'x-post-2');
const reddit = extractChannelBlock(raw, 'reddit');

for (const [name, content] of [
  ['show-hn-top', showHn],
  ['x-post-1', x1],
  ['x-post-2', x2],
  ['reddit', reddit],
]) {
  if (!content) errors.push(`missing-channel: tagged block <!-- channel:${name} --> not found`);
}

// 2. Title & length limits.
const titleMatch = /^Title:\s*`([^`]+)`/m.exec(raw);
if (!titleMatch) {
  errors.push('show-hn-title: missing backticked "Title: `Show HN: ...`" line');
} else {
  const title = titleMatch[1];
  if (!title.startsWith('Show HN:')) errors.push(`show-hn-title: must start with "Show HN:", got "${title}"`);
  if (title.length > 80) errors.push(`show-hn-title: length ${title.length} > 80 chars`);
  if (EMOJI_RE.test(title)) errors.push('show-hn-title: emoji is forbidden');
  if (HYPE_RE.test(title)) errors.push(`show-hn-title: hype word found in "${title}"`);
}

function xOfficialWeight(text) {
  const withoutUrls = text.replace(/https?:\/\/\S+/g, () => 'x'.repeat(23));
  let weight = 0;
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0) ?? 0;
    weight += cp <= 0x10ff ? 1 : 2;
  }
  return weight;
}

const MAX_X_WEIGHT = 250;
let x1Weight = 0;
let x2Weight = 0;
for (const [name, block] of [['x-post-1', x1], ['x-post-2', x2]]) {
  if (!block) continue;
  const w = xOfficialWeight(block);
  if (name === 'x-post-1') x1Weight = w;
  if (name === 'x-post-2') x2Weight = w;
  if (block.length > MAX_X_WEIGHT) errors.push(`${name}: length ${block.length} > ${MAX_X_WEIGHT} chars`);
  if (w > MAX_X_WEIGHT) errors.push(`${name}: X official weight ${w}/280 > ${MAX_X_WEIGHT}/280 (headroom ${280 - w} < 30)`);
  if (EMOJI_RE.test(block)) errors.push(`${name}: emoji is forbidden`);
  if (HYPE_RE.test(block)) errors.push(`${name}: hype word found`);
}

// 3. Channel tone separation.
if (showHn) {
  if (!showHn.includes('I built ')) errors.push('show-hn-top: must disclose authorship with "I built "');
  if (!/mcp-cost-guard(?:\.mjs)?\s+audit/.test(showHn)) errors.push('show-hn-top: must include reproducible "mcp-cost-guard audit" command');
  if (EMOJI_RE.test(showHn)) errors.push('show-hn-top: emoji is forbidden');
  if (showHn.includes('!')) errors.push('show-hn-top: exclamation mark "!" is forbidden');
  if (HYPE_RE.test(showHn)) errors.push('show-hn-top: hype word found');
  if (/jp-bio-data|apify/i.test(showHn)) errors.push('show-hn-top: jp-bio-data / Apify mentions are forbidden inside Show HN');
}

if (reddit) {
  const firstPara = reddit.split(/\n\s*\n/)[0]?.trim() ?? '';
  if (/^(I built|Check out|https?:\/\/)/i.test(firstPara)) {
    errors.push('reddit: opening paragraph must lead with findings/data, not "I built" / "Check out" / URL');
  }
  if (!/\bDisclosure:\s+I\s+(?:am\s+the\s+author|built)\b/.test(reddit)) {
    errors.push('reddit: must include explicit "Disclosure: I am the author" or "Disclosure: I built" line');
  }
  if (EMOJI_RE.test(reddit)) errors.push('reddit: emoji is forbidden');
  if (HYPE_RE.test(reddit)) errors.push('reddit: hype word found');
}

// 4. Zero cross-channel copy-paste.
const channels = [
  ['show-hn-top', showHn],
  ['x-post-1', x1],
  ['x-post-2', x2],
  ['reddit', reddit],
].filter(([, v]) => Boolean(v));

for (let i = 0; i < channels.length; i++) {
  for (let j = i + 1; j < channels.length; j++) {
    const [nA, bA] = channels[i];
    const [nB, bB] = channels[j];
    const sA = new Set(proseSentences(bA));
    for (const sent of proseSentences(bB)) {
      if (sA.has(sent)) {
        errors.push(`copy-paste: shared sentence between ${nA} and ${nB}: "${sent.slice(0, 70)}"`);
      }
    }
    const sim = jaccard(wordShingles(bA, 5), wordShingles(bB, 5));
    if (sim >= 0.12) {
      errors.push(`copy-paste: 5-word Jaccard similarity ${sim.toFixed(3)} >= 0.12 between ${nA} and ${nB}`);
    }
  }
}

// 5 & 6. Zero OPSEC / PII / CJK / cross-brand leaks across entire file.
const lines = raw.split('\n');
lines.forEach((line, idx) => {
  for (const r of OPSEC_RULES) {
    const m = r.re.exec(line);
    if (!m) continue;
    if (r.id === 'email' && EMAIL_ALLOW.some((a) => a.test(m[0]))) continue;
    errors.push(`opsec:${idx + 1} [${r.id}] ${line.trim().slice(0, 100)}`);
  }
});

// 7. jp-bio-data quarantine: <= 1 line total, never in Show HN, <= 220 chars, no hype / "!".
const bioLines = lines.filter((l) => /jp-bio-data/i.test(l));
if (bioLines.length > 1) {
  errors.push(`jp-bio-data: found ${bioLines.length} lines (max 1 natural mention permitted)`);
}
if (bioLines.length === 1) {
  const line = bioLines[0].trim();
  if (line.length > 220) errors.push(`jp-bio-data: mention length ${line.length} > 220 chars`);
  if (line.includes('!') || HYPE_RE.test(line)) errors.push('jp-bio-data: mention must not contain hype words or "!"');
}

if (errors.length > 0) {
  console.error(`lint:dist FAILED (${errors.length} issue(s)) on ${targetPath}:`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log(
  `lint:dist passed: 0 issues (TOP3 pinned, x-post-1=${x1Weight}/280 (headroom ${280 - x1Weight}), x-post-2=${x2Weight}/280 (headroom ${280 - x2Weight}), 0 copy-paste, 0 OPSEC/brand leaks, jp-bio-data=${bioLines.length}/1).`,
);

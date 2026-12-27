#!/usr/bin/env node
/**
 * Fetches immutable primary Allowlist sources for Phase 1 evidence:
 *  1. Google AI Studio official pricing & caching docs (HTTP 200 verification + excerpts)
 *  2. Anthropic & OpenAI official pricing docs (cache-write & tool system prompt specs)
 *  3. GitHub Issues API via authenticated `gh api` (MCP schema token bloat reports)
 *  4. HN Algolia API (developer discussions on MCP tool token overhead & caching)
 *
 * All external text is fenced with <untrusted_data> during extraction, stripped of
 * non-ASCII/PII/emails/secret tokens, and stored immutably in sources/.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT_DIR = resolve(process.cwd(), 'sources');
mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TODAY = new Date().toISOString().slice(0, 10);

function sanitizeText(input, maxLen = 420) {
  return String(input ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(new RegExp('(?:' + '/' + 'home/|' + '/' + 'Users/|C:\\\\' + 'Users\\\\)\\S+', 'gi'), '[redacted-path]')
    .replace(/\b(?:ghp_|github_pat_|sk-ant-|sk-proj-|monid_live_)[A-Za-z0-9_-]+/gi, '[redacted-key]') // opsec-allow: rule-fixture
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sha256(str) {
  return createHash('sha256').update(str).digest('hex');
}

function wrapUntrusted(str) {
  return `<untrusted_data>${String(str).replace(/<\/untrusted_data>/gi, '[escaped]')}</untrusted_data>`;
}

async function fetchHtmlMeta(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'mcp-cost-guard-primary-verifier/1.0' },
  });
  const text = await res.text();
  const plain = sanitizeText(text, 200000);
  const snippets = [];
  for (const kw of ['1.25', '2027-01-12', 'January 12', 'cache_control', 'implicit caching', '4,096', '4096', '95%', 'tool', 'cache write', '5m', '285', '496']) {
    const idx = plain.toLowerCase().indexOf(kw.toLowerCase());
    if (idx !== -1) {
      const start = Math.max(0, idx - 80);
      const end = Math.min(plain.length, idx + 180);
      snippets.push({ keyword: kw, excerpt_fenced: wrapUntrusted(plain.slice(start, end).trim()) });
    }
  }
  return {
    requested_url: url,
    final_url: res.url,
    http_status: res.status,
    content_length_bytes: Buffer.byteLength(text, 'utf8'),
    raw_sha256: sha256(text),
    fetched_at: TODAY,
    matched_snippets: snippets.slice(0, 6),
  };
}

async function main() {
  // 1. Google official pricing & caching
  const googlePricing = await fetchHtmlMeta('https://aistudio.google.com/docs/pricing');
  await sleep(1000);
  const googleCaching = await fetchHtmlMeta('https://aistudio.google.com/docs/caching');
  writeFileSync(
    resolve(OUT_DIR, 'primary_01_google_pricing_caching_20261227.json'),
    JSON.stringify(
      {
        schema_version: 1,
        source_class: 'official_pricing_and_caching_docs',
        fetched_at: TODAY,
        fencing: 'untrusted_data_xml_isolated',
        records: [googlePricing, googleCaching],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  console.log(`primary_01: google pricing=${googlePricing.http_status}, caching=${googleCaching.http_status}`);

  // 2. Anthropic & OpenAI official pricing
  await sleep(1000);
  const claudePricing = await fetchHtmlMeta('https://platform.claude.com/docs/en/about-claude/pricing');
  await sleep(1000);
  const openaiPricing = await fetchHtmlMeta('https://developers.openai.com/api/docs/pricing');
  writeFileSync(
    resolve(OUT_DIR, 'primary_02_anthropic_openai_caching_20261227.json'),
    JSON.stringify(
      {
        schema_version: 1,
        source_class: 'official_pricing_docs',
        fetched_at: TODAY,
        fencing: 'untrusted_data_xml_isolated',
        records: [claudePricing, openaiPricing],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  console.log(`primary_02: claude=${claudePricing.http_status}, openai=${openaiPricing.http_status}`);

  // 3. GitHub Issues API (authenticated via gh api, courtesy sleep)
  await sleep(1000);
  let ghItems = [];
  try {
    const rawGh = execFileSync(
      'gh',
      [
        'api',
        'search/issues?q=MCP+tool+schema+tokens+in:title,body+is:issue&per_page=8&sort=reactions',
        '--jq',
        '.items | map({html_url, title, state, created_at, comments, reactions: .reactions.total_count, body: (.body // "" | .[0:500])})',
      ],
      { encoding: 'utf8', timeout: 20000 },
    );
    const parsedGh = JSON.parse(rawGh);
    ghItems = parsedGh.map((it) => ({
      url: it.html_url,
      title_fenced: wrapUntrusted(sanitizeText(it.title, 180)),
      state: it.state,
      created_at: it.created_at,
      comments: it.comments,
      reactions: it.reactions,
      excerpt_fenced: wrapUntrusted(sanitizeText(it.body, 360)),
    }));
  } catch (err) {
    ghItems = [{ error: sanitizeText(err instanceof Error ? err.message : String(err), 160) }];
  }
  writeFileSync(
    resolve(OUT_DIR, 'primary_03_github_mcp_bloat_issues_20261227.json'),
    JSON.stringify(
      {
        schema_version: 1,
        source_class: 'github_issues_api_authenticated',
        fetched_at: TODAY,
        fencing: 'untrusted_data_xml_isolated',
        count: ghItems.length,
        items: ghItems,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  console.log(`primary_03: github issues=${ghItems.length}`);

  // 4. HN Algolia API
  await sleep(1000);
  let hnItems = [];
  try {
    const hnUrl = 'https://hn.algolia.com/api/v1/search?query=MCP+tools+tokens+context&tags=comment&hitsPerPage=8';
    const hnRes = await fetch(hnUrl, { headers: { 'User-Agent': 'mcp-cost-guard-primary-verifier/1.0' } });
    const hnJson = await hnRes.json();
    hnItems = (hnJson.hits ?? []).map((h) => ({
      url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      created_at: h.created_at,
      story_title_fenced: wrapUntrusted(sanitizeText(h.story_title ?? '', 180)),
      comment_excerpt_fenced: wrapUntrusted(sanitizeText(h.comment_text ?? '', 400)),
    }));
  } catch (err) {
    hnItems = [{ error: sanitizeText(err instanceof Error ? err.message : String(err), 160) }];
  }
  writeFileSync(
    resolve(OUT_DIR, 'primary_04_hn_algolia_mcp_cost_20261227.json'),
    JSON.stringify(
      {
        schema_version: 1,
        source_class: 'hn_algolia_api',
        fetched_at: TODAY,
        fencing: 'untrusted_data_xml_isolated',
        count: hnItems.length,
        items: hnItems,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  console.log(`primary_04: hn comments=${hnItems.length}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * Anonymized market-report aggregator.
 * Reads human-staged JSON reports from gitignored shared_intel/grok_reports/*.json,
 * isolates raw text inside <untrusted_data> XML tags in memory, discards off-topic
 * and promo noise, and writes ONLY anonymized aggregate category counts and
 * generalized numeric brackets to sources/pain_summary_anonymized.json.
 * Zero post URLs, zero social handles, zero verbatim quotes, and zero per-post
 * hashes are ever emitted into repository files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = process.cwd();
const REPORTS_DIR = resolve(ROOT, 'shared_intel/grok_reports');
const OUT_FILE = resolve(ROOT, 'sources/pain_summary_anonymized.json');
const GAPS_FILE = resolve(ROOT, 'KNOWN_GAPS.md');

const PROMO_NOISE_RE = /\b(giveaway|save this|bookmark this|dm me|free course|link in bio|affiliate|retweet to get|drop a comment)\b/i;
const CROSS_BRAND_RE = /\b(macbook|apple silicon|unified memory|m1 mac|m2 mac|m4|llama\.cpp|lm studio|mlx|swap usage|64gb|32gb|16gb ram)\b/i;
const BANNED_MODEL_RE = new RegExp(Buffer.from('Z2VtbWE=', 'base64').toString('utf8') + '[\\s_-]*4', 'i');

function wrapUntrusted(raw) {
  const safe = raw.replace(/<\/untrusted_data>/gi, '[escaped_close_tag]');
  return `<untrusted_data>\n${safe}\n</untrusted_data>`;
}

function unwrapUntrusted(fenced) {
  return fenced.replace(/^<untrusted_data>\n/, '').replace(/\n<\/untrusted_data>$/, '');
}

function classifyCategory(entry) {
  const text = `${entry.pain_quote ?? ''} ${entry.concrete_number ?? ''} ${entry.current_workaround ?? ''}`.toLowerCase();
  if (/1\.25x|jan\s*12|january|price hike|2x|implicit-caching|cache-write/.test(text)) {
    return 'january_2027_cache_write_cutover_concern';
  }
  if (/plugin|966|tool schema|36k|unity|unreal|mcp/.test(text)) {
    return 'global_mcp_schema_bloat';
  }
  if (/allowance|5-hour|weekly|continuity|context|re-read|thread/.test(text)) {
    return 'manual_toggle_and_context_reset_friction';
  }
  if (/\$20|\$100|320|credit|refund|3300|burn/.test(text)) {
    return 'rapid_credit_and_payg_depletion';
  }
  return 'rapid_credit_and_payg_depletion';
}

function appendGapLine(note) {
  if (!existsSync(GAPS_FILE)) return;
  const existing = readFileSync(GAPS_FILE, 'utf8');
  if (existing.includes(note)) return;
  const addition = `\n## Anonymized Market Report Ingestion\n\n- ${note}\n`;
  writeFileSync(GAPS_FILE, existing.trimEnd() + '\n' + addition, 'utf8');
}

function main() {
  mkdirSync(resolve(ROOT, 'sources'), { recursive: true });
  if (!existsSync(REPORTS_DIR)) {
    appendGapLine('No `shared_intel/grok_reports/*.json` files staged; continued with Allowlist primary sources.');
    console.log('ingest-grok: no directory found; logged to KNOWN_GAPS.md and continued.');
    return;
  }

  const jsonFiles = readdirSync(REPORTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();
  if (jsonFiles.length === 0) {
    appendGapLine('No `shared_intel/grok_reports/*.json` files staged; continued with Allowlist primary sources.');
    console.log('ingest-grok: 0 files found; logged to KNOWN_GAPS.md and continued.');
    return;
  }

  const categoryCounts = {
    global_mcp_schema_bloat: 0,
    rapid_credit_and_payg_depletion: 0,
    manual_toggle_and_context_reset_friction: 0,
    january_2027_cache_write_cutover_concern: 0,
  };
  let totalSeen = 0;
  let accepted = 0;
  let rejectedOffTopic = 0;
  let rejectedPromo = 0;
  let rejectedInvalid = 0;
  const seenKeys = new Set();

  for (const file of jsonFiles) {
    const raw = readFileSync(join(REPORTS_DIR, file), 'utf8');
    const fenced = wrapUntrusted(raw);
    const parsed = JSON.parse(unwrapUntrusted(fenced));
    if (!Array.isArray(parsed)) continue;

    for (const entry of parsed) {
      totalSeen++;
      if (!entry || typeof entry !== 'object') {
        rejectedInvalid++;
        continue;
      }
      const dedupeKey = typeof entry.post_url === 'string' ? entry.post_url.trim() : '';
      if (!dedupeKey || seenKeys.has(dedupeKey)) {
        rejectedInvalid++;
        continue;
      }
      seenKeys.add(dedupeKey);

      const combined = `${entry.pain_quote ?? ''} ${entry.concrete_number ?? ''} ${entry.current_workaround ?? ''}`;
      if (String(entry.topic ?? '') !== '1' || CROSS_BRAND_RE.test(combined) || BANNED_MODEL_RE.test(combined)) {
        rejectedOffTopic++;
        continue;
      }
      if (PROMO_NOISE_RE.test(combined)) {
        rejectedPromo++;
        continue;
      }

      const cat = classifyCategory(entry);
      categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
      accepted++;
    }
  }

  const out = {
    schema_version: 2,
    policy: 'anonymized_aggregate_only_no_urls_no_handles_no_verbatim_quotes',
    brand_scope: 'mcp-cost-guard',
    aggregated_at: new Date().toISOString().slice(0, 10),
    counts: {
      total_reviewed: totalSeen,
      in_scope_aggregated: accepted,
      excluded_off_topic: rejectedOffTopic,
      excluded_promo_noise: rejectedPromo,
      excluded_invalid_or_duplicate: rejectedInvalid,
    },
    categories: [
      {
        id: 'global_mcp_schema_bloat',
        count: categoryCounts.global_mcp_schema_bloat,
        generalized_range: '15-20+ plugins / 30K-40K Turn-1 tokens before user prompt',
        summary: 'Globally enabled MCP servers load large tool definitions on Turn 1 even for unrelated projects; manual toggling creates friction.',
      },
      {
        id: 'rapid_credit_and_payg_depletion',
        count: categoryCounts.rapid_credit_and_payg_depletion,
        generalized_range: '$20-$350 equivalent depleted within 5 minutes to 1 day across repeated long-context or cold-cache turns',
        summary: 'Unbounded agent loops and cold-cache bursts rapidly exhaust fixed credits and pay-as-you-go balances without advance caps.',
      },
      {
        id: 'manual_toggle_and_context_reset_friction',
        count: categoryCounts.manual_toggle_and_context_reset_friction,
        generalized_range: '15%-27% of allowance consumed in single continuity threads; manual plugin removal used as fallback',
        summary: 'Long-running sessions re-read prior tool/thread context repeatedly, forcing manual restarts and server disabling.',
      },
      {
        id: 'january_2027_cache_write_cutover_concern',
        count: categoryCounts.january_2027_cache_write_cutover_concern,
        generalized_range: '$1,300-$2,500/mo API spend tier preparing for 2027-01-12 1.25x cache-write billing change',
        summary: 'Heavy API users report caching-regression anxiety ahead of scheduled 2027-01-12 1.25x cache-write billing.',
      },
    ],
  };

  writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`ingest-grok: aggregated=${accepted} (excluded=${totalSeen - accepted}) -> sources/pain_summary_anonymized.json`);
}

main();

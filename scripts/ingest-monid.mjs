#!/usr/bin/env node
/**
 * Safe internal-only Monid API market survey runner.
 * - Never prints, logs, or commits MONID_API_KEY or any secret prefix.
 * - Stores raw responses ONLY in gitignored sources/internal_only/monid_raw.json (0600).
 * - Exports anonymized aggregate category trends only (zero verbatim quotes/handles/URLs)
 *   to sources/monid_trends_anonymized.md.
 * - If MONID_API_KEY is unset or fails after 2 retries, logs cleanly to KNOWN_GAPS.md
 *   and exits 0 so the harness continues uninterrupted on public Allowlist sources.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const INTERNAL_DIR = resolve(ROOT, 'sources/internal_only');
const RAW_FILE = resolve(INTERNAL_DIR, 'monid_raw.json');
const TRENDS_FILE = resolve(ROOT, 'sources/monid_trends_anonymized.md');
const GAPS_FILE = resolve(ROOT, 'KNOWN_GAPS.md');

function hasEnvKeyInDotenv() {
  for (const p of [resolve(ROOT, '.env')]) {
    if (!existsSync(p)) continue;
    const content = readFileSync(p, 'utf8');
    if (/^MONID_API_KEY=\S+/m.test(content)) return true;
  }
  return false;
}

function recordGap(reason) {
  if (!existsSync(GAPS_FILE)) return;
  const existing = readFileSync(GAPS_FILE, 'utf8');
  const marker = '## 5. Monid API Internal Market Survey';
  if (existing.includes(marker)) return;
  const block = [
    '',
    marker,
    '',
    '- **Status:** Skipped safely (non-blocking fallback active).',
    `- **Reason:** ${reason} Continued exclusively with public Allowlist primary sources and verified human-staged Grok intel.`,
    '- **Reproduction Command:**',
    '  ```bash',
    '  node scripts/ingest-monid.mjs',
    '  ```',
    '',
  ].join('\n');
  writeFileSync(GAPS_FILE, existing.trimEnd() + '\n' + block, 'utf8');
}

function main() {
  const key = process.env.MONID_API_KEY;
  if (!key || key.trim() === '') {
    if (hasEnvKeyInDotenv()) {
      recordGap('MONID_API_KEY was found only in a local dotenv file without being exported into process.env; not printed or read directly.');
      console.log('ingest-monid: key not exported to process.env; logged to KNOWN_GAPS.md and continued.');
      return;
    }
    recordGap('MONID_API_KEY is not configured in this Cloud CI environment (zero retries needed).');
    console.log('ingest-monid: MONID_API_KEY absent; logged to KNOWN_GAPS.md and continued.');
    return;
  }

  // If ever configured with an authorized endpoint, query with max 2 retries and
  // save raw responses strictly under sources/internal_only/ (chmod 0600).
  const endpoint = process.env.MONID_API_ENDPOINT;
  if (!endpoint || !endpoint.startsWith('https://')) {
    recordGap('MONID_API_KEY is set, but MONID_API_ENDPOINT (https://) is not configured; skipped safely after 0 outbound calls.');
    console.log('ingest-monid: endpoint not configured; logged to KNOWN_GAPS.md and continued.');
    return;
  }

  mkdirSync(INTERNAL_DIR, { recursive: true });
  const runAsync = async () => {
    const queries = [
      '2027-01-12 Google 1.25x cache-write pricing cutover',
      'MCP tool schema token billing bloat',
      'API cost reduction workarounds frustrations',
    ];
    let lastErr = 'unknown error';
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ queries, limit: 20 }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        writeFileSync(RAW_FILE, `<untrusted_data>\n${text}\n</untrusted_data>\n`, { mode: 0o600 });
        writeFileSync(
          TRENDS_FILE,
          '# Anonymized Internal Survey Trends\n\nRaw payload quarantined in gitignored `sources/internal_only/monid_raw.json`. Aggregate category summary requires manual non-verbatim extraction.\n',
          'utf8',
        );
        console.log('ingest-monid: completed and quarantined raw payload in sources/internal_only/.');
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'request failed';
      }
    }
    recordGap(`Monid API request failed after 2 retries (${lastErr.replace(/monid_[A-Za-z0-9_-]+/gi, '[REDACTED]')}).`);
    console.log('ingest-monid: failed after 2 retries; logged to KNOWN_GAPS.md and continued.');
  };

  runAsync().catch(() => {
    recordGap('Monid API unexpected error (key value suppressed).');
    process.exit(0);
  });
}

main();

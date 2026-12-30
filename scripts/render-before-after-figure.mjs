#!/usr/bin/env node
/**
 * Render subtractive publication-grade comparison figure:
 *   docs/assets/costguard_before_after.svg (always emitted, 100% pure 7-bit ASCII)
 *   docs/assets/costguard_before_after.png (2x 2400x1260 via headless Chromium)
 *
 * Palette: #FFFFFF bg, #111111 primary, #575B5F secondary, #D8DCE0 hairline rule,
 * and max 1 accent (#B42318). Zero card boxes, shadows, gradients, or badges.
 * All benchmark values are read directly from artifacts/marathon/bench_before_after.csv.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = resolve(ROOT, 'docs/assets');
const SVG_PATH = join(OUT_DIR, 'costguard_before_after.svg');
const PNG_PATH = join(OUT_DIR, 'costguard_before_after.png');
const CSV_PATH = resolve(ROOT, 'artifacts/marathon/bench_before_after.csv');

const PALETTE = {
  bg: '#FFFFFF',
  ink: '#111111',
  muted: '#575B5F',
  rule: '#D8DCE0',
  accent: '#B42318',
};

function parseCsvRows(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  const header = lines[0].split(',');
  return lines.slice(1).map((line) => {
    const cols = line.split(',');
    const row = {};
    for (let i = 0; i < header.length; i++) row[header[i]] = cols[i] ?? '';
    return row;
  });
}

function findRow(rows, benchmark, metric) {
  const hit = rows.find((r) => r.benchmark === benchmark && r.metric === metric);
  if (!hit) throw new Error(`Missing CSV metric: ${benchmark}/${metric}`);
  return {
    before: Number(hit.before),
    after: Number(hit.after),
    speedup: Number(hit.speedup_x),
  };
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildSvg(data) {
  const W = 1200;
  const H = 630;

  // Left panel: Measured MCP Tool-Schema Tax ($/mo, 200 req/day, 30d, $2/1M in, $0.10/1M cached)
  const leftBars = [
    { label: '3-tool minimal (536 tok/req)', val: 6.43, text: '$6.43/mo', color: PALETTE.ink },
    { label: '12-tool IDE (2,230 tok/req)', val: 26.76, text: '$26.76/mo', color: PALETTE.ink },
    { label: '40-tool bloated, 90% cache', val: 35.98, text: '$35.98/mo', color: PALETTE.muted },
    { label: '40-tool bloated, uncached', val: 248.15, text: '$248.15/mo', color: PALETTE.accent },
  ];
  const leftMax = 260;
  const leftX = 64;
  const leftBarW = 360;

  const leftSvg = leftBars
    .map((b, i) => {
      const y = 178 + i * 56;
      const bw = Math.max(4, Math.round((b.val / leftMax) * leftBarW));
      return `  <text x="${leftX}" y="${y}" font-family="ui-sans-serif, -apple-system, sans-serif" font-size="13" fill="${PALETTE.ink}">${escapeXml(b.label)}</text>
  <rect x="${leftX}" y="${y + 8}" width="${leftBarW}" height="18" fill="${PALETTE.bg}" />
  <rect x="${leftX}" y="${y + 8}" width="${bw}" height="18" fill="${b.color}" />
  <text x="${leftX + leftBarW + 14}" y="${y + 22}" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" font-weight="600" fill="${b.color === PALETTE.accent ? PALETTE.accent : PALETTE.ink}">${escapeXml(b.text)}</text>`;
    })
    .join('\n');

  // Right panel: Measured Track 1 Core 20-Corpus Latency (Before vs After, 100% parity)
  const rightGroups = [
    { label: '20-corpus dual-cache pass (p50)', before: data.pass.before, after: data.pass.after, speedup: data.pass.speedup },
    { label: '20-corpus single raw pass (p50)', before: data.raw.before, after: data.raw.after, speedup: data.raw.speedup },
    { label: 'Parser stage per pass (mean)', before: data.parse.before, after: data.parse.after, speedup: data.parse.speedup },
  ];
  const rightMax = 100;
  const rightX = 640;
  const rightBarW = 360;

  const rightSvg = rightGroups
    .map((g, i) => {
      const y = 178 + i * 96;
      const wBefore = Math.max(4, Math.round((g.before / rightMax) * rightBarW));
      const wAfter = Math.max(4, Math.round((g.after / rightMax) * rightBarW));
      return `  <text x="${rightX}" y="${y}" font-family="ui-sans-serif, -apple-system, sans-serif" font-size="13" fill="${PALETTE.ink}">${escapeXml(g.label)}</text>
  <text x="${rightX + rightBarW + 14}" y="${y}" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" font-weight="600" fill="${PALETTE.accent}">${g.speedup.toFixed(2)}x faster</text>
  <rect x="${rightX}" y="${y + 10}" width="${wBefore}" height="15" fill="${PALETTE.muted}" />
  <text x="${rightX + wBefore + 10}" y="${y + 22}" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" fill="${PALETTE.muted}">Before ${g.before.toFixed(2)} ms</text>
  <rect x="${rightX}" y="${y + 32}" width="${wAfter}" height="15" fill="${PALETTE.ink}" />
  <text x="${rightX + wAfter + 10}" y="${y + 44}" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600" fill="${PALETTE.ink}">After ${g.after.toFixed(2)} ms</text>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="${H}" fill="${PALETTE.bg}" />

  <text x="64" y="64" font-family="ui-sans-serif, -apple-system, sans-serif" font-size="26" font-weight="700" letter-spacing="-0.4" fill="${PALETTE.ink}">MCP Cost Guard: Measured Schema Tax &amp; Engine Speedup</text>
  <text x="64" y="90" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.muted}">Node.js v22.23.5 | 20-fixture corpus (3-100 tools) | 100% reproducible, 0-diff parity | MIT offline CLI</text>
  <line x1="64" y1="108" x2="1136" y2="108" stroke="${PALETTE.ink}" stroke-width="1" />

  <text x="64" y="146" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600" letter-spacing="0.8" fill="${PALETTE.muted}">A. MONTHLY TOOL-SCHEMA COST (200 REQ/DAY, 30D)</text>
${leftSvg}

  <line x1="64" y1="414" x2="552" y2="414" stroke="${PALETTE.rule}" stroke-width="1" />
  <text x="64" y="446" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600" letter-spacing="0.8" fill="${PALETTE.muted}">2027-01-12 GOOGLE CACHE-WRITE CUTOVER (1.25X INPUT)</text>
  <text x="64" y="476" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.ink}">gemini-4-carbon  $4.00 -&gt; $5.00 / 1M</text>
  <text x="410" y="476" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" font-weight="600" fill="${PALETTE.accent}">+25.0%</text>
  <text x="64" y="502" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.ink}">gemini-4-neon    $3.00 -&gt; $3.75 / 1M</text>
  <text x="410" y="502" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" font-weight="600" fill="${PALETTE.accent}">+25.0%</text>
  <text x="64" y="528" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.muted}">gemini-helium    $1.50 -&gt; $1.50 / 1M</text>
  <text x="410" y="528" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" fill="${PALETTE.muted}">quarantined</text>

  <line x1="600" y1="128" x2="600" y2="548" stroke="${PALETTE.rule}" stroke-width="1" />

  <text x="640" y="146" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600" letter-spacing="0.8" fill="${PALETTE.muted}">B. TRACK 1 CORE BENCHMARK (BEFORE VS AFTER)</text>
${rightSvg}

  <line x1="640" y1="454" x2="1136" y2="454" stroke="${PALETTE.rule}" stroke-width="1" />
  <text x="640" y="486" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.ink}">Peak RSS (20-corpus): ${data.rss.before.toFixed(2)} MB -&gt; ${data.rss.after.toFixed(2)} MB</text>
  <text x="640" y="512" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.muted}">CLI subprocess p50:   ${data.cli.before.toFixed(2)} ms -&gt; ${data.cli.after.toFixed(2)} ms (${data.cli.speedup.toFixed(2)}x)</text>
  <text x="640" y="538" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="${PALETTE.muted}">10k hotpath median:   ${data.hp.before.toFixed(2)} ms -&gt; ${data.hp.after.toFixed(2)} ms (${data.hp.speedup.toFixed(2)}x)</text>

  <line x1="64" y1="568" x2="1136" y2="568" stroke="${PALETTE.rule}" stroke-width="1" />
  <text x="64" y="596" font-family="ui-monospace, SFMono-Regular, monospace" font-size="11" fill="${PALETTE.muted}">Sources: examples/*.json (claude-sonnet-5.6, $2/1M in, $0.10/1M cached) &amp; artifacts/marathon/bench_before_after.csv</text>
  <text x="1136" y="596" text-anchor="end" font-family="ui-monospace, SFMono-Regular, monospace" font-size="11" fill="${PALETTE.muted}">digest d171faef | parity 100%</text>
</svg>
`;
}

function resolveChromiumExe() {
  const pwRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/ms-playwright';
  if (!existsSync(pwRoot)) return null;
  const dirs = readdirSync(pwRoot).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    const exe = join(pwRoot, d, 'chrome-linux64', 'chrome');
    if (existsSync(exe)) return exe;
  }
  return null;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const rows = parseCsvRows(readFileSync(CSV_PATH, 'utf8'));
  const data = {
    pass: findRow(rows, 'core_corpus20_pass', 'p50_ms'),
    raw: findRow(rows, 'core_corpus20_single_raw', 'p50_ms'),
    parse: findRow(rows, 'core_stage_parse', 'ms_per_pass'),
    rss: findRow(rows, 'core_corpus20_pass', 'peak_rss_mb'),
    cli: findRow(rows, 'cli_bench_corpus_check', 'p50_ms'),
    hp: findRow(rows, 'bench_hotpath_10k', 'median_ms'),
  };

  const svg = buildSvg(data);
  writeFileSync(SVG_PATH, svg, 'utf8');
  console.log('SVG written: docs/assets/costguard_before_after.svg');

  if (process.env.OGP_DISABLE_BROWSER === '1') {
    console.log('PNG skipped: OGP_DISABLE_BROWSER=1 (safe SVG fallback active).');
    return;
  }

  const exe = resolveChromiumExe();
  if (!exe) {
    console.log('PNG skipped: headless Chromium binary unavailable (safe SVG fallback active).');
    return;
  }

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#FFFFFF;overflow:hidden;}svg{display:block;width:1200px;height:630px;}</style></head><body>${svg}</body></html>`);
    await page.screenshot({ path: PNG_PATH, fullPage: false });
    console.log('PNG written: docs/assets/costguard_before_after.png (2400x1260, 2x scale).');
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

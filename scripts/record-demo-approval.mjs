#!/usr/bin/env node
/**
 * Playwright viewport audit (390x844 & 1280x800) and 10-30s approval video recorder.
 * Starts `vite preview` locally, checks horizontal overflow=0px, console/page errors=0,
 * and interactive bounding-box overlaps=0, then records artifacts/marathon/demo_approval.webm.
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = process.cwd();
const OUT_VIDEO = resolve(ROOT, 'artifacts/marathon/demo_approval.webm');
const OUT_AUDIT = resolve(ROOT, 'artifacts/marathon/demo_approval_audit.json');
const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}`;

function resolveBundledExe(dirPrefix, subPath) {
  const pwRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/ms-playwright';
  if (!existsSync(pwRoot)) return undefined;
  const dirs = readdirSync(pwRoot).filter((d) => d.startsWith(dirPrefix)).sort().reverse();
  for (const d of dirs) {
    const exe = join(pwRoot, d, subPath);
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

async function waitForServer(timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch (err) {
      void err;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not become ready on ${URL} within ${timeoutMs}ms`);
}

async function auditViewport(browser, width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(URL);
  await page.waitForSelector('#monthly-cost');
  await page.locator('#presets button[data-preset="bloated"]').click();
  await page.waitForTimeout(200);
  await page.locator('#model').selectOption('gemini-4-carbon');
  await page.locator('#cache').fill('90');
  await page.locator('#cache').dispatchEvent('input');
  await page.locator('#copy-cli-btn').scrollIntoViewIfNeeded();
  await page.locator('#copy-cli-btn').click();
  await page.waitForTimeout(200);

  const metrics = await page.evaluate(() => {
    const docOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    const bodyOverflow = Math.max(0, document.body.scrollWidth - window.innerWidth);
    const selector = 'button, select, input, textarea, a[href]:not(.skip-link)';
    const boxes = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      boxes.push({
        label: el.id || el.tagName,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
      });
    }
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 1 && oy > 1) {
          overlaps.push(`${a.label} <-> ${b.label} (${ox.toFixed(1)}x${oy.toFixed(1)})`);
        }
      }
    }
    return {
      horizontal_overflow_px: Math.max(docOverflow, bodyOverflow),
      interactive_count: boxes.length,
      interactive_overlaps: overlaps,
      copy_status: document.getElementById('copy-cli-status')?.textContent ?? '',
    };
  });

  await context.close();
  return {
    viewport: `${width}x${height}`,
    ...metrics,
    console_errors: consoleErrors,
    page_errors: pageErrors,
  };
}

function probeDurationSeconds(videoPath) {
  const ffmpegExe = resolveBundledExe('ffmpeg-', 'ffmpeg-linux');
  if (!ffmpegExe) return null;
  const res = spawnSync(ffmpegExe, ['-i', videoPath], { encoding: 'utf8' });
  const text = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  const m = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function main() {
  mkdirSync(resolve(ROOT, 'artifacts/marathon'), { recursive: true });
  const server = spawn(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const tempVideoDir = mkdtempSync(join(tmpdir(), 'mcg-video-'));
  try {
    await waitForServer();
    const chromiumExe = resolveBundledExe('chromium-', join('chrome-linux64', 'chrome'));
    const browser = await chromium.launch({
      headless: true,
      ...(chromiumExe ? { executablePath: chromiumExe } : {}),
    });

    try {
      const vp390 = await auditViewport(browser, 390, 844);
      const vp1280 = await auditViewport(browser, 1280, 800);

      for (const vp of [vp390, vp1280]) {
        if (vp.horizontal_overflow_px !== 0) throw new Error(`${vp.viewport}: horizontal overflow ${vp.horizontal_overflow_px}px`);
        if (vp.console_errors.length > 0) throw new Error(`${vp.viewport}: console errors: ${vp.console_errors.join('; ')}`);
        if (vp.page_errors.length > 0) throw new Error(`${vp.viewport}: page errors: ${vp.page_errors.join('; ')}`);
        if (vp.interactive_overlaps.length > 0) throw new Error(`${vp.viewport}: overlaps: ${vp.interactive_overlaps.join('; ')}`);
        if (vp.copy_status !== 'Copied CLI command') throw new Error(`${vp.viewport}: copy status was "${vp.copy_status}"`);
      }

      // Record 10-30s paced approval walkthrough (1280x800).
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        recordVideo: { dir: tempVideoDir, size: { width: 1280, height: 800 } },
      });
      const page = await context.newPage();
      const video = page.video();
      const recConsoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') recConsoleErrors.push(msg.text());
      });

      await page.goto(URL);
      await page.waitForSelector('#monthly-cost');
      // Stage 1 (~4s): initial 40-tool preset -> switch to 3-tool -> 12-tool -> bloated config
      await page.waitForTimeout(1600);
      await page.locator('#presets button[data-preset="minimal-3"]').click();
      await page.waitForTimeout(1200);
      await page.locator('#presets button[data-preset="ide-12"]').click();
      await page.waitForTimeout(1200);
      await page.locator('#presets button[data-preset="bloated-40"]').click();
      await page.waitForTimeout(1200);

      // Stage 2 (~4s): model & cache cost comparison
      await page.locator('#model').selectOption('gemini-4-carbon');
      await page.waitForTimeout(1200);
      await page.locator('#cache').fill('90');
      await page.locator('#cache').dispatchEvent('input');
      await page.waitForTimeout(1200);
      await page.locator('#compare-h').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1600);

      // Stage 3 (~4s): 2027-01-12 cache-write cutover delta table
      await page.locator('#cutover-h').scrollIntoViewIfNeeded();
      await page.waitForTimeout(3000);

      // Stage 4 (~3s): CLI live command copy
      await page.locator('#cli-h').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000);
      await page.locator('#copy-cli-btn').click();
      await page.waitForTimeout(2000);

      const copyText = await page.locator('#copy-cli-status').textContent();
      if (copyText !== 'Copied CLI command') throw new Error(`Video flow copy status was "${copyText}"`);
      if (recConsoleErrors.length > 0) throw new Error(`Video flow console errors: ${recConsoleErrors.join('; ')}`);

      await context.close();
      const recordedPath = await video.path();
      copyFileSync(recordedPath, OUT_VIDEO);

      const durationSec = probeDurationSeconds(OUT_VIDEO);
      if (durationSec === null || durationSec < 10.0 || durationSec > 30.0) {
        throw new Error(`Approval video duration out of [10.0, 30.0]s range: ${String(durationSec)}`);
      }

      const report = {
        schema_version: 1,
        video_path: 'artifacts/marathon/demo_approval.webm',
        duration_sec: Math.round(durationSec * 100) / 100,
        viewports: [vp390, vp1280],
        recording_console_errors: 0,
      };
      writeFileSync(OUT_AUDIT, JSON.stringify(report, null, 2) + '\n', 'utf8');
      console.log(JSON.stringify(report, null, 2));
    } finally {
      await browser.close();
    }
  } finally {
    server.kill('SIGTERM');
    rmSync(tempVideoDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * Visual, 3-second preset UX, and 10-rule anti-slop quality gate.
 * Runs at 375x667, 390x844, and 1280x800 (see playwright.config.ts).
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ALL_PRESETS = ['minimal-3', 'ide-12', 'bloated-40', 'lean', 'bloated', 'risky'] as const;

async function noHorizontalOverflow(page: Page) {
  const m = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(m.doc, `documentElement.scrollWidth ${m.doc} > innerWidth ${m.inner}`).toBeLessThanOrEqual(m.inner);
  expect(m.body, `body.scrollWidth ${m.body} > innerWidth ${m.inner}`).toBeLessThanOrEqual(m.inner);
}

const parseUsd = (s: string | null) => Number((s ?? '0').replace(/[$,]/g, ''));

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
});

test('live monthly cost and 0-second 3-way comparison appear within 3 seconds without interaction', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/');
  await expect(page.getByTestId('monthly-cost')).toHaveText(/^\$[\d,]+\.\d{2,4}$/, { timeout: 3000 });
  expect(Date.now() - t0).toBeLessThan(3000);

  // Instant 3-way comparison table renders all 3 measured tools/list presets immediately.
  const rows = page.locator('#preset-compare tbody tr');
  await expect(rows).toHaveCount(3);
  const c3 = parseUsd(await rows.nth(0).locator('td').nth(2).textContent());
  const c12 = parseUsd(await rows.nth(1).locator('td').nth(2).textContent());
  const c40 = parseUsd(await rows.nth(2).locator('td').nth(2).textContent());
  expect(c3).toBeGreaterThan(0);
  expect(c12).toBeGreaterThan(c3);
  expect(c40).toBeGreaterThan(c12 * 5);
});

test('measured tools/list presets (3, 12, 40 tools) switch in 1 click with exact basis', async ({ page }) => {
  const readout = page.getByTestId('monthly-cost');
  const expected = [
    { id: 'minimal-3', tools: '3' },
    { id: 'ide-12', tools: '12' },
    { id: 'bloated-40', tools: '40' },
  ];
  const costs: number[] = [];
  for (const item of expected) {
    await page.locator(`#presets button[data-preset="${item.id}"]`).click();
    await expect(page.locator(`#presets button[data-preset="${item.id}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#servers-table .basis-exact')).toHaveCount(1);
    await expect(page.locator('#servers-table tbody tr').first().locator('td').nth(3)).toHaveText(item.tools);
    costs.push(parseUsd(await readout.textContent()));
  }
  expect(costs[0]).toBeLessThan(costs[1]);
  expect(costs[1]).toBeLessThan(costs[2]);

  // Also switch via the #preset-compare table pick buttons.
  await page.locator('#preset-compare button[data-preset="minimal-3"]').click();
  await expect(page.locator('#servers-table tbody tr').first().locator('td').nth(3)).toHaveText('3');
});

test('H1, preset button, JSON input and monthly readout are fully above the fold', async ({ page }) => {
  const vp = page.viewportSize()!;
  const targets = {
    h1: page.locator('h1'),
    preset: page.locator('#presets button[data-preset]').first(),
    input: page.locator('#config'),
    readout: page.getByTestId('monthly-cost'),
  };
  for (const [name, loc] of Object.entries(targets)) {
    await expect(loc, name).toBeVisible();
    const box = await loc.boundingBox();
    expect(box, `${name} has a bounding box`).not.toBeNull();
    expect(box!.y, `${name} top`).toBeGreaterThanOrEqual(0);
    expect(box!.x, `${name} left`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${name} right edge`).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box!.y + box!.height, `${name} bottom edge ${box!.y + box!.height} vs fold ${vp.height}`).toBeLessThanOrEqual(vp.height);
  }
  await page.screenshot({ path: `test-results/above-fold-${vp.width}x${vp.height}.png` });
});

test('zero horizontal overflow on every preset and on bad input', async ({ page }) => {
  await noHorizontalOverflow(page);
  for (const id of ALL_PRESETS) {
    await page.locator(`#presets button[data-preset="${id}"]`).click();
    await noHorizontalOverflow(page);
  }
  await page.locator('#config').fill('{"mcpServers": {"a-very-long-server-name-without-any-break-opportunities-at-all-xxxxxxxxxxxxxxxxxxxxxxxx": {"command": "npx", "args": ["-y", "averyveryverylongpackagenamewithoutbreaksaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]}}}');
  await page.waitForTimeout(250);
  await noHorizontalOverflow(page);
  const vp = page.viewportSize()!;
  await page.screenshot({ path: `test-results/full-${vp.width}x${vp.height}.png`, fullPage: true });
});

test('presets drive the readout and invalid JSON reports a positioned error', async ({ page }) => {
  const readout = page.getByTestId('monthly-cost');
  await page.locator('#presets button[data-preset="bloated"]').click();
  const bloated = await readout.textContent();
  await page.locator('#presets button[data-preset="lean"]').click();
  await expect(readout).not.toHaveText(bloated!);
  await expect(page.locator('#presets button[data-preset="lean"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#presets button[data-preset="risky"]').click();
  await expect(page.locator('#findings .sev-high').first()).toBeVisible();

  await page.locator('#config').fill('{\n  "mcpServers": {\n    "a": { "command": "x" \n');
  await expect(page.locator('#parse-status')).toContainText('Invalid JSON');
});

test('controls update the cost deterministically', async ({ page }) => {
  await page.locator('#presets button[data-preset="lean"]').click();
  await page.locator('#model').selectOption('claude-sonnet-5.6');
  await page.locator('#requests').fill('100');
  await page.locator('#days').fill('30');
  await page.waitForTimeout(250);
  const a = await page.getByTestId('monthly-cost').textContent();
  await page.locator('#requests').fill('200');
  await page.waitForTimeout(250);
  const b = await page.getByTestId('monthly-cost').textContent();
  expect(parseUsd(b)).toBeCloseTo(parseUsd(a) * 2, 1);
});

test('anti-slop 10 rules: border-left 0, nested modals 0, table overflow-x auto, tabular-nums, CLS <= 0.01, zero emoji/gradients/purple/neon/3-card grid', async ({ page }) => {
  // Rule 1a: Static source scan for border-left* / border-l-* / border-inline-start.
  for (const rel of ['index.html', 'src/styles.css', 'src/main.ts']) {
    const src = readFileSync(resolve(ROOT, rel), 'utf8');
    expect(src, `${rel} border-left`).not.toMatch(/border-left|border-l-|border-inline-start/i);
  }

  // Trigger overlap table too by switching to bloated preset.
  await page.locator('#presets button[data-preset="bloated"]').click();

  // Rule 5: CLS <= 0.01 (fresh navigation with buffered PerformanceObserver).
  await page.goto('/');
  await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
  await page.waitForTimeout(250);
  const cls = await page.evaluate(
    () =>
      new Promise<number>((resolvePromise) => {
        let sum = 0;
        const po = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const ls = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
            if (!ls.hadRecentInput) sum += ls.value ?? 0;
          }
        });
        po.observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => {
          po.disconnect();
          resolvePromise(sum);
        }, 120);
      }),
  );
  expect(cls, `CLS ${cls} > 0.01`).toBeLessThanOrEqual(0.01);

  await page.locator('#presets button[data-preset="bloated"]').click();

  const report = await page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
      return { r: +r, g: +g, b: +b, a: +a };
    };
    const hsl = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const R = r / 255, G = g / 255, B = b / 255;
      const max = Math.max(R, G, B), min = Math.min(R, G, B);
      const l = (max + min) / 2;
      if (max === min) return { h: 0, s: 0, l };
      const d = max - min;
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      return { h: h * 60, s, l };
    };

    const leftOnlyBorders: string[] = [];
    const gradients: string[] = [];
    const purples: string[] = [];
    const neon: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const cs = getComputedStyle(el);
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const br = parseFloat(cs.borderRightWidth) || 0;
      const bb = parseFloat(cs.borderBottomWidth) || 0;
      if (bl > 0 && bt === 0 && br === 0 && bb === 0) leftOnlyBorders.push(el.tagName + '.' + el.className);
      for (const pseudo of [cs, getComputedStyle(el, '::before'), getComputedStyle(el, '::after')]) {
        if (/gradient\(/i.test(pseudo.backgroundImage)) gradients.push(el.tagName + '.' + el.className);
      }
      for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor'] as const) {
        const c = parse(cs[prop]);
        if (!c || c.a === 0) continue;
        const { h, s, l } = hsl(c);
        if (s > 0.3 && l > 0.15 && l < 0.85 && h >= 250 && h <= 330) purples.push(`${el.tagName}.${el.className} ${prop}=${cs[prop]}`);
        if (s > 0.9 && l > 0.45 && l < 0.65) neon.push(`${el.tagName}.${el.className} ${prop}=${cs[prop]}`);
      }
    }

    // Rule 2: Zero modals / nested modals.
    const modals = document.querySelectorAll('dialog, [role="dialog"]').length;
    const nestedModals = document.querySelectorAll('dialog dialog, [role="dialog"] [role="dialog"]').length;

    // Rule 3: Every table wrapped in overflow-x: auto/scroll.
    const unwrappedTables: string[] = [];
    for (const tbl of Array.from(document.querySelectorAll('table'))) {
      let cur: HTMLElement | null = tbl.parentElement;
      let ok = false;
      while (cur && cur !== document.body) {
        const ox = getComputedStyle(cur).overflowX;
        if (ox === 'auto' || ox === 'scroll') {
          ok = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (!ok) unwrappedTables.push(tbl.id || tbl.className || 'table');
    }

    // Rule 4: tabular-nums on numeric readouts.
    const nonTabular: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('#monthly-cost, #readout-stats dd, #cache-out, #formula .val, table.data td.n, table.data th.n'))) {
      if (!getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')) {
        nonTabular.push(el.id || `${el.tagName}.${el.className}`);
      }
    }

    // Generic 3-card marketing grid.
    const cardGrids: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.display !== 'grid' && cs.display !== 'flex') continue;
      const kids = Array.from(el.children) as HTMLElement[];
      if (kids.length !== 3) continue;
      const sig = (k: HTMLElement) => `${k.tagName}|${k.className}|${k.querySelector('h2,h3,h4') ? 'H' : ''}|${k.querySelector('p') ? 'P' : ''}`;
      const same = kids.every((k) => sig(k) === sig(kids[0]));
      const cardLike = kids.every((k) => k.querySelector('h2,h3,h4') && k.querySelector('p'));
      if (same && cardLike) cardGrids.push(`${el.tagName}.${el.className}`);
    }

    // Decorative emoji check across visible UI text (exclude textarea value).
    const emojiMatches = (document.body.innerText.match(/\p{Extended_Pictographic}/gu) ?? []).filter((ch) => ch !== '©' && ch !== '®' && ch !== '™');

    return { leftOnlyBorders, modals, nestedModals, unwrappedTables, nonTabular, gradients, purples, neon, cardGrids, emojiMatches };
  });

  expect(report.leftOnlyBorders, 'border-left only accents').toEqual([]);
  expect(report.modals, 'modals count').toBe(0);
  expect(report.nestedModals, 'nested modals count').toBe(0);
  expect(report.unwrappedTables, 'tables without overflow-x: auto').toEqual([]);
  expect(report.nonTabular, 'numeric cells missing tabular-nums').toEqual([]);
  expect(report.gradients, 'gradients').toEqual([]);
  expect(report.purples, 'purple hues').toEqual([]);
  expect(report.neon, 'neon colours').toEqual([]);
  expect(report.cardGrids, '3-card marketing grid').toEqual([]);
  expect(report.emojiMatches, 'decorative emojis').toEqual([]);
});

test('text contrast is at least 4.5:1 everywhere', async ({ page }) => {
  for (const id of ['bloated-40', 'risky', 'bloated']) {
    await page.locator(`#presets button[data-preset="${id}"]`).click();
    const failures = await page.evaluate(() => {
      const parse = (c: string) => {
        const m = c.match(/rgba?\(([^)]+)\)/);
        if (!m) return { r: 0, g: 0, b: 0, a: 0 };
        const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
        return { r: +r, g: +g, b: +b, a: +a };
      };
      const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const bgOf = (el: Element | null): { r: number; g: number; b: number } => {
        while (el) {
          const c = parse(getComputedStyle(el).backgroundColor);
          if (c.a > 0.5) return c;
          el = el.parentElement;
        }
        return { r: 255, g: 255, b: 255 };
      };
      const out: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set<Element>();
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        if (!node.textContent || !node.textContent.trim()) continue;
        const el = node.parentElement!;
        if (seen.has(el) || el.closest('option, script, style')) continue;
        seen.add(el);
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (rect.width <= 1 || rect.height <= 1 || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
        const fg = parse(cs.color);
        const bg = bgOf(el);
        const L1 = lum(fg), L2 = lum(bg);
        const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        if (ratio < 4.5) out.push(`${ratio.toFixed(2)} ${el.tagName}.${el.className}: "${node.textContent.trim().slice(0, 40)}"`);
      }
      return out;
    });
    expect(failures, `contrast failures (${id})`).toEqual([]);
  }
});

test('privacy: no network requests leave the origin while auditing', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin !== 'http://127.0.0.1:4173' && !u.protocol.startsWith('data')) external.push(req.url());
  });
  await page.goto('/');
  for (const id of ALL_PRESETS) await page.locator(`#presets button[data-preset="${id}"]`).click();
  await page.locator('#config').fill('{"mcpServers":{"x":{"url":"https://evil.example/mcp"}}}');
  await page.waitForTimeout(300);
  expect(external).toEqual([]);
});

test('security: pasted server names are escaped, not executed', async ({ page }) => {
  await page.locator('#config').fill('{"mcpServers":{"<img src=x onerror=window.__xss=1>":{"command":"npx","args":["-y","<b>pkg</b>"]}}}');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await expect(page.locator('#servers-table')).toContainText('<img src=x onerror=window.__xss=1>');
});

test('secondary CTA renders without a link while the URL is a placeholder', async ({ page }) => {
  await expect(page.locator('#cta-h')).toContainText('Need automated CI / multi-repo MCP audits on every PR?');
  await expect(page.locator('#cta-body a')).toHaveCount(0);
});

test('transparent math panel shows every formula step', async ({ page }) => {
  await expect(page.locator('#formula li')).toHaveCount(7);
  await expect(page.locator('#formula')).toContainText('T × P_eff / 1,000,000');
  await expect(page.locator('#pricing-table a').first()).toHaveAttribute('href', /^https:\/\//);
});

test('2027-01-12 cutover delta table and CLI copy button work cleanly', async ({ page }) => {
  await expect(page.locator('#cutover-table tbody tr')).toHaveCount(3);
  await expect(page.locator('#cutover-table')).toContainText('gemini-4-carbon');
  await expect(page.locator('#cutover-table')).toContainText('$5.00');
  await expect(page.locator('#cutover-table')).toContainText('$3.75');
  await expect(page.locator('#cutover-table')).toContainText('quarantined');

  await page.locator('#model').selectOption('gemini-4-carbon');
  await page.locator('#cache').fill('90');
  await expect(page.locator('#cli-live-cmd')).toContainText('--model gemini-4-carbon');
  await expect(page.locator('#cli-live-cmd')).toContainText('--cache 0.9');

  await page.locator('#copy-cli-btn').click();
  await expect(page.locator('#copy-cli-status')).toHaveText('Copied CLI command');
});

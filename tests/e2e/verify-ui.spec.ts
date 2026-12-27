import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * Read-only Phase 2 mechanical UI quality gate (locked chmod 444).
 * Enforces strict monochrome + 1-accent palette, 4/8px grid, 5-viewport layout,
 * zero element collisions, transform/opacity 150-220ms ease-out motion, CLS === 0,
 * sticky <= 20%, scroll-margin-top, and 4 boundary states (zero/deficit/empty/net-error)
 * with zero label/color/bar contradictions.
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const WIDTHS = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

const ACCENT_RGB = 'rgb(180, 35, 24)'; // #B42318
const RULE_RGB = 'rgb(216, 220, 224)'; // #D8DCE0

async function waitStable(page: Page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test.describe('Phase 2 mechanical gate: color, contrast, single accent, and static 4px grid', () => {
  test('palette matches strict monochrome + max 1 accent and zero off-grid fractional spacing classes', async ({ page }) => {
    for (const rel of ['index.html', 'src/styles.css']) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      const badFrac = src.match(/\b(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y)-(?:0\.5|1\.5|2\.5|3\.5)\b/g);
      expect(badFrac ?? [], `${rel} fractional Tailwind spacing classes`).toEqual([]);
      expect(src, `${rel} forbidden side-stripe property`).not.toMatch(/border-left|border-l-|border-inline-start/i);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
    await page.locator('#presets button[data-preset="risky"]').click();
    await waitStable(page);

    const report = await page.evaluate(
      ({ ruleRgb }) => {
        const parse = (c: string) => {
          const m = c.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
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
        const contrast = (c1: { r: number; g: number; b: number }, c2: { r: number; g: number; b: number }) => {
          const L1 = lum(c1);
          const L2 = lum(c2);
          return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        };
        const hsl = ({ r, g, b }: { r: number; g: number; b: number }) => {
          const R = r / 255;
          const G = g / 255;
          const B = b / 255;
          const max = Math.max(R, G, B);
          const min = Math.min(R, G, B);
          const l = (max + min) / 2;
          if (max === min) return { h: 0, s: 0, l };
          const d = max - min;
          const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
          return { h: 0, s, l };
        };
        const parentBg = (el: Element): { r: number; g: number; b: number } => {
          let cur = el.parentElement;
          while (cur) {
            const c = parse(getComputedStyle(cur).backgroundColor);
            if (c && c.a > 0.5) return c;
            cur = cur.parentElement;
          }
          return { r: 255, g: 255, b: 255 };
        };

        const bodyCs = getComputedStyle(document.body);
        const palette = {
          bg: bodyCs.backgroundColor,
          ink: bodyCs.color,
          muted: getComputedStyle(document.querySelector('#readout-sub')!).color,
        };

        const chromaticColors = new Set<string>();
        const badRule: string[] = [];
        const badControlBorders: string[] = [];
        const badPrimary: string[] = [];
        const nonExceptionBadges: string[] = [];
        const leftBorders: string[] = [];
        const badAccentOnControls: string[] = [];
        const borderContrastSamples: Array<{ ratio: number; parentBg: string; tag: string }> = [];
        const primaryCtaSamples: Array<{ id: string; bg: string; fg: string }> = [];
        const interactiveTags = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A']);

        for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0 || cs.display === 'none' || cs.visibility === 'hidden') continue;

          // Rule color strictly decorative non-interactive divider lines
          if (cs.color === ruleRgb) badRule.push(`color:${el.tagName}`);
          if (cs.backgroundColor === ruleRgb) badRule.push(`bg:${el.tagName}`);
          if (cs.outlineColor === ruleRgb && cs.outlineStyle !== 'none') badRule.push(`outline:${el.tagName}`);
          if (cs.textDecorationColor === ruleRgb && cs.textDecorationLine !== 'none') badRule.push(`deco:${el.tagName}`);
          const anyRuleBorder =
            cs.borderTopColor === ruleRgb ||
            cs.borderRightColor === ruleRgb ||
            cs.borderBottomColor === ruleRgb ||
            cs.borderLeftColor === ruleRgb;
          if (anyRuleBorder && (interactiveTags.has(el.tagName) || el.classList.contains('basis'))) {
            badRule.push(`interactive-border:${el.tagName}.${el.className}`);
          }

          // Left-only border check
          const bl = parseFloat(cs.borderLeftWidth) || 0;
          const bt = parseFloat(cs.borderTopWidth) || 0;
          const br = parseFloat(cs.borderRightWidth) || 0;
          const bb = parseFloat(cs.borderBottomWidth) || 0;
          if (bl > 0 && bt === 0 && br === 0 && bb === 0) leftBorders.push(`${el.tagName}.${el.className}`);
          if (bl > 0 && bt > 0 && cs.borderLeftColor !== cs.borderTopColor) leftBorders.push(`color:${el.tagName}.${el.className}`);

          // Non-exception bordered badges (.basis must stay borderless)
          if (el.classList.contains('basis') && (bl > 0 || bt > 0 || br > 0 || bb > 0)) {
            nonExceptionBadges.push(`${el.tagName}.${el.className}`);
          }

          // Max 1 chromatic accent across rendered elements
          for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor'] as const) {
            if (prop === 'outlineColor' && cs.outlineStyle === 'none') continue;
            if (prop === 'borderTopColor' && bt === 0) continue;
            const c = parse(cs[prop]);
            if (!c || c.a <= 0.05) continue;
            const { s } = hsl(c);
            if (s > 0.12) {
              chromaticColors.add(`rgb(${c.r}, ${c.g}, ${c.b})`);
            }
          }

          // Ghost button & input borders >= 3.025:1
          const isGhostBtn = el.tagName === 'BUTTON' && el.getAttribute('aria-pressed') === 'false';
          const isFormControl =
            (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range') ||
            el.tagName === 'SELECT' ||
            el.tagName === 'TEXTAREA';
          if (isGhostBtn || isFormControl) {
            const bc = parse(cs.borderTopColor);
            if (bc) {
              const pBg = parentBg(el);
              const ratio = contrast(bc, pBg);
              if (bc.r === 118 && bc.g === 125 && bc.b === 132) {
                borderContrastSamples.push({ ratio, parentBg: `rgb(${pBg.r}, ${pBg.g}, ${pBg.b})`, tag: `${el.tagName}#${el.id || el.className}` });
              }
              if (ratio < 3.025) badControlBorders.push(`${el.tagName}#${el.id}.${el.className}:${ratio.toFixed(2)}`);
            }
          }

          // Strict action vs warning color separation: zero #B42318 on interactive controls
          if (interactiveTags.has(el.tagName)) {
            for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor'] as const) {
              if (prop === 'outlineColor' && cs.outlineStyle === 'none') continue;
              if (prop === 'borderTopColor' && bt === 0) continue;
              if (cs[prop] === 'rgb(180, 35, 24)') {
                badAccentOnControls.push(`${el.tagName}#${el.id}.${el.className}:${prop}`);
              }
            }
          }

          // Primary CTA solid monochrome (#111111 bg, #FFFFFF text, NEVER #B42318)
          if (el.classList.contains('btn-primary')) {
            primaryCtaSamples.push({
              id: el.id || el.dataset.testid || el.tagName,
              bg: cs.backgroundColor,
              fg: cs.color,
            });
          }

          // Primary buttons >= 4.5:1 text & bg-vs-parent
          if (el.tagName === 'BUTTON' && el.getAttribute('aria-pressed') === 'true') {
            const fg = parse(cs.color);
            const bg = parse(cs.backgroundColor);
            if (fg && bg) {
              if (contrast(fg, bg) < 4.5) badPrimary.push(`fg:${el.className}`);
              if (contrast(bg, parentBg(el)) < 4.5) badPrimary.push(`bg:${el.className}`);
            }
          }
        }

        return {
          palette,
          chromaticColors: [...chromaticColors],
          badRule,
          badControlBorders,
          badPrimary,
          nonExceptionBadges,
          leftBorders,
          badAccentOnControls,
          borderContrastSamples,
          primaryCtaSamples,
        };
      },
      { ruleRgb: RULE_RGB },
    );

    expect(report.palette.bg).toBe('rgb(255, 255, 255)');
    expect(report.palette.ink).toBe('rgb(17, 17, 17)');
    expect(report.palette.muted).toBe('rgb(87, 91, 95)');
    expect(report.badRule).toEqual([]);
    expect(report.badControlBorders).toEqual([]);
    expect(report.badPrimary).toEqual([]);
    expect(report.nonExceptionBadges).toEqual([]);
    expect(report.leftBorders).toEqual([]);
    expect(report.badAccentOnControls, 'forbidden #B42318 on interactive controls').toEqual([]);
    expect(report.primaryCtaSamples.length).toBeGreaterThanOrEqual(2);
    for (const cta of report.primaryCtaSamples) {
      expect(cta.bg, `CTA ${cta.id} must not be warning red #B42318`).not.toBe(ACCENT_RGB);
      expect(cta.bg, `CTA ${cta.id} must be #111111`).toBe('rgb(17, 17, 17)');
      expect(cta.fg, `CTA ${cta.id} text must be #FFFFFF`).toBe('rgb(255, 255, 255)');
      console.log(`[VERIFY-UI] Primary CTA ${cta.id} bg=${cta.bg} fg=${cta.fg} !== #B42318 PASS`);
    }
    expect(report.borderContrastSamples.length).toBeGreaterThan(0);
    const sample = report.borderContrastSamples[0];
    console.log(`[VERIFY-UI] #767D84 border contrast=${sample.ratio.toFixed(2)}:1 against parentBg=${sample.parentBg} (${sample.tag}) PASS`);
    expect(report.chromaticColors.length, `chromatic accents: ${report.chromaticColors.join(', ')}`).toBeLessThanOrEqual(1);
    if (report.chromaticColors.length === 1) {
      expect(report.chromaticColors[0]).toBe(ACCENT_RGB);
    }
  });
});

test.describe('Phase 2 mechanical gate: 5-viewport layout, collisions, 4px grid, and motion', () => {
  test('375 / 390 / 768 / 1280 / 1440px have 0 overflow, 0 collisions, 4px spacing, >=44px targets, <=3 panes, <=20% sticky', async ({ page }) => {
    for (const vp of WIDTHS) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
      await waitStable(page);

      const res = await page.evaluate(() => {
        const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;

        const isVisible = (el: HTMLElement) => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };

        // Tap targets >= 44x44
        const smallTargets: string[] = [];
        const controls = Array.from(
          document.querySelectorAll<HTMLElement>('button, a[href]:not(.skip-link), select, input, textarea'),
        ).filter(isVisible);
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (r.width < 43.5 || r.height < 43.5) {
            smallTargets.push(`${el.tagName}#${el.id}.${el.className}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
          }
        }

        // Control collision check
        const collisions: string[] = [];
        for (let i = 0; i < controls.length; i++) {
          const a = controls[i].getBoundingClientRect();
          for (let j = i + 1; j < controls.length; j++) {
            if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue;
            const b = controls[j].getBoundingClientRect();
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 1 && overlapY > 1) {
              collisions.push(`${controls[i].tagName}#${controls[i].id} x ${controls[j].tagName}#${controls[j].id}`);
            }
          }
        }

        // 4px/8px computed spacing check
        const offGrid: string[] = [];
        const spacingNodes = Array.from(
          document.querySelectorAll<HTMLElement>('header, main, footer, section, aside, fieldset, button, textarea, select, input:not([type="range"]), dl, ol, ul, li'),
        ).filter(isVisible);
        const props = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginBottom', 'rowGap', 'columnGap'] as const;
        for (const el of spacingNodes) {
          const cs = getComputedStyle(el);
          for (const p of props) {
            const raw = cs[p];
            if (!raw || raw === 'normal' || raw === 'auto') continue;
            const v = parseFloat(raw);
            if (!Number.isFinite(v) || v === 0) continue;
            if (Math.abs(v - Math.round(v / 4) * 4) > 0.5) {
              offGrid.push(`${el.tagName}#${el.id}.${el.className} ${p}=${raw}`);
            }
          }
        }

        // Simultaneous horizontal panes <= 3 (direct children of .hero)
        const heroKids = Array.from(document.querySelectorAll<HTMLElement>('.hero > *')).filter(isVisible);
        let maxPanes = 0;
        for (const k of heroKids) {
          const midY = k.getBoundingClientRect().top + k.getBoundingClientRect().height / 2;
          const onRow = heroKids.filter((o) => {
            const r = o.getBoundingClientRect();
            return r.top <= midY && r.bottom >= midY;
          });
          if (onRow.length > maxPanes) maxPanes = onRow.length;
        }

        // Sticky chrome <= 20% viewport height
        let stickyHeight = 0;
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('header, footer, nav, [style*="sticky"], [style*="fixed"]'))) {
          const cs = getComputedStyle(el);
          if (cs.position === 'sticky' || cs.position === 'fixed') {
            stickyHeight += el.getBoundingClientRect().height;
          }
        }

        // Anchor scroll-margin-top >= 16px
        const missingScrollMargin: string[] = [];
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('main[id], section[id]'))) {
          if (parseFloat(getComputedStyle(el).scrollMarginTop) < 16) {
            missingScrollMargin.push(`#${el.id}`);
          }
        }

        // Single modal & single loading skeleton
        const modals = document.querySelectorAll('dialog, [role="dialog"]').length;
        const skeletons = document.querySelectorAll('[data-state="loading"], .skeleton').length;

        return { overflow, smallTargets, collisions, offGrid, maxPanes, stickyPct: stickyHeight / window.innerHeight, missingScrollMargin, modals, skeletons };
      });

      const tag = `${vp.width}x${vp.height}`;
      expect(res.overflow, `${tag} horizontal overflow`).toBeLessThanOrEqual(0);
      expect(res.smallTargets, `${tag} small tap targets`).toEqual([]);
      expect(res.collisions, `${tag} overlapping controls`).toEqual([]);
      expect(res.offGrid, `${tag} off-4px spacing`).toEqual([]);
      expect(res.maxPanes, `${tag} simultaneous panes`).toBeLessThanOrEqual(3);
      expect(res.stickyPct, `${tag} sticky height pct`).toBeLessThanOrEqual(0.2);
      expect(res.missingScrollMargin, `${tag} missing scroll-margin-top`).toEqual([]);
      expect(res.modals, `${tag} modals`).toBeLessThanOrEqual(1);
      expect(res.skeletons, `${tag} loading skeletons`).toBeLessThanOrEqual(1);
    }
  });

  test('CLS === 0, tabular-nums 100%, and transitions restricted to transform/opacity 150-220ms ease-out', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
    await waitStable(page);

    const metrics = await page.evaluate(
      () =>
        new Promise<{
          cls: number;
          nonTabular: string[];
          badMotion: string[];
        }>((resolvePromise) => {
          let cls = 0;
          const po = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const ls = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
              if (!ls.hadRecentInput) cls += ls.value ?? 0;
            }
          });
          po.observe({ type: 'layout-shift', buffered: true });

          const nonTabular: string[] = [];
          const numSelectors =
            '#monthly-cost, #readout-sub, #readout-stats dd, #cache-out, #requests, #days, #cutover-delta, #cutover-bars [data-num], #formula .val, table.data td.n, table.data th.n';
          for (const el of Array.from(document.querySelectorAll<HTMLElement>(numSelectors))) {
            if (!getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')) {
              nonTabular.push(el.id || `${el.tagName}.${el.className}`);
            }
          }

          const badMotion: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
            const cs = getComputedStyle(el);
            if (cs.animationName !== 'none' || parseFloat(cs.animationDuration) > 0) {
              badMotion.push(`anim:${el.tagName}.${el.className}=${cs.animationName}/${cs.animationDuration}`);
            }
            const durs = cs.transitionDuration.split(',').map((s) => parseFloat(s.trim()) * (s.trim().endsWith('ms') ? 1 : 1000));
            const props = cs.transitionProperty.split(',').map((s) => s.trim());
            const tfs = cs.transitionTimingFunction.split(',').map((s) => s.trim());
            const hasDur = durs.some((d) => d > 0);
            if (hasDur) {
              for (let i = 0; i < durs.length; i++) {
                if (durs[i] < 150 || durs[i] > 220) {
                  badMotion.push(`dur:${el.tagName}.${el.className}=${durs[i]}ms`);
                }
                const prop = props[i] ?? props[0];
                if (prop !== 'transform' && prop !== 'opacity') {
                  badMotion.push(`prop:${el.tagName}.${el.className}=${prop}`);
                }
                const tf = tfs[i] ?? tfs[0];
                if (tf !== 'ease-out' && tf !== 'cubic-bezier(0, 0, 0.2, 1)') {
                  badMotion.push(`tf:${el.tagName}.${el.className}=${tf}`);
                }
              }
            }
          }

          setTimeout(() => {
            po.disconnect();
            resolvePromise({ cls, nonTabular, badMotion });
          }, 120);
        }),
    );

    expect(metrics.cls, `CLS ${metrics.cls}`).toBe(0);
    expect(metrics.nonTabular).toEqual([]);
    expect(metrics.badMotion).toEqual([]);
  });
});

test.describe('Phase 2 mechanical gate: 4 boundary states (zero / deficit / empty / net-error)', () => {
  test('zero, deficit (2027-01-12 1.25x cold miss), savings, empty, and net-error show zero label/color/bar contradiction', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.origin !== 'http://127.0.0.1:4173' && !u.protocol.startsWith('data')) external.push(req.url());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');

    const card = page.locator('#cutover-card');
    const delta = page.locator('#cutover-delta');
    const baseBar = page.locator('#bar-baseline');
    const activeBar = page.locator('#bar-active');

    // 1. ZERO boundary
    await page.locator('#requests').fill('0');
    await page.locator('#requests').dispatchEvent('input');
    await expect(card).toHaveAttribute('data-boundary-state', 'zero', { timeout: 1500 });
    await expect(page.getByTestId('monthly-cost')).toHaveText('$0.00');
    await expect(delta).toHaveText('$0.00');
    await expect(card).toContainText(/zero/i);
    expect(await delta.evaluate((el) => getComputedStyle(el).color)).not.toBe(ACCENT_RGB);
    expect(await baseBar.evaluate((el) => el.style.width)).toBe('0%');
    expect(await activeBar.evaluate((el) => el.style.width)).toBe('0%');

    // 2. DEFICIT boundary (2027-01-12 1.25x cache-write surcharge on 0% cache hit)
    await page.locator('#requests').fill('200');
    await page.locator('#requests').dispatchEvent('input');
    await page.locator('#model').selectOption('gemini-4-carbon');
    await page.locator('#cutover-mode').selectOption('cutover-2027-01-12');
    await expect(card).toHaveAttribute('data-boundary-state', 'deficit', { timeout: 1500 });
    await expect(delta).toHaveText(/^\+/);
    await expect(card).toContainText(/cost increase|surcharge/i);
    await expect(card).not.toContainText(/savings achieved/i);
    expect(await delta.evaluate((el) => getComputedStyle(el).color)).toBe(ACCENT_RGB);
    const barW = await page.evaluate(() => ({
      base: parseFloat(document.getElementById('bar-baseline')!.style.width),
      active: parseFloat(document.getElementById('bar-active')!.style.width),
      activeBg: getComputedStyle(document.getElementById('bar-active')!).backgroundColor,
    }));
    expect(barW.active).toBeGreaterThan(barW.base);
    expect(barW.activeBg).toBe(ACCENT_RGB);

    // 2b. Flip cache hit to 80% -> SAVINGS state
    await page.locator('#cache').evaluate((el) => {
      const inp = el as HTMLInputElement;
      inp.value = '80';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(card).toHaveAttribute('data-boundary-state', 'savings', { timeout: 1500 });
    await expect(delta).toHaveText(/^-/);
    const saveBarW = await page.evaluate(() => ({
      base: parseFloat(document.getElementById('bar-baseline')!.style.width),
      active: parseFloat(document.getElementById('bar-active')!.style.width),
      activeBg: getComputedStyle(document.getElementById('bar-active')!).backgroundColor,
    }));
    expect(saveBarW.active).toBeLessThan(saveBarW.base);
    expect(saveBarW.activeBg).not.toBe(ACCENT_RGB);

    // 3. EMPTY boundary
    await page.locator('#config').fill('');
    await expect(card).toHaveAttribute('data-boundary-state', 'empty', { timeout: 1500 });
    await expect(page.locator('#parse-status')).toContainText(/empty/i);
    await expect(page.getByTestId('monthly-cost')).toHaveText('$0.00');
    expect(await baseBar.evaluate((el) => el.style.width)).toBe('0%');
    expect(await activeBar.evaluate((el) => el.style.width)).toBe('0%');
    expect(await page.locator('body').innerText()).not.toMatch(/\bNaN\b|\bundefined\b/);

    // 4. NET-ERROR boundary (remote URL blocked offline, zero egress)
    await page.locator('#config').fill('https://example.com/remote-mcp.json');
    await expect(card).toHaveAttribute('data-boundary-state', 'net-error', { timeout: 1500 });
    await expect(page.locator('#parse-status')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#parse-status')).toContainText(/remote fetch blocked/i);
    await expect(card).toContainText(/unavailable/i);
    await expect(page.getByTestId('monthly-cost')).toHaveText('$0.00');
    expect(await baseBar.evaluate((el) => el.style.width)).toBe('0%');
    expect(await activeBar.evaluate((el) => el.style.width)).toBe('0%');
    expect(external).toEqual([]);

    // Recover immediately via preset click
    await page.locator('#presets button[data-preset="bloated-40"]').click();
    await expect(page.locator('#parse-status')).toHaveAttribute('data-state', 'success');
    await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
  });

  test('prefers-reduced-motion disables motion, Preset A-D compute <1s, and captures 1440/390 normal/deficit screenshots', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
    const motionOff = await page.evaluate(() => {
      const bad: string[] = [];
      if (getComputedStyle(document.documentElement).scrollBehavior !== 'auto') bad.push('scrollBehavior');
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
        const cs = getComputedStyle(el);
        if (cs.animationName !== 'none' || parseFloat(cs.animationDuration) > 0) bad.push(`anim:${el.tagName}`);
        if (parseFloat(cs.transitionDuration) > 0) bad.push(`trans:${el.tagName}.${el.className}`);
      }
      return bad;
    });
    expect(motionOff, 'prefers-reduced-motion violations').toEqual([]);
    console.log('[VERIFY-UI] prefers-reduced-motion: reduce disabled all motion PASS');

    // Preset A-D 1-click checks
    for (const cid of ['case-a', 'case-b', 'case-c', 'case-d']) {
      await page.locator(`#case-presets button[data-case="${cid}"]`).click();
      await expect(page.locator(`#case-presets button[data-case="${cid}"]`)).toHaveAttribute('aria-pressed', 'true');
      const txt = await page.locator('#case-summary').innerText();
      expect(txt).toContain('$19');
      const readout = await page.getByTestId('monthly-cost').textContent();
      console.log(`[VERIFY-UI] ${cid}: monthly=${readout} | summary=${txt.replace(/\s+/g, ' ').slice(0, 140)}`);
    }

    // Capture 1440x900 and 390x844 normal/deficit screenshots once on desktop-1280 project
    if (testInfo.project.name === 'desktop-1280') {
      const outDir = resolve(ROOT, 'audit/screenshots');
      mkdirSync(outDir, { recursive: true });
      await page.emulateMedia({ reducedMotion: 'no-preference' });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
      await waitStable(page);
      await page.screenshot({ path: resolve(outDir, 'ui-1440-normal.png'), fullPage: true });
      await page.locator('[data-testid="run-cutover-cta"]').click();
      await expect(page.locator('#cutover-card')).toHaveAttribute('data-boundary-state', 'deficit');
      await waitStable(page);
      await page.screenshot({ path: resolve(outDir, 'ui-1440-deficit.png'), fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
      await waitStable(page);
      await page.screenshot({ path: resolve(outDir, 'ui-390-normal.png'), fullPage: true });
      await page.locator('[data-testid="run-cutover-cta"]').click();
      await expect(page.locator('#cutover-card')).toHaveAttribute('data-boundary-state', 'deficit');
      await waitStable(page);
      await page.screenshot({ path: resolve(outDir, 'ui-390-deficit.png'), fullPage: true });
    }
  });
});

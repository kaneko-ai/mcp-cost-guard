import { expect, test, type Page } from '@playwright/test';

/**
 * Wave 3 accessibility, 3-state CLS, contrast, interactive feedback,
 * tap target (>= 44x44px), tabular-nums, and prefers-reduced-motion suite.
 * Runs across every configured Chromium and WebKit project.
 */

const DECORATIVE_RULE_RGB = 'rgb(216, 220, 224)'; // #D8DCE0

async function installShiftObserver(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __mcgShifts?: number; __mcgPo?: PerformanceObserver };
    w.__mcgPo?.disconnect();
    w.__mcgShifts = 0;
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const ls = entry as PerformanceEntry & { value?: number };
        w.__mcgShifts = (w.__mcgShifts ?? 0) + (ls.value ?? 0);
      }
    });
    po.observe({ type: 'layout-shift', buffered: true });
    w.__mcgPo = po;
  });
}

async function readCumulativeShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolvePromise) => {
        setTimeout(() => {
          const w = window as unknown as { __mcgShifts?: number; __mcgPo?: PerformanceObserver };
          w.__mcgPo?.disconnect();
          resolvePromise(w.__mcgShifts ?? 0);
        }, 80);
      }),
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('monthly-cost')).not.toHaveText('$0.00');
});

test('3-state status transitions (loading -> error -> loading -> success) keep reserved height and CLS <= 0.01', async ({ page }) => {
  await installShiftObserver(page);
  const status = page.locator('#parse-status');

  // Initial success state
  await expect(status).toHaveAttribute('data-state', 'success');
  await expect(status.locator('svg')).toHaveCount(1);
  await expect(status).toContainText('Valid:');
  const hSuccess = (await status.boundingBox())!.height;

  // Trigger invalid JSON -> immediate loading state
  await page.locator('#config').evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    ta.value = '{ "mcpServers": { "broken": ';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(status).toHaveAttribute('data-state', 'loading');
  await expect(status.locator('svg')).toHaveCount(1);
  await expect(status).toContainText('Loading:');
  const hLoading = (await status.boundingBox())!.height;
  expect(Math.abs(hLoading - hSuccess), `loading height ${hLoading} vs success ${hSuccess}`).toBeLessThanOrEqual(0.5);

  // Wait for debounce -> error state
  await expect(status).toHaveAttribute('data-state', 'error', { timeout: 1500 });
  await expect(status.locator('svg')).toHaveCount(1);
  await expect(status).toContainText('Error:');
  const hError = (await status.boundingBox())!.height;
  expect(Math.abs(hError - hSuccess), `error height ${hError} vs success ${hSuccess}`).toBeLessThanOrEqual(0.5);

  // Recover with valid minimal tools/list -> loading -> success
  await page.locator('#config').evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    ta.value = '{"tools":[{"name":"ping","description":"Health check","inputSchema":{"type":"object","properties":{}}}]}';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(status).toHaveAttribute('data-state', 'loading');
  await expect(status).toHaveAttribute('data-state', 'success', { timeout: 1500 });
  await expect(status.locator('svg')).toHaveCount(1);
  await expect(status).toContainText('Valid:');
  const hRecovered = (await status.boundingBox())!.height;
  expect(Math.abs(hRecovered - hSuccess), `recovered height ${hRecovered} vs success ${hSuccess}`).toBeLessThanOrEqual(0.5);

  const cls = await readCumulativeShift(page);
  expect(cls, `3-state transition CLS ${cls} > 0.01`).toBeLessThanOrEqual(0.01);
});

test('#D8DCE0 is decorative-line only and zero states rely on color alone', async ({ page }) => {
  await page.locator('#presets button[data-preset="risky"]').click();
  await expect(page.locator('#findings .sev-high').first()).toBeVisible();

  const auditResult = await page.evaluate((ruleRgb) => {
    const badRuleUses: string[] = [];
    const interactiveTags = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A']);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.color === ruleRgb) badRuleUses.push(`color on ${el.tagName}.${el.className}`);
      if (cs.backgroundColor === ruleRgb) badRuleUses.push(`bg on ${el.tagName}.${el.className}`);
      if (cs.outlineColor === ruleRgb && cs.outlineStyle !== 'none') badRuleUses.push(`outline on ${el.tagName}.${el.className}`);
      if (cs.textDecorationColor === ruleRgb && cs.textDecorationLine !== 'none') {
        badRuleUses.push(`decoration on ${el.tagName}.${el.className}`);
      }
      const hasRuleBorder =
        cs.borderTopColor === ruleRgb ||
        cs.borderRightColor === ruleRgb ||
        cs.borderBottomColor === ruleRgb ||
        cs.borderLeftColor === ruleRgb;
      if (hasRuleBorder && (interactiveTags.has(el.tagName) || el.classList.contains('basis'))) {
        badRuleUses.push(`non-decorative border on ${el.tagName}.${el.className}`);
      }
    }

    const missingIcons: string[] = [];
    const iconTargets = [
      ...Array.from(document.querySelectorAll<HTMLElement>('#parse-status')),
      ...Array.from(document.querySelectorAll<HTMLElement>('.preset[aria-pressed="true"], .compare-pick[aria-pressed="true"]')),
      ...Array.from(document.querySelectorAll<HTMLElement>('#findings .sev')),
      ...Array.from(document.querySelectorAll<HTMLElement>('#readout-stats dd.accent')),
    ];
    for (const el of iconTargets) {
      const svg = el.querySelector('svg');
      const rect = svg?.getBoundingClientRect();
      if (!svg || !rect || rect.width <= 0 || rect.height <= 0) {
        missingIcons.push(`${el.tagName}.${el.className}: "${el.innerText.trim().slice(0, 30)}"`);
      }
      if (!el.innerText.trim()) {
        missingIcons.push(`empty text on ${el.tagName}.${el.className}`);
      }
    }
    const selectedText = document.querySelector('#compare-table tr.is-selected td')?.textContent ?? '';
    return { badRuleUses, missingIcons, selectedText };
  }, DECORATIVE_RULE_RGB);

  expect(auditResult.badRuleUses, 'forbidden #D8DCE0 usage').toEqual([]);
  expect(auditResult.missingIcons, 'status/severity/active elements missing icon+text').toEqual([]);
  expect(auditResult.selectedText).toContain('[active]');
});

test('primary/ghost contrast (>=4.5 text, >=3.0 boundary) and :hover/:active/:focus-visible states are distinct', async ({ page }) => {
  const contrastReport = await page.evaluate(() => {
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
    const ratio = (c1: string, c2: string) => {
      const L1 = lum(parse(c1));
      const L2 = lum(parse(c2));
      return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    };
    const parentBg = (el: Element): string => {
      let cur = el.parentElement;
      while (cur) {
        const bg = getComputedStyle(cur).backgroundColor;
        if (parse(bg).a > 0.5) return bg;
        cur = cur.parentElement;
      }
      return 'rgb(255, 255, 255)';
    };

    const primary = document.querySelector<HTMLElement>('.preset[aria-pressed="true"]')!;
    const ghost = document.querySelector<HTMLElement>('.preset[aria-pressed="false"]')!;
    const compareGhost = document.querySelector<HTMLElement>('.compare-pick[aria-pressed="false"]')!;
    const pCs = getComputedStyle(primary);
    const gCs = getComputedStyle(ghost);
    const cgCs = getComputedStyle(compareGhost);
    return {
      primaryText: ratio(pCs.color, pCs.backgroundColor),
      primaryBoundary: ratio(pCs.backgroundColor, parentBg(primary)),
      ghostText: ratio(gCs.color, gCs.backgroundColor),
      ghostBoundary: ratio(gCs.borderTopColor, parentBg(ghost)),
      compareGhostText: ratio(cgCs.color, cgCs.backgroundColor),
      compareGhostBoundary: ratio(cgCs.borderTopColor, parentBg(compareGhost)),
    };
  });

  expect(contrastReport.primaryText).toBeGreaterThanOrEqual(4.5);
  expect(contrastReport.primaryBoundary).toBeGreaterThanOrEqual(3.0);
  expect(contrastReport.ghostText).toBeGreaterThanOrEqual(4.5);
  expect(contrastReport.ghostBoundary).toBeGreaterThanOrEqual(3.0);
  expect(contrastReport.compareGhostText).toBeGreaterThanOrEqual(4.5);
  expect(contrastReport.compareGhostBoundary).toBeGreaterThanOrEqual(3.0);

  // :hover and :active visual feedback on a ghost preset button
  const btn = page.locator('#presets button[data-preset="minimal-3"]');
  const baseBg = await btn.evaluate((el) => getComputedStyle(el).backgroundColor);
  await btn.hover();
  const hoverStyle = await btn.evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    border: getComputedStyle(el).borderTopColor,
  }));
  expect(hoverStyle.bg).not.toBe(baseBg);

  const box = (await btn.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const activeStyle = await btn.evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    border: getComputedStyle(el).borderTopColor,
    transform: getComputedStyle(el).transform,
  }));
  await page.mouse.up();
  expect(activeStyle.bg).not.toBe(hoverStyle.bg);
  expect(activeStyle.border).not.toBe(hoverStyle.border);

  // :focus-visible outline check via real Tab navigation
  await page.locator('header a').first().focus();
  await page.keyboard.press('Tab');
  const focusInfo = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      tag: el.tagName,
      matchesFocusVisible: el.matches(':focus-visible'),
      outlineStyle: cs.outlineStyle,
      outlineWidth: parseFloat(cs.outlineWidth),
      outlineColor: cs.outlineColor,
    };
  });
  expect(focusInfo).not.toBeNull();
  expect(focusInfo!.outlineStyle).toBe('solid');
  expect(focusInfo!.outlineWidth).toBeGreaterThanOrEqual(2);
});

test('all visible interactive tap targets are >= 44x44px', async ({ page }) => {
  await page.locator('#presets button[data-preset="risky"]').click();
  const tooSmall = await page.evaluate(() => {
    const failures: string[] = [];
    const selector = 'button, a[href]:not(.skip-link), select, input, textarea';
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.width < 43.5 || r.height < 43.5) {
        failures.push(`${el.tagName}#${el.id}.${el.className}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
      }
    }
    return failures;
  });
  expect(tooSmall, 'interactive elements smaller than 44x44px').toEqual([]);

  await page.locator('.skip-link').focus();
  const skipBox = (await page.locator('.skip-link').boundingBox())!;
  expect(skipBox.width).toBeGreaterThanOrEqual(43.5);
  expect(skipBox.height).toBeGreaterThanOrEqual(43.5);
});

test('tabular-nums on all numeric readouts and prefers-reduced-motion stops animations and transitions', async ({ page }) => {
  const nonTabular = await page.evaluate(() => {
    const selectors = '#monthly-cost, #readout-sub, #readout-stats dd, #cache-out, #requests, #days, #formula .val, table.data td.n, table.data th.n';
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selectors))) {
      if (!getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')) {
        bad.push(`${el.tagName}#${el.id}.${el.className}`);
      }
    }
    return bad;
  });
  expect(nonTabular).toEqual([]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#config').evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    ta.value = '{"tools":[{"name":"x","inputSchema":{"type":"object"}}]}';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#parse-status')).toHaveAttribute('data-state', 'loading');

  const motionViolations = await page.evaluate(() => {
    const bad: string[] = [];
    const scrollBehavior = getComputedStyle(document.documentElement).scrollBehavior;
    if (scrollBehavior !== 'auto') bad.push(`html scrollBehavior=${scrollBehavior}`);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      const cs = getComputedStyle(el);
      if (cs.animationName !== 'none' || parseFloat(cs.animationDuration) > 0) {
        bad.push(`animation on ${el.tagName}.${el.className}: ${cs.animationName} ${cs.animationDuration}`);
      }
      if (parseFloat(cs.transitionDuration) > 0) {
        bad.push(`transition on ${el.tagName}.${el.className}: ${cs.transitionDuration}`);
      }
    }
    return bad;
  });
  expect(motionViolations).toEqual([]);
});

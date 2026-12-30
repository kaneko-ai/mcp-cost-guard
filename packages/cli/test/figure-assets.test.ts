import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const SCRIPT = resolve(ROOT, 'scripts/render-before-after-figure.mjs');
const SVG_PATH = resolve(ROOT, 'docs/assets/costguard_before_after.svg');

describe('subtractive before/after figure generator', () => {
  it('supports OGP_DISABLE_BROWSER=1 safe SVG fallback without gradients, shadows, or extra colors', () => {
    const r = spawnSync(process.execPath, [SCRIPT], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, OGP_DISABLE_BROWSER: '1' },
    });
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain('OGP_DISABLE_BROWSER=1');
    expect(existsSync(SVG_PATH)).toBe(true);

    const svg = readFileSync(SVG_PATH, 'utf8');
    expect(svg).not.toMatch(/<linearGradient|<radialGradient|<filter|drop-shadow/i);

    const hexColors = new Set((svg.match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((c) => c.toUpperCase()));
    const allowed = new Set(['#FFFFFF', '#111111', '#575B5F', '#D8DCE0', '#B42318']);
    for (const c of hexColors) {
      expect(allowed.has(c), `unexpected color ${c} in subtractive SVG`).toBe(true);
    }

    // Must be pure 7-bit ASCII and display measured Track 1 speedup numbers
    expect(/[^\x00-\x7F]/.test(svg)).toBe(false);
    expect(svg).toContain('29.90 ms');
    expect(svg).toContain('86.88 ms');
    expect(svg).toContain('2.91x faster');
  });
});

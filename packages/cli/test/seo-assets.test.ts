import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { emitSeoAssets, resolveCanonicalOrigin } from '../../../scripts/seo-assets.mjs';

const tempDirs: string[] = [];

function makeDistDir() {
  const dir = mkdtempSync(join(tmpdir(), 'mcg-seo-'));
  tempDirs.push(dir);
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Test</title></head><body>ok</body></html>\n',
    'utf8',
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('seo-assets fail-closed generator', () => {
  it('emits default robots.txt with no canonical link and no sitemap when VITE_PUBLIC_SITE_URL is unset', () => {
    const outDir = makeDistDir();
    const res = emitSeoAssets({ outDir, rawSiteUrl: '' });
    expect(res).toEqual({ origin: null, canonical: null, sitemapEmitted: false });
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const robots = readFileSync(join(outDir, 'robots.txt'), 'utf8');
    expect(html).not.toContain('rel="canonical"');
    expect(robots).toBe('User-agent: *\nAllow: /\n');
    expect(existsSync(join(outDir, 'sitemap.xml'))).toBe(false);
  });

  it('injects canonical link, robots Sitemap, and XML sitemap when given a valid https origin', () => {
    const outDir = makeDistDir();
    const res = emitSeoAssets({ outDir, rawSiteUrl: 'https://example.org/' });
    expect(res).toEqual({ origin: 'https://example.org', canonical: 'https://example.org/', sitemapEmitted: true });
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const robots = readFileSync(join(outDir, 'robots.txt'), 'utf8');
    const sitemap = readFileSync(join(outDir, 'sitemap.xml'), 'utf8');
    expect(html).toContain('<link rel="canonical" href="https://example.org/" />');
    expect(robots).toBe('User-agent: *\nAllow: /\nSitemap: https://example.org/sitemap.xml\n');
    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(sitemap).toContain('<loc>https://example.org/</loc>');
    expect(sitemap).toContain('<loc>https://example.org/llms.txt</loc>');
  });

  it.each([
    'http://example.org',
    'https://user:pass@example.org',
    'https://example.org/subpath',
    'https://example.org?ref=1',
    'https://example.org#top',
    'not-a-url',
    'https://example.org"><script>',
  ])('rejects invalid VITE_PUBLIC_SITE_URL fail-closed: %s', (bad) => {
    expect(() => resolveCanonicalOrigin(bad)).toThrow(/Invalid VITE_PUBLIC_SITE_URL/);
  });
});

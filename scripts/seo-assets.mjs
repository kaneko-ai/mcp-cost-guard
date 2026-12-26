import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Validate optional VITE_PUBLIC_SITE_URL fail-closed.
 * Returns normalized origin (e.g. "https://example.org") or null when unset/empty.
 */
export function resolveCanonicalOrigin(raw) {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (/[\s"'<>]/.test(trimmed)) {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": whitespace or HTML characters are forbidden.`);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": must be a valid https origin URL.`);
    }
    throw err;
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": protocol must be https:.`);
  }
  if (!parsed.hostname) {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": hostname is required.`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": embedded credentials are forbidden.`);
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": query string and fragment are forbidden.`);
  }
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new Error(`Invalid VITE_PUBLIC_SITE_URL "${trimmed}": supply origin only (no sub-path).`);
  }
  return parsed.origin;
}

export function buildRobotsTxt(origin) {
  if (!origin) return 'User-agent: *\nAllow: /\n';
  return `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`;
}

export function buildSitemapXml(origin) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${origin}/</loc></url>`,
    `  <url><loc>${origin}/llms.txt</loc></url>`,
    '</urlset>',
    '',
  ].join('\n');
}

export function injectCanonicalLink(html, origin) {
  const withoutExisting = html.replace(/\s*<link\s+rel=["']canonical["'][^>]*\/?>/gi, '');
  if (!origin) return withoutExisting;
  const tag = `    <link rel="canonical" href="${origin}/" />\n`;
  if (!withoutExisting.includes('</head>')) {
    throw new Error('Cannot inject canonical link: missing </head> in index.html.');
  }
  return withoutExisting.replace('</head>', `${tag}  </head>`);
}

export function emitSeoAssets({ outDir, rawSiteUrl }) {
  const origin = resolveCanonicalOrigin(rawSiteUrl);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'robots.txt'), buildRobotsTxt(origin), 'utf8');

  const htmlPath = join(outDir, 'index.html');
  if (existsSync(htmlPath)) {
    const html = readFileSync(htmlPath, 'utf8');
    writeFileSync(htmlPath, injectCanonicalLink(html, origin), 'utf8');
  }

  if (origin) {
    writeFileSync(join(outDir, 'sitemap.xml'), buildSitemapXml(origin), 'utf8');
    return { origin, canonical: `${origin}/`, sitemapEmitted: true };
  }
  return { origin: null, canonical: null, sitemapEmitted: false };
}

export function seoAssetsPlugin(rawSiteUrl = process.env.VITE_PUBLIC_SITE_URL) {
  let resolvedOutDir = resolve(process.cwd(), 'dist');
  return {
    name: 'mcp-cost-guard-seo-assets',
    configResolved(config) {
      resolvedOutDir = resolve(config.root, config.build.outDir);
    },
    buildStart() {
      // Fail-closed before bundling if an invalid site URL was provided.
      resolveCanonicalOrigin(rawSiteUrl);
    },
    closeBundle() {
      emitSeoAssets({ outDir: resolvedOutDir, rawSiteUrl });
    },
  };
}

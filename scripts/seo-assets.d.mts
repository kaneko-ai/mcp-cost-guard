import type { Plugin } from 'vite';

export interface SeoAssetsResult {
  origin: string | null;
  canonical: string | null;
  sitemapEmitted: boolean;
}

export function resolveCanonicalOrigin(raw?: string | null): string | null;
export function buildRobotsTxt(origin: string | null): string;
export function buildSitemapXml(origin: string): string;
export function injectCanonicalLink(html: string, origin: string | null): string;
export function emitSeoAssets(options: { outDir: string; rawSiteUrl?: string | null }): SeoAssetsResult;
export function seoAssetsPlugin(rawSiteUrl?: string | null): Plugin;

import { estimateToolsTokens } from './tokens';
import type { CatalogProfile, ServerCatalog, ServerEntry, ServerSize } from './types';

/** The string we match catalog patterns against: command + args + url. */
export function serverFingerprint(s: ServerEntry): string {
  return [s.command ?? '', ...s.args, s.url ?? ''].join(' ').toLowerCase();
}

export function matchProfile(s: ServerEntry, catalog: ServerCatalog): CatalogProfile | null {
  const fp = serverFingerprint(s);
  let best: CatalogProfile | null = null;
  let bestLen = 0;
  for (const p of catalog.servers) {
    for (const m of p.match) {
      const needle = m.toLowerCase();
      // Longest match wins so "mcp-server-git" beats nothing and specific beats generic.
      if (needle.length > bestLen && fp.includes(needle)) {
        best = p;
        bestLen = needle.length;
      }
    }
  }
  return best;
}

export function sizeServer(s: ServerEntry, catalog: ServerCatalog): ServerSize {
  const profile = matchProfile(s, catalog);
  const base = {
    name: s.name,
    profileId: profile?.id ?? null,
    label: profile?.label ?? 'Unrecognised server',
    categories: profile?.categories ?? [],
    disabled: s.disabled,
  };
  if (s.tools && s.tools.length > 0) {
    return { ...base, basis: 'exact-tools', tools: s.tools.length, tokens: estimateToolsTokens(s.tools) };
  }
  if (profile) {
    return {
      ...base,
      basis: 'catalog-estimate',
      tools: profile.est_tools,
      tokens: profile.est_tools * profile.est_tokens_per_tool,
    };
  }
  const d = catalog.default_profile;
  return { ...base, basis: 'default-estimate', tools: d.est_tools, tokens: d.est_tools * d.est_tokens_per_tool };
}

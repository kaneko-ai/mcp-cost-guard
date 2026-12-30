import { estimateToolsTokens } from './tokens';
import type { CatalogProfile, ServerCatalog, ServerEntry, ServerSize } from './types';

interface CompiledCatalogNeedle {
  profile: CatalogProfile;
  needle: string;
}

const catalogCache = new WeakMap<ServerCatalog, CompiledCatalogNeedle[]>();

function getCompiledNeedles(catalog: ServerCatalog): CompiledCatalogNeedle[] {
  const cacheable = Object.isFrozen(catalog);
  if (cacheable) {
    const hit = catalogCache.get(catalog);
    if (hit) return hit;
  }
  const compiled: CompiledCatalogNeedle[] = [];
  for (let i = 0; i < catalog.servers.length; i++) {
    const profile = catalog.servers[i];
    for (let j = 0; j < profile.match.length; j++) {
      compiled.push({ profile, needle: profile.match[j].toLowerCase() });
    }
  }
  // Sort longest first so the very first match is guaranteed to be the longest.
  compiled.sort((a, b) => b.needle.length - a.needle.length);
  if (cacheable) catalogCache.set(catalog, compiled);
  return compiled;
}

/** The string we match catalog patterns against: command + args + url. */
export function serverFingerprint(s: ServerEntry): string {
  return [s.command ?? '', ...s.args, s.url ?? ''].join(' ').toLowerCase();
}

export function matchProfile(s: ServerEntry, catalog: ServerCatalog): CatalogProfile | null {
  const fp = serverFingerprint(s);
  const needles = getCompiledNeedles(catalog);
  for (let i = 0; i < needles.length; i++) {
    const item = needles[i];
    if (fp.includes(item.needle)) return item.profile;
  }
  return null;
}

export function sizeServer(s: ServerEntry, catalog: ServerCatalog, schemaCache?: WeakMap<object, string>): ServerSize {
  const profile = matchProfile(s, catalog);
  const base = {
    name: s.name,
    profileId: profile?.id ?? null,
    label: profile?.label ?? 'Unrecognised server',
    categories: profile?.categories ?? [],
    disabled: s.disabled,
  };
  if (s.tools && s.tools.length > 0) {
    return { ...base, basis: 'exact-tools', tools: s.tools.length, tokens: estimateToolsTokens(s.tools, schemaCache) };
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

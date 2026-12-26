import type { RedundancyGroup, RedundancyReport, ServerCatalog, ServerEntry, ServerSize } from './types';

/**
 * Redundancy detection (conservative):
 *  1. duplicate-package   - two entries launch the same catalogued server.
 *  2. category-overlap    - several servers in an overlap-prone category
 *                           (e.g. two browser-automation servers).
 *  3. duplicate-tool-name - identical tool names exposed by different servers
 *                           (only when real tool lists are attached).
 * In groups 1 and 2 we keep the LARGEST server and count the rest as removable,
 * so the savings figure is a lower bound, not a sales number.
 */
export function analyzeRedundancy(
  servers: ServerEntry[],
  sizes: ServerSize[],
  catalog: ServerCatalog,
): RedundancyReport {
  const active = sizes.filter((z) => !z.disabled);
  const groups: RedundancyGroup[] = [];
  const alreadyRemovable = new Set<string>();

  const buildGroup = (kind: RedundancyGroup['kind'], key: string, members: ServerSize[]) => {
    const sorted = [...members].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
    const removable = sorted.slice(1).filter((m) => !alreadyRemovable.has(m.name));
    if (removable.length === 0) return;
    removable.forEach((m) => alreadyRemovable.add(m.name));
    groups.push({
      kind,
      key,
      servers: sorted.map((m) => m.name),
      removable: removable.map((m) => m.name),
      redundantTools: removable.reduce((a, m) => a + m.tools, 0),
      redundantTokens: removable.reduce((a, m) => a + m.tokens, 0),
    });
  };

  // 1. duplicate packages
  const byProfile = new Map<string, ServerSize[]>();
  for (const z of active) {
    if (!z.profileId) continue;
    const list = byProfile.get(z.profileId) ?? [];
    list.push(z);
    byProfile.set(z.profileId, list);
  }
  for (const [id, members] of [...byProfile.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (members.length > 1) buildGroup('duplicate-package', id, members);
  }

  // 2. category overlap
  for (const cat of catalog.overlap_categories) {
    const members = active.filter((z) => z.categories.includes(cat) && !alreadyRemovable.has(z.name));
    if (members.length > 1) buildGroup('category-overlap', cat, members);
  }

  // 3. duplicate tool names (exact tool lists only)
  const owners = new Map<string, string[]>();
  for (const s of servers) {
    if (s.disabled || !s.tools || alreadyRemovable.has(s.name)) continue;
    for (const t of s.tools) {
      const list = owners.get(t.name) ?? [];
      if (!list.includes(s.name)) list.push(s.name);
      owners.set(t.name, list);
    }
  }
  for (const [tool, names] of [...owners.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (names.length > 1) {
      groups.push({
        kind: 'duplicate-tool-name',
        key: tool,
        servers: names,
        removable: [],
        redundantTools: names.length - 1,
        redundantTokens: 0,
      });
    }
  }

  return {
    groups,
    redundantTools: groups.reduce((a, g) => a + g.redundantTools, 0),
    redundantTokens: groups.reduce((a, g) => a + g.redundantTokens, 0),
  };
}

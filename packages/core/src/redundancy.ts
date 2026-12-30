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
  if (active.length <= 1) {
    return { groups: [], redundantTools: 0, redundantTokens: 0 };
  }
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
  for (let i = 0; i < active.length; i++) {
    const z = active[i];
    if (!z.profileId) continue;
    let list = byProfile.get(z.profileId);
    if (!list) {
      list = [];
      byProfile.set(z.profileId, list);
    }
    list.push(z);
  }
  const dupProfiles: [string, ServerSize[]][] = [];
  for (const entry of byProfile.entries()) {
    if (entry[1].length > 1) dupProfiles.push(entry);
  }
  if (dupProfiles.length > 1) {
    dupProfiles.sort(([a], [b]) => a.localeCompare(b));
  }
  for (let i = 0; i < dupProfiles.length; i++) {
    buildGroup('duplicate-package', dupProfiles[i][0], dupProfiles[i][1]);
  }

  // 2. category overlap
  for (let ci = 0; ci < catalog.overlap_categories.length; ci++) {
    const cat = catalog.overlap_categories[ci];
    const members: ServerSize[] = [];
    for (let i = 0; i < active.length; i++) {
      const z = active[i];
      if (!alreadyRemovable.has(z.name) && z.categories.includes(cat)) members.push(z);
    }
    if (members.length > 1) buildGroup('category-overlap', cat, members);
  }

  // 3. duplicate tool names (exact tool lists only)
  const owners = new Map<string, string[]>();
  let exactServers = 0;
  for (let i = 0; i < servers.length; i++) {
    const s = servers[i];
    if (!s.disabled && s.tools && !alreadyRemovable.has(s.name)) exactServers++;
  }
  if (exactServers > 1) {
    for (let i = 0; i < servers.length; i++) {
      const s = servers[i];
      if (s.disabled || !s.tools || alreadyRemovable.has(s.name)) continue;
      for (let j = 0; j < s.tools.length; j++) {
        const name = s.tools[j].name;
        let list = owners.get(name);
        if (!list) {
          owners.set(name, [s.name]);
        } else if (!list.includes(s.name)) {
          list.push(s.name);
        }
      }
    }
    const dupTools: [string, string[]][] = [];
    for (const entry of owners.entries()) {
      if (entry[1].length > 1) dupTools.push(entry);
    }
    if (dupTools.length > 1) {
      dupTools.sort(([a], [b]) => a.localeCompare(b));
    }
    for (let i = 0; i < dupTools.length; i++) {
      const [tool, names] = dupTools[i];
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

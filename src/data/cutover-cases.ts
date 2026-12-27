import { getPreset } from './presets';

export type CutoverMode = 'steady' | 'cutover-2027-01-12' | 'ttl-1h-2x';

export interface CutoverCasePreset {
  id: 'case-a' | 'case-b' | 'case-c' | 'case-d';
  shortLabel: string;
  label: string;
  anonymizedSource: string;
  recommendedOffer: string;
  modelKey: string;
  requestsPerDay: number;
  daysPerMonth: number;
  cacheHitRatePct: number;
  mode: CutoverMode;
  configText: string;
}

/**
 * Build a deterministic 19-server config whose exact tools/list payload totals ~36,000 tokens
 * (~1,895 tokens/plugin, matching generalized anonymized Case A range: 15-20+ plugins / 30K-40K Turn-1).
 */
function buildCaseAConfig(): string {
  const servers: Record<string, unknown> = {};
  const descUnit = 'Schema field definition for enterprise workspace automation, validation, and pagination handling. ';
  for (let i = 1; i <= 19; i++) {
    const key = `plugin-${String(i).padStart(2, '0')}`;
    servers[key] = {
      command: 'npx',
      args: [`@mcp/plugin-${i}@1.0.0`, '~/code/app'],
      tools: [
        {
          name: `plugin_${i}_exec`,
          description: `[Plugin ${i}] ${descUnit.repeat(76)}`.slice(0, 7450),
          inputSchema: {
            type: 'object',
            properties: {
              target: { type: 'string', description: 'Target resource identifier.' },
            },
            required: ['target'],
          },
        },
      ],
    };
  }
  return JSON.stringify({ mcpServers: servers }, null, 2);
}

const bloated40Text = getPreset('bloated-40')!.text;
const bloated12Text = getPreset('bloated')!.text;

/**
 * Four generalized, anonymized case-study simulation presets (zero handles, URLs, or quotes).
 * All figures are deterministic simulations based on ceil(chars/4), NOT live invoice logs.
 */
export const CUTOVER_CASES: CutoverCasePreset[] = [
  {
    id: 'case-a',
    shortLabel: 'Preset A',
    label: 'Preset A: 19 plugins (~36K)',
    anonymizedSource: 'Anonymized generalized case (global_mcp_schema_bloat bracket: 15-20+ plugins, 30K-40K Turn-1 tokens)',
    recommendedOffer: '$19 one-time Cache-Defense Kit (or prune unused plugins via $0 CLI)',
    modelKey: 'gemini-4-carbon',
    requestsPerDay: 120,
    daysPerMonth: 25,
    cacheHitRatePct: 10,
    mode: 'cutover-2027-01-12',
    configText: buildCaseAConfig(),
  },
  {
    id: 'case-b',
    shortLabel: 'Preset B',
    label: 'Preset B: Burst ($100 class)',
    anonymizedSource: 'Anonymized generalized case (rapid_credit_and_payg_depletion bracket: short-window cold-cache burst)',
    recommendedOffer: '$19 one-time Cache-Defense Kit (hard cap + mode=off cold-burst policy)',
    modelKey: 'gemini-4-carbon',
    requestsPerDay: 450,
    daysPerMonth: 22,
    cacheHitRatePct: 5,
    mode: 'cutover-2027-01-12',
    configText: bloated40Text,
  },
  {
    id: 'case-c',
    shortLabel: 'Preset C',
    label: 'Preset C: Solo ($20 class)',
    anonymizedSource: 'Anonymized generalized case (rapid_credit_and_payg_depletion bracket: solo credit drain)',
    recommendedOffer: '$0 MIT CLI or $19 one-time solo kit (never $99/mo CI)',
    modelKey: 'claude-sonnet-5.6',
    requestsPerDay: 30,
    daysPerMonth: 15,
    cacheHitRatePct: 0,
    mode: 'cutover-2027-01-12',
    configText: bloated40Text,
  },
  {
    id: 'case-d',
    shortLabel: 'Preset D',
    label: 'Preset D: Heavy (300K+ JPY class)',
    anonymizedSource: 'Anonymized generalized case (january_2027_cache_write_cutover_concern bracket: heavy monthly API spend)',
    recommendedOffer: '$19 one-time Cache-Defense Kit now ($99/mo multi-repo CI waitlist post-2027-01-20)',
    modelKey: 'gemini-4-carbon',
    requestsPerDay: 600,
    daysPerMonth: 25,
    cacheHitRatePct: 15,
    mode: 'cutover-2027-01-12',
    configText: bloated12Text,
  },
];

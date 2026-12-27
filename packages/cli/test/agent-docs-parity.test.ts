import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_BATCH_SIZE,
  DEFAULT_MAX_PAYLOAD_BYTES,
  MAX_INPUT_BYTES,
  MAX_SERVERS,
  RULES,
  audit,
  defaultData,
  defaultPricing,
} from '../../core/src/index';
import { MAX_DEPTH, MAX_TOOLS_PER_SERVER } from '../../core/src/parse';
import { PRESETS } from '../../../src/data/presets';
import { main, type CliIO } from '../src/cli';
import { DOCS } from '../src/docs';

const ROOT = resolve(__dirname, '../../..');

function runCli(argv: string[], files: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    readFile: (p) => {
      if (!(p in files)) throw new Error('ENOENT');
      return files[p];
    },
    readStdin: () => '',
    isTTY: false,
  };
  const code = main(argv, io);
  return { code, out: out.join(''), err: err.join('') };
}

interface SchemaContract {
  cliAuditJsonKeys: string[];
  coreAuditReportKeys: string[];
  totalsKeys: string[];
  serverSizeKeys: string[];
  costBreakdownKeys: string[];
  redundancyKeys: string[];
  redundancyGroupKeys: string[];
  findingKeys: string[];
  formulaStepKeys: string[];
  optionsKeys: string[];
  exitCodes: number[];
  configFormats: string[];
  limits: Record<string, number>;
  securityRules: string[];
  budgetDenialReasons: string[];
  presetIds: string[];
  docsTopics: string[];
  models: string[];
}

function loadContract(): SchemaContract {
  const doc = readFileSync(resolve(ROOT, 'AGENT_DOCS.md'), 'utf8');
  const m = /<!-- AGENT_SCHEMA_CONTRACT_START -->\s*```json\s*([\s\S]*?)\s*```\s*<!-- AGENT_SCHEMA_CONTRACT_END -->/.exec(doc);
  expect(m, 'AGENT_DOCS.md must include AGENT_SCHEMA_CONTRACT JSON block').not.toBeNull();
  return JSON.parse(m![1]) as SchemaContract;
}

describe('AGENT_DOCS.md and llms.txt schema parity (vgpu D6)', () => {
  it('co-locates AGENT_DOCS.md, llms.txt, and byte-identical public/llms.txt', () => {
    const agentDocsPath = resolve(ROOT, 'AGENT_DOCS.md');
    const llmsPath = resolve(ROOT, 'llms.txt');
    const publicLlmsPath = resolve(ROOT, 'public/llms.txt');
    expect(existsSync(agentDocsPath)).toBe(true);
    expect(existsSync(llmsPath)).toBe(true);
    expect(existsSync(publicLlmsPath)).toBe(true);
    expect(readFileSync(llmsPath, 'utf8')).toBe(readFileSync(publicLlmsPath, 'utf8'));
  });

  it('matches live CLI --json output and AuditReport keys across all nested objects', () => {
    const contract = loadContract();
    const bloated = PRESETS.find((p) => p.id === 'bloated')!.text;
    const risky = PRESETS.find((p) => p.id === 'risky')!.text;

    const cliBloated = runCli(['audit', 'bloated.json', '--json'], { 'bloated.json': bloated });
    expect(cliBloated.code).toBe(0);
    const jsonBloated = JSON.parse(cliBloated.out) as Record<string, unknown>;

    const cliRisky = runCli(['audit', 'risky.json', '--json'], { 'risky.json': risky });
    expect(cliRisky.code).toBe(0);
    const jsonRisky = JSON.parse(cliRisky.out) as Record<string, unknown>;

    const coreReport = audit(bloated, { modelKey: 'claude-sonnet-5.6' }, defaultData);

    expect(Object.keys(jsonBloated).sort()).toEqual([...contract.cliAuditJsonKeys].sort());
    expect(Object.keys(coreReport).sort()).toEqual([...contract.coreAuditReportKeys].sort());
    expect(Object.keys(jsonBloated.totals as object).sort()).toEqual([...contract.totalsKeys].sort());
    expect(Object.keys((jsonBloated.sizes as object[])[0]).sort()).toEqual([...contract.serverSizeKeys].sort());
    expect(Object.keys(jsonBloated.cost as object).sort()).toEqual([...contract.costBreakdownKeys].sort());
    expect(Object.keys((jsonBloated.costByModel as object[])[0]).sort()).toEqual([...contract.costBreakdownKeys].sort());
    expect(Object.keys(jsonBloated.redundancy as object).sort()).toEqual([...contract.redundancyKeys].sort());
    expect(Object.keys(((jsonBloated.redundancy as { groups: object[] }).groups)[0]).sort()).toEqual(
      [...contract.redundancyGroupKeys].sort(),
    );
    expect(Object.keys((jsonRisky.findings as object[])[0]).sort()).toEqual([...contract.findingKeys].sort());
    expect(Object.keys((jsonBloated.formula as object[])[0]).sort()).toEqual([...contract.formulaStepKeys].sort());
    expect(Object.keys(jsonBloated.options as object).sort()).toEqual([...contract.optionsKeys].sort());
  });

  it('matches runtime limits, rules, presets, docs topics, models, and exit codes 0/1/2', () => {
    const contract = loadContract();

    expect(contract.limits).toEqual({
      MAX_INPUT_BYTES,
      MAX_SERVERS,
      MAX_TOOLS_PER_SERVER,
      MAX_DEPTH,
      DEFAULT_MAX_PAYLOAD_BYTES,
      DEFAULT_MAX_BATCH_SIZE,
    });
    expect([...contract.securityRules].sort()).toEqual(Object.values(RULES).sort());
    expect([...contract.presetIds].sort()).toEqual(PRESETS.map((p) => p.id).sort());
    expect([...contract.docsTopics].sort()).toEqual(DOCS.map((d) => d.id).sort());
    expect([...contract.models].sort()).toEqual(defaultPricing.models.map((m) => m.key).sort());
    expect(contract.exitCodes).toEqual([0, 1, 2]);

    const lean = PRESETS.find((p) => p.id === 'lean')!.text;
    const risky = PRESETS.find((p) => p.id === 'risky')!.text;
    expect(runCli(['audit', 'lean.json'], { 'lean.json': lean }).code).toBe(0);
    expect(runCli(['audit', 'risky.json', '--fail-on', 'high'], { 'risky.json': risky }).code).toBe(1);
    expect(runCli(['audit', 'missing.json']).code).toBe(2);
  });

  it('llms.txt advertises all commands, flags, exit codes, formats, limits, presets, topics, security rules, and top-level JSON keys', () => {
    const contract = loadContract();
    const llms = readFileSync(resolve(ROOT, 'llms.txt'), 'utf8');
    const agentDocs = readFileSync(resolve(ROOT, 'AGENT_DOCS.md'), 'utf8');
    for (const cmd of ['audit', 'models', 'docs', '--help', '--version', 'npm run check:npx']) {
      expect(llms).toContain(cmd);
      expect(agentDocs).toContain(cmd);
    }
    for (const flag of ['--model', '--requests', '--days', '--cache', '--json', '--fail-on', '--max-monthly', '--no-color']) {
      expect(llms).toContain(flag);
      expect(agentDocs).toContain(flag);
    }
    for (const code of ['`0`', '`1`', '`2`']) {
      expect(llms).toContain(code);
      expect(agentDocs).toContain(code);
    }
    for (const fmt of contract.configFormats) {
      expect(llms).toContain(`\`${fmt}\``);
      expect(agentDocs).toContain(`\`${fmt}\``);
    }
    for (const key of ['MAX_INPUT_BYTES', 'MAX_SERVERS', 'MAX_TOOLS_PER_SERVER', 'MAX_DEPTH'] as const) {
      expect(llms).toContain(`${contract.limits[key]}`);
      expect(llms).toContain(key);
    }
    for (const preset of contract.presetIds) {
      expect(llms).toContain(`\`${preset}\``);
    }
    for (const topic of contract.docsTopics) {
      expect(llms).toContain(`\`${topic}\``);
    }
    expect(llms).toContain(`${contract.models.length} models`);
    expect(agentDocs).toContain(`${contract.models.length} models`);
    expect(llms).toContain('THIRD_PARTY_LICENSES.md');
    expect(agentDocs).toContain('THIRD_PARTY_LICENSES.md');
    for (const rule of contract.securityRules) {
      expect(llms).toContain(rule);
    }
    for (const key of contract.cliAuditJsonKeys) {
      expect(llms).toContain(`\`${key}\``);
    }
  });

  it('keeps AGENT_DOCS.md, llms.txt, and public/llms.txt at diff=0 against live SSOT generator', () => {
    const r = spawnSync(process.execPath, [resolve(ROOT, 'scripts/sync-agent-docs.mjs'), '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('diff=0');
  });
});

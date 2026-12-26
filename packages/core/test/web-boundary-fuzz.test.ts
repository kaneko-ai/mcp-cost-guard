import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { McpBudgetGuard } from '../src/budget';
import { normalizeCostOptions } from '../src/cost';
import { defaultData, defaultPricing } from '../src/data';
import { MAX_DEPTH, MAX_INPUT_BYTES, parseConfig } from '../src/parse';
import { fsBreadth, hiddenCharCodes, scanServer } from '../src/security';
import { ctaHref, trunc } from '../../../src/config';

const ROOT = resolve(__dirname, '../../..');

describe('audit artifacts: 2-file separation and evidence integrity', () => {
  it('separates pass1 findings from pass2 verdicts with 1-to-1 finding_id, valid evidence_ref, and 0 open confirmed', () => {
    const pass1 = JSON.parse(readFileSync(resolve(ROOT, 'audit/pass1-findings.json'), 'utf8')) as {
      findings: Array<Record<string, unknown>>;
    };
    const pass2 = JSON.parse(readFileSync(resolve(ROOT, 'audit/pass2-disproof.json'), 'utf8')) as {
      summary: { confirmed_open: number; total_candidates: number; confirmed_found_and_fixed: number };
      verdicts: Array<{
        finding_id: string;
        evidence_ref: string;
        verdict: string;
        remediation_status: string;
      }>;
    };

    expect(pass1.findings.length).toBeGreaterThanOrEqual(25);
    const pass1Ids = new Set<string>();
    for (const f of pass1.findings) {
      expect(f).not.toHaveProperty('verdict');
      expect(typeof f.finding_id).toBe('string');
      expect((f.finding_id as string).length).toBeGreaterThan(0);
      expect(pass1Ids.has(f.finding_id as string)).toBe(false);
      pass1Ids.add(f.finding_id as string);
    }

    expect(pass2.verdicts.length).toBe(pass1.findings.length);
    expect(pass2.summary.total_candidates).toBe(pass1.findings.length);
    expect(pass2.summary.confirmed_open).toBe(0);

    const pass2Ids = new Set<string>();
    let confirmedFixed = 0;
    let confirmedOpen = 0;
    for (const v of pass2.verdicts) {
      expect(typeof v.finding_id).toBe('string');
      expect(pass1Ids.has(v.finding_id)).toBe(true);
      expect(pass2Ids.has(v.finding_id)).toBe(false);
      pass2Ids.add(v.finding_id);
      expect(typeof v.evidence_ref).toBe('string');
      expect(v.evidence_ref.trim().length).toBeGreaterThan(0);
      const refPath = v.evidence_ref.split(/\s*::\s*|#/)[0].trim();
      expect(existsSync(resolve(ROOT, refPath)), `missing evidence_ref path: ${refPath}`).toBe(true);
      expect(['confirmed', 'rejected', 'needs_validation']).toContain(v.verdict);
      if (v.verdict === 'confirmed') {
        if (v.remediation_status === 'fixed') confirmedFixed++;
        else confirmedOpen++;
      }
    }
    expect(confirmedOpen).toBe(0);
    expect(pass2.summary.confirmed_found_and_fixed).toBe(confirmedFixed);
  });
});

describe('Wave 2 security regressions (W2-001 to W2-006)', () => {
  it('W2-001: fsBreadth catches double slashes, dot/dotdot traversal, and CLI flag prefixes', () => {
    expect(fsBreadth('//')).toBe('root');
    expect(fsBreadth('///')).toBe('root');
    expect(fsBreadth('/.')).toBe('root');
    expect(fsBreadth('/..')).toBe('root');
    expect(fsBreadth('/tmp/..')).toBe('root');
    expect(fsBreadth('--root=/')).toBe('root');
    expect(fsBreadth('--allowed-directory=/tmp/..')).toBe('root');
    expect(fsBreadth('~/.')).toBe('home');
    expect(fsBreadth('~/..')).toBe('home');
    expect(fsBreadth('/' + 'home/dev/..')).toBe('home');
    expect(fsBreadth('--dir=~/code/app')).toBeNull();
    expect(fsBreadth('/tmp/project')).toBeNull();
  });

  it('W2-002: MCG006 catches leading whitespace http:// and remote ws:// while allowing loopback', () => {
    const wsRemote = parseConfig(JSON.stringify({ mcpServers: { s: { url: '  ws://evil.example.com/mcp' } } }));
    expect(scanServer(wsRemote.servers[0]).some((f) => f.ruleId === 'MCG006' && f.severity === 'high' && f.title.includes('WebSocket'))).toBe(true);

    const httpTrim = parseConfig(JSON.stringify({ mcpServers: { s: { url: '  http://evil.example.com/mcp' } } }));
    expect(scanServer(httpTrim.servers[0]).some((f) => f.ruleId === 'MCG006' && f.evidence === 'evil.example.com')).toBe(true);

    const malformedWs = parseConfig(JSON.stringify({ mcpServers: { s: { url: 'ws://[broken' } } }));
    expect(scanServer(malformedWs.servers[0]).some((f) => f.ruleId === 'MCG006' && f.severity === 'high')).toBe(true);

    const wsLocal = parseConfig(JSON.stringify({ mcpServers: { s: { url: 'ws://localhost:3000/mcp' } } }));
    expect(scanServer(wsLocal.servers[0]).some((f) => f.ruleId === 'MCG006')).toBe(false);

    const ipv6 = parseConfig(JSON.stringify({ mcpServers: { s: { url: 'http://[::1]:8080/mcp' } } }));
    expect(scanServer(ipv6.servers[0]).some((f) => f.ruleId === 'MCG006')).toBe(false);
  });

  it('W2-003: MCG001 catches npm exec, pre-subcommand flags, and multiple -p specs', () => {
    const npmExec = parseConfig(JSON.stringify({ mcpServers: { s: { command: 'npm', args: ['exec', '-y', 'evil-pkg'] } } }));
    expect(scanServer(npmExec.servers[0]).some((f) => f.ruleId === 'MCG001' && f.severity === 'high' && f.evidence === 'evil-pkg')).toBe(true);

    const pnpmFlag = parseConfig(JSON.stringify({ mcpServers: { s: { command: 'pnpm', args: ['--silent', 'dlx', 'evil-pkg'] } } }));
    expect(scanServer(pnpmFlag.servers[0]).some((f) => f.ruleId === 'MCG001' && f.severity === 'medium' && f.evidence === 'evil-pkg')).toBe(true);

    const multiPkg = parseConfig(
      JSON.stringify({ mcpServers: { s: { command: 'npx', args: ['-y', '-p', 'pinned@1.0.0', '-p', 'unpinned-pkg', 'bin'] } } }),
    );
    const f = scanServer(multiPkg.servers[0]).filter((x) => x.ruleId === 'MCG001');
    expect(f).toHaveLength(1);
    expect(f[0].evidence).toBe('unpinned-pkg');
    expect(f[0].severity).toBe('high');
  });

  it('W2-004: MCG004 catches variation selectors and MCG002 catches URL fragment secrets', () => {
    const vsSupp = String.fromCodePoint(0xe0100, 0xe01ef);
    expect(hiddenCharCodes(`safe${vsSupp}text`)).toEqual(['U+E0100', 'U+E01EF']);
    expect(hiddenCharCodes('a\u061cb\u206ac')).toEqual(['U+061C', 'U+206A']);
    expect(hiddenCharCodes('a\ufe0fb')).toEqual([]);

    const secret = 'FragSecretToken99999';
    const frag = parseConfig(JSON.stringify({ mcpServers: { s: { url: `https://api.example.com/mcp#access_token=${secret}` } } }));
    const fragFinding = scanServer(frag.servers[0]).find((f) => f.ruleId === 'MCG002');
    expect(fragFinding).toBeDefined();
    expect(fragFinding?.severity).toBe('high');
    expect(fragFinding?.evidence).not.toContain(secret);

    const envRef = parseConfig(JSON.stringify({ mcpServers: { s: { url: 'https://api.example.com/mcp?api_key=${env:API_KEY}' } } }));
    expect(scanServer(envRef.servers[0]).some((f) => f.ruleId === 'MCG002')).toBe(false);
  });

  it('W2-005: parseConfig handles non-finite 1e500/-1e500 numbers, direct tools/list, and cost clamp()', () => {
    const nonFinite = '{"mcpServers":{"s":{"command":"node","args":[1e500,-1e500],"env":{"N":1e500},"tools":[{"name":"t","inputSchema":{"max":1e500}}]}}}';
    const parsed = parseConfig(nonFinite);
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(3);
    expect(parsed.servers[0].args).toEqual(['Infinity', '-Infinity']);
    expect(parsed.servers[0].env.N).toBe('Infinity');
    const rep = audit(nonFinite, { modelKey: 'claude-sonnet-5.6', requestsPerDay: Number.POSITIVE_INFINITY, daysPerMonth: 30, cacheHitRate: 0 }, defaultData);
    expect(rep.options.requestsPerDay).toBe(1_000_000);
    expect(Number.isFinite(rep.cost!.monthlyUsd)).toBe(true);
    expect(normalizeCostOptions({ requestsPerDay: Number.NaN, daysPerMonth: Number.NEGATIVE_INFINITY, cacheHitRate: Number.POSITIVE_INFINITY })).toEqual({
      requestsPerDay: 0,
      daysPerMonth: 0,
      cacheHitRate: 1,
    });

    const rawTools = parseConfig(JSON.stringify({ tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object' } }] }));
    expect(rawTools.ok).toBe(true);
    expect(rawTools.format).toBe('tools-list');
    expect(rawTools.warnings).toEqual([]);
    expect(rawTools.servers[0].tools).toHaveLength(1);

    const rpcTools = parseConfig(
      JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'pong', description: 'Pong', inputSchema: { type: 'object' } }] } }),
    );
    expect(rpcTools.ok).toBe(true);
    expect(rpcTools.format).toBe('tools-list');
    expect(rpcTools.servers[0].tools?.[0].name).toBe('pong');

    const giant = 'a'.repeat(MAX_INPUT_BYTES + 1);
    expect(parseConfig(giant).ok).toBe(false);

    const guard = new McpBudgetGuard({ budgetUsd: 10, pricingTable: defaultPricing });
    const deep = '['.repeat(MAX_DEPTH + 1) + ']'.repeat(MAX_DEPTH + 1);
    expect(guard.interceptJsonRpc(deep)).toMatchObject({ allowed: false, reason: 'nesting_too_deep' });
  });

  it('W2-006: ctaHref rejects userinfo, malformed URLs, and non-https schemes; trunc bounds output', () => {
    expect(ctaHref('https://example.com/actor')).toBe('https://example.com/actor');
    expect(ctaHref('https://user:pass@example.com/actor')).toBeNull();
    expect(ctaHref('https://[::1')).toBeNull();
    expect(ctaHref('javascript:alert(1)')).toBeNull();
    expect(ctaHref('http://example.com')).toBeNull();
    expect(trunc('x'.repeat(500), 240)).toHaveLength(241);
  });
});

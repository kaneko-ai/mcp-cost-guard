import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../../src/data/presets';
import { audit } from '../src/audit';
import { defaultData } from '../src/data';
import { stripJsonc } from '../src/jsonc';
import { parseConfig } from '../src/parse';

/** Seeded PRNG (mulberry32) so fuzz runs are reproducible in CI. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = '{}[]":,/*\\ \n\tabcxyz019-_.@~$\u200b\u202e\uFEFF' + String.fromCodePoint(0xe0041);

function randomString(r: () => number, max: number): string {
  const len = Math.floor(r() * max);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(r() * ALPHABET.length)];
  return s;
}

function mutate(r: () => number, text: string): string {
  let s = text;
  const ops = 1 + Math.floor(r() * 6);
  for (let i = 0; i < ops; i++) {
    const pos = Math.floor(r() * (s.length + 1));
    const op = Math.floor(r() * 3);
    if (op === 0) s = s.slice(0, pos) + s.slice(pos + 1);
    else if (op === 1) s = s.slice(0, pos) + ALPHABET[Math.floor(r() * ALPHABET.length)] + s.slice(pos);
    else s = s.slice(0, pos) + s.slice(pos + Math.floor(r() * 20));
  }
  return s;
}

function randomJsonValue(r: () => number, depth: number): unknown {
  const k = Math.floor(r() * (depth > 3 ? 5 : 8));
  switch (k) {
    case 0: return null;
    case 1: return r() < 0.5;
    case 2: return Math.floor(r() * 1e6) - 5e5;
    case 3: return randomString(r, 30);
    case 4: return ['npx', '-y', '/', '~', 'http://x.example', 'docker', 'run'][Math.floor(r() * 7)];
    case 5: return Array.from({ length: Math.floor(r() * 4) }, () => randomJsonValue(r, depth + 1));
    default: {
      const o: Record<string, unknown> = {};
      const keys = ['command', 'args', 'env', 'url', 'headers', 'tools', 'type', 'disabled', 'name', 'description', 'inputSchema', randomString(r, 6)];
      const n = Math.floor(r() * 5);
      for (let i = 0; i < n; i++) o[keys[Math.floor(r() * keys.length)]] = randomJsonValue(r, depth + 1);
      return o;
    }
  }
}

function assertSaneReport(text: string) {
  const rep = audit(text, { modelKey: 'gpt-6.2-sol', requestsPerDay: 123, daysPerMonth: 30, cacheHitRate: 0.3 }, defaultData);
  expect(Number.isFinite(rep.totals.overheadTokens)).toBe(true);
  expect(rep.totals.overheadTokens).toBeGreaterThanOrEqual(0);
  for (const c of rep.costByModel) {
    expect(Number.isFinite(c.monthlyUsd)).toBe(true);
    expect(c.monthlyUsd).toBeGreaterThanOrEqual(0);
    expect(c.monthlyRedundantUsd).toBeLessThanOrEqual(c.monthlyUsd + 1e-9);
  }
  if (!rep.parse.ok) expect(rep.parse.errors.length).toBeGreaterThan(0);
}

describe('fuzz: parser and audit never throw and stay finite', () => {
  it('random character soup (1500 cases)', () => {
    const r = rng(0xc0ffee);
    for (let i = 0; i < 1500; i++) {
      const s = randomString(r, 200);
      expect(() => stripJsonc(s)).not.toThrow();
      expect(() => parseConfig(s)).not.toThrow();
      assertSaneReport(s);
    }
  });

  it('mutated presets (1500 cases)', () => {
    const r = rng(42);
    for (let i = 0; i < 1500; i++) {
      const base = PRESETS[i % PRESETS.length].text;
      const s = mutate(r, base);
      expect(() => parseConfig(s)).not.toThrow();
      assertSaneReport(s);
    }
  });

  it('structurally random JSON server maps (1500 cases)', () => {
    const r = rng(7);
    for (let i = 0; i < 1500; i++) {
      const servers: Record<string, unknown> = {};
      const n = Math.floor(r() * 6);
      for (let j = 0; j < n; j++) servers[randomString(r, 8) || `s${j}`] = randomJsonValue(r, 0);
      const wrapper = [{ mcpServers: servers }, { servers }, { mcp: { servers } }, servers][Math.floor(r() * 4)];
      assertSaneReport(JSON.stringify(wrapper));
    }
  });

  it('deeply nested input does not overflow the parser wrapper', () => {
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    expect(() => parseConfig(`{"mcpServers":{"a":{"command":"x","args":${deep}}}}`)).not.toThrow();
  });

  it('pathological regex inputs finish quickly (no ReDoS)', () => {
    const evil = 'sk-' + '-'.repeat(50_000) + '!';
    const t0 = Date.now();
    audit(JSON.stringify({ mcpServers: { a: { command: 'npx', args: [evil], env: { API_TOKEN: evil } } } }), {}, defaultData);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../scripts/license-check.mjs');
const REPORT = resolve(__dirname, '../../../THIRD_PARTY_LICENSES.md');
const tempDirs: string[] = [];

function createSyntheticRepo(options: {
  directLicense?: string;
  runtimeDeps?: Record<string, string>;
  transitiveLicense?: string | null;
  extraNodeModuleOnly?: boolean;
  driftReport?: boolean;
}) {
  const dir = mkdtempSync(join(tmpdir(), 'mcg-lic-'));
  tempDirs.push(dir);
  const directLic = options.directLicense ?? 'MIT';
  const transLic = options.transitiveLicense === undefined ? 'ISC' : options.transitiveLicense;

  const pkg = {
    name: 'synthetic-app',
    version: '1.0.0',
    dependencies: options.runtimeDeps ?? {},
    devDependencies: { 'direct-tool': '1.0.0' },
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2));

  const lockPackages: Record<string, Record<string, unknown>> = {
    '': { name: 'synthetic-app', version: '1.0.0', devDependencies: { 'direct-tool': '1.0.0' } },
    'node_modules/direct-tool': { version: '1.0.0', dev: true, license: directLic },
    'node_modules/trans-dep': {
      version: '2.0.0',
      dev: true,
      ...(transLic !== null ? { license: transLic } : {}),
    },
  };
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'synthetic-app', lockfileVersion: 3, packages: lockPackages }, null, 2));

  mkdirSync(join(dir, 'node_modules/direct-tool'), { recursive: true });
  writeFileSync(join(dir, 'node_modules/direct-tool/package.json'), JSON.stringify({ name: 'direct-tool', version: '1.0.0', license: directLic }));
  mkdirSync(join(dir, 'node_modules/trans-dep'), { recursive: true });
  writeFileSync(
    join(dir, 'node_modules/trans-dep/package.json'),
    JSON.stringify({ name: 'trans-dep', version: '2.0.0', ...(transLic !== null ? { license: transLic } : {}) }),
  );
  if (options.extraNodeModuleOnly) {
    mkdirSync(join(dir, 'node_modules/unlisted-dep'), { recursive: true });
    writeFileSync(join(dir, 'node_modules/unlisted-dep/package.json'), JSON.stringify({ name: 'unlisted-dep', version: '0.1.0', license: 'MIT' }));
  }
  return dir;
}

function runLicense(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('license audit and THIRD_PARTY_LICENSES.md gate', () => {
  it('passes --check on the live repository with diff=0 and 205 unique audited packages', () => {
    expect(existsSync(REPORT)).toBe(true);
    const r = runLicense([]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('diff=0');
    expect(r.out).toContain('205 unique packages');

    const md = readFileSync(REPORT, 'utf8');
    expect(md).toContain('| Runtime dependencies (`dependencies`) | `0` |');
    expect(md).toContain('| Direct devDependencies | `9` |');
    expect(md).toContain('| Unique packages audited (direct + transitive) | `205` |');
    expect(md).toContain('| Unmitigated copyleft / GPL / AGPL / LGPL / SSPL / BUSL / non-commercial | `0` |');
  });

  it.each([
    'GPL-3.0-only',
    'AGPL-3.0-or-later',
    'LGPL-2.1-only',
    'SSPL-1.0',
    'BUSL-1.1',
    'MPL-2.0',
    'UNLICENSED',
  ])('fails closed when a transitive dependency uses %s', (badLicense) => {
    const dir = createSyntheticRepo({ transitiveLicense: badLicense });
    const r = runLicense(['--write', '--root', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('banned license');
  });

  it('fails closed when a transitive dependency omits license metadata', () => {
    const dir = createSyntheticRepo({ transitiveLicense: null });
    const r = runLicense(['--write', '--root', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('no license field');
  });

  it('enforces MIT/Apache-2.0 on direct deps while allowing transitive ISC and MIT OR GPL-3.0-only', () => {
    const badDirect = createSyntheticRepo({ directLicense: 'ISC' });
    const rBad = runLicense(['--write', '--root', badDirect]);
    expect(rBad.code).toBe(1);
    expect(rBad.out).toContain('direct dependency must be MIT or Apache-2.0');

    const okDual = createSyntheticRepo({ directLicense: 'Apache-2.0', transitiveLicense: '(MIT OR GPL-3.0-only)' });
    const rOk = runLicense(['--write', '--root', okDual]);
    expect(rOk.code, rOk.out).toBe(0);
    expect(runLicense(['--check', '--root', okDual]).code).toBe(0);
  });

  it('fails closed on runtime dependencies, unlocked node_modules packages, and report drift', () => {
    const withRuntime = createSyntheticRepo({ runtimeDeps: { 'direct-tool': '1.0.0' } });
    const rRuntime = runLicense(['--write', '--root', withRuntime]);
    expect(rRuntime.code).toBe(1);
    expect(rRuntime.out).toContain('runtime dependencies must be empty');

    const unlocked = createSyntheticRepo({ extraNodeModuleOnly: true });
    const rUnlocked = runLicense(['--write', '--root', unlocked]);
    expect(rUnlocked.code).toBe(1);
    expect(rUnlocked.out).toContain('missing from package-lock.json');

    const driftDir = createSyntheticRepo({});
    expect(runLicense(['--write', '--root', driftDir]).code).toBe(0);
    writeFileSync(join(driftDir, 'THIRD_PARTY_LICENSES.md'), '# drifted\n');
    const rDrift = runLicense(['--check', '--root', driftDir]);
    expect(rDrift.code).toBe(1);
    expect(rDrift.out).toContain('drift detected');
  });
});

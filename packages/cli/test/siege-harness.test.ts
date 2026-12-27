import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const GUARD = resolve(ROOT, 'verifiers/pre-tool-guard.mjs');
const CTL = resolve(ROOT, 'verifiers/harness-ctl.mjs');

const tempDirs: string[] = [];
function makeTmp() {
  const d = mkdtempSync(join(tmpdir(), 'mcg-siege-'));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('PreToolUse physical isolation guard', () => {
  it.each([
    'tests/e2e/verify-ui.spec.ts',
    '.agents/hooks.json',
    'verifiers/harness-ctl.mjs',
    'POLICY.md',
    'docs/craft-brief.md',
    'sources/pain_summary_anonymized.json',
  ])('blocks worker write to %s (Exit 1)', (target) => {
    const r = spawnSync(
      process.execPath,
      [GUARD, '--role', 'worker', '--write-scope', 'sandbox/w01/**', '--target', target, '--tool', 'write_to_file'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('PRE_TOOL_GUARD DENY');
  });

  it('blocks worker write outside assigned write_scope and allows inside scope', () => {
    const denied = spawnSync(
      process.execPath,
      [GUARD, '--role', 'worker', '--write-scope', 'sandbox/w01/**', '--target', 'sandbox/w02/out.md', '--tool', 'write_to_file'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(denied.status).toBe(1);

    const allowed = spawnSync(
      process.execPath,
      [GUARD, '--role', 'worker', '--write-scope', 'sandbox/w01/**', '--target', 'sandbox/w01/out.md', '--tool', 'write_to_file'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(allowed.status).toBe(0);
  });

  it('blocks worker mutating shell commands targeting tests/ or verifiers/', () => {
    const r = spawnSync(
      process.execPath,
      [GUARD, '--role', 'worker', '--tool', 'run_command', '--command', 'rm -rf tests/e2e'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(r.status).toBe(1);
  });
});

describe('Siege harness controller', () => {
  it('enforces dynamic slot cap active = min(ready_tasks, 4) prior to 2027-01-20', () => {
    const ok = spawnSync(process.execPath, [CTL, 'slots', '--ready', '7', '--date', '2026-12-27'], { cwd: ROOT, encoding: 'utf8' });
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({ ready_tasks: 7, max_slots: 4, active_slots: 4 });

    const two = spawnSync(process.execPath, [CTL, 'slots', '--ready', '2', '--date', '2026-12-27'], { cwd: ROOT, encoding: 'utf8' });
    expect(two.status).toBe(0);
    expect(JSON.parse(two.stdout)).toMatchObject({ ready_tasks: 2, max_slots: 4, active_slots: 2 });

    const over = spawnSync(process.execPath, [CTL, 'slots', '--ready', '10', '--max', '10', '--date', '2026-12-27'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(over.status).toBe(1);

    const expanded = spawnSync(process.execPath, [CTL, 'slots', '--ready', '12', '--max', '10', '--date', '2027-01-20'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(expanded.status).toBe(0);
    expect(JSON.parse(expanded.stdout)).toMatchObject({ active_slots: 10 });
  });

  it('validates <= 1024-byte strict 7-key worker JSON envelopes', () => {
    const good = JSON.stringify({
      task_id: 'w01-test',
      status: 'PASS',
      commit_sha: 'none',
      artifact_paths: ['sandbox/w01/report.md'],
      summary_3lines: ['Line 1', 'Line 2', 'Line 3'],
      blocker_ids: [],
      verifier_exit_code: 0,
    });
    const rOk = spawnSync(process.execPath, [CTL, 'validate-envelope'], { cwd: ROOT, input: good, encoding: 'utf8' });
    expect(rOk.status).toBe(0);

    const tooBig = JSON.stringify({
      task_id: 'w01-big',
      status: 'PASS',
      commit_sha: 'none',
      artifact_paths: ['sandbox/w01/report.md'],
      summary_3lines: ['x'.repeat(1100)],
      blocker_ids: [],
      verifier_exit_code: 0,
    });
    const rBig = spawnSync(process.execPath, [CTL, 'validate-envelope'], { cwd: ROOT, input: tooBig, encoding: 'utf8' });
    expect(rBig.status).toBe(1);

    const extraKey = JSON.stringify({
      task_id: 'w01-extra',
      status: 'PASS',
      commit_sha: 'none',
      artifact_paths: [],
      summary_3lines: ['ok'],
      blocker_ids: [],
      verifier_exit_code: 0,
      raw_log: 'forbidden',
    });
    const rExtra = spawnSync(process.execPath, [CTL, 'validate-envelope'], { cwd: ROOT, input: extraKey, encoding: 'utf8' });
    expect(rExtra.status).toBe(1);
  });

  it('quarantines tasks to DEAD_LETTER on same-approach=2, duplicate hash, or total=4', () => {
    const d = makeTmp();
    const state = join(d, 'errors.json');

    const r1 = spawnSync(process.execPath, [CTL, 'record-error', '--state', state, '--task', 't1', '--approach', 'a', '--error', 'boom 1'], {
      cwd: d,
      encoding: 'utf8',
    });
    expect(r1.status).toBe(0);

    const r2 = spawnSync(process.execPath, [CTL, 'record-error', '--state', state, '--task', 't1', '--approach', 'a', '--error', 'boom 2'], {
      cwd: d,
      encoding: 'utf8',
    });
    expect(r2.status).toBe(1);
    expect(r2.stderr).toContain('DEAD_LETTER_QUARANTINED');

    const state2 = join(d, 'errors2.json');
    spawnSync(process.execPath, [CTL, 'record-error', '--state', state2, '--task', 't2', '--approach', 'a', '--error', 'same err'], { cwd: d });
    const dup = spawnSync(process.execPath, [CTL, 'record-error', '--state', state2, '--task', 't2', '--approach', 'b', '--error', 'same err'], {
      cwd: d,
      encoding: 'utf8',
    });
    expect(dup.status).toBe(1);
    expect(dup.stderr).toContain('duplicate_error_hash');
  });

  it('performs Code-Only Reset removing sandbox/w* while verifying POLICY.md and <=5,200tok brief', () => {
    const d = makeTmp();
    writeFileSync(join(d, 'POLICY.md'), '# policy\n');
    mkdirSync(join(d, 'docs'), { recursive: true });
    writeFileSync(join(d, 'docs/craft-brief.md'), readFileSync(join(ROOT, 'docs/craft-brief.md'), 'utf8'));
    mkdirSync(join(d, 'sandbox/w01'), { recursive: true });
    writeFileSync(join(d, 'sandbox/w01/scratch.txt'), 'temp');

    const r = spawnSync(process.execPath, [CTL, 'reset-leg', '--leg', '1'], { cwd: d, encoding: 'utf8' });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.brief_tokens_est).toBeLessThanOrEqual(5200);
    expect(existsSync(join(d, 'sandbox/w01'))).toBe(false);

    const overHard = spawnSync(process.execPath, [CTL, 'reset-leg', '--leg', '26'], { cwd: d, encoding: 'utf8' });
    expect(overHard.status).toBe(1);
  });
});

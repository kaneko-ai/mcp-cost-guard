#!/usr/bin/env node
/**
 * Deterministic Siege Harness controller:
 *  - slots --ready <N> [--max <M>] [--date YYYY-MM-DD]
 *  - validate-envelope [--file <path>] (or stdin)
 *  - record-error --state <jsonPath> --task <id> --approach <id> --error <msg>
 *  - reset-leg --leg <N>
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REQUIRED_KEYS = [
  'task_id',
  'status',
  'commit_sha',
  'artifact_paths',
  'summary_3lines',
  'blocker_ids',
  'verifier_exit_code',
];
const VALID_STATUSES = new Set(['PASS', 'FAIL', 'BLOCKED', 'DEAD_LETTER']);
const MAX_ENVELOPE_BYTES = 1024;
const MAX_BRIEF_TOKENS = 5200;
const SOFT_MAX_LEGS = 16;
const HARD_MAX_LEGS = 25;
const EXPANSION_DATE = '2027-01-20';

function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        out[a.slice(2)] = argv[++i];
      } else {
        out[a.slice(2)] = 'true';
      }
    }
  }
  return out;
}

function cmdSlots(flags) {
  const ready = Number(flags.ready);
  if (!Number.isInteger(ready) || ready < 0) {
    console.error('slots error: --ready must be a non-negative integer');
    process.exit(1);
  }
  const date = flags.date ?? new Date().toISOString().slice(0, 10);
  const maxSlots = flags.max !== undefined ? Number(flags.max) : 4;
  if (!Number.isInteger(maxSlots) || maxSlots < 1) {
    console.error('slots error: --max must be a positive integer');
    process.exit(1);
  }
  if (maxSlots > 4 && date < EXPANSION_DATE) {
    console.error(`slots error: max_slots=${maxSlots} exceeds cap 4 prior to ${EXPANSION_DATE} (date=${date})`);
    process.exit(1);
  }
  if (maxSlots > 12) {
    console.error(`slots error: max_slots=${maxSlots} exceeds global cap 12`);
    process.exit(1);
  }
  const activeSlots = Math.min(ready, maxSlots);
  console.log(JSON.stringify({ ready_tasks: ready, max_slots: maxSlots, active_slots: activeSlots, date }));
}

function cmdValidateEnvelope(flags) {
  const raw = flags.file ? readFileSync(resolve(process.cwd(), flags.file), 'utf8') : readFileSync(0, 'utf8');
  const bytes = Buffer.byteLength(raw, 'utf8');
  const errors = [];
  if (bytes > MAX_ENVELOPE_BYTES) {
    errors.push(`envelope size ${bytes} bytes exceeds ${MAX_ENVELOPE_BYTES}-byte limit`);
  }
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    console.error(`validate-envelope FAILED: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
    process.exit(1);
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    console.error('validate-envelope FAILED: envelope must be a JSON object');
    process.exit(1);
  }
  const keys = Object.keys(obj);
  for (const k of REQUIRED_KEYS) {
    if (!Object.hasOwn(obj, k)) errors.push(`missing required key "${k}"`);
  }
  for (const k of keys) {
    if (!REQUIRED_KEYS.includes(k)) errors.push(`unexpected extra key "${k}"`);
  }
  if (typeof obj.task_id !== 'string' || obj.task_id.trim() === '') errors.push('task_id must be a non-empty string');
  if (typeof obj.status !== 'string' || !VALID_STATUSES.has(obj.status)) errors.push('status must be PASS|FAIL|BLOCKED|DEAD_LETTER');
  if (typeof obj.commit_sha !== 'string') errors.push('commit_sha must be a string');
  if (!Array.isArray(obj.artifact_paths) || !obj.artifact_paths.every((x) => typeof x === 'string')) {
    errors.push('artifact_paths must be a string array');
  }
  if (
    !Array.isArray(obj.summary_3lines) ||
    obj.summary_3lines.length > 3 ||
    !obj.summary_3lines.every((x) => typeof x === 'string')
  ) {
    errors.push('summary_3lines must be a string array with at most 3 items');
  }
  if (!Array.isArray(obj.blocker_ids) || !obj.blocker_ids.every((x) => typeof x === 'string')) {
    errors.push('blocker_ids must be a string array');
  }
  if (!Number.isInteger(obj.verifier_exit_code)) errors.push('verifier_exit_code must be an integer');

  if (errors.length > 0) {
    console.error(`validate-envelope FAILED (${errors.length}): ${errors.join('; ')}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, bytes, task_id: obj.task_id, status: obj.status }));
}

function cmdRecordError(flags) {
  if (!flags.state || !flags.task || !flags.approach || flags.error === undefined) {
    console.error('record-error usage: --state <path> --task <id> --approach <id> --error <msg>');
    process.exit(1);
  }
  const statePath = resolve(process.cwd(), flags.state);
  let state = { tasks: {}, dead_letter: [] };
  if (existsSync(statePath)) {
    state = JSON.parse(readFileSync(statePath, 'utf8'));
  }
  const normalizedErr = String(flags.error).trim().replace(/\s+/g, ' ');
  const errorHash = createHash('sha256').update(normalizedErr).digest('hex');
  const t = state.tasks[flags.task] ?? { attempts: 0, approaches: {}, error_hashes: [], status: 'OPEN' };
  const duplicateHash = t.error_hashes.includes(errorHash);
  t.attempts += 1;
  t.approaches[flags.approach] = (t.approaches[flags.approach] ?? 0) + 1;
  if (!duplicateHash) t.error_hashes.push(errorHash);

  let reason = null;
  if (duplicateHash) reason = 'duplicate_error_hash';
  else if (t.approaches[flags.approach] >= 2) reason = 'same_approach_limit_2';
  else if (t.attempts >= 4) reason = 'total_attempts_limit_4';

  if (reason) {
    t.status = 'DEAD_LETTER';
    t.quarantine_reason = reason;
    state.dead_letter.push({ task_id: flags.task, reason, error_hash: errorHash, attempts: t.attempts });
  }
  state.tasks[flags.task] = t;
  mkdirSync(resolve(statePath, '..'), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');

  if (reason) {
    console.error(JSON.stringify({ status: 'DEAD_LETTER_QUARANTINED', task_id: flags.task, reason, error_hash: errorHash, attempts: t.attempts }));
    process.exit(1);
  }
  console.log(JSON.stringify({ status: 'RETRY_ALLOWED', task_id: flags.task, error_hash: errorHash, attempts: t.attempts, approach_count: t.approaches[flags.approach] }));
}

function cmdResetLeg(flags) {
  const leg = Number(flags.leg);
  if (!Number.isInteger(leg) || leg < 1) {
    console.error('reset-leg error: --leg must be a positive integer');
    process.exit(1);
  }
  if (leg > HARD_MAX_LEGS) {
    console.error(`reset-leg error: leg ${leg} exceeds hard limit ${HARD_MAX_LEGS}`);
    process.exit(1);
  }
  const cwd = process.cwd();
  const policyPath = resolve(cwd, 'POLICY.md');
  const briefPath = resolve(cwd, 'docs/craft-brief.md');
  if (!existsSync(policyPath)) {
    console.error('reset-leg error: POLICY.md missing');
    process.exit(1);
  }
  if (!existsSync(briefPath)) {
    console.error('reset-leg error: docs/craft-brief.md missing');
    process.exit(1);
  }
  const briefText = readFileSync(briefPath, 'utf8');
  const estTokens = Math.ceil(briefText.length / 4);
  if (estTokens > MAX_BRIEF_TOKENS) {
    console.error(`reset-leg error: docs/craft-brief.md is ${estTokens} est tokens > ${MAX_BRIEF_TOKENS}`);
    process.exit(1);
  }
  const sandboxDir = resolve(cwd, 'sandbox');
  const removed = [];
  if (existsSync(sandboxDir)) {
    for (const name of readdirSync(sandboxDir)) {
      if (name.startsWith('w')) {
        rmSync(join(sandboxDir, name), { recursive: true, force: true });
        removed.push(name);
      }
    }
  }
  console.log(
    JSON.stringify({
      ok: true,
      leg,
      soft_limit_warning: leg > SOFT_MAX_LEGS,
      brief_tokens_est: estTokens,
      brief_tokens_cap: MAX_BRIEF_TOKENS,
      removed_sandboxes: removed,
    }),
  );
}

function main() {
  const [sub, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  if (sub === 'slots') cmdSlots(flags);
  else if (sub === 'validate-envelope') cmdValidateEnvelope(flags);
  else if (sub === 'record-error') cmdRecordError(flags);
  else if (sub === 'reset-leg') cmdResetLeg(flags);
  else {
    console.error('Usage: harness-ctl.mjs <slots|validate-envelope|record-error|reset-leg> [flags]');
    process.exit(1);
  }
}

main();

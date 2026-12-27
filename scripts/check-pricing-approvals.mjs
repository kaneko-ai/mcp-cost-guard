#!/usr/bin/env node
/**
 * CI gate verifying that pending-approval pricing fields remain quarantined
 * behind `[APPROVAL_PENDING approved=false]` comments and never leak into active rates.
 *
 * Usage:
 *   node scripts/check-pricing-approvals.mjs [--pricing <path>] [--todo <path>]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const APPROVAL_PENDING_TAG = '[APPROVAL_PENDING approved=false]';
const VALID_FIELDS = new Set([
  'input_per_1m_usd',
  'output_per_1m_usd',
  'cached_input_per_1m_usd',
  'cache_write_per_1m_usd',
  'scheduled_cache_write_per_1m_usd',
]);

function parseArgs(argv) {
  let pricingPath = 'src/data/model_pricing.json';
  let todoPath = 'audit/pricing-verification-todo.md';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--pricing' && argv[i + 1]) {
      pricingPath = argv[++i];
    } else if (arg.startsWith('--pricing=')) {
      pricingPath = arg.slice('--pricing='.length);
    } else if (arg === '--todo' && argv[i + 1]) {
      todoPath = argv[++i];
    } else if (arg.startsWith('--todo=')) {
      todoPath = arg.slice('--todo='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return {
    pricingPath: resolve(process.cwd(), pricingPath),
    todoPath: resolve(process.cwd(), todoPath),
  };
}

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function extractNumbers(line) {
  const matches = line.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  return matches.map((s) => Number(s)).filter((n) => Number.isFinite(n));
}

function main() {
  const { pricingPath, todoPath } = parseArgs(process.argv.slice(2));
  const table = JSON.parse(readFileSync(pricingPath, 'utf8'));
  const todo = readFileSync(todoPath, 'utf8');
  const errors = [];

  if (!isPlainObject(table) || !Array.isArray(table.models)) {
    errors.push('pricing table must contain a models array');
  } else {
    const byKey = new Map();
    let totalPending = 0;

    for (const m of table.models) {
      if (!isPlainObject(m) || typeof m.key !== 'string') continue;
      byKey.set(m.key, m);

      if (m.pending_approvals === undefined) continue;
      if (!Array.isArray(m.pending_approvals)) {
        errors.push(`${m.key}: pending_approvals must be an array`);
        continue;
      }

      const seen = new Set();
      for (let i = 0; i < m.pending_approvals.length; i++) {
        const p = m.pending_approvals[i];
        totalPending++;
        if (!isPlainObject(p)) {
          errors.push(`${m.key}: pending_approvals[${i}] must be an object`);
          continue;
        }
        if (typeof p.field !== 'string' || !VALID_FIELDS.has(p.field)) {
          errors.push(`${m.key}: pending_approvals[${i}] has invalid field "${String(p.field)}"`);
          continue;
        }
        const dedupeKey = `${p.field}@${p.effective_date ?? ''}`;
        if (seen.has(dedupeKey)) {
          errors.push(`${m.key}: duplicate pending_approvals entry for ${dedupeKey}`);
        }
        seen.add(dedupeKey);

        if (p.approved !== false) {
          errors.push(
            `${m.key}: pending_approvals[${i}] (${p.field}) has approved=${String(p.approved)}; promote approved rate and remove pending entry`,
          );
          continue;
        }
        if (typeof p.comment !== 'string' || !p.comment.includes(APPROVAL_PENDING_TAG)) {
          errors.push(`${m.key}: pending_approvals[${i}] (${p.field}) missing "${APPROVAL_PENDING_TAG}" comment tag`);
        }
        if (typeof p.candidate_value_per_1m_usd !== 'number' || !Number.isFinite(p.candidate_value_per_1m_usd)) {
          errors.push(`${m.key}: pending_approvals[${i}] (${p.field}) invalid candidate_value_per_1m_usd`);
          continue;
        }

        const cand = p.candidate_value_per_1m_usd;
        if (p.field === 'scheduled_cache_write_per_1m_usd') {
          if (typeof p.effective_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.effective_date)) {
            errors.push(`${m.key}: pending_approvals[${i}] requires valid effective_date`);
          } else if (Array.isArray(m.scheduled_rates)) {
            const leak = m.scheduled_rates.find(
              (s) =>
                isPlainObject(s) &&
                s.effective_date === p.effective_date &&
                (s.cache_write_per_1m_usd !== undefined || s.cache_write_input_multiplier !== undefined),
            );
            if (leak) {
              errors.push(
                `${m.key}: unapproved scheduled_cache_write_per_1m_usd (${cand}) on ${p.effective_date} leaked into scheduled_rates`,
              );
            }
          }
        } else {
          if (m[p.field] === cand) {
            errors.push(`${m.key}: unapproved ${p.field} (${cand}) is active while approved=false`);
          }
          if (p.field === 'cached_input_per_1m_usd' && Array.isArray(m.scheduled_rates)) {
            const leak = m.scheduled_rates.find((s) => isPlainObject(s) && s.cached_input_per_1m_usd === cand);
            if (leak) {
              errors.push(`${m.key}: unapproved cached_input_per_1m_usd (${cand}) leaked into scheduled_rates`);
            }
          }
        }
      }
    }

    // Cross-check unchecked "- [ ]" sign-off items in audit/pricing-verification-todo.md.
    const lines = todo.split('\n');
    let checkedTodoItems = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.startsWith('- [ ]')) continue;
      for (const [modelKey, modelEntry] of byKey.entries()) {
        if (!line.includes(`\`${modelKey}\``)) continue;
        checkedTodoItems++;
        const pending = Array.isArray(modelEntry.pending_approvals) ? modelEntry.pending_approvals : [];
        const nums = extractNumbers(line);
        const matchingCandidates = pending.filter(
          (p) =>
            isPlainObject(p) &&
            p.approved === false &&
            typeof p.candidate_value_per_1m_usd === 'number' &&
            nums.some((n) => Math.abs(n - p.candidate_value_per_1m_usd) <= 1e-9),
        );
        if (matchingCandidates.length === 0) {
          errors.push(
            `todo:${i + 1}: unchecked approval item for "${modelKey}" is not backed by an approved=false entry in pending_approvals`,
          );
        }
      }
    }

    if (errors.length === 0) {
      console.log(
        `pricing approvals check passed: ${totalPending} quarantined pending item(s), ${checkedTodoItems} checklist cross-check(s), 0 leaks.`,
      );
      return;
    }
  }

  console.error(`pricing approvals check FAILED (${errors.length} issue(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

main();

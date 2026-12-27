#!/usr/bin/env node
/**
 * Deterministic Hard-Fail verifier for Phase 3 Enterprise-Sales Value Audit Roleplay.
 * Exits 1 if ANY hard-fail condition triggers:
 *  - total_score < 80 (out of 100 across five 20-point rubric dimensions)
 *  - numerical_contradictions > 0 (also cross-checks key figures vs live CLI)
 *  - missing owner, ISO deadline (YYYY-MM-DD), or exit_rollback_criteria
 *  - unbroken_objections >= 2
 *  - non_expert_fatals > 0
 *  - Free-deletion wall: missing or >240-char single-line `free_deletion_one_liner`
 *  - Price-segment mismatch: `segment_offer_alignment.pitches_99_ci_to_solo !== false`
 *  - Soft-labor padding ban: `hard_cost_roi_check.includes_soft_labor_in_roi !== false`
 *    or `hard_api_monthly_savings_usd <= primary_offer_price_usd`
 *  - Retracted offer phrases (`2027-02-01` or `$0 pilot`) present in audit/launch docs
 *  - Missing adversary personas (`p5_conservative_tech_lead`, `p6_budget_blocking_em_finance`)
 *  - Invalid UNSOLVED_QA.tsv (header or empty cells)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const REPORT_JSON = resolve(ROOT, 'audit/value-audit-grading-report.json');
const TRANSCRIPT = resolve(ROOT, 'audit/enterprise-sales-roleplay-transcript.md');
const PERSONAS = resolve(ROOT, 'audit/non-expert-4views-blind-test.md');
const LAUNCH_BRIEF = resolve(ROOT, 'LAUNCH_BRIEF.md');
const QA_TSV = resolve(ROOT, 'UNSOLVED_QA.tsv');

const REQUIRED_STAGES = ['facts', 'quant_loss', 'workaround_cost', 'switching_barrier', 'immediate_price'];
const REQUIRED_OBJECTIONS = [
  'price_too_high',
  'current_workflow_fine',
  'compare_competitors_next_month',
  'no_manager_approval',
  'migration_failure_risk',
];
const REQUIRED_DIMS = [
  'discovery_depth',
  'quant_math_integrity',
  'objection_breakthrough',
  'decision_governance',
  'plain_clarity_next_step',
];

const errors = [];

function checkFile(p, label) {
  if (!existsSync(p)) {
    errors.push(`missing ${label}: ${p}`);
    return null;
  }
  return readFileSync(p, 'utf8');
}

const rawJson = checkFile(REPORT_JSON, 'grading report');
const rawTx = checkFile(TRANSCRIPT, 'roleplay transcript');
const rawPersonas = checkFile(PERSONAS, 'persona audit');
const rawLaunch = checkFile(LAUNCH_BRIEF, 'LAUNCH_BRIEF.md');
const rawTsv = checkFile(QA_TSV, 'UNSOLVED_QA.tsv');

if (rawJson) {
  let rep;
  try {
    rep = JSON.parse(rawJson);
  } catch (err) {
    errors.push(`invalid JSON in grading report: ${err instanceof Error ? err.message : String(err)}`);
    rep = null;
  }
  if (rep) {
    if (!Number.isInteger(rep.rounds) || rep.rounds < 3 || rep.rounds > 6) {
      errors.push(`rounds=${String(rep.rounds)} must be integer in [3, 6]`);
    }
    const stages = Array.isArray(rep.deep_dive_stages_covered) ? rep.deep_dive_stages_covered : [];
    for (const s of REQUIRED_STAGES) {
      if (!stages.includes(s)) errors.push(`missing deep-dive stage: ${s}`);
    }
    const objections = Array.isArray(rep.objections_evaluated) ? rep.objections_evaluated : [];
    const objMap = new Map(objections.map((o) => [o.id, o]));
    let unbroken = 0;
    for (const oid of REQUIRED_OBJECTIONS) {
      const o = objMap.get(oid);
      if (!o) {
        errors.push(`missing objection evaluation: ${oid}`);
        unbroken++;
      } else if (o.broken !== true) {
        unbroken++;
      }
    }
    if (rep.unbroken_objections !== unbroken) {
      errors.push(`unbroken_objections mismatch: reported=${rep.unbroken_objections}, actual=${unbroken}`);
    }
    if (unbroken >= 2) {
      errors.push(`HARD FAIL: unbroken_objections=${unbroken} (>= 2)`);
    }

    const rubric = rep.rubric_scores ?? {};
    let sum = 0;
    for (const d of REQUIRED_DIMS) {
      const sc = rubric[d];
      if (typeof sc !== 'number' || !Number.isFinite(sc) || sc < 0 || sc > 20) {
        errors.push(`invalid rubric score for ${d}: ${String(sc)}`);
      } else {
        sum += sc;
        if (sc < 20) {
          const ded = (rep.deductions ?? []).find((x) => x.dimension === d);
          if (!ded || !ded.verbatim_quote || !ded.ng_reason || !ded.value_audit_replacement_line) {
            errors.push(`dimension ${d} scored ${sc}/20 without complete verbatim_quote + ng_reason + value_audit_replacement_line`);
          }
        }
      }
    }
    if (rep.total_score !== sum) {
      errors.push(`total_score mismatch: reported=${rep.total_score}, sum=${sum}`);
    }
    if (sum < 80) {
      errors.push(`HARD FAIL: total_score=${sum} (< 80)`);
    }
    if (rep.numerical_contradictions !== 0) {
      errors.push(`HARD FAIL: numerical_contradictions=${String(rep.numerical_contradictions)} (> 0)`);
    }
    if (rep.non_expert_fatals !== 0) {
      errors.push(`HARD FAIL: non_expert_fatals=${String(rep.non_expert_fatals)} (> 0)`);
    }

    // P0-5 Hard-Fail 1: Free-deletion wall (single concise sentence <= 240 chars)
    const oneLiner = rep.free_deletion_one_liner;
    if (typeof oneLiner !== 'string' || !oneLiner.trim() || oneLiner.includes('\n') || oneLiner.length > 240) {
      errors.push('HARD FAIL: free_deletion_one_liner missing, multiline, or exceeds 240 chars');
    }

    // P0-5 Hard-Fail 2: Price-segment mismatch
    const seg = rep.segment_offer_alignment ?? {};
    if (seg.pitches_99_ci_to_solo !== false || !seg.solo_20usd_tier_offer) {
      errors.push('HARD FAIL: price-segment mismatch (solo $20 tier must never receive $99/mo CI pitch)');
    }

    // P0-5 Hard-Fail 3: Soft-labor padding ban
    const roi = rep.hard_cost_roi_check ?? {};
    if (
      roi.includes_soft_labor_in_roi !== false ||
      typeof roi.hard_api_monthly_savings_usd !== 'number' ||
      typeof roi.primary_offer_price_usd !== 'number' ||
      roi.hard_api_monthly_savings_usd <= roi.primary_offer_price_usd
    ) {
      errors.push('HARD FAIL: ROI must rely strictly on hard API savings > primary offer price with includes_soft_labor_in_roi=false');
    }

    const deal = rep.commitment_terms ?? {};
    if (!deal.owner || typeof deal.owner !== 'string' || !deal.owner.trim()) {
      errors.push('HARD FAIL: missing explicit owner in commitment_terms');
    }
    if (!deal.deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deal.deadline)) {
      errors.push(`HARD FAIL: missing valid ISO deadline (YYYY-MM-DD), got "${String(deal.deadline)}"`);
    }
    if (!deal.exit_rollback_criteria || typeof deal.exit_rollback_criteria !== 'string' || !deal.exit_rollback_criteria.trim()) {
      errors.push('HARD FAIL: missing exit_rollback_criteria in commitment_terms');
    }
  }
}

// Check retracted offer terms across active audit & launch docs
for (const [label, text] of [
  ['value-audit-grading-report.json', rawJson],
  ['enterprise-sales-roleplay-transcript.md', rawTx],
  ['LAUNCH_BRIEF.md', rawLaunch],
  ['UNSOLVED_QA.tsv', rawTsv],
]) {
  if (!text) continue;
  if (/2027-02-01|\$0\s+pilot/i.test(text)) {
    errors.push(`HARD FAIL: retracted "$0 pilot" or "2027-02-01" term found in ${label}`);
  }
}

// Check new adversary personas exist in audit/non-expert-4views-blind-test.md
if (rawPersonas) {
  for (const pid of ['p5_conservative_tech_lead', 'p6_budget_blocking_em_finance']) {
    if (!rawPersonas.includes(pid)) {
      errors.push(`HARD FAIL: missing adversary persona "${pid}" in audit/non-expert-4views-blind-test.md`);
    }
  }
}

// Cross-check live CLI anchor figure inside transcript to block fabricated pricing
if (rawTx) {
  try {
    const out = execFileSync(process.execPath, ['bin/mcp-cost-guard.mjs', 'audit', 'examples/bloated-40.json', '--model', 'claude-sonnet-5.6', '--requests', '200', '--days', '30', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const d = JSON.parse(out);
    const expectedMonthly = d.cost.monthlyUsd.toFixed(2);
    if (!rawTx.includes(expectedMonthly)) {
      errors.push(`transcript missing verified bloated-40 monthly figure $${expectedMonthly}`);
    }
    if (!rawTx.includes('20,679') && !rawTx.includes('20679')) {
      errors.push('transcript missing verified bloated-40 token count 20,679');
    }
  } catch (err) {
    errors.push(`failed live CLI parity check: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// Validate UNSOLVED_QA.tsv (4 columns, zero empty cells)
if (rawTsv) {
  const lines = rawTsv.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    errors.push('UNSOLVED_QA.tsv must contain header plus at least 1 row');
  } else {
    const header = lines[0].split('\t');
    if (header.join('\t') !== 'question\tplain_answer\towner\tupdated_at') {
      errors.push(`UNSOLVED_QA.tsv invalid header: "${lines[0]}"`);
    }
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split('\t');
      if (cols.length !== 4 || cols.some((c) => c.trim() === '')) {
        errors.push(`UNSOLVED_QA.tsv line ${i + 1} must have 4 non-empty tab-separated columns`);
      }
      if (cols[3] && !/^\d{4}-\d{2}-\d{2}$/.test(cols[3].trim())) {
        errors.push(`UNSOLVED_QA.tsv line ${i + 1} updated_at must be YYYY-MM-DD`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`ROLEPLAY VERIFICATION FAILED (${errors.length} issue(s)):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log('ROLEPLAY VERIFICATION PASSED: score >= 80, 0 contradictions, hard-cost ROI ok, free-deletion wall ok, segment match ok, adversary personas present, UNSOLVED_QA.tsv valid.');

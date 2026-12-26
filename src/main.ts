import './styles.css';
import { audit, computeCost, defaultData, formatInt, formatUsd } from '../packages/core/src/index';
import type { AuditReport, Finding } from '../packages/core/src/index';
import { ctaHref, trunc } from './config';
import { MEASURED_PRESET_IDS, PRESETS, type Preset } from './data/presets';

export { trunc };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Escape every user-derived string before it touches innerHTML. */
export function esc(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname || 'source';
  } catch (err) {
    if (err instanceof TypeError) return 'source';
    throw err;
  }
}

const els = {
  presets: $('presets'),
  presetCompare: $('preset-compare'),
  config: $<HTMLTextAreaElement>('config'),
  status: $('parse-status'),
  monthly: $('monthly-cost'),
  sub: $('readout-sub'),
  stats: $('readout-stats'),
  model: $<HTMLSelectElement>('model'),
  requests: $<HTMLInputElement>('requests'),
  requestsRange: $<HTMLInputElement>('requests-range'),
  cache: $<HTMLInputElement>('cache'),
  cacheOut: $('cache-out'),
  days: $<HTMLInputElement>('days'),
  servers: $('servers-table'),
  findings: $('findings'),
  redundancy: $('redundancy'),
  compare: $('compare-table'),
  formula: $('formula'),
  pricing: $('pricing-table'),
  cta: $('cta-body'),
};

const DEFAULT_MODEL = 'claude-sonnet-5.6';
const DEFAULT_PRESET = 'bloated-40';
let activePresetId: string | null = DEFAULT_PRESET;

// ------------------------------------------------------------------ setup
function setupModels() {
  const byProvider = new Map<string, typeof defaultData.pricing.models>();
  for (const m of defaultData.pricing.models) {
    byProvider.set(m.provider, [...(byProvider.get(m.provider) ?? []), m]);
  }
  els.model.innerHTML = [...byProvider.entries()]
    .map(
      ([prov, models]) =>
        `<optgroup label="${esc(prov)}">${models
          .map((m) => `<option value="${esc(m.key)}">${esc(m.model)} · $${m.input_per_1m_usd}/1M in</option>`)
          .join('')}</optgroup>`,
    )
    .join('');
  els.model.value = DEFAULT_MODEL;
}

function renderPresetButton(p: Preset): string {
  return `<button type="button" class="preset" data-preset="${esc(p.id)}" aria-pressed="false" title="${esc(p.blurb)}">${esc(p.label)}</button>`;
}

function setupPresets() {
  const measured = PRESETS.filter((p) => p.group === 'measured');
  const configs = PRESETS.filter((p) => p.group === 'config');
  els.presets.innerHTML =
    `<div class="preset-row"><span class="preset-row-label">Exact tools/list</span>${measured.map(renderPresetButton).join('')}</div>` +
    `<div class="preset-row"><span class="preset-row-label">Config audits</span>${configs.map(renderPresetButton).join('')}</div>`;
  const onPick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preset]');
    if (!btn) return;
    loadPreset(btn.dataset.preset!);
  };
  els.presets.addEventListener('click', onPick);
  els.presetCompare.addEventListener('click', onPick);
}

function loadPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  els.config.value = p.text;
  markPreset(id);
  run();
}

function markPreset(id: string | null) {
  activePresetId = id;
  els.presets.querySelectorAll<HTMLButtonElement>('button[data-preset]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.preset === id));
  });
}

function setupCta() {
  const href = ctaHref();
  els.cta.innerHTML = href
    ? `A hosted runner applies these same rules across repositories on every pull request: <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">see the CI audit option</a>. The free tool on this page stays free and local.`
    : 'A hosted runner that applies these same rules across repositories on every pull request is in preparation. Until then, the CLI above can run in any CI job. The free tool on this page stays free and local.';
}

// ------------------------------------------------------------------ render
function parseControlNumber(raw: string, fallback: number): number {
  if (raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function options() {
  return {
    modelKey: els.model.value || DEFAULT_MODEL,
    requestsPerDay: parseControlNumber(els.requests.value, 0),
    daysPerMonth: parseControlNumber(els.days.value, 0),
    cacheHitRate: parseControlNumber(els.cache.value, 0) / 100,
  };
}

function renderReadout(r: AuditReport) {
  const c = r.cost!;
  els.monthly.textContent = formatUsd(c.monthlyUsd);
  els.sub.textContent = `${c.model} · ${formatInt(r.options.requestsPerDay)}/day · ${r.options.daysPerMonth}d · ${Math.round(
    r.options.cacheHitRate * 100,
  )}% cache`;
  const sev = r.severityCounts;
  const rows: [string, string, string?][] = [
    ['Tokens / request', formatInt(r.totals.overheadTokens)],
    ['Tools loaded', formatInt(r.totals.tools)],
    ['Active servers', `${r.totals.activeServers}/${r.totals.servers}`],
    ['Overlapping servers', String(r.redundancy.groups.reduce((a, g) => a + g.removable.length, 0))],
    ['Removable / month', formatUsd(c.monthlyRedundantUsd), c.monthlyRedundantUsd > 0 ? 'accent' : undefined],
    ['High-risk findings', String(sev.high), sev.high > 0 ? 'accent' : undefined],
  ];
  els.stats.innerHTML = rows
    .map(([k, v, cls]) => `<dt>${esc(k)}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(v)}</dd>`)
    .join('');
}

function renderStatus(r: AuditReport) {
  const p = r.parse;
  if (!p.ok) {
    const e = p.errors[0];
    els.status.textContent = `Error: ${trunc(e.message)}${e.line ? ` (line ${e.line}, col ${e.column})` : ''}`;
    els.status.className = 'mt-1 min-h-[1.25rem] font-mono text-xs text-sev-high';
    return;
  }
  const fmt = p.format === 'empty' ? 'empty' : p.format;
  const warn = p.warnings.length
    ? ` · ${p.warnings.length} warning${p.warnings.length > 1 ? 's' : ''}: ${trunc(p.warnings[0].message)}`
    : '';
  els.status.textContent = `parsed as ${fmt} · ${p.servers.length} server${p.servers.length === 1 ? '' : 's'}${warn}`;
  els.status.className = 'mt-1 min-h-[1.25rem] font-mono text-xs text-muted';
}

function renderServers(r: AuditReport) {
  if (r.sizes.length === 0) {
    els.servers.innerHTML = '<tbody><tr><td class="text-muted">No servers parsed yet.</td></tr></tbody>';
    return;
  }
  const total = Math.max(1, r.totals.schemaTokens);
  const removable = new Set(r.redundancy.groups.flatMap((g) => g.removable));
  const sorted = [...r.sizes].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
  els.servers.innerHTML =
    '<thead><tr><th>Server</th><th>Profile</th><th>Basis</th><th class="n">Tools</th><th class="n">Tokens</th><th class="n">Share</th></tr></thead><tbody>' +
    sorted
      .map((z) => {
        const share = z.disabled ? '–' : `${((z.tokens / total) * 100).toFixed(1)}%`;
        const basis = z.basis === 'exact-tools' ? '<span class="basis basis-exact">exact</span>' : '<span class="basis basis-est">est.</span>';
        const tags = [z.disabled ? 'disabled' : '', removable.has(z.name) ? 'overlaps' : ''].filter(Boolean);
        return `<tr><td class="font-mono text-xs break-all">${esc(trunc(z.name))}${
          tags.length ? ` <span class="text-muted">(${esc(tags.join(', '))})</span>` : ''
        }</td><td>${esc(z.label)}</td><td>${basis}</td><td class="n">${formatInt(z.tools)}</td><td class="n">${formatInt(
          z.tokens,
        )}</td><td class="n">${share}</td></tr>`;
      })
      .join('') +
    '</tbody>';
}

function renderFinding(f: Finding): string {
  return `<li class="finding"><div><span class="sev sev-${esc(f.severity)}">${esc(f.severity)}</span><div class="font-mono text-xs text-muted">${esc(
    f.ruleId,
  )}</div></div><div><h3>${esc(trunc(f.title))} <span class="font-mono text-xs font-normal text-muted">· ${esc(
    trunc(f.server),
  )}</span></h3><p>${esc(trunc(f.detail, 400))}</p>${
    f.evidence ? `<div class="evidence">${esc(trunc(f.evidence))}</div>` : ''
  }<div class="fix">Fix: ${esc(trunc(f.fix, 300))}</div></div></li>`;
}

function renderFindings(r: AuditReport) {
  els.findings.innerHTML = r.findings.length
    ? r.findings.map(renderFinding).join('')
    : '<li class="finding"><div><span class="sev sev-info">none</span></div><div><p>No static findings for this configuration.</p></div></li>';
}

function renderRedundancy(r: AuditReport) {
  const groups = r.redundancy.groups;
  if (!groups.length) {
    els.redundancy.innerHTML = '<p class="mt-4 text-sm text-muted">No overlapping servers detected.</p>';
    return;
  }
  const kind = { 'duplicate-package': 'Same package twice', 'category-overlap': 'Same job', 'duplicate-tool-name': 'Same tool name' } as const;
  els.redundancy.innerHTML =
    '<div class="table-scroll"><table class="data"><thead><tr><th>Type</th><th>Group</th><th>Servers</th><th>Suggest removing</th><th class="n">Tokens saved</th></tr></thead><tbody>' +
    groups
      .map(
        (g) =>
          `<tr><td>${esc(kind[g.kind])}</td><td class="font-mono text-xs">${esc(trunc(g.key))}</td><td class="font-mono text-xs break-all">${esc(
            trunc(g.servers.join(', ')),
          )}</td><td class="font-mono text-xs break-all">${esc(trunc(g.removable.join(', ') || '–'))}</td><td class="n">${formatInt(g.redundantTokens)}</td></tr>`,
      )
      .join('') +
    '</tbody></table></div>';
}

function renderCompare(r: AuditReport) {
  const rows = [...r.costByModel].sort((a, b) => a.monthlyUsd - b.monthlyUsd || a.model.localeCompare(b.model));
  els.compare.innerHTML =
    '<thead><tr><th>Model</th><th>Provider</th><th class="n">Tokens / req</th><th class="n">$ / request</th><th class="n">$ / month</th></tr></thead><tbody>' +
    rows
      .map(
        (c) =>
          `<tr class="${c.modelKey === r.options.modelKey ? 'is-selected' : ''}"><td>${esc(c.model)}</td><td>${esc(c.provider)}</td><td class="n">${formatInt(
            c.overheadTokens,
          )}</td><td class="n">$${c.perRequestUsd.toFixed(4)}</td><td class="n">${formatUsd(c.monthlyUsd)}</td></tr>`,
      )
      .join('') +
    '</tbody>';
}

function renderFormula(r: AuditReport) {
  els.formula.innerHTML = r.formula
    .map((s) => `<li><span class="text-sm font-medium">${esc(s.label)}</span><span class="expr">${esc(s.expression)}</span><span class="val">${esc(s.value)}</span></li>`)
    .join('');
}

function renderPricing() {
  els.pricing.innerHTML =
    '<caption class="text-left text-xs text-muted pb-2">Price table (USD per 1M tokens, standard tier). Source and read date per row.</caption><thead><tr><th>Model</th><th class="n">Input</th><th class="n">Cached</th><th class="n">Output</th><th>Source</th><th>Read</th></tr></thead><tbody>' +
    defaultData.pricing.models
      .map(
        (m) =>
          `<tr><td>${esc(m.model)}<div class="text-xs text-muted">${esc(m.tier_note ?? '')}</div></td><td class="n">$${m.input_per_1m_usd}</td><td class="n">${
            m.cached_input_per_1m_usd === null ? '–' : `$${m.cached_input_per_1m_usd}`
          }</td><td class="n">$${m.output_per_1m_usd}</td><td><a class="link text-xs break-all" href="${esc(m.source_url)}" target="_blank" rel="noopener noreferrer">${esc(
            safeHostname(m.source_url),
          )}</a></td><td class="font-mono text-xs">${esc(m.fetched_at)}</td></tr>`,
      )
      .join('') +
    '</tbody>';
}

const measuredBaseReports = MEASURED_PRESET_IDS.map((id) => {
  const preset = PRESETS.find((p) => p.id === id)!;
  return { preset, base: audit(preset.text, { modelKey: DEFAULT_MODEL }, defaultData) };
});

function renderPresetCompare(r: AuditReport) {
  const opts = r.options;
  const rows = measuredBaseReports.map(({ preset, base }) => {
    const modelRow = base.costByModel.find((m) => m.modelKey === opts.modelKey) ?? base.cost!;
    const pricingEntry = defaultData.pricing.models.find((m) => m.key === opts.modelKey) ?? defaultData.pricing.models[0];
    const monthlyUsd = computeCost(modelRow.overheadTokens, 0, pricingEntry, opts).monthlyUsd;
    const active = activePresetId === preset.id;
    return `<tr class="${active ? 'is-active' : ''}"><td><button type="button" class="compare-pick" data-preset="${esc(
      preset.id,
    )}" aria-pressed="${String(active)}">${esc(preset.shortLabel)}</button></td><td class="n">${formatInt(
      modelRow.overheadTokens,
    )}</td><td class="n">${formatUsd(monthlyUsd)}</td></tr>`;
  });
  els.presetCompare.innerHTML =
    '<thead><tr><th>Measured preset</th><th class="n">Tok/req</th><th class="n">$/mo</th></tr></thead><tbody>' +
    rows.join('') +
    '</tbody>';
}

function run() {
  const r = audit(els.config.value, options(), defaultData);
  renderStatus(r);
  renderReadout(r);
  renderPresetCompare(r);
  renderServers(r);
  renderFindings(r);
  renderRedundancy(r);
  renderCompare(r);
  renderFormula(r);
}

// ------------------------------------------------------------------ events
let timer: number | undefined;
function scheduleRun() {
  window.clearTimeout(timer);
  timer = window.setTimeout(run, 120);
}

function bind() {
  els.config.addEventListener('input', () => {
    markPreset(null);
    scheduleRun();
  });
  els.model.addEventListener('change', run);
  els.requests.addEventListener('input', () => {
    els.requestsRange.value = els.requests.value;
    scheduleRun();
  });
  els.requestsRange.addEventListener('input', () => {
    els.requests.value = els.requestsRange.value;
    run();
  });
  els.cache.addEventListener('input', () => {
    els.cacheOut.textContent = `${els.cache.value}%`;
    run();
  });
  els.days.addEventListener('input', scheduleRun);
}

setupModels();
setupPresets();
setupCta();
renderPricing();
bind();
loadPreset(DEFAULT_PRESET);

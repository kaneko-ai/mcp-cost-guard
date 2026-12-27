import './styles.css';
import {
  audit,
  computeCost,
  defaultData,
  formatInt,
  formatUsd,
  GOOGLE_CACHE_WRITE_CUTOVER_DATE,
  picoToUsd,
  ratePer1MToPicoPerToken,
  resolvePricingTable,
} from '../packages/core/src/index';
import type { AuditReport, Finding, PricingEntry } from '../packages/core/src/index';
import { ctaHref, trunc } from './config';
import {
  CHECKOUT_FALLBACK_TEXT,
  CHECKOUT_LIVE_TEXT,
  checkoutHref,
  PRIMARY_KIT_PRICE_USD,
  WAITLIST_NOTE,
} from './config/checkout';
import { CUTOVER_CASES, type CutoverMode } from './data/cutover-cases';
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

function isRemoteUrlInput(raw: string): boolean {
  return /^https?:\/\/\S+$/i.test(raw.trim());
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
  cutoverMode: $<HTMLSelectElement>('cutover-mode'),
  requests: $<HTMLInputElement>('requests'),
  requestsRange: $<HTMLInputElement>('requests-range'),
  cache: $<HTMLInputElement>('cache'),
  cacheOut: $('cache-out'),
  days: $<HTMLInputElement>('days'),
  cutoverCard: $('cutover-card'),
  cutoverStatus: $('cutover-status'),
  cutoverSummary: $('cutover-summary'),
  cutoverDelta: $('cutover-delta'),
  barBaselineVal: $('bar-baseline-val'),
  barBaseline: $('bar-baseline'),
  barActiveLabel: $('bar-active-label'),
  barActiveVal: $('bar-active-val'),
  barActive: $('bar-active'),
  cutoverBreakeven: $('cutover-breakeven'),
  casePresets: $('case-presets'),
  caseSummary: $('case-summary'),
  checkoutAction: $<HTMLAnchorElement>('checkout-action'),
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
let activeCaseId: string | null = null;
const cutoverPricing = resolvePricingTable(defaultData.pricing, GOOGLE_CACHE_WRITE_CUTOVER_DATE);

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

const ICON_CHECK =
  '<svg class="state-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
const ICON_STATUS_OK =
  '<svg class="status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.2 8.2l1.8 1.8 3.8-3.8"/></svg>';
const ICON_STATUS_LOADING =
  '<svg class="status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4v4l3 2"/></svg>';
const ICON_STATUS_ERROR =
  '<svg class="status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/></svg>';
const ICON_STATUS_WARN =
  '<svg class="status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 2.2l6.2 11.1H1.8z"/><path d="M8 6.4v3.4M8 11.6v.2"/></svg>';
const ICON_STATUS_INFO =
  '<svg class="status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.6M8 4.8v.2"/></svg>';

function severityIcon(sev: string): string {
  if (sev === 'high') return ICON_STATUS_ERROR;
  if (sev === 'medium') return ICON_STATUS_WARN;
  return ICON_STATUS_INFO;
}

function renderPresetButton(p: Preset): string {
  return `<button type="button" class="preset" data-preset="${esc(p.id)}" aria-pressed="false" title="${esc(p.blurb)}"><span>${esc(p.label)}</span></button>`;
}

function setupPresets() {
  const measured = PRESETS.filter((p) => p.group === 'measured');
  const configs = PRESETS.filter((p) => p.group === 'config');
  els.presets.innerHTML =
    `<div class="preset-row"><span class="preset-row-label">Real tool lists</span>${measured.map(renderPresetButton).join('')}</div>` +
    `<div class="preset-row"><span class="preset-row-label">Sample configs</span>${configs.map(renderPresetButton).join('')}</div>`;
  const onPick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preset]');
    if (!btn) return;
    activeCaseId = null;
    markCases();
    loadPreset(btn.dataset.preset!);
  };
  els.presets.addEventListener('click', onPick);
  els.presetCompare.addEventListener('click', onPick);
}

function setupCases() {
  els.casePresets.innerHTML = CUTOVER_CASES.map(
    (c) => `<button type="button" class="preset" data-case="${esc(c.id)}" aria-pressed="false"><span>${esc(c.label)}</span></button>`,
  ).join('');
  els.casePresets.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-case]');
    if (!btn) return;
    applyCase(btn.dataset.case!);
  });
}

function markCases() {
  els.casePresets.querySelectorAll<HTMLButtonElement>('button[data-case]').forEach((b) => {
    const pressed = b.dataset.case === activeCaseId;
    const c = CUTOVER_CASES.find((x) => x.id === b.dataset.case);
    b.setAttribute('aria-pressed', String(pressed));
    if (c) {
      b.innerHTML = pressed ? `${ICON_CHECK}<span>${esc(c.label)}</span>` : `<span>${esc(c.label)}</span>`;
    }
  });
}

function applyCase(caseId: string) {
  const c = CUTOVER_CASES.find((x) => x.id === caseId);
  if (!c) return;
  activeCaseId = c.id;
  markPreset(null);
  markCases();
  els.config.value = c.configText;
  els.model.value = c.modelKey;
  els.cutoverMode.value = c.mode;
  els.requests.value = String(c.requestsPerDay);
  els.requestsRange.value = String(Math.min(5000, c.requestsPerDay));
  els.days.value = String(c.daysPerMonth);
  els.cache.value = String(c.cacheHitRatePct);
  els.cacheOut.textContent = `${c.cacheHitRatePct}%`;
  run();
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
    const pressed = b.dataset.preset === id;
    const p = PRESETS.find((x) => x.id === b.dataset.preset);
    b.setAttribute('aria-pressed', String(pressed));
    if (p) {
      b.innerHTML = pressed ? `${ICON_CHECK}<span>${esc(p.label)}</span>` : `<span>${esc(p.label)}</span>`;
    }
  });
}

function setupOfferAndCta() {
  const checkoutUrl = checkoutHref();
  if (checkoutUrl) {
    els.checkoutAction.href = checkoutUrl;
    els.checkoutAction.target = '_blank';
    els.checkoutAction.rel = 'noopener noreferrer';
    els.checkoutAction.textContent = CHECKOUT_LIVE_TEXT;
  } else {
    els.checkoutAction.href = '#cli';
    els.checkoutAction.removeAttribute('target');
    els.checkoutAction.removeAttribute('rel');
    els.checkoutAction.textContent = CHECKOUT_FALLBACK_TEXT;
  }

  const href = ctaHref();
  els.cta.innerHTML = href
    ? `${esc(WAITLIST_NOTE)} <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Join the waitlist</a>.`
    : esc(WAITLIST_NOTE);
}

// ------------------------------------------------------------------ math helpers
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

function currentMode(): CutoverMode {
  const v = els.cutoverMode.value;
  if (v === 'cutover-2027-01-12' || v === 'ttl-1h-2x') return v;
  return 'steady';
}

function computeExactMonthlyUsd(tokens: number, ratePer1M: number, reqPerDay: number, days: number): number {
  const T = BigInt(Math.max(0, Math.floor(Number.isFinite(tokens) ? tokens : 0)));
  const rPico = ratePer1MToPicoPerToken(ratePer1M);
  const req = BigInt(Math.max(0, Math.floor(Number.isFinite(reqPerDay) ? reqPerDay : 0)));
  const d = BigInt(Math.max(0, Math.floor(Number.isFinite(days) ? days : 0)));
  return picoToUsd(T * rPico * req * d);
}

function computeBlendedMonthlyUsd(
  tokens: number,
  missRatePer1M: number,
  cachedRatePer1M: number,
  hitRate: number,
  reqPerDay: number,
  days: number,
): number {
  const h = Math.min(1, Math.max(0, hitRate));
  const hScaled = BigInt(Math.round(h * 1_000_000));
  const denom = 1_000_000n;
  const missPico = ratePer1MToPicoPerToken(missRatePer1M);
  const crPico = ratePer1MToPicoPerToken(cachedRatePer1M);
  const num = (denom - hScaled) * missPico + hScaled * crPico;
  const T = BigInt(Math.max(0, Math.floor(Number.isFinite(tokens) ? tokens : 0)));
  const req = BigInt(Math.max(0, Math.floor(Number.isFinite(reqPerDay) ? reqPerDay : 0)));
  const d = BigInt(Math.max(0, Math.floor(Number.isFinite(days) ? days : 0)));
  return picoToUsd((T * num * req * d + denom / 2n) / denom);
}

function activePricingEntry(modelKey: string, mode: CutoverMode): PricingEntry {
  const table = mode === 'steady' ? defaultData.pricing : cutoverPricing;
  return table.models.find((m) => m.key === modelKey) ?? table.models[0];
}

// ------------------------------------------------------------------ render
function setLoadingStatus() {
  els.status.dataset.state = 'loading';
  els.status.className = 'status-slot font-mono text-xs text-ink';
  els.status.innerHTML = `${ICON_STATUS_LOADING}<span class="status-text"><strong>Loading:</strong> auditing JSON configuration...</span>`;
}

function renderStatus(r: AuditReport, remoteBlocked: boolean) {
  if (remoteBlocked) {
    els.status.dataset.state = 'error';
    els.status.className = 'status-slot font-mono text-xs text-sev-high';
    els.status.innerHTML = `${ICON_STATUS_ERROR}<span class="status-text"><strong>Error:</strong> Remote fetch blocked by offline air-gap (Invalid JSON; paste raw config directly).</span>`;
    return;
  }
  const p = r.parse;
  if (!p.ok) {
    const e = p.errors[0];
    els.status.dataset.state = 'error';
    els.status.className = 'status-slot font-mono text-xs text-sev-high';
    els.status.innerHTML = `${ICON_STATUS_ERROR}<span class="status-text"><strong>Error:</strong> ${esc(trunc(e.message, 110))}${e.line ? ` (line ${e.line}, col ${e.column})` : ''}</span>`;
    return;
  }
  if (p.format === 'empty' || p.servers.length === 0) {
    els.status.dataset.state = 'empty';
    els.status.className = 'status-slot font-mono text-xs text-muted';
    els.status.innerHTML = `${ICON_STATUS_INFO}<span class="status-text"><strong>Empty:</strong> paste .cursor/mcp.json or pick a preset above.</span>`;
    return;
  }
  const hasWarn = p.warnings.length > 0;
  const warn = hasWarn
    ? ` · ${p.warnings.length} warning${p.warnings.length > 1 ? 's' : ''}: ${trunc(p.warnings[0].message, 80)}`
    : '';
  els.status.dataset.state = 'success';
  els.status.className = 'status-slot font-mono text-xs text-muted';
  els.status.innerHTML = `${hasWarn ? ICON_STATUS_WARN : ICON_STATUS_OK}<span class="status-text"><strong>${hasWarn ? 'Valid (warning):' : 'Valid:'}</strong> parsed as ${esc(p.format)} · ${p.servers.length} server${p.servers.length === 1 ? '' : 's'}${esc(warn)}</span>`;
}

function renderReadout(r: AuditReport, activeMonthlyUsd: number, mode: CutoverMode, remoteBlocked: boolean) {
  const c = r.cost!;
  const displayUsd = remoteBlocked ? 0 : activeMonthlyUsd;
  els.monthly.textContent = formatUsd(displayUsd);
  const modeNote =
    mode === 'cutover-2027-01-12'
      ? ` · ${GOOGLE_CACHE_WRITE_CUTOVER_DATE} 5m 1.25x`
      : mode === 'ttl-1h-2x'
        ? ' · 1h TTL 2.0x'
        : '';
  els.sub.textContent = `${c.model} · ${formatInt(r.options.requestsPerDay)}/day · ${r.options.daysPerMonth}d · ${Math.round(
    r.options.cacheHitRate * 100,
  )}% cache${modeNote}`;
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
    .map(([k, v, cls]) => `<dt>${esc(k)}</dt><dd${cls ? ` class="${cls}"` : ''}>${cls === 'accent' ? `${ICON_STATUS_WARN}<span>${esc(v)}</span>` : esc(v)}</dd>`)
    .join('');
}

function renderCaseSummary(
  baseMonthly: number,
  activeMonthly: number,
  preCutoverMonthly: number,
  remoteBlocked: boolean,
) {
  if (remoteBlocked) {
    els.caseSummary.innerHTML = '<span class="text-muted">Select Preset A-D above for an instant anonymized cutover comparison.</span>';
    return;
  }
  const extraVsBase = Math.max(0, activeMonthly - baseMonthly);
  const extraVsPre = Math.max(0, activeMonthly - preCutoverMonthly);
  const protectedLabel =
    extraVsPre > 0
      ? `Switching cold/low-hit traffic to <code>mode=off</code> or trimming bloated schemas removes up to <strong>${esc(formatUsd(extraVsPre))}/mo</strong> in scheduled write surcharge (one-time <strong>$${PRIMARY_KIT_PRICE_USD}</strong> kit vs DIY $0 CLI).`
      : `Extra scheduled write surcharge is currently <strong>${esc(formatUsd(extraVsBase))}/mo</strong> vs uncached baseline; free MIT CLI or the <strong>$${PRIMARY_KIT_PRICE_USD}</strong> one-time kit protects against cold-cache spikes.`;

  const activeCase = CUTOVER_CASES.find((c) => c.id === activeCaseId);
  if (activeCase) {
    els.caseSummary.innerHTML =
      `<p class="font-mono text-xs text-muted">${esc(activeCase.anonymizedSource)}</p>` +
      `<p class="mt-1"><strong>${esc(activeCase.shortLabel)}:</strong> Uncached baseline ${esc(formatUsd(baseMonthly))}/mo · Cutover bill ${esc(formatUsd(activeMonthly))}/mo · Extra bleed vs uncached ${esc(formatUsd(extraVsBase))}/mo (vs pre-cutover ${esc(formatUsd(extraVsPre))}/mo).</p>` +
      `<p class="mt-1">${protectedLabel} Recommended path: <strong>${esc(activeCase.recommendedOffer)}</strong>.</p>`;
  } else {
    els.caseSummary.innerHTML = `<p>${protectedLabel}</p>`;
  }
}

function renderCutover(r: AuditReport, mode: CutoverMode, remoteBlocked: boolean) {
  const opts = r.options;
  const entry = activePricingEntry(opts.modelKey, mode);
  const pIn = entry.input_per_1m_usd;
  const pCached = entry.cached_input_per_1m_usd ?? pIn;
  const pWrite =
    mode === 'ttl-1h-2x'
      ? pIn * 2
      : mode === 'cutover-2027-01-12'
        ? (entry.cache_write_per_1m_usd ?? pIn)
        : pIn;
  const tokens = r.totals.overheadTokens;

  const baseMonthly = computeExactMonthlyUsd(tokens, pIn, opts.requestsPerDay, opts.daysPerMonth);
  const preCutoverMonthly = computeBlendedMonthlyUsd(tokens, pIn, pCached, opts.cacheHitRate, opts.requestsPerDay, opts.daysPerMonth);
  const activeMonthly = computeBlendedMonthlyUsd(tokens, pWrite, pCached, opts.cacheHitRate, opts.requestsPerDay, opts.daysPerMonth);

  els.barActiveLabel.textContent =
    mode === 'ttl-1h-2x'
      ? `1h TTL 2.0x write (${Math.round(opts.cacheHitRate * 100)}% cache hit)`
      : mode === 'cutover-2027-01-12'
        ? `${GOOGLE_CACHE_WRITE_CUTOVER_DATE} 5m 1.25x cutover (${Math.round(opts.cacheHitRate * 100)}% cache hit)`
        : `Steady-state (${Math.round(opts.cacheHitRate * 100)}% cache hit)`;

  if (remoteBlocked) {
    els.cutoverCard.dataset.boundaryState = 'net-error';
    els.cutoverStatus.innerHTML = `${ICON_STATUS_ERROR}<span>Unavailable (remote fetch blocked)</span>`;
    els.cutoverSummary.textContent = 'Offline air-gap policy blocks external URL fetches. Paste raw JSON configuration text directly.';
    els.cutoverDelta.textContent = '$0.00';
    els.cutoverDelta.className = 'cutover-delta is-alert';
    els.barBaselineVal.textContent = '$0.00';
    els.barActiveVal.textContent = '$0.00';
    els.barBaseline.style.width = '0%';
    els.barActive.style.width = '0%';
    els.barActive.className = 'bar-fill bar-fill-active is-alert';
    els.cutoverBreakeven.textContent = 'Theoretical break-even hit rate: unavailable until valid local JSON is provided.';
    renderCaseSummary(0, 0, 0, true);
    return activeMonthly;
  }

  if (r.parse.format === 'empty' || r.sizes.length === 0) {
    els.cutoverCard.dataset.boundaryState = 'empty';
    els.cutoverStatus.innerHTML = `${ICON_STATUS_INFO}<span>Empty configuration (no servers loaded)</span>`;
    els.cutoverSummary.textContent = 'Paste a local config or tap a preset above to calculate 2027-01-12 cache-write impact.';
    els.cutoverDelta.textContent = '$0.00';
    els.cutoverDelta.className = 'cutover-delta';
    els.barBaselineVal.textContent = '$0.00';
    els.barActiveVal.textContent = '$0.00';
    els.barBaseline.style.width = '0%';
    els.barActive.style.width = '0%';
    els.barActive.className = 'bar-fill bar-fill-active';
    els.cutoverBreakeven.textContent = 'Theoretical break-even (5m 1.25x: 20.83% [5/24] | 1h 2.0x: 51.28% [20/39] at 95% read discount).';
    renderCaseSummary(0, 0, 0, false);
    return 0;
  }

  if (opts.requestsPerDay === 0 || opts.daysPerMonth === 0 || tokens === 0 || (baseMonthly === 0 && activeMonthly === 0)) {
    els.cutoverCard.dataset.boundaryState = 'zero';
    els.cutoverStatus.innerHTML = `${ICON_STATUS_INFO}<span>Zero monthly overhead</span>`;
    els.cutoverSummary.textContent = 'At 0 requests/day or 0 billing days, neither baseline nor 2027-01-12 cache-write charges accrue.';
    els.cutoverDelta.textContent = '$0.00';
    els.cutoverDelta.className = 'cutover-delta';
    els.barBaselineVal.textContent = '$0.00';
    els.barActiveVal.textContent = '$0.00';
    els.barBaseline.style.width = '0%';
    els.barActive.style.width = '0%';
    els.barActive.className = 'bar-fill bar-fill-active';
  } else {
    const diff = activeMonthly - baseMonthly;
    const maxVal = Math.max(baseMonthly, activeMonthly, 0.0001);
    const basePct = Math.round((baseMonthly / maxVal) * 1000) / 10;
    const actPct = Math.round((activeMonthly / maxVal) * 1000) / 10;
    els.barBaselineVal.textContent = formatUsd(baseMonthly);
    els.barActiveVal.textContent = formatUsd(activeMonthly);
    els.barBaseline.style.width = `${basePct}%`;
    els.barActive.style.width = `${actPct}%`;

    if (diff > 0.004) {
      const pctUp = ((diff / baseMonthly) * 100).toFixed(1);
      els.cutoverCard.dataset.boundaryState = 'deficit';
      els.cutoverStatus.innerHTML = `${ICON_STATUS_WARN}<span>Cost increase (+${pctUp}% surcharge)</span>`;
      els.cutoverSummary.textContent = `Cache hit rate (${Math.round(opts.cacheHitRate * 100)}%) is below theoretical break-even. Cold misses incur $${pWrite}/1M cache-write vs $${pIn}/1M input.`;
      els.cutoverDelta.textContent = `+${formatUsd(diff)}`;
      els.cutoverDelta.className = 'cutover-delta is-alert';
      els.barActive.className = 'bar-fill bar-fill-active is-alert';
    } else if (diff < -0.004) {
      const pctDown = ((Math.abs(diff) / baseMonthly) * 100).toFixed(1);
      els.cutoverCard.dataset.boundaryState = 'savings';
      els.cutoverStatus.innerHTML = `${ICON_STATUS_OK}<span>Savings achieved (-${pctDown}%)</span>`;
      els.cutoverSummary.textContent = `Cache reuse (${Math.round(opts.cacheHitRate * 100)}%) clears the theoretical break-even threshold and reduces spend below uncached input.`;
      els.cutoverDelta.textContent = `-${formatUsd(Math.abs(diff))}`;
      els.cutoverDelta.className = 'cutover-delta';
      els.barActive.className = 'bar-fill bar-fill-active';
    } else {
      els.cutoverCard.dataset.boundaryState = 'normal';
      els.cutoverStatus.innerHTML = `${ICON_STATUS_INFO}<span>Baseline rate (no surcharge)</span>`;
      els.cutoverSummary.textContent =
        mode === 'cutover-2027-01-12' && entry.cache_write_per_1m_usd === null
          ? 'Cache-write rate is quarantined pending human sign-off; using conservative standard input fallback.'
          : 'Matches uncached standard input cost. Switch billing mode or tap Preset A-D to simulate 2027-01-12 impact.';
      els.cutoverDelta.textContent = '$0.00';
      els.cutoverDelta.className = 'cutover-delta';
      els.barActive.className = 'bar-fill bar-fill-active';
    }
  }

  const cutoverEntry = activePricingEntry(opts.modelKey, 'cutover-2027-01-12');
  const cr = cutoverEntry.cached_input_per_1m_usd ?? cutoverEntry.input_per_1m_usd;
  const cw5m = cutoverEntry.cache_write_per_1m_usd;
  const cw1h = cutoverEntry.input_per_1m_usd * 2;
  const be1h = ((cw1h - cutoverEntry.input_per_1m_usd) / (cw1h - cr)) * 100;
  if (cw5m !== null && cw5m > cutoverEntry.input_per_1m_usd && cw5m > cr) {
    const be5m = ((cw5m - cutoverEntry.input_per_1m_usd) / (cw5m - cr)) * 100;
    els.cutoverBreakeven.textContent = `Theoretical break-even on ${cutoverEntry.model} (published multipliers, not live invoices): 5m 1.25x = ${be5m.toFixed(2)}% | 1h 2.0x = ${be1h.toFixed(2)}% (90% off refs: 21.74% [5/23] / 52.63% [10/19]).`;
  } else {
    els.cutoverBreakeven.textContent = `Theoretical break-even on ${cutoverEntry.model}: 5m 1.25x scope pending human sign-off (conservative $${cutoverEntry.input_per_1m_usd}/1M fallback) | 1h 2.0x ref = ${be1h.toFixed(2)}%.`;
  }

  renderCaseSummary(baseMonthly, activeMonthly, preCutoverMonthly, false);
  return activeMonthly;
}

function renderServers(r: AuditReport) {
  const head =
    '<thead><tr><th>Server</th><th>Profile</th><th>Basis</th><th class="n">Tools</th><th class="n">Tokens</th><th class="n">Share</th><th class="n">Est. $/mo</th></tr></thead>';
  if (r.sizes.length === 0) {
    els.servers.innerHTML = `${head}<tbody><tr><td colspan="7" class="text-muted">No valid servers parsed. Fix the configuration error above or pick a preset to see the breakdown.</td></tr></tbody>`;
    return;
  }
  const total = Math.max(1, r.totals.schemaTokens);
  const c = r.cost!;
  const removable = new Set(r.redundancy.groups.flatMap((g) => g.removable));
  const sorted = [...r.sizes].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
  els.servers.innerHTML =
    head +
    '<tbody>' +
    sorted
      .map((z) => {
        const share = z.disabled ? '–' : `${((z.tokens / total) * 100).toFixed(1)}%`;
        const estUsd = z.disabled
          ? '–'
          : formatUsd(computeExactMonthlyUsd(z.tokens, c.effectiveInputPricePer1M, r.options.requestsPerDay, r.options.daysPerMonth));
        const basis = z.basis === 'exact-tools' ? '<span class="basis basis-exact">exact</span>' : '<span class="basis basis-est">est.</span>';
        const tags = [z.disabled ? 'disabled' : '', removable.has(z.name) ? 'overlaps' : ''].filter(Boolean);
        return `<tr><td class="font-mono text-xs break-all">${esc(trunc(z.name))}${
          tags.length ? ` <span class="text-muted">(${esc(tags.join(', '))})</span>` : ''
        }</td><td>${esc(z.label)}</td><td>${basis}</td><td class="n">${formatInt(z.tools)}</td><td class="n">${formatInt(
          z.tokens,
        )}</td><td class="n">${share}</td><td class="n">${estUsd}</td></tr>`;
      })
      .join('') +
    '</tbody>';
}

function renderFinding(f: Finding): string {
  return `<li class="finding"><div><span class="sev sev-${esc(f.severity)}">${severityIcon(f.severity)}<span>${esc(f.severity)}</span></span><div class="font-mono text-xs text-muted">${esc(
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
    : `<li class="finding"><div><span class="sev sev-info">${ICON_STATUS_INFO}<span>none</span></span></div><div><p>No static findings for this configuration.</p></div></li>`;
}

function renderRedundancy(r: AuditReport) {
  const groups = r.redundancy.groups;
  if (!groups.length) {
    els.redundancy.innerHTML = '<p class="mt-4 text-sm text-muted">No overlapping servers detected.</p>';
    return;
  }
  const c = r.cost!;
  const kind = { 'duplicate-package': 'Same package twice', 'category-overlap': 'Same job', 'duplicate-tool-name': 'Same tool name' } as const;
  els.redundancy.innerHTML =
    '<div class="table-scroll"><table class="data"><thead><tr><th>Type</th><th>Group</th><th>Servers</th><th>Suggest removing</th><th class="n">Tokens saved</th><th class="n">Est. $/mo</th></tr></thead><tbody>' +
    groups
      .map((g) => {
        const savedUsd = formatUsd(computeExactMonthlyUsd(g.redundantTokens, c.effectiveInputPricePer1M, r.options.requestsPerDay, r.options.daysPerMonth));
        return `<tr><td>${esc(kind[g.kind])}</td><td class="font-mono text-xs">${esc(trunc(g.key))}</td><td class="font-mono text-xs break-all">${esc(
          trunc(g.servers.join(', ')),
        )}</td><td class="font-mono text-xs break-all">${esc(trunc(g.removable.join(', ') || '–'))}</td><td class="n">${formatInt(g.redundantTokens)}</td><td class="n">${savedUsd}</td></tr>`;
      })
      .join('') +
    '</tbody></table></div>';
}

function renderCompare(r: AuditReport) {
  const rows = [...r.costByModel].sort((a, b) => a.monthlyUsd - b.monthlyUsd || a.model.localeCompare(b.model));
  els.compare.innerHTML =
    '<thead><tr><th>Model</th><th>Provider</th><th class="n">Tokens / req</th><th class="n">$ / request</th><th class="n">$ / month</th></tr></thead><tbody>' +
    rows
      .map((c) => {
        const isSel = c.modelKey === r.options.modelKey;
        const badge = isSel ? '<span class="sr-only"> (selected)</span><span aria-hidden="true" class="ml-1 font-mono text-xs">[active]</span>' : '';
        return `<tr class="${isSel ? 'is-selected' : ''}"><td>${esc(c.model)}${badge}</td><td>${esc(c.provider)}</td><td class="n">${formatInt(
          c.overheadTokens,
        )}</td><td class="n">$${c.perRequestUsd.toFixed(4)}</td><td class="n">${formatUsd(c.monthlyUsd)}</td></tr>`;
      })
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
    const labelHtml = active ? `${ICON_CHECK}<span>${esc(preset.shortLabel)}</span>` : `<span>${esc(preset.shortLabel)}</span>`;
    return `<tr class="${active ? 'is-active' : ''}"><td><button type="button" class="compare-pick" data-preset="${esc(
      preset.id,
    )}" aria-pressed="${String(active)}">${labelHtml}</button></td><td class="n">${formatInt(
      modelRow.overheadTokens,
    )}</td><td class="n">${formatUsd(monthlyUsd)}</td></tr>`;
  });
  els.presetCompare.innerHTML =
    '<thead><tr><th>Preset</th><th class="n">Tok/req</th><th class="n">$/mo</th></tr></thead><tbody>' +
    rows.join('') +
    '</tbody>';
}

function run() {
  window.clearTimeout(timer);
  const remoteBlocked = isRemoteUrlInput(els.config.value);
  const mode = currentMode();
  const r = audit(remoteBlocked ? '' : els.config.value, options(), defaultData);
  renderStatus(r, remoteBlocked);
  const activeMonthlyUsd = renderCutover(r, mode, remoteBlocked);
  renderReadout(r, activeMonthlyUsd, mode, remoteBlocked);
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
  setLoadingStatus();
  window.clearTimeout(timer);
  timer = window.setTimeout(run, 120);
}

function applyScenario(id: string) {
  activeCaseId = null;
  markCases();
  if (id === 'cold-cutover') {
    els.model.value = 'gemini-4-carbon';
    els.cutoverMode.value = 'cutover-2027-01-12';
    els.requests.value = '200';
    els.requestsRange.value = '200';
    els.cache.value = '0';
    els.cacheOut.textContent = '0%';
    loadPreset('bloated-40');
    return;
  }
  if (id === 'warm-cache') {
    els.cutoverMode.value = 'cutover-2027-01-12';
    els.requests.value = '200';
    els.requestsRange.value = '200';
    els.cache.value = '80';
    els.cacheOut.textContent = '80%';
    run();
    return;
  }
  if (id === 'ttl-1h') {
    els.model.value = 'gemini-4-carbon';
    els.cutoverMode.value = 'ttl-1h-2x';
    els.requests.value = '200';
    els.requestsRange.value = '200';
    els.cache.value = '30';
    els.cacheOut.textContent = '30%';
    run();
    return;
  }
  if (id === 'zero-traffic') {
    els.requests.value = '0';
    els.requestsRange.value = '0';
    run();
  }
}

function bind() {
  els.config.addEventListener('input', () => {
    activeCaseId = null;
    markCases();
    markPreset(null);
    scheduleRun();
  });
  els.model.addEventListener('change', () => {
    activeCaseId = null;
    markCases();
    run();
  });
  els.cutoverMode.addEventListener('change', () => {
    activeCaseId = null;
    markCases();
    run();
  });
  els.requests.addEventListener('input', () => {
    activeCaseId = null;
    markCases();
    els.requestsRange.value = els.requests.value;
    scheduleRun();
  });
  els.requestsRange.addEventListener('input', () => {
    activeCaseId = null;
    markCases();
    els.requests.value = els.requestsRange.value;
    run();
  });
  els.cache.addEventListener('input', () => {
    activeCaseId = null;
    markCases();
    els.cacheOut.textContent = `${els.cache.value}%`;
    run();
  });
  els.days.addEventListener('input', () => {
    activeCaseId = null;
    markCases();
    scheduleRun();
  });
  els.cutoverCard.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-scenario]');
    if (!btn) return;
    applyScenario(btn.dataset.scenario!);
  });
}

setupModels();
setupPresets();
setupCases();
setupOfferAndCta();
renderPricing();
bind();
loadPreset(DEFAULT_PRESET);

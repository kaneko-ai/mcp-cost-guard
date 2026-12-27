# Launch Brief: 2027-01-12 Cache-Write Cutover & 30-Second Loss-to-Defense Kit

Brand scope: `mcp-cost-guard` only (MIT core, zero runtime dependencies, zero cross-brand links).
Target event: **2027-01-12 Google 1.25x implicit cache-write cutover** and recurring **MCP tool-schema token inflation**.

## 1. Executive Thesis & 30-Second Hook

Most MCP clients re-serialize every enabled tool's name, description, and JSON Schema into every turn of an agent loop. Starting `2027-01-12`, scheduled `1.25x` cache-write pricing (5m TTL) and `2.0x` extended-TTL writes (1h TTL) penalize low-hit or constantly toggled setups above uncached standard input rates.

**Product Wedge**: **30-second offline loss diagnosis -> free 1-page visual reduction blueprint -> immediate `$19` one-time verified defense kit (`12/29` to `1/10`).**

Anonymized aggregate demand signals (`sources/pain_summary_anonymized.json`, `10` in-scope entries aggregated from `18` reviewed items; zero verbatim quotes, zero handles, zero post URLs):
- `global_mcp_schema_bloat` (`2` items): `15-20+ plugins / 30K-40K Turn-1 tokens before user prompt`.
- `rapid_credit_and_payg_depletion` (`6` items): `$20-$350 equivalent depleted within 5 minutes to 1 day across repeated long-context or cold-cache turns`.
- `manual_toggle_and_context_reset_friction` (`1` item): `15%-27% of allowance consumed in single continuity threads; manual plugin removal used as fallback`.
- `january_2027_cache_write_cutover_concern` (`1` item): `$1,300-$2,500/mo API spend tier preparing for 2027-01-12 1.25x cache-write billing change`.

Primary official docs (`sources/primary_01..04`, `HTTP 200`, `2026-12-27`) confirm `gemini-4-carbon` (`$4/1M` in, `$0.20/1M` cached, `$5.00/1M` scheduled `2027-01-12`) and `gemini-4-neon` (`$3/1M` in, `$0.15/1M` cached, `$3.75/1M` scheduled `2027-01-12`). `gemini-helium` stays fail-closed quarantined under `[APPROVAL_PENDING approved=false]`.

## 2. Free 1-Page Visual Blueprint (Native SVG — Zero Mermaid)

![2027-01-12 Theoretical Cache-Write Break-Even Chart](docs/assets/cache-breakeven-2027.svg)

### Theoretical Break-Even Hit Rates (Derived from Published Multipliers, NOT Live Invoices)

| TTL Tier | Write Multiplier | Read Discount (`P_cached / P_in`) | Exact Fraction | Theoretical Break-Even `h*` | Action Below `h*` |
| --- | ---: | ---: | ---: | ---: | --- |
| **5m TTL** (short cache) | `1.25x` | `95%` off (`0.05x`) | `5/24` | **`20.83%`** | Opt out (`cache_control={"mode":"off"}`) or trim schemas |
| **5m TTL** (short cache) | `1.25x` | `90%` off (`0.10x`) | `5/23` | **`21.74%`** | Opt out or consolidate MCP tool lists |
| **1h TTL** (extended agent) | `2.00x` | `95%` off (`0.05x`) | `20/39` | **`51.28%`** | Avoid 1h TTL on sporadic/toggled threads |
| **1h TTL** (extended agent) | `2.00x` | `90%` off (`0.10x`) | `10/19` | **`52.63%`** | Use 5m TTL or disable caching below threshold |

### 3-Way Evidence Separation: Theoretical vs Deterministic Simulation vs Live Invoice

| Scenario | Theoretical Formula Basis | Deterministic `ceil(chars/4)` Simulation | Live API Invoice Reconciliation |
| --- | --- | --- | --- |
| `examples/minimal-3.json` (3 tools, Sonnet 5.6, 200/d, 30d) | 5m `1.25x` write | `536 tok/req` -> `$6.43/mo` steady / `$8.04/mo` cold | **Not yet executed** (post-`2027-01-12` manual check) |
| `examples/ide-12.json` (12 tools, Sonnet 5.6, 200/d, 30d) | 5m `1.25x` write | `2,230 tok/req` -> `$26.76/mo` steady / `$33.45/mo` cold | **Not yet executed** (post-`2027-01-12` manual check) |
| `examples/bloated-40.json` (40 tools, Sonnet 5.6, 200/d, 30d) | 5m `1.25x` write | `20,679 tok/req` -> `$248.15/mo` steady / `$310.19/mo` cold (`+$62.04`) | **Not yet executed** (post-`2027-01-12` manual check) |
| `examples/bloated-40.json` (40 tools, Gemini 4 Carbon, 200/d, 30d) | 5m `1.25x` write | `20,394 tok/req` -> `$489.46/mo` -> `$611.82/mo` cold (`+$122.36`) | **Not yet executed** (post-`2027-01-12` manual check) |
| `examples/bloated.json` (12 servers `est.`, Sonnet 5.6, 200/d, 30d) | 5m `1.25x` write | `43,395 tok/req` -> `$520.74/mo` (`$48.96` overlap) / `$650.93/mo` cold | **Not yet executed** (post-`2027-01-12` manual check) |
| **Preset A**: 19 plugins / `36,262` tok (Carbon, 120/d, 25d, 10% hit) | 5m `1.25x` vs `1.00x` | `$435.14/mo` uncached -> `$491.71/mo` (`+$56.57/mo` vs uncached; `+$97.91/mo` vs pre-cutover `$393.81/mo`) | **Not yet executed** |
| **Preset B**: Burst `$100` class (Carbon, 450/d, 22d, 5% hit) | 5m `1.25x` vs `1.00x` | `$807.60/mo` uncached -> `$961.05/mo` (`+$153.44/mo` vs uncached; `+$191.81/mo` vs pre-cutover) | **Not yet executed** |
| **Preset C**: Solo `$20` drain (Sonnet 5.6, 30/d, 15d, 0% hit) | 5m `1.25x` vs `1.00x` | `$18.61/mo` uncached -> `$23.26/mo` (`+$4.65/mo` vs uncached) | **Not yet executed** |
| **Preset D**: Heavy `300K+` JPY class (Carbon, 600/d, 25d, 15% hit) | 5m `1.25x` vs `1.00x` | `$2,586.60/mo` uncached -> `$2,767.66/mo` (`+$181.06/mo` vs uncached; `+$549.65/mo` vs pre-cutover) | **Not yet executed** |

### Honest Limitations (Always Disclosed Up Front)
1. `ceil(chars / 4)` heuristic carries roughly `+/-30%` variance against vendor BPE tokenizers.
2. Configs without a `"tools"` array fall back to `src/data/server_catalog.json` estimates (`est.`).
3. Clients with dynamic deferred tool loading send less than these deterministic upper bounds.
4. Static analysis performs zero server execution and zero runtime response inspection.
5. `gemini-helium` candidate cached-read (`$0.075/1M`) and `2027-01-12` write scope (`$1.875/1M`) remain quarantined (`[APPROVAL_PENDING approved=false]`) with fail-closed `$1.50/1M` fallback.
6. Public npm registry publish and production Cloudflare Pages deploy remain manual human actions (`KNOWN_GAPS.md`, `DEPLOY_1229.md`).

### Minimal 30-Second Offline Diagnosis Commands

```bash
cp ~/.cursor/mcp.json ~/.cursor/mcp.json.bak
node bin/mcp-cost-guard.mjs audit examples/bloated-40.json --model gemini-4-carbon --requests 200 --days 30
node bin/mcp-cost-guard.mjs audit ~/.cursor/mcp.json --json --fail-on high --max-monthly 100
```

## 3. Two-Tier Commercial Offer (Aligned to `2027-01-10` First-Revenue Deadline)

| Tier | Price & Window | Included Scope | Target Segment |
| --- | --- | --- | --- |
| **Free Core (MIT)** | `$0` forever | Browser calculator (`CSP connect-src 'none'`), single-repo offline CLI, `MCG001-MCG008`, 1-page SVG blueprint | Anyone trimming unused servers manually |
| **Primary Offer (Immediate)** | **`$19` one-time (`~2,980 JPY` target)** (`2026-12-29` to `2027-01-10`) | **2027-01-12 Verified Cache-Defense Config Kit & Offline Audit Pack**: pre-built `mode=off` threshold configs (5m & 1h TTL), pinned starter `mcp.json` profiles, offline batch audit templates, and `<5m` rollback checklist | Solo developers & small teams preventing immediate `2027-01-12` cold-cache spikes |
| **Higher Tier (Future)** | **`$99/mo` (Waitlist only — post-`2027-01-20`)** | Multi-repo CI Defense Kit (path-scoped GitHub Actions matrices, ongoing verified pricing updates, 4 business-hour escalation SLA) | Multi-repo engineering orgs with `>= $300/mo` hard-dollar API exposure |

**Why pay `$19` instead of deleting unused MCPs for `$0`?**
Deleting unused servers yourself is `$0`; the `$19` one-time kit saves the trial-and-error setup by shipping verified 5m/1h TTL `mode=off` thresholds, pinned starter `mcp.json` profiles, and a `<5 min` backup/rollback audit pack ready before `2027-01-12`.

Checkout link URL lives in a single place: `src/config/checkout.ts` via `VITE_CHECKOUT_URL` (when unset, safely falls back to the offline CLI prompt).

### Enterprise-Sales Value Audit Reference (`82/100`, `0` Contradictions, `0` Non-Expert Fatals)
- Reference 18-seat hard-dollar Carbon-only exposure (`60%` of `59,400` turns/mo at `50%` hit, `40%` quarantined `gemini-helium` excluded): `$1,526.37/mo` -> `$1,889.79/mo` (`+$363.42/mo` hard API surcharge alone; zero soft-labor padding).
- Immediate `$19` one-time kit pays back in `<2 days` of confirmed Carbon surcharge (`$363.42 / 30 = $12.11/day`).
- Rollout governance: named owners before `2026-12-28`, 7-day warn-only check + `skip-mcp-guard` hotfix bypass test, `2027-01-09` pre-cutover Go/No-Go gate, and `<5 min` 1-commit rollback (`cp mcp.json.bak mcp.json`).

## 4. Open Tracking Artifacts

- Enterprise-sales roleplay transcript & rubric report: `audit/enterprise-sales-roleplay-transcript.md`, `audit/value-audit-grading-report.json`, `audit/value-audit-grading-report.md`
- Strict persona evaluation & Hard-Fail rules (`0 FATAL`): `audit/non-expert-4views-blind-test.md`
- Visual verification log & screenshots: `audit/visual-evidence-log.md` (`audit/screenshots/` gitignored)
- Unsolved static-boundary QA log: `UNSOLVED_QA.tsv`
- Deploy & 5-minute smoke runbook: `DEPLOY_1229.md`
- Known external / deferred gaps: `KNOWN_GAPS.md`
- Next human Grok research queue (5 questions): `grok_queue/request_20261228.md`

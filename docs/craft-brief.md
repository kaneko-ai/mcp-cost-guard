# Deterministic Craft Brief (`craft-knowledge-os` v1.0)

Budget cap: `<= 5,200` tokens (`ceil(chars / 4) <= 5200`, max `20,800` chars). Read-only for all workers.

## 1. Product Identity & Breakthrough Wedge

- Repository: `mcp-cost-guard` (MIT, zero runtime dependencies, client-side static web calculator + offline CLI).
- Security posture: strict browser CSP `connect-src 'none'`; zero backend uploads; secrets redacted before display.
- Core engine: `packages/core` (pure deterministic TypeScript, exact integer BigInt pico-USD math, `1 USD = 1e12 pico-USD`).
- Primary wedge: **2027-01-12 Google 1.25x cache-write cutover** combined with **MCP tool-schema token tax** inflating every agent turn.
- Funnel: 30-second self-diagnosis (web calculator or offline CLI) -> free 1-page SVG reduction blueprint -> `$19` one-time Verified Cache-Defense Config Kit (`12/29`–`1/10`); `$99/mo` multi-repo CI kit is waitlist-only post-`2027-01-20`.

## 2. Verified Mathematical Model

### 2.1 Token Overhead (`audit()`)
- Exact mode (when server includes `"tools"` array or raw `tools/list` / JSON-RPC `result.tools`): `T_schema = sum(ceil(len(JSON.stringify(tool)) / 4))`.
- Estimate mode (no `"tools"` array): `est_tools * est_tokens_per_tool` from `src/data/server_catalog.json` (always labeled `est.`).
- Hidden provider tool-use system prompt: `T_sys` (`285` tokens Claude Opus/Sonnet 5.6, `286` Haiku 5.5, `496` Haiku 4.5, `0` where undocumented).
- Total per-request overhead: `T = T_schema + T_sys`.

### 2.2 Steady-State vs 2027-01-12 Cache-Write Billing (Theoretical Multipliers — Not Live Invoices)
- Steady-state (default mode, no cache-write surcharge):
  - `P_eff = (1 - h) * P_input + h * P_cached` (per 1M tokens, `h in [0, 1]`).
  - `monthly = T * P_eff / 1e6 * requests_per_day * days`.
- Cache-write mode (cold misses pay `P_write = 1.25 * P_input` [5m TTL] or `2.0 * P_input` [1h TTL]):
  - `P_write_eff = (1 - h) * P_write + h * P_cached`.
  - Cold miss (`h = 0`) vs uncached `P_input`: **`+25.0%` (5m) / `+100.0%` (1h) cost increase (`deficit` state)**.
  - Theoretical break-even cache hit rate `h* = (P_write - P_input) / (P_write - P_cached)`:
    - 5m TTL (`1.25x`), `95%` off (`0.05x`): **`20.83%` (`5/24`)**; `90%` off (`0.10x`): **`21.74%` (`5/23`)**; `claude-fable-5.2` (`0.025x`): **`20.41%`**.
    - 1h TTL (`2.00x`), `95%` off (`0.05x`): **`51.28%` (`20/39`)**; `90%` off (`0.10x`): **`52.63%` (`10/19`)**.
  - Operational rule: if a workflow hits cache below `h*` (short sporadic chats, rotating MCP tool lists), disable implicit caching via `cache_control={"mode":"off"}` on supported Gemini 4 endpoints or trim schemas first.

### 2.3 Canonical Measured Fixture Numbers (`claude-sonnet-5.6`, 200 req/day, 30d, $2/1M in, $0.10/1M cached)
- `examples/minimal-3.json` (3 tools): `536 tok/req` -> `$6.43/mo` steady uncached | `$8.04/mo` at `1.25x` cold write | `$0.93/mo` at 90% cache (steady).
- `examples/ide-12.json` (12 tools): `2,230 tok/req` -> `$26.76/mo` steady uncached | `$33.45/mo` at `1.25x` cold write | `$3.88/mo` at 90% cache (steady).
- `examples/bloated-40.json` (40 tools): `20,679 tok/req` -> `$248.15/mo` steady uncached | `$310.19/mo` at `1.25x` cold write (`+$62.04/mo`, `+25.0%`) | `$35.98/mo` at 90% cache (steady).
- `examples/bloated.json` (12 servers, est.): `43,395 tok/req` -> `$520.74/mo` steady uncached (`$48.96/mo` overlap removable) | `$75.51/mo` at 90% cache (steady).

### 2.4 Google 2027-01-12 Cutover State (Wave 4 Engine)
- `gemini-4-carbon`: `$4/1M` in, `$0.20/1M` cached (`95%` off), `scheduled_rates` `2027-01-12`: `$5.00/1M` (`1.25x` write). On `bloated-40` (`20,394 tok/req`, 200 req/d, 30d): `$489.46/mo` uncached vs `$611.82/mo` (`+$122.36/mo`) at `0%` hit under `1.25x` write.
- `gemini-4-neon`: `$3/1M` in, `$0.15/1M` cached (`95%` off), `scheduled_rates` `2027-01-12`: `$3.75/1M` (`1.25x` write).
- `gemini-helium`: `$1.50/1M` in, active `cached_input_per_1m_usd: null` (conservative `$1.50/1M` fallback). Candidate `$0.075/1M` read and `$1.875/1M` write scope remain quarantined inside `pending_approvals` (`[APPROVAL_PENDING approved=false]`).

## 3. UI Design & Anti-Slop Mechanical Specification

- Palette (monochrome + max 1 chromatic accent):
  - Background: `#FFFFFF`
  - Primary body text: `#111111` (18.88:1 on `#FFFFFF`)
  - Secondary muted text: `#575B5F` (6.79:1 on `#FFFFFF`)
  - Decorative non-interactive divider lines only: `#D8DCE0` (never on controls, text, bg fills, outlines, or text decorations)
  - Control / Ghost button / input borders: `#767D84` (4.17:1 >= `#8E959C` 3.03:1 threshold on `#FFFFFF`)
  - Primary CTA & interactive buttons/links/focus: solid `#111111` fill with `#FFFFFF` text (18.88:1) — NEVER `#B42318`
  - Single warning accent color: `#B42318` (6.69:1 on `#FFFFFF`) strictly for loss amounts, below-break-even surcharges, high-risk findings, and error states only
- Spacing grid: strict `4px / 8px` multiples everywhere (zero fractional `0.5/1.5/2.5/3.5` Tailwind classes; zero off-4px computed padding/margin/gap).
- Responsive viewports: `375`, `390`, `768`, `1280`, `1440px` — `0px` horizontal overflow, `0` element collisions, `>= 44x44px` tap targets `100%`, `<= 3` horizontal panes simultaneously, `<= 1` modal (`0` modals), single skeleton/loading slot.
- Anti-slop bans: `0` left-only colored borders, `0` gradients, `0` purple/neon hues, `0` decorative emojis, `0` 3-card identical marketing grids, `0` non-exception bordered badges (`.basis` is plain monospace text).
- Motion & stability: `tabular-nums` on `100%` of numeric elements; `CLS = 0.00`; transitions strictly `transform/opacity` `150-220ms ease-out` (`cubic-bezier(0, 0, 0.2, 1)`); zero continuous spin animations; `prefers-reduced-motion: reduce` sets durations to `0s`; sticky chrome `<= 20%` viewport height; `scroll-margin-top >= 16px` on section anchors.
- 4 mandatory boundary states with 0 label/color/bar contradiction: `zero` ($0.00, neutral, 0% bars), `deficit` (cost increase > baseline, `+`, `#B42318` + warning icon, active bar > baseline bar), `empty` (0 servers, neutral, 0% bars), `net-error` (remote URL blocked offline, `#B42318` + error icon, 0% bars).

## 4. Security Rules (`MCG001-MCG008`) & CLI Exit Codes

- `MCG001` unpinned `npx`/`uvx`/`docker` package or `@latest`.
- `MCG002` plaintext secret in `env`/`args`/`headers`/URL (redacted).
- `MCG003` overly broad filesystem root (`/`, home, system paths).
- `MCG004` invisible Unicode (zero-width, bidi, tag chars) or unexpected non-ASCII.
- `MCG005` prompt-injection phrasing in names/descriptions.
- `MCG006` plain HTTP/WS non-localhost remote endpoint.
- `MCG007` shell wrapper (`sh -c`, `cmd /c`) or `curl | sh`.
- `MCG008` `> 40` tools loaded on every request.
- CLI exit codes: `0` ok, `1` gate failed (`--fail-on` / `--max-monthly`), `2` usage/parse error.

## 5. Honest Limitations (Must Always Disclose)

1. `ceil(characters / 4)` heuristic differs roughly `+/-30%` from vendor BPE tokenizers.
2. Configs without a `"tools"` array use the hand-written `server_catalog.json` heuristic (`est.`).
3. Clients implementing deferred tool loading / dynamic tool search send less than these upper bounds.
4. Static rules do not execute servers or inspect runtime responses.
5. Public npm registry publish (`npx mcp-cost-guard`) and live Cloudflare Pages deploy are deferred human actions (`KNOWN_GAPS.md`).

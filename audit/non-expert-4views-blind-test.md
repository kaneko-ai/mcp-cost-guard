# Non-Expert 4-View Blind Drop-Off Audit & Translation Table

Status: Phase 1 Baseline (pre-Phase 2 UI upgrade). Executed in isolated sandboxes (`sandbox/w01`..`sandbox/w04`) with `active_slots = 4`.

## 1. Baseline Scoreboard (1s / 3s / 10s / 30s)

| Persona | 1s | 3s | 10s | 30s | Top Drop-Off Cause |
| --- | --- | --- | --- | --- | --- |
| w01 Vibe Coder | PASS | FRICTION | FRICTION | FATAL | `tools/list` / `cache-write` jargon; no 1-click session mode for `2027-01-12` 1.25x cold-cache cost |
| w02 Accounting / Back-Office | FRICTION | FATAL | FRICTION | FRICTION | Dotfile JSON wall; no non-invoice scope note or `2027-01-12` +25% cost-increase forecast near `$248.15` |
| w03 Corporate IT / Security | FRICTION (FATAL mobile) | FRICTION | FRICTION | FATAL | Zero-upload tag hidden on mobile; `#cli` recommends unpinned `npx` despite flagging `MCG001` |
| w04 One-Handed Smartphone | FRICTION | FATAL | FRICTION | FRICTION | Cramped tiny preset chips (<12px), hidden group labels, raw JSON box before sliders, hidden loss delta |

## 2. Unified Jargon-to-Plain-Language Translation Table

| Original UI Term | Plain Everyday Replacement | Benefiting Personas |
| --- | --- | --- |
| `Tool schemas` / `JSON input schemas` | Hidden tool menus sent with every AI message | w01, w02, w04 |
| `mcpServers or tools/list JSON` | Your AI app tool setup file (`.cursor/mcp.json`, Claude Desktop) | w01, w02, w03 |
| `Exact tools/list` vs `Config audits` | Real tool-count examples vs sample team configs | w01, w04 |
| `Prompt-cache hit rate on tool schemas` | How often AI reuses saved tool menus (discount rate) | w01, w02, w04 |
| `cache-write surcharges` | Extra fee (+25% from `2027-01-12`) to save tool menus on cold/new chats | w01, w02 |
| `exact` vs `est.` (`size profile`) | Measured from tool list vs rough name-based estimate | w01, w02, w03 |
| `client-side / no upload` | Browser-only air-gap: 0 bytes uploaded (`CSP connect-src 'none'`) | w03, w04 |
| `High-risk npx` | Unpinned remote package execution (version lock missing) | w03 |
| `Overlapping servers` / `Removable / month` | Duplicate tools you can turn off (monthly savings) | w02, w04 |
| `Tokens use ceil(characters / 4)` | Quick token estimate (~1 token per 4 chars; +/-30% vs vendor) | w01, w02 |
| `npx mcp-cost-guard audit` | Pinned offline CLI (`node bin/mcp-cost-guard.mjs` / locked version) | w03 |
| `gate a pre-commit hook` | Auto-block bloated or risky setups in CI before merge | w01, w02, w03 |

## 3. Prioritized Phase 2 Fixes (Targeting 0 FATAL Across All 4 Views)

1. **Visible zero-upload proof on ALL widths**: remove mobile hiding on browser-only / no-upload reassurance and display `0 bytes uploaded` right above the input area.
2. **Surface `2027-01-12` `1.25x` cache-write loss simulator directly below the hero**: add `#cutover-mode` toggle + `#cutover` diagnosis card showing exact monthly delta (`+$62.04/mo` / `+25.0%` on `bloated-40` cold miss), break-even hit rate (`20.8%` on 95%-discount models), and 2-bar visual comparison with unmistakable `zero / deficit / empty / net-error` states.
3. **Clear estimate scope near readout**: state non-invoice estimate (`+/-30%` vs vendor tokenizer, tool definitions only) visibly in `.readout` and keep `$/mo` visible across presets and cutover comparisons.
4. **Fix `#cli` pinning contradiction**: show pinned / local offline CLI invocation alongside `npx` with explicit backup/rollback step before pruning servers.
5. **Strict monochrome 4/8px mobile-first layout**: `>= 44x44px` tap targets `100%`, `#FFFFFF` / `#111111` / `#575B5F` / `#D8DCE0` (decorative only) / `#767D84` (control border `4.15:1`) / `#B42318` (single accent), zero horizontal overflow at `375 / 390 / 768 / 1280 / 1440px`, and `0` left-only borders or non-exception badges.

## 4. Phase 2 After-Check Results (0 FATAL Across All 4 Views)

Verified against upgraded `index.html`, `src/styles.css`, `src/main.ts`, and locked `tests/e2e/verify-ui.spec.ts` (`130/130` Chromium + WebKit E2E tests PASS across `375 / 390 / 768 / 1280 / 1440px`, `CLS === 0`, `0` violations).

| Persona | 1s (Before -> After) | 3s (Before -> After) | 10s (Before -> After) | 30s (Before -> After) | Fatal Count |
| --- | --- | --- | --- | --- | --- |
| w01 Vibe Coder | PASS -> PASS | FRICTION -> PASS | FRICTION -> FRICTION | FATAL -> PASS | **0** |
| w02 Accounting / Back-Office | FRICTION -> PASS | FATAL -> PASS | FRICTION -> FRICTION | FRICTION -> FRICTION | **0** |
| w03 Corporate IT / Security | FRICTION (FATAL mobile) -> PASS | FRICTION -> PASS | FRICTION -> PASS | FATAL -> FRICTION | **0** |
| w04 One-Handed Smartphone | FRICTION -> PASS | FATAL -> PASS | FRICTION -> FRICTION | FRICTION -> FRICTION | **0** |

### Remaining Non-Fatal Polish Backlog (Tracked Transparently)
- `w01`: Cold-miss simulation preset button resets model/config to `gemini-4-carbon` + `bloated-40`; comparison tables stay steady-state while `#cutover` isolates `2027-01-12` `1.25x` delta.
- `w02`: `#servers-table` and `#redundancy` dollar columns reflect steady-state effective rate; Verified CI kit commercial pricing belongs in `LAUNCH_BRIEF.md`.
- `w03`: Browser CSP `connect-src 'none'` is enforced by `public/_headers` (Cloudflare Pages HTTP header); adding a matching HTML `<meta http-equiv="Content-Security-Policy">` can be tracked for static local-file opening.
- `w04`: `#cutover` scenario buttons now toggle `aria-pressed` on Preset A-D; mobile table scroll improvements remain in backlog.

## 5. Added Enterprise Adversary Personas & Hard-Fail Criteria (P0-5)

| Persona ID | Role | Core Skeptical Attack | Current Mitigation |
| --- | --- | --- | --- |
| `p5_conservative_tech_lead` | Conservative Tech Lead | CI latency on hotfix PRs and `skip-mcp-guard` bypass label turning permanent (policy erosion) | Path-scoped MCP config diffs only, `<1s` offline scan, mandatory 24h expiry + audit comment on `skip-mcp-guard`, `<5 min` 1-commit rollback (`cp mcp.json.bak mcp.json`). |
| `p6_budget_blocking_em_finance` | Approval-Averse EM / Finance | Refuses new recurring SaaS subscriptions before Q1 lock and rejects soft-dollar labor math | Primary immediate offer is a **$19 one-time** pack (`12/29`–`1/10`); `$99/mo` multi-repo CI is waitlist-only post-`2027-01-20`. Hard API invoice savings alone must exceed offer price. |

### Mandatory Hard-Fail Gates (Enforced by `verifiers/verify-roleplay.mjs`, Exit 1)
1. **Free-Deletion Wall**: Must differentiate the paid `$19` one-time kit from `"I can delete unused MCPs myself for $0"` in **1 concise sentence (`<= 240` chars)**.
2. **Price-Segment Mismatch**: Solo `$20`-loss users (e.g., Preset C) must be routed to `$0` MIT CLI or `$19` one-time kit — **never** `$99/mo` multi-repo CI.
3. **Soft-Labor Padding Ban**: Any ROI claim that relies on soft engineering minutes (instead of hard API invoice reductions exceeding the offer price) triggers immediate **Hard Fail (`Exit 1`)**.

# Enterprise-Sales 5-Stage Value Audit Roleplay Transcript (4 Rounds)

- Buyer Context: Isolated buyer evaluator (no file writes), Skeptical Head of Platform & FinOps (18 engineers, Cursor / Claude Code / Gemini 4, 5 global MCP servers, 150 turns/engineer/day, 22 workdays/mo = 59,400 turns/mo).
- Grounded CLI Baseline: `node bin/mcp-cost-guard.mjs audit` verified figures (`minimal-3`: `536` tok/req `$6.43/mo`; `ide-12`: `2,230` tok/req `$26.76/mo`; `bloated-40`: `20,679` tok/req `$248.15/mo` steady / `$310.19/mo` cold `1.25x` on Sonnet 5.6; `gemini-4-carbon`: `20,394` tok/req `$489.46/mo` -> `$611.82/mo` `+$122.36/mo` cold `1.25x`; `bloated.json`: `43,395` tok/req `$520.74/mo`, `$48.96/mo` overlap).
- Deep-Dive Stages Covered: `facts`, `quant_loss`, `workaround_cost`, `switching_barrier`, `immediate_price`.
- Objections Raised: `current_workflow_fine`, `compare_competitors_next_month`, `no_manager_approval`, `price_too_high`, `migration_failure_risk`.
- Offer Alignment: `$0` MIT DIY CLI vs immediate **`$19` one-time Verified Cache-Defense Config Kit** (`2026-12-29` to `2027-01-10`). Multi-repo CI (`$99/mo`) is **waitlist-only after `2027-01-20`**. Zero soft-labor ROI claims credited.

---

## Round 1

### Seller (Stage 1: Facts & Stage 2: Quantified Loss)
Thanks for taking 10 minutes before the 2027-01-12 Google 1.25x cache-write cutover. Quick fact check: across your 18 engineers running Cursor, Claude Code, and Gemini 4, roughly how many MCP servers stay enabled globally, and how many agent turns per day does each engineer run? On our verified fixtures at 200 requests/day over 30 days, a single bloated 40-tool server ships 20,679 tokens on every turn ($248.15/mo on Claude Sonnet 5.6 uncached, or $310.19/mo at 1.25x cold write), whereas a minimal 3-tool setup ships 536 tokens ($6.43/mo). On Gemini 4 Carbon (20,394 schema tokens), 1.25x cold write jumps a single seat-equivalent workload from $489.46/mo to $611.82/mo (+$122.36/mo). How close is that to your team's current baseline?

### Buyer (`current_workflow_fine` + `chars/4` drift + IDE tool deferral)
We have 18 engineers running 5 global MCP servers (GitHub, Jira, Sentry, Postgres, Playwright) at around 150 turns per engineer per day. Your 20,679-token fixture assumes uncached, always-loaded schemas, which does not match our operation. Engineers manually toggle heavy servers ON/OFF per task, and prompt caching absorbs repeat prefix reads. Also, how do you handle chars/4 BPE drift (15-25%) and IDE dynamic tool deferral on Cursor and Claude Code?

---

## Round 2

### Seller (Stage 2: Hard-Dollar 18-Seat Math & Stage 3: Workaround Friction)
Let's plug in your exact turn volume: 18 engineers x 150 turns/day x 22 workdays = 59,400 turns/mo. At a 50% cache hit rate on a 40-tool baseline (1,228.3326M tok/mo on Sonnet 5.6; 1,211.4036M tok/mo on Gemini 4 Carbon), manual ON/OFF toggling mutates the tool-schema prefix and breaks the prompt cache, triggering 1.25x write billing on the miss half:
- Claude Sonnet 5.6 (50% hit): $1,289.75/mo ($1.05/1M) rises to $1,596.83/mo ($1.30/1M) with 1.25x writes (+$307.08/mo).
- Gemini 4 Carbon (50% hit): $2,543.95/mo ($2.10/1M) on 2027-01-11 jumps to $3,149.65/mo ($2.60/1M) on 2027-01-12 (+$605.70/mo pure write surcharge).
On technical checks: (1) ceil(chars/4) carries +/-30% BPE variance (disclosed upfront for zero-dependency offline execution; real tools/list JSON eliminates catalog 'est.' guesses, and the 20,679 vs 536 gap is 38.6x). (2) Dynamic IDE tool deferral trims runtime payloads on supported clients, so figures act as deterministic upper bounds while static risks (MCG001/MCG002/MCG005) remain exposed. Theoretical break-even hit rate on published 95%-discount multipliers is 20.83% (5m TTL 1.25x) and 51.28% (1h TTL 2.0x).

How are you weighing immediate pre-cutover protection versus waiting until next month to compare runtime proxies, and what approval hurdles exist?

### Buyer (`compare_competitors_next_month` + `no_manager_approval` + `gemini-helium` scope)
Finance only credits hard invoice reductions, never soft-dollar engineering minutes. Also, 40% of our Gemini 4 seats route to gemini-helium, not Carbon -- does 1.25x apply to helium? More importantly, we plan to compare LiteLLM and Helicone next month for real BPE logs and routing. I also lack solo authority: VP Engineering blocks risky CI gates, Security bans unreviewed binaries, and Finance requires a clear justification before Q1 lock.

---

## Round 3

### Seller (Hard-Dollar Isolation, `gemini-helium` Quarantine, Competitor & Approval Breakthrough)
Strictly on hard API invoices (zero soft labor credited):
1. gemini-helium scope: In `src/data/model_pricing.json`, candidate cached-read ($0.075/1M) and 2027-01-12 write scope ($1.875/1M, +$90.86/mo if included on 40% / 484.5614M tok/mo) remain quarantined under `[APPROVAL_PENDING approved=false]`, defaulting fail-closed to $1.50/1M. Excluding helium completely, your confirmed 60% Gemini 4 Carbon workload (726.8422M tok/mo at 50% hit) rises from $1,526.37/mo (2027-01-11) to $1,889.79/mo (2027-01-12) -- a confirmed **+$363.42/mo** hard-dollar surcharge on Carbon alone.
2. Runtime proxies (LiteLLM/Helicone) provide post-deploy BPE logs and routing once Security clears live traffic routing, which typically misses the 2027-01-12 window. `mcp-cost-guard` runs offline in <1s with zero proxy credentials and `CSP connect-src 'none'`, complementing a proxy later.
3. Stakeholder sign-off: Security sees 0 runtime deps (MIT, 205 dev-only packages audited in `THIRD_PARTY_LICENSES.md`, 0 network egress). Finance avoids recurring SaaS commitments now: the immediate offer is a **$19 one-time** Verified Cache-Defense Config Kit (2026-12-29 to 2027-01-10), while the `$99/mo` multi-repo CI kit is strictly waitlist-only after `2027-01-20`.

What remains on price and migration risk before the 2027-01-09 pre-cutover check?

### Buyer (`price_too_high` + `migration_failure_risk`)
I can delete unused MCP servers myself for $0. Why pay even $19 today when I could wait for Q1 proxy tools? And even in a config-only workflow, an emergency production hotfix touching `.mcp.json` could hit a CI false positive or bypass erosion (`skip-mcp-guard`). Put the free-vs-paid differentiator, hotfix bypass, owner, ISO deadline, and rollback terms in writing.

---

## Round 4

### Seller (Stage 5: Written Commitment Terms & Free-Deletion Differentiator)
Deleting unused servers yourself is $0; the $19 one-time kit saves trial-and-error setup by shipping verified 5m/1h TTL `mode=off` thresholds, pinned starter `mcp.json` profiles, and a `<5 min` backup/rollback audit pack ready before 2027-01-12.

Hard-dollar payback (zero soft labor included):
- Confirmed Carbon-only hard surcharge: **+$363.42/mo** (`$4,361.04/yr`).
- Immediate offer: **$19 one-time** (~2,980 JPY target; `<2 days` of confirmed Carbon surcharge; solo `$20`-loss users are directed to `$0` MIT CLI or `$19` one-time, never `$99/mo` CI).
- Higher tier (`$99/mo` multi-repo CI): Waitlist-only, rolling onboarding after `2027-01-20`.

Written Terms (4/4):
1. Hotfix bypass & anti-erosion: PR label `skip-mcp-guard` logs an explicit audit comment and expires after 24 hours; warn-only mode runs before blocking gates.
2. Owners & SLA: Platform FinOps Lead (Buyer) & DevSecOps CI Maintainer (Seller escalation SLA: 4 business hours).
3. ISO deadlines: `2026-12-28` config backup & offline CLI audit -> `2027-01-04` 7-day warn-only check with real `tools/list` -> `2027-01-09` Go/No-Go gate (3 days before `2027-01-12`).
4. One-commit rollback / Exit criteria: Remove `.github/workflows/mcp-cost-guard.yml` + `cp mcp.json.bak mcp.json` (`<5 minutes`) if verified hard savings fall below target or >0 non-bypassable false blocks occur by `2027-01-09`.

### Buyer (Conditional Pre-Cutover Approval)
With the `$19` one-time cap (zero recurring `$99/mo` SaaS lock-in before `2027-01-20`), hard-dollar-only arithmetic (`+$363.42/mo` Carbon delta excluding quarantined helium), explicit `skip-mcp-guard` logging, and `<5 minute` rollback, I approve proceeding with the `2026-12-28` offline backup audit and `2027-01-09` VP Engineering Go/No-Go review. Finance will compare LiteLLM/Helicone side by side before evaluating any post-`2027-01-20` multi-repo CI waitlist tier.

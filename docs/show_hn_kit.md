# Show HN, Reddit, and English X Launch Kit (Target: 2026-12-28)

## 2026-12-28 Mobile 1-Tap Launch TOP 3 (1 Show HN + 2 English X Posts)

Copy any fenced block directly on mobile. All figures match `node bin/mcp-cost-guard.mjs audit` on `examples/*.json` using `claude-sonnet-5.6` (200 req/day, 30 days, $2/1M input, $0.10/1M cached). No automated posting is enabled.

### TOP 1: Show HN (1-Tap Copy)

Title: `Show HN: MCP Cost Guard - Estimate per-request token tax of MCP tool schemas`

<!-- channel:show-hn-top -->
```text
MCP clients serialize every enabled tool's name, description, and JSON Schema into every model request of an agent loop, adding a silent per-turn token tax even when tools go unused. I built MCP Cost Guard, a zero-dependency offline CLI and static browser calculator (CSP connect-src 'none', zero uploads) to measure that overhead and flag static config risks before execution.

Comparing three measured tools/list fixtures on a $2/1M-input model ($0.10/1M cached) at 200 req/day over 30 days:
- 3-tool minimal (examples/minimal-3.json): 536 tok/req, $6.43/mo ($0.93/mo at 90% cache)
- 12-tool IDE (examples/ide-12.json): 2,230 tok/req, $26.76/mo ($3.88/mo at 90% cache)
- 40-tool bloated (examples/bloated-40.json): 20,679 tok/req, $248.15/mo ($35.98/mo at 90% cache)

A 12-server heuristic config (examples/bloated.json) reaches 43,395 tok/req and $520.74/mo uncached ($48.96/mo from overlapping categories), dropping to $75.51/mo at 90% caching. Across a 20-fixture synthetic corpus spanning 3 to 100 tools (fixtures/mcp-corpus-20/), schema size ranges from 197 to 29,586 tokens (median 3,897) with 100% reproducible dry-run output.

30-second local demo (also flags static risks MCG001-MCG008: unpinned npx/uvx/docker specs, redacted plaintext secrets, broad filesystem roots, hidden Unicode, prompt-injection strings, plain http/ws remotes, and shell pipes):
npm ci && npm run build
node bin/mcp-cost-guard.mjs audit examples/bloated-40.json
node bin/mcp-cost-guard.mjs audit examples/bloated.json --cache 0.9
npm run check:npx -- --format table

Honest constraints: token counts use ceil(chars / 4) (about +/-30% vs vendor tokenizers), configs without a tools array fall back to a 25-server heuristic catalog labeled est., deferred tool loading is not modeled (treat outputs as upper bounds), unapproved provider rates remain quarantined at conservative fallbacks, and static rules do not inspect runtime behavior. MIT licensed, zero runtime dependencies. Corrections from measured tools/list dumps are welcome.
```

### TOP 2: English X Post 1 - Measured Tool-Schema Tax (1-Tap Copy)

<!-- channel:x-post-1 -->
```text
MCP tool schemas resend every turn. At 200 req/day ($2/1M in):

3 tools: 536 tok/req ($6.43/mo)
12 tools: 2,230 tok/req ($26.76/mo)
40 tools: 20,679 tok/req ($248.15/mo)

MIT offline CLI/web tool (connect-src 'none').
```

### TOP 3: English X Post 2 - Static Config Risks & CI Gate (1-Tap Copy)

<!-- channel:x-post-2 -->
```text
Audit .cursor/mcp.json or claude_desktop_config.json offline first: flags unpinned npx -y, redacted secrets, hidden Unicode, prompt injection, plain http/ws, and enforces --max-monthly in integer pico-USD for CI exit 1 gates.
```

---

## Show HN Full Kit & Q&A

### Title Alternatives (<= 80 chars)

1. `Show HN: MCP Cost Guard - Estimate per-request token tax of MCP tool schemas` (recommended)
2. `Show HN: Client-side calculator for MCP tool-schema token overhead`
3. `Show HN: Auditing MCP configs for token bloat and unpinned npx installs`

Posting norms: personal account, technical findings only, leave URL field pointing to the free static deployment (or repo if unpublished), post TOP 1 body as the first comment, reply candidly for the first 3-4 hours, zero paid links.

### Reproduction Commands (All 5 Examples)

```bash
npm ci && npm run build
node bin/mcp-cost-guard.mjs audit examples/minimal-3.json
node bin/mcp-cost-guard.mjs audit examples/ide-12.json
node bin/mcp-cost-guard.mjs audit examples/bloated-40.json
node bin/mcp-cost-guard.mjs audit examples/lean.json
node bin/mcp-cost-guard.mjs audit examples/bloated.json --cache 0.9
node bin/mcp-cost-guard.mjs docs cat method
```

### 10 Tough Questions and Prepared Answers

**1. "chars/4 is not a tokenizer. Why should I trust any of these numbers?"**
You should not treat it as exact to the token; the UI states roughly +/-30%. The value is order-of-magnitude visibility: 20,679 vs 536 tokens per turn does not depend on tokenizer rounding. Skipping vendor tokenizers keeps the bundle dependency-free, and hidden provider system prompts prevent exact offline billing math anyway.

**2. "Your per-server catalog estimates are arbitrary."**
They live in one JSON file (`src/data/server_catalog.json`), labeled `est.` everywhere. Attaching a real `tools/list` payload overrides the estimate with exact JSON measurement, which is how the 3-, 12-, and 40-tool presets work.

**3. "Prompt caching solves this."**
Caching cuts steady-state cost sharply (for example, `bloated.json` drops from $520.74/mo to $75.51/mo at 90% hits). It still requires stable prefixes, pays TTL write costs, misses on cold sessions, and never shrinks context window occupancy.

**4. "Clients already defer tool loading or search tools dynamically."**
That is a great trend. This estimator models the common worst case where every enabled definition ships on every turn, so treat the output as an upper bound when your client supports deferred loading.

**5. "Why not measure at runtime with a proxy?"**
A runtime proxy requires running every server with live credentials. Static config auditing runs before you install a server or inside a PR check with zero execution. Both complement each other because exact mode reads the proxy's `tools/list` dump.

**6. "Regex security rules produce false positives."**
Rules MCG001-MCG008 are intentionally simple and transparent, with severity and fix hints documented via `mcp-cost-guard docs cat rules`. Lockfile-pinned packages outside the config can still trigger MCG001; secret matching uses known prefixes plus sensitive key names and placeholder filters.

**7. "Prices go stale quickly."**
Every price row lives in `src/data/model_pricing.json` (schema v2) with credential-free HTTPS `source_url`, `fetched_at`, `as_of`, and `verification_status`. CI fails if dates are invalid or required fields are missing. No runtime fetching happens.

**8. "Pasting configs into a website sounds unsafe."**
The browser tool enforces CSP `connect-src 'none'`, has no backend, and redacts detected secrets before rendering. You can also audit locally with the CLI bundle.

**9. "Why a standalone engine instead of an editor extension?"**
MCP configs are scattered across Claude Desktop, Cursor, VS Code, and custom agent loops. Keeping a pure zero-dependency TypeScript core lets both the static web page and CLI share identical deterministic math.

**10. "What is the business model?"**
The web tool and CLI are MIT licensed with no accounts, analytics, or telemetry. There is a plain note below the results about future multi-repo CI automation; right now it renders without any link. Full boundary policy: `docs/PRICING_BOUNDARY.md`.

### Measured Benchmark & Visual Evidence

- In-process 20-fixture corpus (`fixtures/mcp-corpus-20/`, Node.js v22.23.5, 10 iterations x 25 passes): p50 latency dropped from `86.88 ms` to `29.90 ms` (`2.91x` faster, single-raw p50 `90.63 ms -> 27.95 ms` / `3.24x`), parser stage dropped from `34.34 ms` to `7.81 ms` (`4.40x`), and peak RSS dropped from `80.03 MB` to `69.36 MB` with `100%` bit-identical parity (digest `d171faef`).
- Subtractive comparison chart: `docs/assets/costguard_before_after.svg` and 2x raster `docs/assets/costguard_before_after.png` (`2400x1260`), generated deterministically from `artifacts/marathon/bench_before_after.csv`.
- Full methodology, free/paid boundary, and raw artifacts: `docs/PRICING_BOUNDARY.md`, `artifacts/marathon/HYPOTHESIS_LOG.md`, and `artifacts/marathon/bench_before_after.csv`.

---

## Reddit Technical Posts (Findings-First + Author Disclosure)

Target subreddits: `r/LocalLLaMA`, `r/ClaudeAI`, `r/mcp`
Title: `Measured how fast MCP tool schemas eat input tokens: 536 vs 2,230 vs 20,679 tokens/turn`

<!-- channel:reddit -->
```text
Across real agent loops, tool metadata quietly dominates baseline context size long before conversation history grows. Even idle servers re-send their full JSON Schema definitions on each reasoning step.

Looking at three concrete tools/list payloads (plus two multi-server configs) priced at $2/1M input and $0.10/1M cached input over 200 turns/day for 30 days (including the documented 285-token tool system prompt):

- 3-tool filesystem fixture: 251 schema tokens (536 total/turn) -> $6.43/mo uncached, $0.93/mo at 90% cache hit
- 12-tool IDE fixture: 1,945 schema tokens (2,230 total/turn) -> $26.76/mo uncached, $3.88/mo at 90% cache hit
- 40-tool all-in-one fixture: 20,394 schema tokens (20,679 total/turn) -> $248.15/mo uncached, $35.98/mo at 90% cache hit
- 3-server lean config (est.): 4,965 total/turn -> $59.58/mo uncached, $8.64/mo at 90% cache hit
- 12-server heavy config (est.): 43,395 total/turn -> $520.74/mo uncached ($48.96/mo category overlap), $75.51/mo at 90% cache hit

Two practical takeaways stood out:
1. Prompt caching moves the bill roughly 6.9x on tool-heavy workloads, yet schema bloat still burns context capacity that degrades long-horizon accuracy.
2. Pruning duplicate browser/scraper/search servers trims ongoing spend even without changing models.

Disclosure: I am the author of MCP Cost Guard (MIT, zero runtime deps, offline CLI + client-side browser page locked down with CSP connect-src 'none') that produced these figures.

Try reproducing or testing your own file locally:
npm ci && npm run build
node bin/mcp-cost-guard.mjs audit examples/ide-12.json
node bin/mcp-cost-guard.mjs audit examples/bloated-40.json --fail-on high --max-monthly 100

Caveats: chars/4 heuristic varies around +/-30% relative to provider tokenizers, and clients using deferred tool search send less than these upper bounds. Curious what real tools/list token counts people are seeing in production.
```

---

## Optional Ecosystem Note (Outside Show HN)

For teams running automated Apify research pipelines alongside jp-bio-data workflows, the same offline budget gate can enforce per-run MCP token caps in CI.

## Pre-Post Checklist

- [ ] Static site deployed and verified on mobile 375x667 and 390x844.
- [ ] All 5 `examples/*.json` numbers re-verified against `src/data/model_pricing.json`.
- [ ] Google pricing rows reviewed per `audit/pricing-verification-2026-12-27.json` and `audit/pricing-verification-todo.md`.
- [ ] Pages deploy and HTML/`robots.txt`/`sitemap.xml`/`canonical`/`llms.txt` smoke check passed per `docs/deploy-checklist-2026-12-28.md`.
- [ ] Zero tracking parameters on links.
- [ ] Post manually on a weekday morning US Eastern; stay available for technical Q&A.

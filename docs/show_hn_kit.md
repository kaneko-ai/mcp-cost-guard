# Show HN kit — target date 2026-12-28

Rules for this post (to stay within HN norms and avoid flags):

- Technical findings and methodology only. No pricing tiers, no "sign up", no paid/hosted links.
- Link only to the free static tool and the source repository.
- Every number quoted below is reproducible with the CLI from this repo (commands included).
- Post from a personal account, reply to comments for the first few hours, concede limitations plainly.

---

## Title (pick one, <= 80 chars)

1. `Show HN: MCP Cost Guard – what your MCP tool schemas cost per request`
2. `Show HN: A client-side calculator for MCP tool-schema token overhead`
3. `Show HN: Auditing MCP configs for token bloat and unpinned npx installs`

Recommended: **#1**.

URL field: the static tool URL (Cloudflare Pages deployment). Text field: leave empty and post the body below as the first comment, or put it in the text field if no URL is used.

---

## Body / first comment

Every MCP server you enable injects its tool definitions (name, description, JSON Schema for the
arguments) into the context of every model request. Agents re-send that block on every turn of
the loop, so it is billed as input tokens over and over, whether or not a tool is used.

I wanted a number for that, so I wrote a small deterministic engine and a static page around it.
You paste a `mcpServers` / `claude_desktop_config.json` / `.cursor/mcp.json` / VS Code `servers`
block, and it computes, entirely in the browser (CSP `connect-src 'none'`, no backend):

- tool-schema tokens added per request, per server;
- monthly input cost for a chosen model, requests/day, days/month and cache hit rate;
- servers whose capabilities overlap (two browser automators, two web-search servers, ...);
- static risk flags: `npx -y` / `uvx` / `docker` without a pinned version, plaintext secrets in
  `env`/`args`/`headers` (redacted in output), filesystem roots like `/` or `~`, zero-width or
  bidi characters, prompt-injection phrasing in descriptions, plain-HTTP remotes, `curl | sh`.

**Method (also shown in the UI under "How this is calculated"):**

```
T_schema = Σ servers: exact  → ceil(len(JSON.stringify(tool)) / 4)   (if you paste the tools array)
                      else   → est_tools × est_tokens_per_tool     (catalog profile, labelled "est.")
T        = T_schema + T_sys     (provider tool-use system prompt, only where documented)
P_eff    = (1 − h) · P_input + h · P_cached      per 1M tokens, h = cache hit rate
monthly  = T · P_eff / 1e6 · requests_per_day · days
```

Every price lives in one JSON file with a `source_url` and `fetched_at` per row; the test suite
fails if either field is missing. Nothing is fetched at runtime.

**Some numbers** (reproduce: `npx mcp-cost-guard audit <file>`; presets are in the repo):

- A 12-server setup that looks typical in public dotfiles (GitHub, Notion, Playwright + Puppeteer,
  desktop-commander + filesystem, two search servers, two fetchers, memory, git): 158 tools,
  ~43k tokens per request. At 200 requests/day on a $2/1M-input model that is ~$520/month in
  tool definitions alone, before any user text.
- ~$49/month of that is servers that duplicate another server's category.
- A lean 3-server setup (filesystem, git, docs lookup): ~5k tokens, ~$60/month at the same volume.
- Prompt caching changes the picture a lot: at a 90% hit rate the 12-server figure drops to ~$76.
  Caching is the single biggest lever; removing servers is the second.

**Limitations, stated up front:**

- `chars / 4` is a heuristic, typically within ±30% of real tokenizers for JSON-heavy text. Paste
  the server's actual `tools` array (from `tools/list`) to switch that server to exact mode.
- Without the `tools` array, per-server sizes come from a hand-maintained catalog of 25 common
  servers; unknown servers get a default of 10 tools × 250 tokens. These are labelled `est.`.
- Some clients now defer or search tools instead of sending all of them; the tool models the
  "everything is sent every turn" case, which is the worst case and still the common default.
- Security rules are static pattern checks over the config, not a sandbox or a package scanner.

Source is MIT. The core engine is pure TypeScript with no runtime dependencies, and there is a
CLI with `--fail-on` and `--max-monthly` for use in CI. I'd especially like corrections on the
catalog numbers from people who have measured `tools/list` payloads for specific servers.

---

## Reproduction commands (keep handy in the thread)

```bash
npm ci && npm run build
node bin/mcp-cost-guard.mjs audit examples/bloated.json                 # Sonnet-class default, 200 req/day
node bin/mcp-cost-guard.mjs audit examples/bloated.json --cache 0.9     # with prompt caching
node bin/mcp-cost-guard.mjs audit examples/bloated.json --json | jq .   # full machine-readable report
node bin/mcp-cost-guard.mjs docs cat method                             # formula reference
```

---

## 10 tough questions and prepared answers

**1. "chars/4 is not a tokenizer. Why should I trust any of these numbers?"**
You shouldn't trust them to the token; the UI says ±30%. The point is order of magnitude and
relative ranking: 40k vs 5k per request is not a tokenizer-precision question. For exact numbers,
paste each server's `tools/list` output; that path is deterministic and unit-tested. I chose not to
ship vendor tokenizers to keep the page dependency-free and because providers also add hidden
tool-use system prompts that no client-side tokenizer sees anyway.

**2. "Your per-server estimates are made up."**
They're hand-maintained heuristics, labelled `est.` everywhere, in one JSON file
(`src/data/server_catalog.json`). Tool counts change between server versions. PRs with measured
`tools/list` sizes are the most useful contribution; exact mode overrides the catalog entirely.

**3. "Prompt caching makes this irrelevant."**
It makes it much smaller, which the tool shows (cache hit rate is an input; 90% caching takes the
example from ~$520 to ~$76/month). But caching requires a stable prefix, has a TTL, doesn't apply
to the first request of each session, and some clients reorder or rebuild the tool list. Tokens
also consume context window regardless of price, which affects quality on long tasks.

**4. "Clients already do deferred tool loading / tool search."**
Some do, and that's the right direction. The model here is the worst case (all definitions sent
every turn), which is still the default in many clients and in most hand-rolled agent loops. If
your client defers loading, treat the output as an upper bound.

**5. "Why not measure at runtime with a proxy instead of guessing from config?"**
A proxy gives exact numbers but requires running every server, credentials, and network access.
This is meant for the moment before you add a server, or for reviewing a config in a PR, with
zero setup. The two approaches are complementary; exact mode accepts the proxy's `tools/list`
output.

**6. "The security checks are trivial regexes. False positives?"**
They're deliberately simple static rules, each with an ID (MCG001–MCG008), a severity and a fix
hint. Known trade-offs: a pinned version via a lockfile outside the config still flags MCG001; the
secret detector uses known key prefixes plus secret-like key names (`*_TOKEN`, `*_API_KEY`, ...)
with a placeholder check, so unusual formats can be missed. The rules are documented in `mcp-cost-guard docs cat rules`; please report misfires.

**7. "Your prices will be stale in a month."**
Yes. Each row carries `source_url` and `fetched_at`, the UI shows the date next to every figure,
and CI rejects rows without them. There's no live scraping by design: a static file is auditable
and makes the math reproducible. Updating is a one-file PR.

**8. "Pasting my config into a website leaks my secrets."**
Nothing leaves the page: there is no backend, the Content-Security-Policy sets
`connect-src 'none'` so the page cannot make network requests even if it wanted to, and detected
secrets are redacted in the output. You can also run the CLI offline, or build and serve the
static files yourself.

**9. "Why not a linter plugin / an extension inside the client?"**
Configs live in several places across clients (desktop apps, IDEs, project files). A format-agnostic
core plus a static page and a CLI covered all of them with the least integration work. The core is
a plain TypeScript module, so wrapping it in an editor extension is straightforward.

**10. "What's the business model? Is this a funnel?"**
The web tool and CLI are MIT-licensed and fully functional offline; there's no account and no
telemetry. Below the results there is one small text link about automated multi-repo checks,
which is separate from what's posted here. If that ever goes away, the code here still works.

---

## Pre-post checklist

- [ ] Static site deployed and loads without errors on mobile.
- [ ] `examples/` files present and numbers above re-verified with the current pricing file.
- [ ] Pricing `fetched_at` re-checked within a week of posting.
- [ ] Repo README links work; no tracking parameters in any link.
- [ ] Post on a weekday morning US Eastern; stay available for 3–4 hours.

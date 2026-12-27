# MCP Cost Guard

Deterministic, offline CLI and client-side web tool that measures how many input tokens MCP tool schemas add to every turn of an agent loop, estimates monthly API cost, spots overlapping servers, and flags static security risks. Zero runtime dependencies, zero backend, CSP `connect-src 'none'`.

## 1. The Problem

Most MCP clients serialize every enabled tool's name, prose description, and JSON Schema into every single model request of an agent loop. Even when a tool is never called, its full schema sits in the prompt prefix on every step, burning input budget and crowding out context window capacity before conversation history even begins.

## 2. Measured Cost Difference

Running `node bin/mcp-cost-guard.mjs audit` against three measured `tools/list` fixtures priced at `$2/1M` input and `$0.10/1M` cached input (`claude-sonnet-5.6`, `285`-token tool system prompt, `200` requests/day over `30` days):

| Fixture | Basis | Tools | Schema tok | Total tok/req | Monthly (0% cache) | Monthly (90% cache) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `examples/minimal-3.json` | exact | 3 | 251 | 536 | **$6.43** | **$0.93** |
| `examples/ide-12.json` | exact | 12 | 1,945 | 2,230 | **$26.76** | **$3.88** |
| `examples/bloated-40.json` | exact | 40 | 20,394 | 20,679 | **$248.15** | **$35.98** |

Multi-server config audits show the same compounding effect (plus category overlap):
- `examples/lean.json` (3 servers, est.): `4,965` tok/req -> `$59.58/mo` uncached (`$8.64/mo` at 90% cache).
- `examples/bloated.json` (12 servers, est.): `43,395` tok/req -> `$520.74/mo` uncached (`$48.96/mo` from overlapping categories, `$75.51/mo` at 90% cache).

Across the 20-fixture synthetic MCP benchmark corpus (`fixtures/mcp-corpus-20/`, `3` to `100` tools across `tools-list`, JSON-RPC `result.tools`, `mcpServers`, `vscode-servers`, and `vscode-settings`), schema overhead spans `197` to `29,586` tokens (median `3,897`) with `100%` reproducibility and `100%` core parity verified via the isolated `npx` tarball dry-run harness.

## 3. 30-Second Demo

```bash
npm ci && npm run build
node bin/mcp-cost-guard.mjs audit examples/minimal-3.json
node bin/mcp-cost-guard.mjs audit examples/bloated-40.json --fail-on high --max-monthly 100
npm run check:npx    # packs npm tarball and runs isolated npx dry-run on 20 MCP fixtures
npm run dev          # local static browser calculator (CSP connect-src 'none', zero uploads)
```

## 4. Honest Limitations

- **Tokenizer heuristic (`ceil(chars / 4)`):** Roughly `+/-30%` relative to vendor tokenizers. No vendor tokenizer is bundled so the CLI and web app stay zero-dependency and offline.
- **Catalog estimates (`est.`):** Configs without an attached `"tools"` array fall back to a 25-server hand-maintained catalog (`src/data/server_catalog.json`). Attach a server's `tools/list` output to switch to exact schema measurement.
- **Deferred tool loading:** Clients that search or defer tool definitions send fewer tokens per turn than these worst-case upper bounds.
- **Cache-write billing & approval quarantine:** Steady-state monthly estimates exclude TTL cache-write surcharges. Programmatic 4-channel `computeTokenUsageCost` and `McpBudgetGuard` compute exact integer pico-USD including `effectiveDate`-scheduled `2027-01-12` Google `1.25x` cache writes (`gemini-4-carbon`, `gemini-4-neon`), while unapproved candidate rates (`gemini-helium` `$0.075/1M` cached read and `2027-01-12` `$1.875/1M` cache-write scope) remain quarantined under `[APPROVAL_PENDING approved=false]` and use conservative full-input fallbacks (`$1.50/1M`) until human sign-off.
- **Static analysis only:** Rules `MCG001`-`MCG008` inspect configuration and schema text only; they do not execute servers or detect malicious runtime behavior behind clean metadata.
- **Pre-publish `npx` status:** `npx mcp-cost-guard` from the public npm registry requires `npm publish`; until published, run `node bin/mcp-cost-guard.mjs` or `npm run check:npx` (see [KNOWN_GAPS.md](KNOWN_GAPS.md)).

---

## Supported Input Formats

`mcpServers` (Claude Desktop `claude_desktop_config.json`, Cursor `.cursor/mcp.json`, Claude Code), VS Code `servers` / `mcp.servers`, bare name-to-server maps, or raw MCP `tools/list` payloads (`{"tools":[...]}` and JSON-RPC `result.tools`). JSONC comments and trailing commas are supported. Limits: 2 MB UTF-8 input, 500 servers, 500 tools per server, nesting depth 64.

## CLI & Exit Codes

```text
mcp-cost-guard audit <file|-> [--model <key>] [--requests <n>] [--days <n>] [--cache <0..1>]
                              [--json] [--fail-on high|medium|low] [--max-monthly <usd>] [--no-color]
mcp-cost-guard models
mcp-cost-guard docs [list | find <query> | cat <topic>]
mcp-cost-guard --help | --version
```

Exit codes: `0` ok, `1` gate failed (`--fail-on` or Fail-Closed `--max-monthly` pico-USD denial), `2` usage or parse error.

Agent-readable specifications (commands, exit codes, limits, JSON schema contract): [AGENT_DOCS.md](AGENT_DOCS.md) and [llms.txt](llms.txt) (also served byte-identically at `/llms.txt`).

## Calculation Formula

```text
T_schema = sum servers: exact -> ceil(len(JSON.stringify(tool)) / 4)  (when "tools" array is present)
                        else  -> est_tools * est_tokens_per_tool      (catalog profile, labeled "est.")
T        = T_schema + T_sys            (documented provider tool-use system prompt, else 0)
P_eff    = (1 - h) * P_input + h * P_cached          per 1M tokens, h = cache hit rate
monthly  = T * P_eff / 1e6 * requests_per_day * days
```

## Security Rules (`MCG001`-`MCG008`)

| ID | Check |
| --- | --- |
| MCG001 | `npx` / `bunx` / `pnpx` / `npm exec` / `pnpm dlx` / `uvx` / `pipx` / `docker` without a pinned version or digest |
| MCG002 | Plaintext secret in `env`, `args`, `headers`, or URL (query/fragment/userinfo; value redacted in output) |
| MCG003 | Filesystem root that is too broad (`/`, `//`, `~`, home, drive/system root, traversal, `--root=`) |
| MCG004 | Zero-width, bidi, TAG, variation-selector characters, or unexpected non-ASCII args |
| MCG005 | Prompt-injection phrasing in names, descriptions, or metadata |
| MCG006 | Remote server over unencrypted `http://` or `ws://` (loopback allowed; malformed fails closed) |
| MCG007 | Shell wrapper (`sh -c`, `bash -c`, `cmd /c`), `curl ... \| sh` |
| MCG008 | More than 40 active tools loaded on every request |

Severities and fix hints: `node bin/mcp-cost-guard.mjs docs cat rules`.

## Pricing & License Governance

- Pricing table: [src/data/model_pricing.json](src/data/model_pricing.json) (`schema_version: 2`, 12 models, credential-free official HTTPS `source_url`, strict calendar-valid `fetched_at`/`as_of`, `verification_status`, `scheduled_rates` with `effectiveDate` cutover, and `pending_approvals` quarantine enforced by `npm run check:pricing`).
- Third-party licenses: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (generated from `package-lock.json` and cross-checked against `node_modules/` by `npm run check:licenses`; `0` runtime dependencies, `0` unmitigated copyleft packages).
- Open external/policy-gated items: [KNOWN_GAPS.md](KNOWN_GAPS.md).

## Deploying (Cloudflare Pages, Manual CLI Only)

Automated production deployment is disabled. Manual build/deploy steps and post-deploy smoke checks are documented in [docs/deploy-checklist-2026-12-28.md](docs/deploy-checklist-2026-12-28.md). `public/_headers` enforces strict CSP (`connect-src 'none'`).

## Quality Gates

```bash
npm run ci          # typecheck, Vitest, check:pricing, check:opsec, lint:dist, check:licenses, check:docs, bench:corpus, build, check:npx, Playwright E2E
npm run check:docs  # verifies diff=0 across AGENT_DOCS.md, llms.txt, and public/llms.txt
npm run test:e2e    # Chromium + WebKit (375x667, 390x844, 1280x800; overflow, contrast, CLS <= 0.01, a11y)
```

## License

MIT. Shipped runtime artifacts contain zero third-party dependencies; all direct and transitive devDependencies are audited in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

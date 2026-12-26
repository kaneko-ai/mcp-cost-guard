# MCP Cost Guard

Estimate what your MCP server configuration costs **per request** in tool-schema tokens, what that
adds up to per month, which servers overlap, and which entries carry obvious static risks.
Everything runs client-side or offline. No backend, no telemetry.

- **Web tool**: static Vite + TypeScript + Tailwind app. Paste a config, get results instantly.
- **Core engine** (`packages/core`): pure TypeScript, zero runtime dependencies, deterministic.
- **CLI** (`packages/cli`): same engine, for terminals and CI.

## Quick start

```bash
npm ci
npm run dev          # web tool at the Vite dev URL
npm run build        # typecheck + static build to dist/ + CLI bundle to bin/
node bin/mcp-cost-guard.mjs audit examples/bloated.json
```

Once published to npm the CLI is also available as `npx mcp-cost-guard audit <file>`
(not yet published; see `ISSUES.md`).

## Supported input

`mcpServers` (Claude Desktop `claude_desktop_config.json`, Cursor `.cursor/mcp.json`, most
clients), VS Code `servers` / `mcp.servers`, or a bare name → server map. JSONC comments and
trailing commas are accepted. Limits: 2 MB input, 500 servers, nesting depth 64.

## CLI

```
mcp-cost-guard audit <file|-> [--model <key>] [--requests <n>] [--days <n>] [--cache <0..1>]
                               [--json] [--fail-on high|medium|low] [--max-monthly <usd>]
mcp-cost-guard models
mcp-cost-guard docs [find <query> | cat <topic>]     # quickstart, method, exact, caching, pricing, rules, ci, limits
```

Exit codes: `0` ok, `1` gate failed (`--fail-on` / `--max-monthly`), `2` usage or parse error.

Agent-readable specifications (commands, exit codes, limits, JSON output schema): [`AGENT_DOCS.md`](AGENT_DOCS.md) and [`llms.txt`](llms.txt) (also served at `/llms.txt`).

## How the numbers are calculated

```
T_schema = Σ servers: exact → ceil(len(JSON.stringify(tool)) / 4)  (when a "tools" array is present)
                      else  → est_tools × est_tokens_per_tool    (catalog profile, labelled "est.")
T        = T_schema + T_sys            (documented provider tool-use system prompt, else 0)
P_eff    = (1 − h) · P_input + h · P_cached          per 1M tokens, h = cache hit rate
monthly  = T · P_eff / 1e6 · requests_per_day · days
```

The same breakdown is rendered in the UI under "How this is calculated". Estimates without a
`tools` array are heuristics (about ±30%). Add the server's `tools/list` output as a `"tools"`
array on that server entry to switch it to exact mode.

## Security rules

| ID | Check |
|----|-------|
| MCG001 | `npx -y` / `uvx` / `docker` package without a pinned version (or `@latest`) |
| MCG002 | plaintext secret in `env`, `args`, `headers` or URL (value redacted in output) |
| MCG003 | filesystem root that is too broad (`/`, `~`, home, drive root) |
| MCG004 | zero-width / bidi / tag characters, unexpected non-ASCII |
| MCG005 | prompt-injection phrasing in names or descriptions |
| MCG006 | remote server over plain HTTP (non-localhost) |
| MCG007 | shell wrapper (`sh -c`, `cmd /c`), `curl … \| sh` |
| MCG008 | more than 40 tools loaded on every request |

Severities and fix hints: `mcp-cost-guard docs cat rules`.

## Pricing data policy

All prices live in [`src/data/model_pricing.json`](src/data/model_pricing.json). Every row must
carry `source_url` and `fetched_at`; `npm run check:pricing` and the unit tests fail otherwise.
Nothing is fetched at runtime. To update, edit the file, bump `fetched_at`, and run `npm test`.

## Deploying (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- Optional env var: `VITE_APIFY_ACTOR_URL` — target of the small secondary link under the results.
  While unset (or left at the placeholder in `.env.example`) the link renders as plain text.
- `public/_headers` ships a strict CSP (`connect-src 'none'`).

## Quality gates

```bash
npm run ci   # typecheck, unit + fuzz tests, OPSEC scan, license scan, build, then Playwright
npm run test:e2e   # Playwright only: at 375×812 and 1280×800 (overflow, contrast, above-the-fold, layout)
```

## License

MIT. Runtime has no third-party dependencies; dev dependencies are MIT/Apache-2.0/ISC/BSD
(verified by `npm run check:licenses`).

/**
 * Built-in documentation, embedded in the CLI so it works offline:
 *   mcp-cost-guard docs              list topics
 *   mcp-cost-guard docs find <query> search topics
 *   mcp-cost-guard docs cat <topic>  print a topic
 */

export interface DocTopic {
  id: string;
  title: string;
  body: string;
}

export const DOCS: DocTopic[] = [
  {
    id: 'quickstart',
    title: 'Quick start',
    body: `Audit a config file:

  mcp-cost-guard audit ~/.cursor/mcp.json
  mcp-cost-guard audit claude_desktop_config.json --model gpt-6.2-sol --requests 500
  cat mcp.json | mcp-cost-guard audit -

Accepted shapes: {"mcpServers":{...}} (Claude Desktop, Cursor, Claude Code),
{"servers":{...}} (VS Code .vscode/mcp.json), {"mcp":{"servers":{...}}} (VS Code
settings.json), or a bare map of server objects. Comments and trailing commas are
tolerated.

Everything runs locally. The CLI never opens a network connection.`,
  },
  {
    id: 'method',
    title: 'How the cost is calculated',
    body: `For the selected model:

  T_schema  = sum over active servers of
                exact:     ceil(len(JSON(tool)) / 4) for each attached tool
                estimate:  est_tools x est_tokens_per_tool from the size profile
  T_sys     = provider-documented tool-use system prompt (0 if undocumented)
  T         = T_schema + T_sys                      tokens added to every request
  P_eff     = (1 - h) x P_input + h x P_cached      USD per 1M tokens, h = cache hit rate
  per_req   = T x P_eff / 1,000,000
  monthly   = per_req x requests_per_day x days_per_month

Defaults: 200 requests/day, 30 days, h = 0. "Requests" means model API calls: an agent
that takes 6 tool steps to answer one question makes 6 requests, and each one carries
the full tool list.

Disabled servers ("disabled": true) are excluded. See also: docs cat caching, docs cat exact.`,
  },
  {
    id: 'exact',
    title: 'Exact token counts from tools/list',
    body: `Size profiles are rough. For exact schema sizes, attach the server's real tool list
under a "tools" key (either the array, or the full {"tools":[...]} result object):

  {
    "mcpServers": {
      "github": {
        "command": "docker", "args": ["run", "-i", "--rm", "ghcr.io/github/github-mcp-server:1.0.0"],
        "tools": [ { "name": "create_issue", "description": "...", "inputSchema": { ... } } ]
      }
    }
  }

Rows measured this way are labelled "exact" in reports. The token count is still the
chars/4 estimate applied to the exact JSON; provider tokenizers differ by roughly +/-30%.
Attached tool descriptions are also scanned for hidden characters and injection phrases.`,
  },
  {
    id: 'caching',
    title: 'Prompt caching',
    body: `Tool definitions sit at the start of the prompt, so they are usually the most cacheable
part. --cache sets the fraction of tool-schema tokens billed at the provider's cache-read
price instead of the full input price.

cache_write_per_1m_usd is recorded in src/data/model_pricing.json (shortest standard TTL:
5m Anthropic, 30m OpenAI; null where implicit-only or unverified) and billed explicitly
by computeTokenUsageCost / McpBudgetGuard. In steady-state monthly estimates, cache-write
surcharges, TTL expiry and minimum cacheable sizes are excluded; true cost at high hit
rates can sit slightly above the steady-state estimate.

Scheduled 2027-01-12 cutover: Google gemini-4-carbon and gemini-4-neon move from null
(no write surcharge through 2027-01-11) to 1.25x base input ($5.00/1M and $3.75/1M) on
2027-01-12T00:00:00Z via scheduled_rates. See: mcp-cost-guard docs pricing.

If a provider page lists no cache price for a model, the full input price is used.`,
  },
  {
    id: 'pricing',
    title: 'Where prices come from',
    body: `Prices live in src/data/model_pricing.json (schema_version 2, unit: "per 1M tokens").
Each row records model, provider, unit, input/output/cached/cache_write USD per 1M tokens,
source_url (credential-free official https URL), fetched_at, as_of (strict calendar-valid
YYYY-MM-DD), and verification_status ("verified" or "needs_human_verification").

Scheduled cutover (2027-01-12 UTC):
  gemini-4-carbon  cache_write: null ($4.00/1M fallback) through 2027-01-11 -> $5.00/1M on 2027-01-12 (1.25x input)
  gemini-4-neon    cache_write: null ($3.00/1M fallback) through 2027-01-11 -> $3.75/1M on 2027-01-12 (1.25x input)
  gemini-helium    [APPROVAL_PENDING approved=false] quarantined; cached_input and scheduled write stay null ($1.50/1M fallback)

CI and Fail-Closed budget guards reject tables missing any required field, carrying
calendar-invalid dates (e.g. 2026-02-29), non-finite/negative rates, cached > input,
or cache_write < cached. Only standard-tier, global-region, non-batch list prices are used.

List bundled models and verification status:  mcp-cost-guard models`,
  },
  {
    id: 'rules',
    title: 'Security rules',
    body: `MCG001  Unpinned package       npx/bunx/pnpm dlx without an exact version (high with -y),
                                uvx/pipx without ==x.y.z, docker images without tag/digest
MCG002  Plaintext secret       known key formats (GitHub, OpenAI, Anthropic, Slack, AWS,
                                Google, Stripe, DB URLs, Bearer, URL userinfo) in
                                env/args/headers/url, and credential-named env vars holding
                                literal values (__proto__ keys are scanned safely)
MCG003  Broad filesystem root  "/", drive roots, home directories, system dirs, docker -v /:/x
MCG004  Hidden Unicode         zero-width, bidi override, TAG characters; non-ASCII in commands
MCG005  Injection phrase       "ignore previous instructions", "<IMPORTANT>", "do not tell
                                the user", reading ~/.ssh etc. in tool metadata
MCG006  Insecure remote        http:// to a non-loopback host (URL-parsed; malformed fails closed)
MCG007  Shell wrapper          bash -c / sh -c (high when piping curl|wget into a shell)
MCG008  Tool budget            more than 40 tools loaded on every request

Placeholders such as \${env:NAME}, $NAME, %NAME%, <your-token>, op://... are not flagged.
Evidence strings are redacted: only the first 4 characters and the length are shown.`,
  },
  {
    id: 'ci',
    title: 'Using the CLI in CI or a pre-commit hook',
    body: `  mcp-cost-guard audit .vscode/mcp.json --fail-on high
  mcp-cost-guard audit .cursor/mcp.json --json > mcp-audit.json
  mcp-cost-guard audit .cursor/mcp.json --max-monthly 50

Exit codes:
  0  no findings at or above --fail-on and within --max-monthly (or --help / --version / models / docs)
  1  at least one finding at or above --fail-on, or --max-monthly Fail-Closed gate denied
  2  usage error, invalid numeric flag, unreadable file, or unparseable JSON

--max-monthly <usd> evaluates exact integer pico-USD (1 USD = 1e12 pico-USD) via
evaluateMonthlyBudget and fails closed (exit 1) when estimated monthly cost > budget,
or when pricing, model, budget, or parse state is invalid. See: docs cat fail-closed.`,
  },
  {
    id: 'fail-closed',
    title: 'Fail-Closed budget and validation conditions',
    body: `Every budget and pricing gate fails closed (denies by default rather than allowing):

  Exact budget limit   spend + cost === budget  -> ALLOWED (remaining = 0)
  Limit + 1 token      spend + cost > budget    -> DENIED (budget_exceeded, integer pico-USD)
  Unknown/spoofed key  unlisted, case/space/homoglyph, __proto__, constructor -> DENIED (unknown_model)
  Invalid tokens       negative, -0, NaN, Infinity, fractional, > 1B, non-number -> DENIED (invalid_tokens)
  Corrupted pricing    bad schema_version, currency, unit, dates, URLs, negative/NaN rates -> DENIED (corrupted_pricing)
  Invalid budget       negative, -0, NaN, Infinity, blank string -> DENIED (invalid_budget)
  Payload limits       > 2 MB config or > 1 MiB UTF-8 JSON-RPC, nesting > 64, batch > 32 -> DENIED
  Concurrency races    interceptAsync reserves spentPicoUsd synchronously before await

In the CLI, --max-monthly denials exit 1; usage and parse errors exit 2.`,
  },
  {
    id: 'limits',
    title: 'Known limitations',
    body: `- Size profiles are hand-written heuristics, not measurements of specific versions.
- chars/4 is a rough proxy for every tokenizer.
- Redundancy detection is category-based; two servers in the same category may still be
  intentionally different. Savings keep the largest server per group (lower bound).
- Static analysis cannot see what a server does at runtime, and cannot detect a
  malicious server that has clean metadata.
- Some clients defer or filter tool loading; if yours does, the real overhead is lower.
- In-memory McpBudgetGuard enforces atomicity per Node.js process, not across clusters.`,
  },
];

export function renderOfflineDocsOverview(version: string): string {
  const topicLines = DOCS.map((d) => `  ${d.id.padEnd(12)} ${d.title}`).join('\n');
  return `mcp-cost-guard ${version} - Offline CLI Reference
=================================================

All commands run 100% offline with zero runtime dependencies.

Commands
  mcp-cost-guard audit <file|-> [options]
  mcp-cost-guard models
  mcp-cost-guard docs [--list | <topic> | cat <topic> | find <query>]
  mcp-cost-guard --help | --version

Audit Flags (defaults)
  --model <key>          pricing row key (default: claude-sonnet-5.6; see "models")
  --requests <n>         API requests per day carrying tool definitions (default: 200)
  --days <n>             billing days per month (default: 30)
  --cache <0..1>         prompt-cache hit rate fraction (default: 0)
  --json                 emit machine-readable JSON report on stdout
  --fail-on <severity>   exit 1 if any finding >= high|medium|low
  --max-monthly <usd>    exit 1 if monthly estimate > budget (Fail-Closed pico-USD)
  --no-color             disable ANSI escape sequences

Exit Codes
  0  success (no finding >= --fail-on and within --max-monthly, or help/version/models/docs)
  1  gate failed (--fail-on triggered or --max-monthly Fail-Closed denial)
  2  usage error, invalid flag, unknown command/model/topic, unreadable file, or invalid JSON

2027-01-12 Pricing Cutover Rules (UTC YYYY-MM-DD)
  gemini-4-carbon  cache_write: null ($4.00/1M fallback) <= 2027-01-11 -> $5.00/1M >= 2027-01-12 (1.25x input)
  gemini-4-neon    cache_write: null ($3.00/1M fallback) <= 2027-01-11 -> $3.75/1M >= 2027-01-12 (1.25x input)
  gemini-helium    [APPROVAL_PENDING approved=false] quarantined; stays on $1.50/1M conservative fallback

CI Integration Example (GitHub Actions)
  - name: Audit MCP config
    run: npx mcp-cost-guard audit .cursor/mcp.json --fail-on high --max-monthly 50

Documentation Topics
${topicLines}

Usage:
  mcp-cost-guard docs --list
  mcp-cost-guard docs <topic>
  mcp-cost-guard docs cat <topic>
  mcp-cost-guard docs find <query>
`;
}

export function findDocs(query: string): DocTopic[] {
  const q = query.toLowerCase().trim();
  if (!q) return DOCS;
  const words = q.split(/\s+/);
  return DOCS.map((d) => {
    const hay = `${d.id} ${d.title} ${d.body}`.toLowerCase();
    const score = words.reduce((a, w) => a + (hay.includes(w) ? 1 : 0) + (d.id.includes(w) ? 2 : 0), 0);
    return { d, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id))
    .map((x) => x.d);
}

export function getDoc(id: string): DocTopic | undefined {
  return DOCS.find((d) => d.id === id.toLowerCase());
}

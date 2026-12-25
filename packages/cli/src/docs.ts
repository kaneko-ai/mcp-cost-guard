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

Not modelled: cache-write surcharges (for example Anthropic bills 1.25x or 2x input on
writes), cache TTL expiry between sessions, and minimum cacheable prompt sizes. With a
high hit rate the true cost is slightly ABOVE the estimate because of writes.

If a provider page lists no cache price for a model, the full input price is used.`,
  },
  {
    id: 'pricing',
    title: 'Where prices come from',
    body: `Prices live in src/data/model_pricing.json. Each row records model, provider,
input/output/cached USD per 1M tokens, source_url (the official provider pricing page)
and fetched_at (the date the numbers were read). CI fails if any row lacks a source_url
or fetched_at, or if a cached price exceeds the input price.

Only standard-tier, global-region, non-batch list prices are used. Long-context tiers,
batch discounts, regional uplifts and negotiated discounts are out of scope.

List bundled models:  mcp-cost-guard models`,
  },
  {
    id: 'rules',
    title: 'Security rules',
    body: `MCG001  Unpinned package       npx/bunx/pnpm dlx without an exact version (high with -y),
                                uvx/pipx without ==x.y.z, docker images without tag/digest
MCG002  Plaintext secret       known key formats (GitHub, OpenAI, Anthropic, Slack, AWS,
                                Google, Stripe, DB URLs, Bearer) in env/args/headers/url, and
                                credential-named env vars holding literal values
MCG003  Broad filesystem root  "/", drive roots, home directories, system dirs, docker -v /:/x
MCG004  Hidden Unicode         zero-width, bidi override, TAG characters; non-ASCII in commands
MCG005  Injection phrase       "ignore previous instructions", "<IMPORTANT>", "do not tell
                                the user", reading ~/.ssh etc. in tool metadata
MCG006  Insecure remote        http:// to a non-loopback host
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

Exit codes:
  0  no findings at or above --fail-on (default: none, i.e. never fail on findings)
  1  at least one finding at or above --fail-on
  2  usage error, unreadable file, or unparseable JSON

--max-monthly <usd> additionally fails (exit 1) when the estimated monthly cost exceeds
the budget for the selected model.`,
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
- Some clients defer or filter tool loading; if yours does, the real overhead is lower.`,
  },
];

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

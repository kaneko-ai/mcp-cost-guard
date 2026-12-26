# Known issues and open items

Unresolved or intentionally deferred items. None block the static build or the test gates.

1. **Heuristic token estimates.** `ceil(chars / 4)` is ±30% vs real tokenizers. Exact mode
   (per-server `"tools"` array) is the escape hatch. No vendor tokenizer is bundled on purpose
   (size, licenses, and hidden provider system prompts make it non-exact anyway).
2. **Catalog profiles are hand-maintained.** `src/data/server_catalog.json` (25 servers) holds
   estimated tool counts and tokens per tool; they drift as servers release new versions.
   Needs measured `tools/list` sizes before the Show HN post if possible.
3. **npm package not published.** `npx mcp-cost-guard ...` only works after `npm publish`.
   Until then use `node bin/mcp-cost-guard.mjs` after `npm run build`.
4. **Secondary CTA URL is a placeholder.** `VITE_APIFY_ACTOR_URL` defaults to
   `TODO_SET_LIVE_APIFY_URL_AFTER_12_28_PUBLISH`; while it is a placeholder the link renders as
   plain text. Set the real URL in the Cloudflare Pages env only after the actor is live.
5. **Pricing staleness.** `model_pricing.json` was read on 2026-12-25. Re-verify every row
   against its `source_url` before launch; long-context tiers (> 200K / > 272K) are not modelled,
   the short-context rate is used.
6. **Deferred tool loading not modelled.** Clients that search/defer tools send fewer tokens; the
   output is an upper bound for them.
7. **MCG001 and lockfiles.** A version pinned outside the config (lockfile, wrapper script) still
   triggers MCG001 — accepted false positive.
8. **Not deployed.** No Cloudflare Pages project was created (deploy is out of scope for this PR).

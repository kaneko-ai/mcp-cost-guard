# Known Gaps & Deferred External Items

Items that cannot be executed inside this Cloud CI session due to safety policy, missing human sign-off, or unpublished external registries. Each item records its exact reason and a reproducible verification command.

## 1. Public npm Registry `npx mcp-cost-guard` Fetch

- **Status:** Deferred (package intentionally unpublished).
- **Reason:** Running `npm publish` is prohibited during automated Wave 4 execution. Until published, `npx mcp-cost-guard` cannot download from the public npm registry.
- **Mitigation & Reproduction Command:** Offline tarball packing and isolated `npx --no-install` execution (zero runtime dependencies, 20/20 synthetic MCP fixtures, 100% reproducibility and core parity):
  ```bash
  npm run build && npm run check:npx -- --format table
  ```

## 2. Production Cloudflare Pages Deploy & Remote HTTP Smoke Test

- **Status:** Deferred (manual CLI only on or after `2026-12-29`).
- **Reason:** Live Cloudflare Pages deployments are prohibited in automated CI/agent runs and reserved for manual human CLI execution after PR review and merge.
- **Reproduction Command:** Follow `docs/deploy-checklist-2026-12-28.md` (Steps 1, 3, and 4) using an authenticated `wrangler` session:
  ```bash
  CI=true npm run ci
  CF_PROJECT="mcp-cost-guard" SITE_URL="https://<your-pages-project>.pages.dev" && VITE_PUBLIC_SITE_URL="$SITE_URL" npm run build && npx wrangler pages deploy dist --project-name="$CF_PROJECT" --branch=main
  ```

## 3. Physical iOS Safari Device Visual Inspection

- **Status:** Deferred (post-deploy manual check).
- **Reason:** No physical iOS hardware is attached to this Linux Cloud CI VM. Headless Playwright WebKit (`webkit-mobile-390x844` and `webkit-desktop-1280`) runs and passes in CI.
- **Reproduction Command:**
  ```bash
  npm run test:e2e
  ```
  After the `2026-12-29` deploy, open the live URL on a physical iPhone (~375-390px viewport) to inspect scrolling, table horizontal scroll, and tap targets.

## 4. Human Sign-Off on Quarantined `gemini-helium` Rates

- **Status:** Open (`[APPROVAL_PENDING approved=false]`).
- **Reason:** Primary-source pricing snapshot observed `gemini-helium` `cached_input_per_1m_usd: 0.075`, and the announced `2027-01-12` Gemini 4 `1.25x` cache-write surcharge (`$1.875/1M` if included) requires scope confirmation. Automated runs must not promote unapproved rates; active `cached_input_per_1m_usd` remains `null` (`$1.50/1M` conservative fallback).
- **Reproduction Command:**
  ```bash
  npm run check:pricing
  ```
  Review `src/data/model_pricing.json`, `audit/pricing-verification-2026-12-27.json`, and `audit/pricing-verification-todo.md`.

## 5. Monid API Internal Market Survey

- **Status:** Skipped safely (non-blocking fallback active).
- **Reason:** MONID_API_KEY is not configured in this Cloud CI environment (zero retries needed). Continued exclusively with public Allowlist primary sources and verified human-staged Grok intel.
- **Reproduction Command:**
  ```bash
  node scripts/ingest-monid.mjs
  ```

## 6. Pre-Flight Open PR Isolation (PR #3 and PR #4)

- **Status:** Isolated safely.
- **Reason:** Pre-flight check confirmed PR #3 (`feat/wave3-pricing-corpus20-webkit-and-shipkit`, base `main`) and PR #4 (`feat/wave4-effective-date-license-npx-readme`, base PR #3) are both OPEN Draft PRs. Wave 5 branches separately as `feat/wave5-siege-2027-cache-cutover` stacked on PR #4 so neither open PR is modified or conflicted.
- **Reproduction Command:**
  ```bash
  gh pr list --state open --json number,headRefName,baseRefName,isDraft
  ```

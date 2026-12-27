# Cloudflare Pages Launch Checklist (Manual Execution on/after 2026-12-29)

No automated production deployment is enabled in CI or agent workflows. Run the commands below manually on or after `2026-12-29` only after reviewing and merging PR #3 and PR #4, and checking the sign-off items in `audit/pricing-verification-todo.md` and `KNOWN_GAPS.md`.

## 1. Pre-Deploy Verification Gate

Stop immediately if any command exits non-zero.

```bash
git checkout main && git pull --ff-only origin main
npm ci
CI=true npm run ci
```

Expected passing checks:
- `typecheck`, Vitest (unit, fuzz, pricing, corpus, lint:dist, SEO, docs SSOT parity)
- `check:opsec` (`0 hits`), `lint:dist` (`x-post-1` and `x-post-2` weight `<= 250/280`, headroom `>= 30`)
- `check:licenses`, `check:docs` (`diff=0`), `bench:corpus -- --check` (`20/20` unique, `100%` reproducible)
- `build` (`dist/` and `bin/mcp-cost-guard.mjs`), Playwright E2E (Chromium + WebKit)

## 2. Optional Environment Variables (Do Not Hardcode)

- `VITE_PUBLIC_SITE_URL`: set to the exact live `https://<your-pages-project>.pages.dev` (or custom domain) origin during build. Leaving it unset omits `<link rel="canonical">` and `sitemap.xml`; invalid, `http://`, credentialed, or sub-path URLs fail the build closed.
- `VITE_APIFY_ACTOR_URL`: **leave unset** until the hosted listing is published and verified. While unset (or left at the placeholder), the secondary CTA renders as plain text with no link.

## 3. Single 1-Command Build and Cloudflare Pages Deploy (Human Run on 2026-12-28)

Replace `<your-pages-project>` with the real Cloudflare Pages project name. Requires an authenticated `wrangler` session in your local terminal.

```bash
CF_PROJECT="mcp-cost-guard" SITE_URL="https://<your-pages-project>.pages.dev" && \
  VITE_PUBLIC_SITE_URL="$SITE_URL" npm run build && \
  npx wrangler pages deploy dist --project-name="$CF_PROJECT" --branch=main
```

## 4. Single Post-Deploy Smoke Verification Command (HTML / robots.txt / sitemap.xml / canonical / llms.txt)

Run immediately after step 3 completes to verify HTTP `200`, strict CSP `connect-src 'none'`, canonical tag, `robots.txt`, `sitemap.xml`, and `llms.txt` SHA-256 parity against the local checkout.

```bash
SITE_URL="https://<your-pages-project>.pages.dev" && \
  set -e && \
  echo "--- root headers ---" && \
  HDRS="$(curl -fsSI "$SITE_URL/")" && echo "$HDRS" && \
  echo "$HDRS" | grep -qi "content-type:.*text/html" && \
  echo "$HDRS" | grep -qi "content-security-policy:.*connect-src 'none'" && \
  echo "--- canonical ---" && \
  curl -fsSL "$SITE_URL/" | grep -F "<link rel=\"canonical\" href=\"${SITE_URL}/\" />" && \
  echo "--- robots.txt ---" && \
  ROBOTS="$(curl -fsSL "$SITE_URL/robots.txt")" && echo "$ROBOTS" && \
  echo "$ROBOTS" | grep -Fx "User-agent: *" && \
  echo "$ROBOTS" | grep -Fx "Sitemap: ${SITE_URL}/sitemap.xml" && \
  echo "--- sitemap.xml ---" && \
  SITEMAP="$(curl -fsSL "$SITE_URL/sitemap.xml")" && echo "$SITEMAP" && \
  echo "$SITEMAP" | grep -F "<urlset" && \
  echo "$SITEMAP" | grep -F "<loc>${SITE_URL}/</loc>" && \
  echo "$SITEMAP" | grep -F "<loc>${SITE_URL}/llms.txt</loc>" && \
  echo "--- llms.txt parity ---" && \
  LOCAL_SHA="$(sha256sum llms.txt | awk '{print $1}')" && \
  REMOTE_SHA="$(curl -fsSL "$SITE_URL/llms.txt" | sha256sum | awk '{print $1}')" && \
  test "$LOCAL_SHA" = "$REMOTE_SHA" && \
  echo "SMOKE PASS: HTML, CSP, canonical, robots.txt, sitemap.xml, and llms.txt ($REMOTE_SHA) verified."
```

Note on macOS: replace `sha256sum` with `shasum -a 256` if GNU coreutils is not installed.

## 5. Manual Launch Check & Rollback

- [ ] Confirm mobile layout renders cleanly on a real device at ~375-390px width.
- [ ] Review `audit/pricing-verification-2026-12-27.json` (and sign off on `gemini-helium` `0.075` cached rate).
- [ ] Copy posts manually from `docs/show_hn_kit.md` (`TOP 1` Show HN, `TOP 2`/`TOP 3` X posts with `>= 30` char headroom for the live link).
- [ ] Schedule follow-up check on `2027-01-12` for announced Gemini 4 `1.25x` cache-write pricing.
- [ ] Rollback if any post-deploy defect appears: revert the latest deployment inside Cloudflare Pages dashboard (Deployments -> Rollback to previous deployment), or redeploy the previous clean tag.

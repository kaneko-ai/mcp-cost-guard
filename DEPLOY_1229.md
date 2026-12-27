# 2026-12-29 Launch Runbook (5-Minute Manual Publish)

No automated merge, Cloudflare Pages deploy, or social posting is enabled. Execute these three sections manually after returning to your workstation on `2026-12-29`.

## 1. Serial Stacked Merge: PR #3 -> PR #4 -> PR #5 (NO Squash Merge on #3/#4)

> **CRITICAL:** Do NOT use Squash merge on PR #3 or PR #4 — squashing breaks stacked branch commit ancestry and forces unnecessary conflict resolution. Always use `--merge` (merge commit) or `--rebase`.

```bash
REPO="<owner>/mcp-cost-guard"  # Replace <owner> with your GitHub account/org login

# 1) Mark Draft PRs ready and land PR #3 into main via merge commit
gh pr ready 3 -R "$REPO"
gh pr merge 3 -R "$REPO" --merge

# 2) Retarget PR #4 onto main and merge serially
gh pr edit 4 -R "$REPO" --base main
gh pr ready 4 -R "$REPO"
gh pr merge 4 -R "$REPO" --merge

# 3) Retarget PR #5 onto main and merge serially
gh pr edit 5 -R "$REPO" --base main
gh pr ready 5 -R "$REPO"
gh pr merge 5 -R "$REPO" --merge

# 4) Sync clean main locally and verify full CI before deploying
git checkout main && git pull --ff-only origin main
npm ci && CI=true npm run ci
```

## 2. Production Cloudflare Pages Deploy (with `VITE_CHECKOUT_URL`)

Replace `<your-pages-project>` and `<your-live-checkout-url>` with verified live HTTPS URLs (no trailing spaces, no userinfo).

```bash
CF_PROJECT="mcp-cost-guard" \
SITE_URL="https://<your-pages-project>.pages.dev" \
CHECKOUT_URL="https://<your-live-checkout-url>" && \
  VITE_PUBLIC_SITE_URL="$SITE_URL" \
  VITE_CHECKOUT_URL="$CHECKOUT_URL" \
  npm run build && \
  npx wrangler pages deploy dist --project-name="$CF_PROJECT" --branch=main
```

*Rollback if needed:* Cloudflare Pages Dashboard -> Deployments -> Rollback to previous clean deployment.

## 3. 5-Minute Post-Deploy Smoke Test (3 Mandatory Checks)

```bash
SITE_URL="https://<your-pages-project>.pages.dev"
curl -fsSI "$SITE_URL/" | grep -qi "content-security-policy:.*connect-src 'none'" && echo "CSP OK"
curl -fsSL "$SITE_URL/" | grep -F 'data-testid="primary-cta"' && echo "CTA PRESENT"
```

1. **390px Mobile Layout:** Open `$SITE_URL` on a 390px phone viewport; verify zero horizontal overflow, readable `#111111` primary CTAs (`>= 44x44px`), and instant `$248.15` readout above the fold.
2. **1-Click Preset A-D Calculation:** Tap **Preset A** (`19 plugins / ~36K`), **Preset B**, **Preset C**, and **Preset D**; confirm `#cutover-card` flips to warning red `#B42318` deficit state (`Cost increase`) and shows the `$19` one-time kit comparison with zero external network requests.
3. **Checkout Link Transition:** Scroll to `#offer` and click the solid `#111111` button (`data-testid="primary-cta"`); confirm it navigates cleanly to `$CHECKOUT_URL` (`$19` one-time Verified Cache-Defense Config Kit, never `#B42318`, never a placeholder URL).

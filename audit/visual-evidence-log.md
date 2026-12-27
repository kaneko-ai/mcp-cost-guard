# Visual Evidence Log (P0-3)

Captured automatically by `tests/e2e/verify-ui.spec.ts` (`desktop-1280` project, Chromium + WebKit matrix) into gitignored `audit/screenshots/` and visually inspected before commit history rewrite.

## Captured Screenshots (gitignored)

| File | Size | Viewport | State | Visual Inspection Result |
| --- | ---: | --- | --- | --- |
| `audit/screenshots/ui-1440-normal.png` | 844 KB | `1440x900` fullPage | Baseline (`steady`, Sonnet 5.6, `$248.15/mo`) | Clean 2-column Swiss hero (`intro`/`presets`/`input` left, `readout`/`controls` right), solid `#111111` Primary CTAs with `#FFFFFF` text, zero `#B42318` outside alert states, crisp single-line `blueprint`, `servers`, `compare`, and `pricing` tables (`nowrap` numeric/source/date columns). No narrow vertical strip or excessive whitespace. |
| `audit/screenshots/ui-1440-deficit.png` | 853 KB | `1440x900` fullPage | Deficit (`2027-01-12` 5m `1.25x`, Gemini 4 Carbon, `0%` hit, `$611.82/mo`, `+$122.36/mo`) | Warning red `#B42318` strictly scoped to the `COST INCREASE (+25.0% SURCHARGE)` header, `+$122.36` delta, active deficit bar, and alert border. Both Primary CTAs remain solid `#111111` (`run-cutover-cta`, `checkout-action`). Clear contrast and balanced vertical density. |
| `audit/screenshots/ui-390-normal.png` | 583 KB | `390x844` fullPage | Baseline (`steady`, Sonnet 5.6, `$248.15/mo`) | Full hero (H1, presets, `$248.15` readout, JSON input) fits cleanly above the fold with `0px` page horizontal overflow. All tables remain readable inside `overflow-x: auto` scroll containers after adding `min-width` and `white-space: nowrap` fixes (eliminated 1-char vertical number wrapping seen in the first capture). |
| `audit/screenshots/ui-390-deficit.png` | 588 KB | `390x844` fullPage | Deficit (`2027-01-12` 5m `1.25x`, Gemini 4 Carbon, `0%` hit, `$611.82/mo`, `+$122.36/mo`) | Mobile deficit card clearly separates `#B42318` loss readout (`+$122.36`) from solid `#111111` Primary CTAs (`>= 44x44px` tap targets). Preset A-D buttons stack cleanly in 1 column with clear borders and balanced spacing. |

## Mechanical Gate Log Excerpts (`verify-ui.spec.ts`)

```text
[VERIFY-UI] Primary CTA run-cutover-cta bg=rgb(17, 17, 17) fg=rgb(255, 255, 255) !== #B42318 PASS
[VERIFY-UI] Primary CTA checkout-action bg=rgb(17, 17, 17) fg=rgb(255, 255, 255) !== #B42318 PASS
[VERIFY-UI] #767D84 border contrast=4.17:1 against parentBg=rgb(255, 255, 255) (BUTTON#preset) PASS
[VERIFY-UI] prefers-reduced-motion: reduce disabled all motion PASS
[VERIFY-UI] case-a: monthly=$491.71 | summary=Anonymized generalized case (global_mcp_schema_bloat bracket: 15-20+ plugins, 30K-40K Turn-1 tokens) Preset A: Uncached baseline $435.14/mo
[VERIFY-UI] case-b: monthly=$961.05 | summary=Anonymized generalized case (rapid_credit_and_payg_depletion bracket: short-window cold-cache burst) Preset B: Uncached baseline $807.60/mo
[VERIFY-UI] case-c: monthly=$23.26 | summary=Anonymized generalized case (rapid_credit_and_payg_depletion bracket: solo credit drain) Preset C: Uncached baseline $18.61/mo
[VERIFY-UI] case-d: monthly=$2,767.66 | summary=Anonymized generalized case (january_2027_cache_write_cutover_concern bracket: heavy monthly API spend) Preset D: Uncached baseline $2,586.60/mo
```

## Fix Applied During Inspection

- First screenshot pass flagged cramped vertical wrapping of dates/domains/numbers in `#pricing-table`, `#compare-table`, `#servers-table`, and `#blueprint table.data` on `390px` (and minor `$0.0` / `2` splits on `1440px`).
- Added `white-space: nowrap` for `table.data th.n, table.data td.n` and `#pricing-table` source/read columns plus `min-width` inside existing `.table-scroll` (`overflow-x: auto`) wrappers in `src/styles.css`.
- Rebuilt and re-ran full Playwright E2E (`135 passed`), then re-inspected all 4 refreshed screenshots to confirm clean rendering.

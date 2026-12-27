# Pricing Verification & Sign-Off Checklist

Last updated: `2026-12-27`

Primary machine-readable record: [`audit/pricing-verification-2026-12-27.json`](pricing-verification-2026-12-27.json)

## Summary

- Total models: **12**
- `verified`: **12** (5 Anthropic + 4 OpenAI on `2026-12-26`; 3 Google on `2026-12-27`)
- `needs_human_verification`: **0**

## Google 3-Model Primary Verification Diff (`2026-12-27`)

Redirect confirmed: `https://ai.google.dev/gemini-api/docs/pricing` (HTTP `301`) -> `https://aistudio.google.com/docs/pricing` (HTTP `200`).
Supplementary caching boundary source: `https://aistudio.google.com/docs/caching` (HTTP `200`).

| Key | Unit | Input (Old -> New) | Output (Old -> New) | Cached Read (Old -> New) | Cache Write (Old -> New) | Status (Old -> New) |
| --- | --- | --- | --- | --- | --- | --- |
| `gemini-4-carbon` | `USD / 1M tok` | `$4 -> $4` | `$20 -> $20` | `$0.20 -> $0.20` | `null -> null` | `needs_human_verification -> verified` |
| `gemini-4-neon` | `USD / 1M tok` | `$3 -> $3` | `$15 -> $15` | `$0.15 -> $0.15` | `null -> null` | `needs_human_verification -> verified` |
| `gemini-helium` | `USD / 1M tok` | `$1.50 -> $1.50` | `$7.50 -> $7.50` | `null -> null` (`0.075` quarantined in `pending_approvals`, `approved=false`) | `null -> null` | `needs_human_verification -> verified` |

Notes on boundaries (Paid tier, Standard, unified 1M-token context window):
- Output price includes thinking tokens; internal tool instructions and function declarations are billed when grounding.
- Context caching is implicit only (no explicit caching, no storage fee, `4,096`-token minimum shared prefix floor, 95% read discount).
- `gemini-4-carbon` and `gemini-4-neon` have no Free tier. `gemini-helium` has a Free tier (content may be used to improve products); Paid tier content is not used.

## Human Approval & Scheduled Cutover Checklist

- [x] Verify HTTP 301 -> HTTP 200 redirect from `ai.google.dev` to canonical `https://aistudio.google.com/docs/pricing`.
- [x] Record primary-source snapshot in `audit/pricing-verification-2026-12-27.json` (`VERIFIED_PRIMARY_SOURCE`).
- [ ] Human review sign-off on `gemini-helium` `cached_input_per_1m_usd` candidate `0.075` (`[APPROVAL_PENDING approved=false]`; active field remains `null` fallback).
- [x] Implement `effectiveDate`-driven `2027-01-12` 1.25x cache-write cutover in `packages/core/src/pricing.ts` for `gemini-4-carbon` (`$5.00/1M`) and `gemini-4-neon` (`$3.75/1M`) with boundary-date tests (`2027-01-11` / `2027-01-12`).
- [ ] Scheduled `2027-01-12` check: confirm whether `gemini-helium` is included in the Gemini 4 1.25x cache-write surcharge (`$1.875/1M` quarantined with `[APPROVAL_PENDING approved=false]`).

## Affected Existing Vitest Tests (from 355 Baseline)

1. `packages/core/test/pricing.test.ts :: model_pricing.json integrity (CI gate) > every source_url points at an official provider domain` (accepts canonical `aistudio.google.com` alongside `ai.google.dev`).
2. `packages/core/test/pricing.test.ts :: validatePricing rejects bad entries > enforces exactly 12 models with 12 verified and 0 needs_human_verification` (updated from 9 verified / 3 needs_human_verification).
3. `packages/cli/test/discoverability.test.ts :: CLI cold-start discoverability (vgpu rule) > models command displays verification_status for all 12 rows` (asserts all 12 rows show `verified`).
4. `packages/core/test/budget-fail-closed.test.ts :: exact integer pico-USD math and 100M token overflow prevention > gemini-helium computes exact 4-channel cost at 100M tokens per channel without overflow` (exercises conservative `null -> $1.50/1M` fallback while `0.075` is quarantined).
5. `packages/core/test/budget-fail-closed.test.ts :: Fail-Closed budget enforcement across all 12 models > gemini-helium allows exact budget limit and blocks limit + 1 cached token` (exercises conservative `$1.50/1M` 1M cached-token limit and blocks `1,000,001` tokens).

## Verified Anthropic & OpenAI Models (Reference, `2026-12-26`)

### Anthropic (`https://platform.claude.com/docs/en/about-claude/pricing`)
- `claude-fable-5.2`: input `$8`, output `$40`, cache read `$0.20`, 5m cache write `$10` (1h write `$16` not modeled).
- `claude-opus-5.6`: input `$4`, output `$20`, cache read `$0.20`, 5m cache write `$5` (1h write `$8` not modeled). Tool system prompt `285` tokens (`auto`/`none`).
- `claude-sonnet-5.6`: input `$2`, output `$10`, cache read `$0.10`, 5m cache write `$2.50` (1h write `$4` not modeled). Tool system prompt `285` tokens (`auto`/`none`).
- `claude-haiku-5.5`: input `$0.10`, output `$0.50`, cache read `$0.01`, 5m cache write `$0.125` (1h write `$0.20` not modeled). Applies up to 100K prompt tokens; prompts over 100K tokens use higher tier rates (`$0.50` / `$2.50` / `$0.05` / `$0.625`). Tool system prompt `286` tokens (`auto`/`none`; `any`/`tool` is `406`).
- `claude-haiku-4.5`: input `$1`, output `$5`, cache read `$0.10`, 5m cache write `$1.25` (1h write `$2` not modeled). Tool system prompt `496` tokens (`auto`/`none`; `any`/`tool` is `588`).

### OpenAI (`https://developers.openai.com/api/docs/pricing`)
- `gpt-6.3-astra`: input `$8`, output `$40`, cached input `$0.40`, 30m cache write `$10` (12h write `$20` and >272K long-context rates not modeled).
- `gpt-6.2-sol`: input `$2`, output `$10`, cached input `$0.10`, 30m cache write `$2.50` (12h write `$5` and >272K long-context rates not modeled).
- `gpt-6.1-terra`: input `$1`, output `$5`, cached input `$0.05`, 30m cache write `$1.25` (12h write `$2.50` and >272K long-context rates not modeled).
- `gpt-6-luna`: input `$0.10`, output `$0.50`, cached input `$0.01`, 30m cache write `$0.125` (12h write `$0.25` and >272K long-context rates not modeled).

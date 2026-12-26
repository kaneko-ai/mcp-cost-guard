# Pricing Verification TODO

Last updated: `2026-12-26`

Policy: Existing base prices (`input_per_1m_usd`, `output_per_1m_usd`, `cached_input_per_1m_usd`, `tool_system_prompt_tokens`) in `src/data/model_pricing.json` were NOT modified or fabricated. Only primary-source-verified `cache_write_per_1m_usd`, `as_of`, and `verification_status` metadata were added.

## Summary

- Total models: **12**
- `verified`: **9** (5 Anthropic + 4 OpenAI, checked against official pricing docs on `2026-12-26`)
- `needs_human_verification`: **3** (3 Google models)

## Models Requiring Human Verification

| Key | Provider | Current `source_url` | `fetched_at` | `as_of` | `cached_input_per_1m_usd` | `cache_write_per_1m_usd` | Action Needed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `gemini-4-carbon` | Google | `https://ai.google.dev/gemini-api/docs/pricing` | `2026-12-25` | `2026-12-25` | `0.2` | `null` | `source_url` returns HTTP 301 to `https://aistudio.google.com/docs/pricing`. Confirm canonical URL, confirm implicit-only caching until `2027-01-12`, and decide whether to schedule the announced 1.25x cache-write surcharge (`$5.00/1M`) starting `2027-01-12`. |
| `gemini-4-neon` | Google | `https://ai.google.dev/gemini-api/docs/pricing` | `2026-12-25` | `2026-12-25` | `0.15` | `null` | `source_url` returns HTTP 301 to `https://aistudio.google.com/docs/pricing`. Confirm canonical URL, confirm implicit-only caching until `2027-01-12`, and decide whether to schedule the announced 1.25x cache-write surcharge (`$3.75/1M`) starting `2027-01-12`. |
| `gemini-helium` | Google | `https://ai.google.dev/gemini-api/docs/pricing` | `2026-12-25` | `2026-12-25` | `null` | `null` | Confirm canonical URL (`301` redirect). The bundled row retains `cached_input_per_1m_usd: null` (conservative full-input fallback). Official redirected docs list implicit context caching at `$0.075/1M`; human sign-off is required before changing the existing base table field. |

## Verified Models (Multi-Tier Notes for Reference)

All 9 models below are marked `verification_status: "verified"` as of `2026-12-26`:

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

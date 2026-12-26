# 6-Stage Adversarial Audit Report

Date: `2026-12-26`  
Methodology: Two-pass separated audit (`audit/pass1-findings.json` Finder vs. `audit/pass2-disproof.json` Independent Disprover) with 100% file coverage (`audit/coverage-ledger.json`).

## Executive Summary

| Metric | Count |
| --- | ---: |
| Files inspected (`coverage-ledger.json`) | 26 / 26 (100%) |
| Pass 1 candidate findings | 16 |
| Pass 2 `confirmed` (initial) | 9 |
| Pass 2 `confirmed` (fixed & regression-tested) | 9 |
| Pass 2 `confirmed` (remaining open) | **0** |
| Pass 2 `needs_validation` | 3 |
| Pass 2 `rejected` | 4 |

## Attack Surfaces Covered

1. **Negative / Non-Finite / Overflow Tokens (`negative_tokens`)** — `ADV-008`, `ADV-011`, `ADV-016`
2. **Model Name Spoofing (`model_spoofing`)** — `ADV-013`
3. **Concurrency / TOCTOU Races (`concurrency_race`)** — `ADV-009`, `ADV-012`
4. **JSON-RPC Giant & Malformed Payloads (`jsonrpc_giant_payload`)** — `ADV-002`, `ADV-014`
5. **Prototype Pollution & Injection (`proto_pollution_injection`)** — `ADV-001`, `ADV-003`, `ADV-004`, `ADV-015`
6. **Config & Pricing Table Tampering (`config_pricing_tampering`)** — `ADV-005`, `ADV-006`, `ADV-007`, `ADV-010`

## Confirmed Findings & Remediations (All 9 Closed)

- **ADV-001 (`parse.ts`)**: `toStringRecord` now uses `Object.defineProperty` so `"__proto__"` keys cannot be dropped by the inherited setter to hide secrets/injections from `MCG002`/`MCG004`/`MCG005`.
- **ADV-002 (`parse.ts`)**: `parseConfig` now enforces `MAX_INPUT_BYTES` using browser-safe `utf8ByteLength()`, blocking multi-byte UTF-8 payloads over 2,000,000 bytes.
- **ADV-003 (`security.ts`)**: `MCG006` now parses `http://` URLs with `new URL()`, catching userinfo-spoofed remote hosts while recognizing `[::1]` IPv6 loopback and failing closed on malformed `http://` URLs.
- **ADV-004 (`security.ts`)**: `MCG002` now detects and redacts Basic Auth credentials placed in URL userinfo components.
- **ADV-005 (`pricing.ts`)**: `isValidIsoDate()` performs a UTC calendar round-trip check, rejecting rolled dates like `2026-02-29` and `2026-02-31`.
- **ADV-006 (`pricing.ts` / `model_pricing.json`)**: Upgraded to schema v2 enforcing `schema_version`, `currency`, `unit`, explicit `cache_write_per_1m_usd`, `as_of`, `verification_status`, and credential-free HTTPS `source_url`.
- **ADV-007 (`data.ts`)**: Deep-froze `defaultPricing`, `defaultCatalog`, and `defaultData`; compiled rate caching only activates on deep-frozen tables.
- **ADV-008 (`cli.ts` / `budget.ts`)**: Hardened `parseNumber` against blank strings and `-0`, and wired `--max-monthly` through Fail-Closed integer pico-USD `evaluateMonthlyBudget()`.
- **ADV-009 (`budget.ts`)**: Implemented `McpBudgetGuard.interceptAsync()` with synchronous pre-await reservation preventing `Promise.all` TOCTOU budget overshoot.

## Items Marked `needs_validation`

- **ADV-010**: 3 Google pricing rows pending human sign-off (see `audit/pricing-verification-todo.md`).
- **ADV-011**: Dynamic multi-tier prompt-length pricing switching (`>100K` Haiku 5.5, `>272K` OpenAI) is documented as out of scope for static schema estimation.
- **ADV-012**: Multi-process/distributed budget coordination requires external transactional storage outside this offline engine.

## Verification Commands

```bash
npm run typecheck
npm test
npm run check:pricing
npm run check:opsec
npm run check:licenses
npm run build
CI=true npm run test:e2e
```

# 6-Stage Adversarial Audit Report (Wave 1 + Wave 2)

Date: `2026-12-26`  
Methodology: Cloudflare 6-stage, two-pass separated audit (`audit/pass1-findings.json` Finder vs. `audit/pass2-disproof.json` Independent Disprover) with 100% source/script file coverage (`audit/coverage-ledger.json`). Every Pass 2 verdict links `finding_id`, `evidence_ref`, and `verdict`, and every `confirmed` finding is remediated and regression-tested to `0` open.

## Executive Summary

| Metric | Wave 1 | Wave 2 Delta | Cumulative |
| --- | ---: | ---: | ---: |
| Files inspected (`coverage-ledger.json`) | 26 / 26 | +2 | 28 / 28 (100%) |
| Pass 1 candidate findings | 16 | +9 | 25 |
| Pass 2 `confirmed` (initial) | 9 | +6 | 15 |
| Pass 2 `confirmed` (fixed & regression-tested) | 9 | +6 | 15 |
| Pass 2 `confirmed` (remaining open) | **0** | **0** | **0** |
| Pass 2 `needs_validation` | 3 | 0 | 3 |
| Pass 2 `rejected` | 4 | +3 | 7 |

## 6 Attack Surfaces / Stages Covered

1. **Negative / Non-Finite / Overflow Tokens (`negative_tokens`)** — `ADV-008`, `ADV-011`, `ADV-016`, `W2-005`
2. **Model Name Spoofing (`model_spoofing`)** — `ADV-013`
3. **Concurrency / TOCTOU Races (`concurrency_race`)** — `ADV-009`, `ADV-012`
4. **JSON-RPC Giant & Malformed Payloads (`jsonrpc_giant_payload`)** — `ADV-002`, `ADV-014`, `W2-009`
5. **Prototype Pollution, XSS & Injection (`proto_pollution_injection`)** — `ADV-001`, `ADV-003`, `ADV-004`, `ADV-015`, `W2-001`, `W2-002`, `W2-004`, `W2-006`, `W2-007`, `W2-008`
6. **Config, Runner & Pricing Table Tampering (`config_pricing_tampering`)** — `ADV-005`, `ADV-006`, `ADV-007`, `ADV-010`, `W2-003`

## Wave 2 Confirmed Findings & Remediations (6 -> 0 Open)

- **W2-001 (`packages/core/src/security.ts#fsBreadth`)**: `MCG003` now collapses repeated slashes (`//`, `///`), resolves POSIX `.`/`..` traversal segments (`/.`, `/tmp/..`, `~/..`), and strips CLI flag prefixes (`--root=`, `--dir=`, `--allowed-directory=`, etc.).
- **W2-002 (`packages/core/src/security.ts#scanServer`)**: `MCG006` trims `s.url` before protocol checks and flags remote or malformed cleartext `ws://` endpoints alongside `http://`, while preserving loopback allowlisting.
- **W2-003 (`packages/core/src/security.ts#npxPackages`)**: `MCG001` checks every `-p`/`--package` specification, covers `npm exec`/`npm x`, and skips pre-subcommand flags for `pnpm`/`yarn`/`bun`.
- **W2-004 (`packages/core/src/security.ts#HIDDEN_RE`)**: `MCG004` adds `U+061C`, `U+206A`-`U+206F`, `U+FE00`-`U+FE0E`, and Variation Selectors Supplement (`U+E0100`-`U+E01EF`); `MCG002` detects and redacts URL fragment credentials (`#access_token=...`) while honoring placeholders.
- **W2-005 (`packages/core/src/parse.ts` / `packages/core/src/cost.ts`)**: `stringifyJsonScalar()` and `sanitizeSchemaNonFinite()` warn on overflowed `1e500`/`-1e500` JSON numbers instead of silently turning them into `null`, `clamp()` maps `+Infinity` to `hi`, and raw MCP `tools/list` JSON payloads parse cleanly as format `tools-list`.
- **W2-006 (`src/config.ts` / `src/main.ts`)**: `ctaHref()` validates via `new URL()` (credential-free HTTPS only); `trunc()` bounds untrusted DOM text against amplification; `safeHostname()` handles URL parse failures; severity CSS classes are escaped; numeric control inputs are sanitized against `NaN`/`Infinity`.

## Wave 1 Confirmed Findings & Remediations (9 -> 0 Open)

- **ADV-001..ADV-009**: All closed and regression-tested in Wave 1 (`__proto__` own-property scanning, UTF-8 byte length limit, `MCG006` `URL()` parsing, `MCG002` userinfo credential detection, strict ISO date validation, pricing schema v2, deep-frozen defaults, integer pico-USD `--max-monthly`, and synchronous-reservation `interceptAsync`).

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

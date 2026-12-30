# Track 1 Hypothesis Log: Core 20-Corpus & Parser Speedup Relay

Target: >= 2.0x median speedup on the 20-fixture MCP corpus (`fixtures/mcp-corpus-20/`) with 100% bit-identical output parity across Vitest (392 tests), `bench:corpus --check`, `bench-hotpath.mjs`, and `npx-dry-run.mjs`.

Protocol: Code-Only Reset Relay (3 generations, max 2 hypotheses per generation). All timings measured on Node.js v22.23.5 (10 iterations x 25 passes per iteration for `core_corpus20_pass`; 10 cold subprocess runs for `cli_bench_corpus_check`).

## Baseline (Commit `ad6decf`)

- `core_corpus20_pass`: p50 `86.881 ms`, p95 `92.309 ms`, min `83.066 ms`, peak RSS `80.031 MB`
- `core_corpus20_single_raw`: p50 `90.630 ms`
- `json_parse_2x_floor`: p50 `10.364 ms`
- Stage breakdown (single pass): `parse` `34.342 ms` (76%), `security` `5.643 ms` (12%), `size` `2.767 ms` (6%), `cost` `1.811 ms` (4%), `redundancy` `0.562 ms` (1%)
- `cli_bench_corpus_check`: p50 `509.042 ms`, peak RSS `81.594 MB`
- `bench_hotpath_10k`: median `162.256 ms` (`jsonrpc_intercept` `47.007 ms`, `cost_and_format` `12.961 ms`, `audit_and_budget` `103.142 ms`)
- Baseline digests:
  - `core_corpus20_pass`: `d171faefe9b66d5b85ac69665f3558cb1658f5aaf0c7c2abb6db139022355e02`
  - `cli_bench_corpus_check`: `d1c856e8176ce8888935487861350d42ad39640b169b42d4ed71cf0fb8254689`
  - `bench_hotpath_10k`: `a610abe3717e18a19ba0c68c00c20d359f9750c6e34b21e8bcf9e0f72eed2da5`
  - `npx_dry_run`: `dfc88e4cf23eb962d9f098fb6b3da9a41404330b2ac6d5c57ac6823af9040a42`

## Generation 1: Allocation-Free Schema Validation & Redundancy Fast Paths

- **H1A (`packages/core/src/parse.ts`, `packages/core/src/jsonc.ts`)**: Add `schemaNeedsSanitize()` so valid schemas skip `Object.entries` + `{}` + `Object.defineProperty` cloning in `sanitizeSchemaNonFinite()`. Fuse `needsJsoncStrip` and `nestingDepth` into `scanJsoncAndDepth()` and avoid unnecessary BOM regex / `.slice()` copies.
- **H1B (`packages/core/src/redundancy.ts`)**: Fast-return `{ groups: [], redundantTools: 0, redundantTokens: 0 }` when `active.length <= 1`, and filter `byProfile` / `owners` maps to duplicate entries (`length > 1`) before `localeCompare` sorting.
- **Result**: `core_corpus20_pass` p50 `86.881 ms` -> `49.633 ms` (`1.75x`), peak RSS `74.164 MB`, `parse` `34.342 -> 16.312 ms` (`2.11x`), `redundancy` `0.562 -> 0.087 ms` (`6.46x`). `bench_hotpath_10k` median `153.845 ms` (`1.05x`). Digests: 100% match.
- **Verdict**: KEEP. Reset profiler and proceed to Generation 2.

## Generation 2: Shared Schema JSON Memoization & Inline Security Scanning

- **H2A (`packages/core/src/tokens.ts`, `packages/core/src/catalog.ts`, `packages/core/src/audit.ts`)**: Add per-audit `WeakMap<object, string>` cache (`getCachedSchemaJson`) shared across `sizeServer` and `scanAll` so tool schemas are serialized at most once per audit. Compute tool JSON length directly via `jsonQuotedStringLength` matching V8 escaping rules without allocating wrapper objects.
- **H2B (`packages/core/src/security.ts`)**: Replace the eager `strings(s)` intermediate array with inline `scanField()` calls using lazy `where` label factories, and replace regex ASCII pre-checks with charCode loops (`hasNonPrintableAscii`, `hasNonExecAscii`).
- **Rejected side-experiment (`jsonLen` AST walk)**: Tested replacing `JSON.stringify(schema).length` with a pure-JS AST length walker on the 20-corpus. Measured `3.842 ms` (JS walk) vs `2.554 ms` (V8 C++ `JSON.stringify`). Discarded immediately per Code-Only Reset.
- **Result**: `core_corpus20_pass` p50 `49.633 ms` -> `48.038 ms` (`1.81x` vs baseline; `core_corpus20_single_raw` `47.213 ms`, `1.92x`). `bench_hotpath_10k` median `150.967 ms` (`1.07x`). Digests: 100% match.
- **Profile insight for Gen 3**: Profiling `parseConfig` across the 1.2 MB 20-corpus showed `JSON.parse` took `5.042 ms`, while JS character scanning (`scanJsoncAndDepth`) took `9.063 ms` (60% of `parseConfig`).
- **Verdict**: KEEP. Reset profiler and proceed to Generation 3.

## Generation 3: `JSON.parse`-First Fast Path, UTC Day Cache, & Subprocess Deduplication

- **H3A (`packages/core/src/parse.ts`, `packages/core/src/pricing.ts`, `packages/core/src/cost.ts`, `packages/core/src/budget.ts`)**:
  - Switch `parseConfig()` and `McpBudgetGuard.interceptJsonRpc()` to try native V8 `JSON.parse` first, followed by stack-bounded `parsedExceedsDepth(data, MAX_DEPTH)` (depth 64 allowed, 65 rejected). Fall back to `stripJsonc()` + `nestingDepth()` on syntax error so JSONC comments, trailing commas, and unclosed deep brackets keep identical behavior.
  - Cache `getCurrentUtcIsoDate()` by UTC day number (`Math.floor(Date.now() / 86_400_000)`) when called without an explicit `Date`.
  - Add safe-integer `safeIntPicoToUsd` fast path in `computeCostCompiled` when `cacheHitRate` is `0` or `1` (zero BigInt allocations across all 12 models, bit-identical IEEE-754 output).
  - Export `computeTokenUsageTotalPicoCompiled` so `McpBudgetGuard` compiles pricing once per batch.
- **H3B (`scripts/bench-corpus.mjs`)**: Try `JSON.parse(textNoBom)` before calling `core.stripJsonc` in `evaluateFiles`, avoiding redundant full-file scans for valid plain JSON inputs.
- **Final Result (H3A + H3B, 10 iterations)**:
  - `core_corpus20_pass`: p50 `29.900 ms` (`2.91x` speedup), p95 `31.238 ms` (`2.96x`), min `28.798 ms` (`2.88x`), peak RSS `69.359 MB`.
  - `core_corpus20_single_raw`: p50 `27.947 ms` (`3.24x` speedup).
  - `parse` stage per pass: `34.342 ms` -> `7.810 ms` (`4.40x` speedup).
  - `redundancy` stage per pass: `0.562 ms` -> `0.080 ms` (`7.03x` speedup).
  - `cli_bench_corpus_check`: p50 `509.042 ms` -> `329.770 ms` (`1.54x` speedup; cold subprocess includes esbuild TS bundling + Node startup floor).
  - `bench_hotpath_10k`: median `162.256 ms` -> `144.281 ms` (`1.12x` speedup; `jsonrpc_intercept` `47.007 -> 34.377 ms`, `1.37x`; `cost_and_format` `12.961 -> 8.995 ms`, `1.44x`).
  - Digests: All 4 digests (`core_corpus20_pass`, `cli_bench_corpus_check`, `bench_hotpath_10k`, `npx_dry_run`) are 100% bit-identical to baseline.
- **Verdict**: KEEP. Target >= 2.0x median speedup achieved (`2.91x` sustained, `3.24x` single-raw) with 100% parity.

## Physical Floor Notes

- The 1.2 MB 20-fixture corpus requires two `JSON.parse` invocations per dual-cache (`0%` / `90%`) audit pass (`json_parse_2x_floor` p50 = `9.781 ms`). Remaining non-parse cost is dominated by V8 `JSON.stringify` of tool schemas for MCG004/MCG005 inspection and regex scanning across 100-tool descriptions.
- Subprocess `cli_bench_corpus_check` (`329.770 ms`) is dominated by Node process startup plus esbuild bundling of `packages/core/src/index.ts` on each invocation.

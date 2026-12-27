# Third-Party Licenses

Generated deterministically from `package-lock.json` and cross-checked against installed `node_modules/` by `scripts/license-check.mjs`.
Do not edit manually; run `npm run licenses:generate` after changing dependencies.

## Scope

- Shipped runtime artifacts (`dist/` static web app and `bin/mcp-cost-guard.mjs` CLI bundle) contain **0** third-party runtime dependencies.
- All packages listed below are development, build, and test dependencies declared directly or transitively via `devDependencies`.
- Policy: direct dependencies must be `MIT` or `Apache-2.0`; transitive dependencies must satisfy the permissive SPDX allowlist; zero unmitigated copyleft (`GPL`, `AGPL`, `LGPL`, `SSPL`, `BUSL`, `MPL`, `EPL`, `CDDL`, `EUPL`) or non-commercial licenses are allowed.

## Audit Summary

| Metric | Value |
| --- | --- |
| Runtime dependencies (`dependencies`) | `0` |
| Direct devDependencies | `9` |
| Unique packages audited (direct + transitive) | `205` |
| Lockfile package nodes audited | `209` |
| Installed `node_modules` cross-check | `Verified against lockfile (OS-independent)` |
| Unmitigated copyleft / GPL / AGPL / LGPL / SSPL / BUSL / non-commercial | `0` |
| Inventory SHA-256 | `2894bf13575fc312b92bc49264b83aff86e3df2b6dd2f28a20e7bfbed8055690` |

## License Breakdown

| SPDX License | Unique Packages |
| --- | ---: |
| `MIT` | 188 |
| `Apache-2.0` | 8 |
| `ISC` | 7 |
| `BSD-3-Clause` | 1 |
| `CC-BY-4.0` | 1 |

## Direct Dependencies

| Package | Version | License | Scope |
| --- | --- | --- | --- |
| `@playwright/test` | `1.66.1` | `Apache-2.0` | `direct-dev` |
| `@types/node` | `22.20.8` | `MIT` | `direct-dev` |
| `autoprefixer` | `10.7.1` | `MIT` | `direct-dev` |
| `esbuild` | `0.28.2` | `MIT` | `direct-dev` |
| `postcss` | `8.5.35` | `MIT` | `direct-dev` |
| `tailwindcss` | `3.4.19` | `MIT` | `direct-dev` |
| `typescript` | `5.9.3` | `Apache-2.0` | `direct-dev` |
| `vite` | `6.4.6` | `MIT` | `direct-dev` |
| `vitest` | `3.2.7` | `MIT` | `direct-dev` |

## Complete Dependency Inventory (Direct + Transitive)

| Package | Version | License | Scope |
| --- | --- | --- | --- |
| `@alloc/quick-lru` | `5.3.0` | `MIT` | `transitive-dev` |
| `@esbuild/aix-ppc64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/aix-ppc64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-arm` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-arm` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/android-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/darwin-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/darwin-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/darwin-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/darwin-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/freebsd-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/freebsd-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/freebsd-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/freebsd-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-arm` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-arm` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-ia32` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-ia32` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-loong64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-loong64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-mips64el` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-mips64el` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-ppc64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-ppc64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-riscv64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-riscv64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-s390x` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-s390x` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/linux-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/netbsd-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/netbsd-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/netbsd-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/netbsd-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openbsd-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openbsd-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openbsd-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openbsd-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openharmony-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/openharmony-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/sunos-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/sunos-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-arm64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-arm64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-ia32` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-ia32` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-x64` | `0.25.12` | `MIT` | `transitive-optional-dev` |
| `@esbuild/win32-x64` | `0.28.2` | `MIT` | `transitive-optional-dev` |
| `@jridgewell/gen-mapping` | `0.3.13` | `MIT` | `transitive-dev` |
| `@jridgewell/resolve-uri` | `3.1.3` | `MIT` | `transitive-dev` |
| `@jridgewell/sourcemap-codec` | `1.6.0` | `MIT` | `transitive-dev` |
| `@jridgewell/trace-mapping` | `0.3.31` | `MIT` | `transitive-dev` |
| `@nodelib/fs.scandir` | `2.1.5` | `MIT` | `transitive-dev` |
| `@nodelib/fs.stat` | `2.0.5` | `MIT` | `transitive-dev` |
| `@nodelib/fs.walk` | `1.2.8` | `MIT` | `transitive-dev` |
| `@playwright/test` | `1.66.1` | `Apache-2.0` | `direct-dev` |
| `@rollup/rollup-android-arm-eabi` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-android-arm64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-android-x64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-darwin-arm64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-darwin-x64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-freebsd-arm64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-freebsd-x64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-arm-gnueabihf` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-arm-musleabihf` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-arm64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-arm64-musl` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-loong64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-loong64-musl` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-ppc64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-ppc64-musl` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-riscv64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-riscv64-musl` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-s390x-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-x64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-linux-x64-musl` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-openbsd-x64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-openharmony-arm64` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-win32-arm64-msvc` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-win32-ia32-msvc` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-win32-x64-gnu` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@rollup/rollup-win32-x64-msvc` | `4.71.1` | `MIT` | `transitive-optional-dev` |
| `@types/chai` | `5.2.3` | `MIT` | `transitive-dev` |
| `@types/deep-eql` | `4.0.2` | `MIT` | `transitive-dev` |
| `@types/estree` | `1.0.11` | `MIT` | `transitive-dev` |
| `@types/node` | `22.20.8` | `MIT` | `direct-dev` |
| `@vitest/expect` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/mocker` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/pretty-format` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/runner` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/snapshot` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/spy` | `3.2.7` | `MIT` | `transitive-dev` |
| `@vitest/utils` | `3.2.7` | `MIT` | `transitive-dev` |
| `any-promise` | `1.3.0` | `MIT` | `transitive-dev` |
| `anymatch` | `3.1.3` | `ISC` | `transitive-dev` |
| `arg` | `5.0.2` | `MIT` | `transitive-dev` |
| `assertion-error` | `2.0.1` | `MIT` | `transitive-dev` |
| `autoprefixer` | `10.7.1` | `MIT` | `direct-dev` |
| `baseline-browser-mapping` | `2.11.46` | `Apache-2.0` | `transitive-dev` |
| `binary-extensions` | `2.3.0` | `MIT` | `transitive-dev` |
| `braces` | `3.0.3` | `MIT` | `transitive-dev` |
| `browserslist` | `4.30.0` | `MIT` | `transitive-dev` |
| `cac` | `6.7.14` | `MIT` | `transitive-dev` |
| `camelcase-css` | `2.0.1` | `MIT` | `transitive-dev` |
| `caniuse-lite` | `1.0.30001835` | `CC-BY-4.0` | `transitive-dev` |
| `chai` | `5.3.3` | `MIT` | `transitive-dev` |
| `check-error` | `2.1.3` | `MIT` | `transitive-dev` |
| `chokidar` | `3.6.0` | `MIT` | `transitive-dev` |
| `commander` | `4.1.1` | `MIT` | `transitive-dev` |
| `debug` | `4.4.3` | `MIT` | `transitive-dev` |
| `deep-eql` | `5.0.2` | `MIT` | `transitive-dev` |
| `didyoumean` | `1.2.2` | `Apache-2.0` | `transitive-dev` |
| `dlv` | `1.1.3` | `MIT` | `transitive-dev` |
| `electron-to-chromium` | `1.5.515` | `ISC` | `transitive-dev` |
| `es-errors` | `1.3.0` | `MIT` | `transitive-dev` |
| `es-module-lexer` | `1.7.0` | `MIT` | `transitive-dev` |
| `esbuild` | `0.25.12` | `MIT` | `transitive-dev` |
| `esbuild` | `0.28.2` | `MIT` | `direct-dev` |
| `escalade` | `3.2.0` | `MIT` | `transitive-dev` |
| `estree-walker` | `3.0.3` | `MIT` | `transitive-dev` |
| `expect-type` | `1.4.0` | `Apache-2.0` | `transitive-dev` |
| `fast-glob` | `3.3.3` | `MIT` | `transitive-dev` |
| `fastq` | `1.20.5` | `ISC` | `transitive-dev` |
| `fdir` | `6.5.0` | `MIT` | `transitive-dev` |
| `fill-range` | `7.1.1` | `MIT` | `transitive-dev` |
| `fraction.js` | `5.3.4` | `MIT` | `transitive-dev` |
| `fsevents` | `2.3.3` | `MIT` | `transitive-optional-dev` |
| `function-bind` | `1.1.2` | `MIT` | `transitive-dev` |
| `glob-parent` | `5.1.2` | `ISC` | `transitive-dev` |
| `glob-parent` | `6.0.2` | `ISC` | `transitive-dev` |
| `hasown` | `2.0.4` | `MIT` | `transitive-dev` |
| `is-binary-path` | `2.1.0` | `MIT` | `transitive-dev` |
| `is-core-module` | `2.19.0` | `MIT` | `transitive-dev` |
| `is-extglob` | `2.1.1` | `MIT` | `transitive-dev` |
| `is-glob` | `4.0.3` | `MIT` | `transitive-dev` |
| `is-number` | `7.0.0` | `MIT` | `transitive-dev` |
| `jiti` | `1.21.7` | `MIT` | `transitive-dev` |
| `js-tokens` | `9.0.1` | `MIT` | `transitive-dev` |
| `lilconfig` | `3.1.5` | `MIT` | `transitive-dev` |
| `lines-and-columns` | `1.2.4` | `MIT` | `transitive-dev` |
| `loupe` | `3.2.1` | `MIT` | `transitive-dev` |
| `magic-string` | `0.30.21` | `MIT` | `transitive-dev` |
| `merge2` | `1.4.1` | `MIT` | `transitive-dev` |
| `micromatch` | `4.0.8` | `MIT` | `transitive-dev` |
| `ms` | `2.1.3` | `MIT` | `transitive-dev` |
| `mz` | `2.7.0` | `MIT` | `transitive-dev` |
| `nanoid` | `3.3.20` | `MIT` | `transitive-dev` |
| `node-releases` | `2.0.71` | `MIT` | `transitive-dev` |
| `normalize-path` | `3.0.0` | `MIT` | `transitive-dev` |
| `object-assign` | `4.1.1` | `MIT` | `transitive-dev` |
| `object-hash` | `3.0.0` | `MIT` | `transitive-dev` |
| `path-parse` | `1.0.7` | `MIT` | `transitive-dev` |
| `pathe` | `2.0.3` | `MIT` | `transitive-dev` |
| `pathval` | `2.0.1` | `MIT` | `transitive-dev` |
| `picocolors` | `1.1.1` | `ISC` | `transitive-dev` |
| `picomatch` | `2.3.2` | `MIT` | `transitive-dev` |
| `picomatch` | `4.0.7` | `MIT` | `transitive-dev` |
| `pirates` | `4.0.7` | `MIT` | `transitive-dev` |
| `playwright-core` | `1.66.1` | `Apache-2.0` | `transitive-dev` |
| `playwright` | `1.66.1` | `Apache-2.0` | `transitive-dev` |
| `postcss-import` | `15.1.0` | `MIT` | `transitive-dev` |
| `postcss-js` | `4.1.0` | `MIT` | `transitive-dev` |
| `postcss-load-config` | `6.0.1` | `MIT` | `transitive-dev` |
| `postcss-nested` | `6.2.0` | `MIT` | `transitive-dev` |
| `postcss-selector-parser` | `6.1.6` | `MIT` | `transitive-dev` |
| `postcss-value-parser` | `4.2.0` | `MIT` | `transitive-dev` |
| `postcss` | `8.5.35` | `MIT` | `direct-dev` |
| `queue-microtask` | `1.2.3` | `MIT` | `transitive-dev` |
| `read-cache` | `1.0.2` | `MIT` | `transitive-dev` |
| `readdirp` | `3.6.0` | `MIT` | `transitive-dev` |
| `resolve` | `1.22.14` | `MIT` | `transitive-dev` |
| `reusify` | `1.1.0` | `MIT` | `transitive-dev` |
| `rollup` | `4.71.1` | `MIT` | `transitive-dev` |
| `run-parallel` | `1.2.0` | `MIT` | `transitive-dev` |
| `siginfo` | `2.0.0` | `ISC` | `transitive-dev` |
| `source-map-js` | `1.3.0` | `BSD-3-Clause` | `transitive-dev` |
| `stackback` | `0.0.2` | `MIT` | `transitive-dev` |
| `std-env` | `3.10.0` | `MIT` | `transitive-dev` |
| `strip-literal` | `3.1.0` | `MIT` | `transitive-dev` |
| `sucrase` | `3.35.1` | `MIT` | `transitive-dev` |
| `supports-preserve-symlinks-flag` | `1.0.0` | `MIT` | `transitive-dev` |
| `tailwindcss` | `3.4.19` | `MIT` | `direct-dev` |
| `thenify-all` | `1.6.0` | `MIT` | `transitive-dev` |
| `thenify` | `3.3.1` | `MIT` | `transitive-dev` |
| `tinybench` | `2.9.0` | `MIT` | `transitive-dev` |
| `tinyexec` | `0.3.2` | `MIT` | `transitive-dev` |
| `tinyglobby` | `0.2.17` | `MIT` | `transitive-dev` |
| `tinypool` | `1.1.1` | `MIT` | `transitive-dev` |
| `tinyrainbow` | `2.0.0` | `MIT` | `transitive-dev` |
| `tinyspy` | `4.0.6` | `MIT` | `transitive-dev` |
| `to-regex-range` | `5.0.1` | `MIT` | `transitive-dev` |
| `ts-interface-checker` | `0.1.13` | `Apache-2.0` | `transitive-dev` |
| `typescript` | `5.9.3` | `Apache-2.0` | `direct-dev` |
| `undici-types` | `6.21.0` | `MIT` | `transitive-dev` |
| `update-browserslist-db` | `1.4.1` | `MIT` | `transitive-dev` |
| `util-deprecate` | `1.0.2` | `MIT` | `transitive-dev` |
| `vite-node` | `3.2.4` | `MIT` | `transitive-dev` |
| `vite` | `6.4.6` | `MIT` | `direct-dev` |
| `vitest` | `3.2.7` | `MIT` | `direct-dev` |
| `why-is-node-running` | `2.3.0` | `MIT` | `transitive-dev` |

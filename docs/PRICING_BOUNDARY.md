# Pricing Boundary & Monetization Policy

This document defines the strict boundary between the free MIT open-source tool and optional paid organizational rollout assets ahead of `2027-01-10`.

The guiding rule is simple: **basic CLI auditing, local verification, and technical documentation stay free forever. Paid offerings cover only multi-repository operational rollout assets that save engineering teams hours of integration work and prevent billing surprises.**

---

## 1. Free Tier (MIT OSS / $0 Forever)

Everything needed for individual engineers, open-source maintainers, and security reviewers to measure and gate MCP tool-schema overhead locally is free under the MIT license:

- **Offline CLI (`mcp-cost-guard`)**: `audit`, `models`, `docs` (`docs --list`, `docs <topic>`, `docs cat <topic>`, `docs find <query>`), `--json`, `--fail-on high|medium|low`, and `--max-monthly <usd>` exact integer pico-USD gating (exit codes `0`, `1`, `2`).
- **Client-Side Web Calculator**: Static HTML/JS tool running under strict CSP `connect-src 'none'` with zero backend, zero accounts, zero uploads, measured `tools/list` presets (`3`, `12`, `40` tools), and `2027-01-12` cache-write cutover delta simulation.
- **Verification Harnesses**: 20-fixture synthetic MCP corpus (`fixtures/mcp-corpus-20/`), `scripts/bench-corpus.mjs`, `scripts/npx-dry-run.mjs` (100% reproducibility and core parity), `scripts/check-ascii-oss.mjs`, and `scripts/check-pricing-approvals.mjs`.
- **Canonical Reference Data**: `src/data/model_pricing.json` (`schema_version: 2`, 12 models with official HTTPS `source_url`, strict calendar-valid `fetched_at`/`as_of`, and `[APPROVAL_PENDING approved=false]` quarantine), `src/data/server_catalog.json` (25 heuristic server profiles), and static rules `MCG001`-`MCG008`.
- **Agent-Ready Docs**: Co-located `AGENT_DOCS.md`, `llms.txt`, `public/llms.txt`, and `THIRD_PARTY_LICENSES.md`.

Role: trust foundation and frictionless distribution engine.

---

## 2. Where We Never Charge (Explicit Pledge)

- Never paywall core CLI commands, JSON output, exit codes, static security checks (`MCG001`-`MCG008`), or the pico-USD budget guard engine.
- Never gate standalone technical guides, benchmarks, methodology explanations, or reproducible `examples/*.json` fixtures behind a login or paywall.
- Never inject telemetry, analytics beacons, tracking parameters, or outbound network calls into the MIT CLI or static web calculator.
- Never weaken Fail-Closed defaults or hold unverified pricing rates hostage.

---

## 3. Paid Pro / Team Rollout Kit (Free + 10x Operational Leverage)

Teams managing dozens of repositories, shared MCP configs, and negotiated cloud-gateway contracts need repeatable governance beyond a single-file CLI run. The optional paid rollout kit packages ready-to-deploy operational assets that eliminate setup toil and catch cost regressions before production bills arrive:

1. **Multi-Repository CI Gate Pack**
   - Reusable GitHub Actions and GitLab CI workflows scanning `.cursor/mcp.json`, `.vscode/mcp.json`, and `claude_desktop_config.json` across an entire org with matrix enforcement and aggregated budget ceilings.
2. **Automated PR Cost-Diff Comment & Slack Alert Templates**
   - Drop-in templates posting exact before/after token-overhead diffs, overlapping-server savings, and Fail-Closed threshold violations directly on pull requests and team alert channels.
3. **Custom Enterprise Model & Internal Gateway Pricing Schema Kit**
   - Pre-validated `schema_version: 2` templates for private Bedrock, Vertex, Azure, and internal proxy rates (custom negotiated tiers, regional modifiers, and approval-quarantine checklists).
4. **Monthly Provider Rate-Diff & Scheduled Cutover Pack**
   - Audited monthly `model_pricing.json` diff bundles tracking upcoming scheduled surcharges (such as the `2027-01-12` Google `1.25x` cache-write cutover) with regression checks and change memos.

---

## 4. Comparison Matrix

| Capability | Free (MIT OSS / $0) | Paid Pro / Team Rollout Kit |
| --- | --- | --- |
| Offline CLI (`audit`, `models`, `docs`, `--max-monthly`) | Included | Included (same MIT engine) |
| Static Web Calculator (`connect-src 'none'`) | Included | Included |
| Security Rules `MCG001`-`MCG008` | Included | Included |
| 12-Model Schema v2 Pricing Table | Included | Included |
| 20-Fixture Corpus & `npx` Dry-Run Harness | Included | Included |
| Multi-Repo Org CI Gate Workflows | DIY via CLI | Pre-built reusable pack |
| PR Cost-Diff Comments & Slack Alert Templates | DIY via `--json` | Drop-in templates |
| Custom Gateway / Negotiated Rate Schema Governance | Manual JSON | Ready schema + checklist pack |
| Monthly Provider Cutover Diff Bundles | Manual re-check | Audited monthly diff pack |

---

## 5. Pre-`2027-01-10` Adoption Path

1. **Individual check (0 min setup)**: Run the static calculator or `mcp-cost-guard audit` locally against an existing config; see exact per-turn tokens, static risks, and the `2027-01-12` cache-write cutover delta.
2. **Single-repo gate (2 min setup)**: Copy the CI snippet from `mcp-cost-guard docs` into one repository workflow using `--fail-on high --max-monthly <usd>`.
3. **Team rollout (optional paid kit)**: Once multiple repositories share MCP configs or internal gateway rates, adopt the Pro / Team Rollout Kit to deploy org-wide PR comments, Slack alerts, custom pricing schemas, and scheduled cutover diff packs without building glue scripts from scratch.

Note: No live checkout or promotional links are embedded inside the Show HN submission or MIT tool output while the hosted/paid kit remains in preparation.

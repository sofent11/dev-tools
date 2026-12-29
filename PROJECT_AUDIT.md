# Project reliability audit

Updated: 2026-12-29

The [feature review](docs/feature-audit.md) records product decisions and verification limits. The [generated catalog](docs/tool-catalog.md) links current tool definitions to acceptance examples and regression tests.

## December follow-up

- [Data fidelity](tests/e2e/data-fidelity.spec.ts) covers large IDs and conversion results. An independent patch implementation checks array truncation and mixed edits. SQL checks compare SQLite results, and PDF checks reopen the download.
- [Scratchpad retention](tests/e2e/scratchpad-retention.spec.ts) follows sensitive inputs through derived saves. [Cross-tab tests](tests/e2e/scratchpad-sync.spec.ts) cover concurrent writers, migration and reloading. Drafts invalidate old input when a new revision exceeds its budget.
- [JSON handoff](tests/e2e/json-transfer.spec.ts) uses a one-time in-memory copy and asks before replacing a draft. Network requests require a separate user action. [Dependency views](tests/e2e/dependency-requirements.spec.ts) distinguish declared requirements from registry metadata and leave unresolved versions explicit.
- [Processing limits](tests/e2e/processing-limits.spec.ts) cover bounded text comparison and animation imports. [Workspace checks](tests/e2e/navigation-workspace.spec.ts) exercise history, search and editor access. [Route budgets](tests/e2e/route-budgets.spec.ts) include the shell and the scripts needed to open each tested tool.

## Resolved findings

1. JSON Schema uses strict draft-07 validation, standard formats, heterogeneous-array inference and a bounded worker. Unsupported schemas fail explicitly.
2. Common text inputs use bounded, session-only drafts across tool navigation. Heavy resources still unmount normally.
3. IndexedDB writes resolve on transaction completion. Missing content rejects, archive filenames remain unique after sanitizing, and sensitive items never enter persistent storage.
4. Interface translation occurs at React render time; the DOM observer has been removed. User data retains its language.
5. Runtime assets are prepared from locked dependencies and shipped with license notices. Script/WASM integrity is enforced at runtime; module integrity is checked at build time.
6. MediaPipe no longer replaces global fetch. Video Worker requests have URL checks, bounded bodies, deadlines and redirect validation; deployments support token, origin, hostname and rate-limit controls.
7. Regex and SQLite execute in disposable workers. SQLite commits its snapshot only on successful completion. Tool failures are contained and malformed routes are handled.
8. The app shell dynamically loads ZIP functionality and does not preload PDF/Three.js engines. A gzip budget is enforced against production output.
9. Strict TypeScript is enabled. Regression tests cover schema semantics, transactional aborts, sensitive persistence, worker cancellation, real SQLite queries, GIF delays/pixels, PDF pages and STL wall-thickness measurements. Browser tests use a production build and deterministic locale.
10. The generated 84-entry catalog powers sub-tool search and route documentation. Unreachable Studio wrappers and unused AI SDK/key configuration have been removed.

## Validation

Run `npm run verify` for the release gate. It checks types, lint, translations, routes, catalog, module boundaries, documentation, runtime manifest, unit tests, production dependencies, build, bundle size and browser regressions including the English catalog scan. Independent checks still run after a failure. A failed build blocks tests that need fresh output. Any failed or blocked check fails the release.

The node-forge dependency and generated runtime have been removed. NuGet CMS/X.509 metadata now uses lazily bundled PKIjs/ASN1js and native WebCrypto fingerprints. Matching a signer identifier does not establish signature validity or certificate trust. On 2026-12-29 both production and full npm audits reported zero vulnerabilities after a clean install. Recheck the current dependency tree when releasing.

## Historical results

Verified on 2026-09-12: all release gates passed, including 59 unit tests across 15 files and 21 Chromium browser tests. The browser suite includes all 73 English tool routes. The production dependency audit reported 0 vulnerabilities. Production app-shell JavaScript measured 121.4 KB gzip, below the 240 KB budget (approximately 363 KB at the initial audit).

Integration with main on 2026-09-12 preserves the newly added repository, arithmancy, character inspection and image tools, plus legacy route redirects and the iPhone shortcut. The integrated release gate passed: 82 unit tests across 19 files, 23 Chromium tests including all 84 English tool routes, 0 production dependency vulnerabilities, and 129.7 KB gzip app-shell JavaScript.

## Deliberate product limits

- A browser session is not a durable backup; session drafts and sensitive scratchpad items are cleared on reload.
- MediaPipe models and jewelry fonts may still require a network connection. Model failure retains manual crop mode.
- Remote API access depends on CORS and endpoint permissions. Worker deployment authentication and distributed rate limiting require deployment configuration; application code cannot configure a separately hosted public endpoint.
- Geometry measurements remain estimates and experimental models require manufacturing review.
- Compatibility is validated in Chromium; broader Safari/Firefox and real-device coverage is future compatibility work, not an assertion of current support.

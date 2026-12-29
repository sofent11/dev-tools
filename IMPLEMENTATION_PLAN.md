# Reliability implementation plan

Updated: 2026-12-29

The September reliability work is implemented across the ten findings recorded in PROJECT_AUDIT.md. Release requires `npm run verify` to pass and a clean generated catalog/runtime manifest.

The October review also implements the feature corrections and removals in [docs/feature-audit.md](docs/feature-audit.md). The node-forge audit failure is resolved by removing that dependency and using bundled PKIjs/ASN1js for NuGet metadata parsing. The production dependency audit remains part of the release gate.

## Maintenance sequence

1. Add regression fixtures before changing parsers, storage semantics, or geometry algorithms.
2. Keep runtime dependencies pinned by package-lock.json; regenerate assets and inspect manifest/license changes when upgrading.
3. Declare each tool's stage in its Studio, record limits and acceptance cases in [tool-contracts.yml](components/tools/studios/tool-contracts.yml), and link supported tools to a regression test. Regenerate the catalog and update bilingual interface strings together.
4. Preserve worker cancellation, bounded outputs and draft privacy while extending tools.
5. Measure actual production route loading before changing bundle boundaries.

## Future product work

- Broaden browser/device compatibility coverage beyond Chromium.
- Add more independently verified geometry and media corpora.
- Evaluate model/font self-hosting with explicit redistribution rights.
- Refine feature priorities using task-completion feedback without collecting user inputs or private files.

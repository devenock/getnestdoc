# CLAUDE.md

Working notes for AI assistance in this repo. Read `docs/ARCHITECTURE.md`, `docs/SPEC.md`, and `docs/DECISIONS.md` before proposing changes.

## What this is

A terminal documentation reader for NestJS. Installs as `getnestdoc`, runs as `nest-doc`. Three corpora: guides vendored from the Nest docs repo at build time, API symbols parsed from the user's `node_modules` at runtime, and bundled reference symbol data for the official `@nestjs/*` scope (ADR-0010) that a live install always takes priority over.

## Constraints that are not negotiable

**Latency budget is 150 ms.** This is the product, not a nice-to-have — the tool competes with alt-tabbing to a browser. Before adding any dependency, measure its bundled import cost. The CI benchmark fails the build on regression. Hot paths measure ~31–36 ms for symbols and ~65 ms for a guide, whose cost is parsing the 11 MB corpus — symbol lookups decide "not a guide" from the slug index in `aliases.json` and never parse it; see ARCHITECTURE.md §9. GitHub runners are roughly twice as slow.

**`typescript` is pinned to `6.0.3` exactly.** Version 7 is the Go port and exports only `version` and `versionMajorMinor`. Do not widen this range. Do not "upgrade to latest". See ADR-0001.

**No network in the hot path.** Guides ship in the package. `nest-doc update` is the only networked command. Suggestions to fetch from the registry or from docs.nestjs.com at lookup time contradict the core design.

**`core/` must not import from `nest/`.** Enforced by ESLint. `core/` is the extractable generic engine; `nest/` holds Nest-specific knowledge.

**Parse, don't type-check.** Do not reintroduce `ts.createProgram` on the main path. It is 6.3× slower and produces worse signatures. See ADR-0002.

**A package's `package.json` and `.d.ts` files are untrusted input, always.** Same trust level as a network response, not the CLI's own caller — anyone can publish an npm package. Never build a filesystem path from a package field without going through a containment check — `core/contain.ts` (real-path, used by entry resolution and the barrel walk) or `core/cache/paths.ts` (cache filenames); never add a new `SymbolRecord` string field without adding it to `sanitizeSymbolRecord` in `core/extract/sanitize.ts`; never print a package.json field without sanitizing it where the manifest is read. Write to the terminal only through `writeOutput`/`writeError`/`writeLine` (`core/pager.ts`), which apply the `terminalSafe` backstop. Real, verified vulnerabilities (cache path traversal, barrel escape, entry-file escape via `types`, terminal escape-sequence injection via JSDoc, `exports` keys, and `version`) came from skipping exactly this. See ADR-0009.

## Things that look like bugs but aren't

- **Signatures show the author's type aliases**, not expanded structural types. Deliberate — ADR-0002.
- **Guide slugs don't match URLs.** `/providers` is `components.md`. The alias table is generated from the docs repo's route files, not hand-maintained.
- **`@@switch` blocks show only TypeScript** by default. The JavaScript half is stored and shown under `--js`.
- **Long output opens `less` instead of printing.** Only when stdout is a real TTY and the content is taller than it — piped/redirected output is never affected. Deliberate — ADR-0008.

## Known traps

Barrel extraction must handle **both** `export * from './x.js'` and `export { A, B } from './y.js'`. Handling only the first yields 155 symbols instead of 206 and appears to work. If an export count test fails, this is the first place to look.

Any change to what extraction produces for the same package version (fields, merging, naming) must bump `CACHE_FORMAT_VERSION` in `core/cache/store.ts` and regenerate the bundled data with `npm run build:packages -- --pin`. Cache entries are keyed by package version only, so without the bump users keep seeing the old extractor's output.

## Testing expectations

- Render all 193 guides, not a sample. Hand-written renderers fail on edge cases.
- Resolution tested against Nest 10, 11, and 12 fixtures — packaging changed across those majors.
- Extraction asserts exactly 206 exports for `@nestjs/common@12.0.1`.
- Benchmark assertions run in CI on every commit.
- Before a release, and after any change to resolution or extraction: `npm run verify:scope` — every export of the latest three Nest majors against the TypeScript checker, plus a real CLI lookup for each (TESTING.md).
- Integration tests spawn the binary via `spawnSync`, never a TTY — the pager path (ADR-0008) is exercised only at the pure-decision level (`test/pager.test.ts`), not end-to-end.

## Style

Direct and compressed. This repo documents decisions in ADRs — when a non-obvious choice is made, write one. Do not restate what a doc already says; link to it.

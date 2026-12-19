# Changelog

All notable changes to this project are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project adheres to [Semantic Versioning](https://semver.org/).

## [0.6.0](https://github.com/devenock/getnestdoc/compare/v0.5.0...v0.6.0) (2026-12-19)


### Features

* **data:** refresh guides and bundled docs through the docs-site restructure ([f1337df](https://github.com/devenock/getnestdoc/commit/f1337dfd4f0ae265f1f63287462d41a64a8ede1b))
* show class and interface members, with their docs, one per line ([bac5961](https://github.com/devenock/getnestdoc/commit/bac596144e1b84c18e4c44f5e2203bd1f54bfbcf))


### Bug Fixes

* **cli:** suggest the real package for typos, follow colour conventions, clearer help ([83da500](https://github.com/devenock/getnestdoc/commit/83da5009d4f321cfd3f49613b24d1a319b8ef1de))
* **cli:** treat a dotted official package name as a package, not a typo ([2b15146](https://github.com/devenock/getnestdoc/commit/2b15146e5bd3de97c6c6d431cf1de03da2d2f4f4))
* degrade gracefully on Windows, bad corpora, offline updates, and Yarn PnP ([dee1440](https://github.com/devenock/getnestdoc/commit/dee144081160d0e96871f3fadde11435f1dd0852))
* **security:** keep package.json fields and C1/bidi controls off the terminal ([002d280](https://github.com/devenock/getnestdoc/commit/002d28029e3ed261631c8f690c78e44d656c0726))
* **windows:** /-separated guide slugs and symbol paths; LF checkouts ([f460ea7](https://github.com/devenock/getnestdoc/commit/f460ea7a1c29cea45c184793ea4fc9b93f881eab))


### Performance Improvements

* decide guide-vs-symbol from a slug index, parse guides.json only to show a guide ([f1cf7a8](https://github.com/devenock/getnestdoc/commit/f1cf7a88c27f985721c72150f2e56b82a7523961))

## [0.5.0](https://github.com/devenock/getnestdoc/compare/v0.4.0...v0.5.0) (2026-11-01)


### Features

* resolve subpath entry points such as @nestjs/platform-fastify/multipart ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))


### Bug Fixes

* find global packages next to nest-doc's own install ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* follow re-exports from installed dependencies (getQueueToken, JOB_REF, EventEmitter2) ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* keep paragraphs, lists, and code examples in symbol docs ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* make printed slug#anchor hints resolve to guide sections ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* match package directories case-exactly ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* merge function overloads and merged declarations into one symbol record ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* record aliased re-exports under their exported name, and follow local export lists ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* record default exports, never through export * ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* report a malformed package.json or unusable installed package accurately instead of crashing ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* resolve an ambiguous bare name to its only installed owner ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* resolve nested export conditions and .mjs/.cjs declaration files ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* **security:** keep entry resolution and barrel walks inside the package ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* suggest near-match symbols on a miss ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))
* write nest-doc update output to a per-user data directory ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))


### Performance Improvements

* skip the fallback scan for installs the bundled index already covers ([ded36b5](https://github.com/devenock/getnestdoc/commit/ded36b597a173f7ac0bf76732fff9e74aa18f510))

## [0.4.0](https://github.com/devenock/getnestdoc/compare/v0.3.1...v0.4.0) (2026-09-08)


### Features

* bundle reference docs for the official @nestjs/* scope ([d501e73](https://github.com/devenock/getnestdoc/commit/d501e7373953b9c3f92d6d6387c0412b66492580))


### Bug Fixes

* give an actionable message for known-but-uninstalled packages ([b926830](https://github.com/devenock/getnestdoc/commit/b9268307a2a72451b6d3ff41064bebbe56523fc9))

## [0.3.1](https://github.com/devenock/getnestdoc/compare/v0.3.0...v0.3.1) (2026-09-01)


### Bug Fixes

* strip file citations from package.json's pseudo-comment fields ([3c20a6b](https://github.com/devenock/getnestdoc/commit/3c20a6ba2383b9681043180da1d4cbd7a408c3d3))

## [0.3.0](https://github.com/devenock/getnestdoc/compare/v0.2.0...v0.3.0) (2026-08-31)


### Features

* add -v shorthand for --version ([0828260](https://github.com/devenock/getnestdoc/commit/0828260327c371ae8ddb571e198f76b7adedef76))

## [0.2.0](https://github.com/devenock/getnestdoc/compare/v0.1.2...v0.2.0) (2026-08-31)


### Features

* broaden npm keywords for discoverability ([966df15](https://github.com/devenock/getnestdoc/commit/966df15d8e716a460e5980b82a6aef7e4ed8298e))


### Bug Fixes

* remove dangling release-tag links from CHANGELOG ([970b1e5](https://github.com/devenock/getnestdoc/commit/970b1e552af5577c3a11b3148b49b07758c9577c))

## 0.1.2 - 2026-08-31

### Docs

- Added `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md`.
- Added this changelog and CI/npm/node/license badges to the README.
- Removed `demo.cast` and its README reference.

### Fixed

- CI: the `@nestjs/swagger` test fixture's `dist/` directory was silently excluded from git by a `.gitignore` ordering bug, so it only ever existed locally — 5 tests failed on every fresh checkout. Reordered the ignore rules so the fixture allowlist wins.
- CI: widened a cold-extraction sanity check's threshold (800ms → 2000ms) after observing 939.6ms on GitHub Actions' shared runners, well past what local-machine contention alone justified.
- Regenerated `package-lock.json` to match what the registry currently resolves; the previous lock (produced by `npm install --package-lock-only`) was missing an optional platform dependency subtree, breaking `npm ci` on CI.

## 0.1.1 - 2026-08-31

### Security

- Cache file paths are now flattened and containment-checked before use, closing a path traversal via a package's `name`/`version` fields (CWE-22).
- Barrel export resolution (`export * from`) now refuses to follow specifiers that resolve outside the package root.
- Extracted symbol text (signatures, JSDoc, `@see` tags) is now stripped of raw control/escape-sequence bytes before being cached or printed, closing a terminal escape-sequence injection risk.

See [ADR-0009](./docs/DECISIONS.md#adr-0009-sanitize-everything-a-third-party-package-controls) for the full writeup.

### Fixed

- The pager (`less`) no longer duplicates content on scroll — dropped the `X` flag, which disabled the alternate-screen switch `less` relies on to redraw cleanly.

## 0.1.0 - 2026-08-31

Initial public release.

### Added

- Guide lookup (`nest-doc providers`), symbol lookup (`nest-doc common.Injectable`), package index (`nest-doc @nestjs/common`), and bare-symbol resolution (`nest-doc Get`).
- `nest-doc update` to refresh the bundled guide corpus.
- Auto-paging through `$PAGER`/`less` for output taller than the terminal.

0.1.0 through 0.1.2 predate git tagging — no release links for them. From 0.1.3 onward, [release-please](https://github.com/googleapis/release-please) generates each entry with a real compare link.

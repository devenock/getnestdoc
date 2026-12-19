# getnestdoc

[![CI](https://github.com/devenock/getnestdoc/actions/workflows/ci.yml/badge.svg)](https://github.com/devenock/getnestdoc/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/getnestdoc.svg)](https://www.npmjs.com/package/getnestdoc)
[![node](https://img.shields.io/node/v/getnestdoc.svg)](./package.json)
[![license](https://img.shields.io/npm/l/getnestdoc.svg)](./LICENSE)

NestJS documentation in your terminal. `go doc`, for Nest.

```console
$ nest-doc interceptors          # the guide, offline
$ nest-doc common.Injectable     # signature + JSDoc from your node_modules
$ nest-doc @nestjs/common        # everything the package exports
```

> Installs as `getnestdoc`, runs as `nest-doc`.

## Why

Nest is well documented. That documentation is just hard to reach from a terminal.

The API docs are already on your disk — every Nest package ships `.d.ts` files with full JSDoc, tagged `@publicApi`. `@nestjs/common` alone carries 220 of those tags. To read any of it you open a browser, or hover in an editor over a symbol you have already imported, or `cat` a declaration file by hand.

The guides aren't on your disk at all. They live at docs.nestjs.com, and Nest's own JSDoc links to them 47 times in `@nestjs/common` — pointing at pages you can't reach without leaving the terminal.

`nest-doc` closes both gaps. No browser, no network, no editor.

## Install

```bash
npm i -g getnestdoc     # or: pnpm add -g getnestdoc / yarn global add getnestdoc
```

Node 22.6 or newer.

## Usage

```console
$ nest-doc <query>              guide or symbol, auto-detected
$ nest-doc <query> --guide      force a guide lookup
$ nest-doc <query> --api        force a symbol lookup
$ nest-doc --all <package>      every export, not just the public ones
$ nest-doc <query> --js         show JavaScript code samples instead of TypeScript
$ nest-doc update               download the latest guides (stored per user, no sudo needed)
$ nest-doc --clear-cache        drop the cached symbol data
```

Guides resolve by concept, the way you actually think about Nest:

```console
$ nest-doc guards
$ nest-doc custom-decorators
$ nest-doc providers            # the docs call this file components.md; we handle that
$ nest-doc interceptors#binding-interceptors   # just one section
```

Symbols resolve against **your** `node_modules`, so you get the version you actually have installed:

```console
$ nest-doc common.Injectable
$ nest-doc @nestjs/core.Reflector
$ nest-doc @nestjs/common        # everything the package exports
$ nest-doc @nestjs/platform-fastify/multipart   # a subpath entry point
```

Or skip the package name — type what you actually see in the code:

```console
$ nest-doc @Get                 # same decorator, same answer
$ nest-doc Get
```

Haven't installed the package yet? Official `@nestjs/*` packages — not just the ones in your `node_modules` — still resolve, from bundled reference data, clearly labelled as such (all of them except `@nestjs/observe`, whose licence doesn't allow bundling; installed, it resolves like any other):

```console
$ nest-doc @nestjs/throttler    # real docs, even before `npm i @nestjs/throttler`
```

Long output pages automatically through `$PAGER` (or `less`) when you're at a real terminal — scroll and `/search` like any man page. Piped or redirected output skips paging entirely and stays plain text, so it composes:

```console
$ nest-doc --all @nestjs/common | grep -i pipe
```

## How it works

Three sources behind one command, all offline.

**Guides** are vendored at build time from `nestjs/docs.nestjs.com` (MIT) — 193 markdown files, pre-tokenised and shipped inside the package. No network at lookup time.

**Symbols** are read from the `.d.ts` files in the nearest `node_modules`, parsed directly rather than type-checked, and cached per package version. First lookup for a package takes a moment; every one after is instant. This always wins when it's available — you get the exact version you have installed, not a guess.

**The official `@nestjs/*` scope** — everything named in the shorthand table, from `common` to `throttler` to `mapped-types` — has reference docs bundled the same way guides are, so a package you haven't installed yet still resolves instead of a dead end. Output from this path is clearly labelled with the bundled version, so it's never mistaken for what you actually have installed.

The two live sources link up. Nest's JSDoc `@see` tags point at docs.nestjs.com URLs, which resolve to the local guides — so a symbol lookup can hand you the relevant guide section without a browser.

Full detail in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## Speed

It has to beat alt-tabbing to a browser or there's no point. Target is under 150 ms for a lookup, measured in CI on every commit.

## Tested with

What the test suite and release checks actually exercise. Anything not listed may well work, but hasn't been verified.

| | Versions |
|---|---|
| NestJS | 10.4.22, 11.2.14, 12.7.3. For each major, `npm run verify:scope` installs every official `@nestjs/*` package built for it and checks every export against the TypeScript checker, plus a real lookup for each. |
| Node | 22, 24, 26 on Linux, and 24 on macOS (CI matrix). `engines` says `>=22.6`. |
| Package managers | npm and pnpm (`node_modules` layouts), local or global installs. |
| Windows | Runs, and the pager falls back to plain output. The CI job is provisional and doesn't gate releases yet. |
| Yarn Plug'n'Play | **Not supported.** There's no `node_modules` to read. `nest-doc` detects `.pnp.cjs` and says so instead of reading some other install. Use `nodeLinker: node-modules`, or rely on the bundled docs for official packages. |

Guides are from docs.nestjs.com at commit `35fce71` (December 2026). Bundled package docs are the latest releases as of the same date.

## Troubleshooting

**"isn't installed here", but it is.** Symbols are looked up from the current directory upward to the nearest `node_modules`, stopping at a `.git` boundary. Run `nest-doc` from inside the project. Under Yarn PnP, see above.

**"from the global install in …".** Nothing was found in this project, so a globally installed copy answered. The label tells you that version may not match your project's.

**Out-of-date symbol docs.** Cached data is keyed by package version, so upgrading a package picks up new docs automatically. After reinstalling or patching a package *at the same version*, run `nest-doc --clear-cache`.

**Old guide names.** Upstream reorganised the docs in late 2026, and the old names still work: `techniques/validation` opens `application/validation`. A few pages were removed outright (`recipes/necord`, `recipes/suites`, `recipes/documentation`) and are no longer available.

**`nest-doc update` fails.** It's the only command that needs the network. If it fails, it leaves your current guides untouched. If GitHub rate-limits you, wait and retry.

**Colours and paging.** `NO_COLOR=1` turns colour off and `FORCE_COLOR=1` forces it on (`FORCE_COLOR=0` turns it off). Long output opens `$PAGER` (default `less`) only at an interactive terminal. `PAGER=cat` or piping to another command prints straight through.

**Exit codes.** `0` found (also "isn't installed here" for a real package), `1` not found (with suggestions), `2` usage error, `3` package found but unusable (no types, unreadable `package.json`), `4` internal or environment error. The full table is in [`docs/SPEC.md`](./docs/SPEC.md#exit-codes).

## Known limitations

- **`export =` packages list no exports.** The CommonJS form has no named exports to read, and the package index says so.
- **Inherited members aren't shown.** A class lists its own members. The declaration head names the base class, so look that up next. The tool parses declarations without type-checking them ([ADR-0002](./docs/DECISIONS.md)).
- **Signatures show the author's type aliases,** not expanded structural types. This is deliberate (ADR-0002).
- **`@nestjs/observe` has no bundled docs.** Its licence doesn't allow redistribution here (ADR-0017). Installed, it resolves normally.

## What this isn't

- **Not a documentation generator.** [TypeDoc](https://typedoc.org) and [Compodoc](https://compodoc.app) do that well. This reads docs; it doesn't produce them.
- **Not for your own app.** v1 documents the framework. Compodoc covers your codebase.
- **Not a TUI.** No menus, no persistent state, no navigation beyond what your pager already gives you. It prints and exits — long output pages automatically, that's the only exception.
- **Not official.** Unaffiliated with the NestJS project.

## Contributing

Bug reports, questions, and PRs are welcome — see [`CONTRIBUTING.md`](./CONTRIBUTING.md) for setup and conventions. Found a security issue? See [`SECURITY.md`](./SECURITY.md) instead of opening a public issue. This project follows a [Code of Conduct](./CODE_OF_CONDUCT.md). Version history is in [`CHANGELOG.md`](./CHANGELOG.md).

## Attribution

Guide content is from [nestjs/docs.nestjs.com](https://github.com/nestjs/docs.nestjs.com), MIT licensed, copyright © 2017-present Kamil Myśliwiec. Vendored and reformatted for terminal display; the text is theirs.

NestJS is a trademark of its owners. This project is independent.

## Licence

MIT

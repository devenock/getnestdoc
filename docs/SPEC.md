# Specification

Contracts every phase depends on. `ARCHITECTURE.md` says how the system works; this file pins the exact shapes so phases can be built and tested independently.

Nothing here is negotiable mid-build. Changing a contract means updating this file first, then the phases that touch it.

---

## 1. `data/guides.json`

Produced by `scripts/build-guides.ts`. Consumed by the guide command.

```ts
type GuidesFile = {
  version: 1;              // bump invalidates consumers
  generatedAt: string;     // ISO 8601
  sourceCommit: string;    // docs repo commit SHA — provenance
  guides: Record<string, Guide>;   // key: slug
};

type Guide = {
  slug: string;      // "interceptors" | "fundamentals/injection-scopes"
  title: string;     // "Interceptors" — from the first heading
  file: string;      // "interceptors.md" — source path, for debugging
  headings: Heading[];
  tokens: Token[];
};

type Heading = {
  depth: number;      // 1-6, normalised: Nest's top-level `###` becomes 1
  text: string;
  anchor: string;     // kebab-case, matches docs.nestjs.com #fragments
  tokenIndex: number; // index into tokens[], for anchor jumps
};
```

### Token types

`marked` token types pass through unchanged except the four below, which replace or extend them.

```ts
type CodeToken = {
  type: "code";
  lang: string;
  filename?: string;   // from @@filename(x)
  ts: string;          // TypeScript variant — always present
  js?: string;         // JavaScript variant — present only if @@switch was used
};

type TableToken = {
  type: "table";
  header: string[];
  rows: string[][];
  align: ("left" | "right" | "center" | null)[];
};

type ImageToken = {
  type: "image";
  alt: string;
  src: string;         // absolute docs.nestjs.com URL
};

type InternalLinkToken = {
  type: "internalLink";
  text: string;
  slug: string;        // resolved local guide slug
  anchor?: string;
};
```

**Invariants asserted in tests:**
- Every `CodeToken.ts` is non-empty.
- No token contains the literal `@@filename`, `@@switch`, or `<app-banner`.
- Every `InternalLinkToken.slug` exists as a key in `guides`.
- `guides` has exactly 193 entries for the current docs revision. If the count changes, the build prints the delta and requires an explicit bump — silence would hide an upstream restructure.

---

## 2. `data/aliases.json`

Produced by `scripts/build-aliases.ts` from the docs repo's `*.routes.ts`.

```ts
type AliasFile = {
  version: 1;
  generatedAt: string;
  sourceCommit: string;
  urlToSlug: Record<string, string>;
  slugs: string[];       // every key of guides.json, sorted: lets a lookup rule out a guide without parsing guides.json (ARCHITECTURE §9)
};
```

Known entries, verified — these four are the ones naive path mapping gets wrong:

```json
{
  "providers":                       "components",
  "middleware":                      "middlewares",
  "fundamentals/injection-scopes":   "fundamentals/provider-scopes",
  "fundamentals/custom-providers":   "fundamentals/dependency-injection"
}
```

The fourth entry was previously documented as an identity mapping
(`fundamentals/custom-providers` → itself). Re-verified against the current
`fundamentals.routes.ts` in Phase 2: the URL redirects through `dependency-injection`
→ `custom-providers`, served by `DependencyInjectionComponent` (source directory
`dependency-injection/`) — there is no `fundamentals/custom-providers.md`, so the
identity mapping would violate the invariant below. Upstream renamed the component
and file since this was written; not a routing-parser bug.

**Invariant:** every value resolves to a key in `guides.json`. Build fails otherwise.

Keys come from three sources, in priority order: real component routes; upstream redirects followed to the guide they land on (string targets, or calls whose first argument is the target, e.g. `movedTo('/http/cookies')`); and the previous table, carried forward for renamed guide files (ADR-0016). A real route is never overridden.

---

## 2b. `data/names.json` and `data/packages.json`

Both produced by `scripts/build-packages.ts` (ADR-0007, ADR-0010) in one extraction pass over the full official `@nestjs/*` scope — every name in `package-scope.ts`'s shorthand table except `cli` and `mau`, which ship no extractable types, and `observe`, which isn't MIT-licensed (ADR-0017). The build refuses any package whose `license` isn't `MIT`. Each package is installed with its dependencies (so re-exports from them resolve), and each named subpath entry point is bundled as its own entry keyed by full specifier (`@nestjs/common/internal`, ADR-0014). In `names.json` a subpath entry owns a name only when no package root exports it.

```ts
type NameIndex = {
  version: 1;
  generatedAt: string;
  names: Record<string, string[]>;   // "Throttle" → ["@nestjs/throttler"]
};

type PackagesFile = {
  version: 1;
  generatedAt: string;
  packages: Record<string, { packageVersion: string; symbols: SymbolRecord[] }>;
};
```

`names.json` maps a bare symbol name to its owning package(s); where a name maps to several, the CLI uses the one installed in the project if exactly one is, and otherwise lists them and exits 1 rather than guessing. `packages.json` carries full `SymbolRecord[]` data per package — the reference fallback `resolvePackageSymbolsOrBundled` reaches for only when a live `node_modules` lookup misses. A live install always wins over bundled data; output from the bundled path carries an explicit note naming the bundled version.

---

## 3. Cache file

Path: `${XDG_CACHE_HOME:-~/.cache}/getnestdoc/<name>@<version>.json`, with `/` in scoped names replaced by `+` (`@nestjs/common@12.0.1` → `@nestjs+common@12.0.1.json`).

```ts
type CacheFile = {
  version: 7;            // bump invalidates every entry — bumped whenever extraction output changes
  package: string;
  packageVersion: string;
  entryFile: string;     // absolute path extraction started from
  extractedAt: string;
  symbols: SymbolRecord[];
};

type SymbolRecord = {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "enum" | "const" | "variable";
  signature: string;     // declaration text, JSDoc lines stripped, single line where possible; one line per declaration for overloads and merged declarations (ADR-0011)
  doc: string;           // JSDoc body, markdown, no tags
  tags: { name: string; text: string }[];
  see: { text: string; url: string }[];
  isPublicApi: boolean;
  file: string;          // relative to package root; "<dependency>/<path>" when re-exported from a dependency
  line: number;          // 1-based
  members?: MemberRecord[]; // class/interface with ≥1 non-private member only; `signature` is then just the head (ADR-0015)
};

type MemberRecord = {
  name: string;          // "transform", "constructor", "[index]" for an index signature, "(call)"/"new" for call/construct signatures
  kind: "property" | "method" | "constructor" | "accessor" | "index" | "call";
  signature: string;     // as written, JSDoc stripped, no trailing ";" — one line per overload / get+set accessor
  doc: string;
  tags: { name: string; text: string }[];
};
```

Version is part of the filename, so upgrades invalidate naturally and no staleness check is needed. Writes are atomic: temp file plus `rename`.

---

## 4. Output formats

These are acceptance criteria. "Looks fine" is not a test.

### 4.1 Symbol

```
@nestjs/common@12.0.1

function Injectable(options?: InjectableOptions): ClassDecorator

    Decorator that marks a class as a provider. Providers can be injected
    into other classes via constructor parameter injection using Nest's
    built-in Dependency Injection (DI) system.

    When injecting a provider, it must be visible within the module scope
    of the class it is being injected into.

  Parameters
    options    options specifying scope of injectable

  See also
    nest-doc providers
    nest-doc fundamentals/custom-providers
    nest-doc fundamentals/injection-scopes
```

A class or interface prints its head as the signature and a `Members` section after `Parameters`: one line per member signature (four in), a documented member's prose, `@remarks`, `Default:` and `Deprecated:` lines at eight, documented members set apart by blank lines. `protected` members print only with `--all`; otherwise a closing line counts them. The "No documentation available" line is omitted when members carry docs.

Rules: package and resolved version on line 1. Signature unindented. Doc body indented four spaces, wrapped. Sections indented two, contents four. `See also` entries are runnable commands, not URLs.

### 4.2 Package index

```
@nestjs/common@12.0.1
206 exports, 177 public

DECORATORS
  Injectable          Marks a class as a provider
  Controller          Marks a class as a controller
  ...

INTERFACES
  CanActivate         Interface defining the canActivate() contract
  ...

  nest-doc --all @nestjs/common     include non-public exports
  nest-doc common.<name>            detail for one symbol
```

Grouped by kind. One-line summary = first sentence of the doc, truncated to terminal width. Public-only unless `--all`.

### 4.3 Guide

Rendered markdown. Title bold, headings coloured by depth, body wrapped to `min(columns, 100)`, code blocks indented and highlighted with `@@filename` shown as a header above the block.

### 4.4 Not found

```
No guide or symbol matches "intercepters".

Did you mean?
  nest-doc interceptors
  nest-doc exception-filters
```

Exit 1. Suggestions to stderr, so piping stays clean. Candidates are guide slugs, alias URLs, and — unless `--guide` — every name in `names.json`.

A `package.symbol` query whose package resolves (installed or bundled) but has no such export is a miss answered from that package's own export list:

```
No export "Injectible" in @nestjs/common@12.0.1.

Did you mean?
  nest-doc common.Injectable
```

Same exit code and stream. The one exception: if the whole query is itself a resolvable package name containing a dot (`socket.io`), it resolves as that package instead.

---

## 5. CLI contract

```
nest-doc <query>              lookup, auto-detected
nest-doc <guide>#<anchor>     one section of a guide (ADR-0012)
nest-doc <package>/<subpath>  a subpath entry point, e.g. @nestjs/platform-fastify/multipart (ADR-0014)
nest-doc @Get                 decorator lookup
nest-doc Get                  bare symbol lookup
nest-doc <query> --guide      force guide
nest-doc <query> --api        force symbol
nest-doc <query> --js         JavaScript code samples
nest-doc --all <package>      include non-public exports
nest-doc update               refresh guide corpus into $XDG_DATA_HOME/getnestdoc/<version>/ (only networked command)
nest-doc --clear-cache        on its own; prints what it cleared (a query alongside it is a usage error)
nest-doc --version
nest-doc --help               usage with examples; a bare `nest-doc` prints the same usage to stderr, exit 2
```

### Resolution order

```
1. exact guide slug          "interceptors"
2. alias table               "providers" → components
3. scoped package            "@nestjs/common"
4. package.symbol            "common.Injectable"
5. bare symbol / decorator   "@Get", "Get", "Injectable"
6. fuzzy suggestions
7. miss → exit 1
```

**Disambiguating a leading `@`** (ADR-0007):

| Pattern | Meaning |
|---|---|
| `@` + name with `/` | scoped package — `@nestjs/common` |
| `@` + one capitalised word | decorator — `@Get`, `@Injectable` |
| `@` + one lowercase word | exit 2 with a suggestion |

A scoped package (step 3) or a recognised shorthand (`common`, `throttler`, and the rest of the official `@nestjs/*` scope) that resolves to a real package name falls back to `data/packages.json` (ADR-0010) when not installed, rendering real bundled docs with a note naming the bundled version — not installed *and* not part of the official scope prints `"<package>" isn't installed here. Try \`npm i <package>\`.` and exits 0, a known, actionable outcome, not a miss — unless the scoped name is a near miss of an official package (`@nestjs/comon`, `@nest/common`, also in `package.Symbol` form): that's a typo, answered as a miss (exit 1, stderr) suggesting the real package, never with advice to install an unverified name. Either way this is never a hard error. An unrecognised bare word still falls through to step 6.

Guides win ties: `nest-doc Module` resolves to the guide; `--api` forces the symbol.

A package query may carry a subpath (`@nestjs/common/internal`, shorthand `common/internal`), resolved through the package's `exports` map by Node's rules (ADR-0014); `package/subpath.Symbol` works the same way. A subpath the installed package doesn't export is a miss: `<pkg>@<v> has no "./<subpath>" entry point.`, listing the ones it does name, exit 1. A root package index lists its named entry points under `ENTRY POINTS`.

`--guide` restricts to 1–2, `--api` to 3–5. The two are mutually exclusive: passing both is a usage error, exit 2. A bare word matching both a guide and a symbol is *not* ambiguous — the guide wins, per the tie rule above; the only ambiguous case is a bare symbol name exported by several packages (§2b), which lists them and exits 1.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | query not found |
| 2 | usage error — unknown flag, missing argument |
| 3 | package found but unusable — ships no types, or its package.json can't be read |
| 4 | internal error — unexpected, prints a stack trace. Known failures (`typescript` missing or 7.x on a symbol lookup, `nest-doc update` failing: offline, timeout, rate limit, unwritable data directory) print one actionable `nest-doc: …` line instead, no stack |

### Environment

| Variable | Effect |
|---|---|
| `NO_COLOR` | disable ANSI — any non-empty value (an empty one is ignored, per no-color.org) |
| `XDG_CACHE_HOME` | cache location |
| `XDG_DATA_HOME` | where `nest-doc update` stores a refreshed guide corpus (ADR-0013) |
| `FORCE_COLOR` | `0`/`false` disables ANSI; any other non-empty value forces it on, even when not a TTY. Wins over `NO_COLOR` |

When `!process.stdout.isTTY`, colour is off (unless `FORCE_COLOR` forces it) and width is 80 regardless of `columns`.

---

## 6. Dependencies

Runtime dependencies are a latency cost. Each addition needs a measured bundled import cost recorded in the PR.

| Package | Version | Why | Loaded |
|---|---|---|---|
| `typescript` | `6.0.3` **exact** | Compiler API; 7.x removed it (ADR-0001) | lazily, cold symbol path only |
| `commander` | `^15.1.0` | CLI parsing (ADR-0005) | always |
| `marked` | `^18.4.2` | tokenising guides — `nest-doc update` only | lazily, `update` only |

`marked` is a runtime dependency only because `nest-doc update` re-runs the guide pipeline on the user's machine. Guides ship pre-tokenised, so no lookup ever loads it.

Not used, deliberately: `marked-terminal` (+79 ms, ADR-0003), `cli-highlight` (pulls highlight.js), `chalk` (ANSI codes are a dozen constants).

import { Command, Option } from "commander";
import pkg from "../../package.json" with { type: "json" };
import { resolveRenderOptions } from "../core/render/ansi.ts";
import { renderTokens } from "../core/render/markdown.ts";
import { suggest } from "../core/fuzzy.ts";
import { writeError, writeLine, writeOutput } from "../core/pager.ts";
import { findGuideSection } from "../nest/guides/index.ts";
import { resolvePackageSymbolsOrBundled } from "../nest/symbols.ts";
import { loadNameIndex, resolveBareSymbol } from "../nest/names.ts";
import type { SymbolOrigin } from "../nest/names.ts";
import { getCacheDir } from "../core/cache/paths.ts";
import { clearCache } from "../core/cache/store.ts";
import { renderSymbol } from "../nest/render-symbol.ts";
import { renderPackageIndex } from "../nest/render-package-index.ts";
import { loadGuideCorpus, runUpdate } from "../nest/update.ts";
import { shorthandFor } from "../nest/package-scope.ts";
import { splitModuleSpecifier } from "../core/resolve/specifier.ts";
import { findPnpRoot } from "../core/resolve/find-package.ts";
import type { GuidesFile } from "../nest/guides/types.ts";
import type { AliasFile } from "../nest/aliases.ts";
import type { RenderOptions } from "../core/render/ansi.ts";

// Splits on the *last* dot, not the first — platform-socket.io is a real package name with a literal "." in it, and a SymbolRecord name never contains one.
function splitPackageSymbol(query: string): { packageQuery: string; symbolName: string } | undefined {
  const dotIndex = query.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === query.length - 1) return undefined;
  return { packageQuery: query.slice(0, dotIndex), symbolName: query.slice(dotIndex + 1) };
}

// After a leading "@": a name with a slash is a package, a capitalised word is a decorator, anything else is a usage error.
type AtClassification = { kind: "package" } | { kind: "decorator"; name: string } | { kind: "invalid" };

function classifyAtQuery(query: string): AtClassification {
  const rest = query.slice(1);
  if (rest.includes("/")) return { kind: "package" };
  if (/^[A-Z][A-Za-z0-9]*$/.test(rest)) return { kind: "decorator", name: rest };
  return { kind: "invalid" };
}

type IndexResult =
  | { output: string }
  | { error: string; exitCode: number }
  | { notInstalled: true; packageName: string; installName: string; pnpRoot?: string }
  | { miss: { headline: string; suggestions: string[] } };

async function renderPackageIndexForQuery(packageQuery: string, all: boolean, options: RenderOptions, cwd: string, dataDir: string): Promise<IndexResult> {
  const resolved = await resolvePackageSymbolsOrBundled(packageQuery, cwd, dataDir);
  if (resolved.status === "not-installed") {
    return { notInstalled: true, packageName: resolved.packageName, installName: resolved.installName, ...(resolved.pnpRoot !== undefined ? { pnpRoot: resolved.pnpRoot } : {}) };
  }
  if (resolved.status === "unusable") return { error: resolved.message, exitCode: 3 };
  if (resolved.status === "no-entry-point") return { miss: noEntryPointMiss(resolved) };
  const { packageName, packageVersion, symbols, entryPoints } = resolved.result;
  return { output: withOrigin(renderPackageIndex(packageName, packageVersion, symbols, all, options, entryPoints), packageName, packageVersion, resolved.result) };
}

async function writeIndexResult(result: IndexResult): Promise<void> {
  if ("notInstalled" in result) await writeOutput(result.pnpRoot !== undefined ? `${notInstalledMessage(result.installName)}\n${pnpNote(result.pnpRoot)}` : notInstalledMessage(result.installName));
  else if ("miss" in result) writeMiss(result.miss.headline, result.miss.suggestions);
  else if ("error" in result) {
    writeError(`${result.error}\n`);
    process.exitCode = result.exitCode;
  } else await writeOutput(result.output);
}

// The package is there but doesn't export that subpath; the suggestions are the entry points it does name.
function noEntryPointMiss(r: { packageName: string; packageVersion: string; subpath: string; entryPoints: string[] }): { headline: string; suggestions: string[] } {
  const shorthand = shorthandFor(r.packageName);
  return { headline: `${r.packageName}@${r.packageVersion} has no "./${r.subpath}" entry point.`, suggestions: r.entryPoints.map((e) => `${shorthand}/${e}`) };
}

function notInstalledMessage(packageName: string): string {
  return `"${packageName}" isn't installed here. Try \`npm i ${packageName}\`.`;
}

// `npm i` takes the package, never a subpath of it.
function bundledNote(packageName: string, packageVersion: string): string {
  const installName = splitModuleSpecifier(packageName).packageName;
  return `(bundled reference docs for ${packageName}@${packageVersion} — not installed in this project; run \`npm i ${installName}\` to match your own version)`;
}

// Yarn Plug'n'Play keeps packages in zip archives with no node_modules, which this tool reads; said explicitly so a miss there isn't mistaken for "not a dependency".
function pnpNote(pnpRoot: string): string {
  return `(${pnpRoot} is a Yarn Plug'n'Play project, which nest-doc can't read installed packages from; set \`nodeLinker: node-modules\` in .yarnrc.yml to look up the versions you have installed)`;
}

// Appends where the output came from whenever it isn't this project's own node_modules, so it's never mistaken for the installed version.
function withOrigin(output: string, packageName: string, packageVersion: string, origin: SymbolOrigin): string {
  const notes: string[] = [];
  if (origin.bundled) notes.push(bundledNote(packageName, packageVersion));
  if (origin.globalDir !== undefined) notes.push(`(from the global install in ${origin.globalDir} — not found in this project's node_modules)`);
  if (origin.pnpRoot !== undefined) notes.push(pnpNote(origin.pnpRoot));
  return notes.length > 0 ? `${output}\n\n${notes.join("\n")}` : output;
}

// Writes a miss to stderr, so piped stdout stays empty, and exits 1.
function writeMiss(headline: string, suggestions: string[]): void {
  writeError(`${headline}\n`);
  if (suggestions.length > 0) {
    writeError("\nDid you mean?\n");
    for (const s of suggestions) writeError(`  nest-doc ${s}\n`);
  }
  process.exitCode = 1;
}

function renderAmbiguous(name: string, packageNames: string[]): string {
  const lines = [`"${name}" is ambiguous — found in multiple packages:`, ""];
  for (const packageName of packageNames) lines.push(`  nest-doc ${packageName}.${name}`);
  lines.push("", "Run one of the above.");
  return lines.join("\n");
}

async function renderBareSymbolQuery(
  name: string,
  dataDir: string,
  cwd: string,
  guidesFile: GuidesFile,
  aliasFile: AliasFile,
  options: RenderOptions,
  all: boolean,
): Promise<{ output: string; exitCode: 0 | 1 } | { error: string; exitCode: 1 | 3 } | undefined> {
  const resolved = await resolveBareSymbol(name, dataDir, cwd);
  if (resolved.status === "not-found") return undefined;
  if (resolved.status === "unusable") return { error: resolved.message, exitCode: 3 };
  if (resolved.status === "missing-from-installed") {
    return { error: `"${resolved.name}" is exported by ${resolved.packageName}, but not by the ${resolved.packageVersion} installed here.`, exitCode: 1 };
  }
  if (resolved.status === "ambiguous") return { output: renderAmbiguous(name, resolved.packageNames), exitCode: 1 };
  if (resolved.status === "not-installed") {
    const message = `"${resolved.name}" is exported by ${resolved.packageName}, which isn't installed here. Try \`npm i ${resolved.packageName}\`.`;
    return { output: resolved.pnpRoot !== undefined ? `${message}\n${pnpNote(resolved.pnpRoot)}` : message, exitCode: 0 };
  }
  const output = renderSymbol(resolved.packageName, resolved.packageVersion, resolved.symbol, guidesFile, aliasFile, options, all);
  return { output: withOrigin(output, resolved.packageName, resolved.packageVersion, resolved.origin), exitCode: 0 };
}

async function writeBareResult(result: { output: string; exitCode: 0 | 1 } | { error: string; exitCode: 1 | 3 }): Promise<void> {
  if ("error" in result) writeError(`${result.error}\n`);
  else await writeOutput(result.output);
  process.exitCode = result.exitCode;
}

export function createProgram(dataDir: string): Command {
  const program = new Command();
  // Throws instead of exiting so main.ts can map usage errors to exit 2; must precede `.command()`, since commander copies it into a subcommand only at creation.
  program.exitOverride();

  program
    .name("nest-doc")
    .description("A terminal documentation reader for NestJS.")
    .version(pkg.version, "-v, --version", "output the version number")
    .argument("[query]", "guide slug (or slug#section), concept name, package name, package.Symbol, @Decorator, or bare symbol name")
    .option("--js", "show JavaScript code samples instead of TypeScript")
    // Mutually exclusive: together they'd skip every resolution step and report a miss for any query.
    .addOption(new Option("--guide", "force guide resolution (steps 1-2 only)").conflicts("api"))
    .addOption(new Option("--api", "force package/symbol resolution (steps 3-5 only)").conflicts("guide"))
    .option("--all", "include non-public exports in a package index, and protected members of a class")
    .option("--clear-cache", "delete the extracted-symbol cache")
    .action(async (query: string | undefined, opts: { js?: boolean; guide?: boolean; api?: boolean; all?: boolean; clearCache?: boolean }) => {
      if (opts.clearCache) {
        clearCache(getCacheDir());
        return;
      }

      if (!query) {
        writeError("error: missing required argument 'query'\n");
        process.exitCode = 2;
        return;
      }

      const { guidesFile, aliasFile, warning } = loadGuideCorpus(dataDir, pkg.version);
      if (warning) writeError(warning);
      const cwd = process.cwd();
      const renderOptions = resolveRenderOptions();

      if (!opts.api) {
        const lookup = findGuideSection(query, guidesFile, aliasFile);
        if (lookup) {
          if (lookup.missingAnchor !== undefined) {
            writeError(`No section "#${lookup.missingAnchor}" in ${lookup.guide.slug}; showing the whole guide.\n`);
          }
          const guideRenderOptions = { ...renderOptions, js: opts.js === true };
          await writeOutput(renderTokens(lookup.tokens, guideRenderOptions));
          return;
        }
      }

      if (!opts.guide) {
        // package.symbol is tried first regardless of a leading "@" ("@nestjs/swagger.ApiProperty" and "common.Injectable" are the same shape); falls through, not a miss, on no match.
        const split = splitPackageSymbol(query);
        if (split) {
          const resolved = await resolvePackageSymbolsOrBundled(split.packageQuery, cwd, dataDir);

          if (resolved.status === "unusable") {
            writeError(`${resolved.message}\n`);
            process.exitCode = 3;
            return;
          }

          if (resolved.status === "found") {
            const { packageName, packageVersion, symbols } = resolved.result;
            const symbol = symbols.find((s) => s.name === split.symbolName);
            if (symbol) {
              const symbolOutput = renderSymbol(packageName, packageVersion, symbol, guidesFile, aliasFile, renderOptions, opts.all === true);
              await writeOutput(withOrigin(symbolOutput, packageName, packageVersion, resolved.result));
              return;
            }

            // The package resolved but lacks the export: a definitive miss with near matches from its own exports, unless the whole dotted query is itself a package name.
            if ((await resolvePackageSymbolsOrBundled(query, cwd, dataDir)).status !== "found") {
              const prefix = shorthandFor(packageName);
              writeMiss(
                `No export "${split.symbolName}" in ${packageName}@${packageVersion}.`,
                suggest(split.symbolName, symbols.map((s) => s.name)).map((name) => `${prefix}.${name}`),
              );
              return;
            }
          }

          // Same rule for a subpath the package doesn't export ("@nestjs/common/nope.Foo"), unless the whole query is a deep path that does resolve.
          if (resolved.status === "no-entry-point" && (await resolvePackageSymbolsOrBundled(query, cwd, dataDir)).status !== "found") {
            const miss = noEntryPointMiss(resolved);
            writeMiss(miss.headline, miss.suggestions);
            return;
          }
        }

        if (query.startsWith("@")) {
          const classified = classifyAtQuery(query);

          if (classified.kind === "invalid") {
            const suggestions = suggest(query.slice(1), Object.keys(loadNameIndex(dataDir).names));
            writeError(`"${query}" is not a valid package (needs a "/") or decorator (needs a capitalised name).\n`);
            if (suggestions.length > 0) {
              writeError("\nDid you mean?\n");
              for (const s of suggestions) writeError(`  nest-doc @${s}\n`);
            }
            process.exitCode = 2;
            return;
          }

          if (classified.kind === "package") {
            await writeIndexResult(await renderPackageIndexForQuery(query, opts.all === true, renderOptions, cwd, dataDir));
            return;
          } else {
            const bare = await renderBareSymbolQuery(classified.name, dataDir, cwd, guidesFile, aliasFile, renderOptions, opts.all === true);
            if (bare) {
              await writeBareResult(bare);
              return;
            }
          }
        } else {
          const indexResult = await renderPackageIndexForQuery(query, opts.all === true, renderOptions, cwd, dataDir);
          // A recognised shorthand (e.g. "throttler" -> "@nestjs/throttler") that isn't installed gets the helpful
          // message below; an unrecognised bare word falls through to bare-symbol lookup and the suggestions below that.
          const isUnrecognisedShorthand = "notInstalled" in indexResult && indexResult.packageName === query;
          if (!isUnrecognisedShorthand) {
            await writeIndexResult(indexResult);
            return;
          }

          const bare = await renderBareSymbolQuery(query, dataDir, cwd, guidesFile, aliasFile, renderOptions, opts.all === true);
          if (bare) {
            await writeBareResult(bare);
            return;
          }
        }
      }

      // Symbol names are only candidates when symbols were in scope for this query.
      const candidates = [...Object.keys(guidesFile.guides), ...Object.keys(aliasFile.urlToSlug)];
      if (!opts.guide) candidates.push(...Object.keys(loadNameIndex(dataDir).names));
      // Only on a miss: in a Plug'n'Play project the package may well be a dependency, just unreadable to this tool.
      const pnpRoot = opts.guide ? undefined : findPnpRoot(cwd);
      writeMiss(`No guide or symbol matches "${query}".${pnpRoot !== undefined ? `\n${pnpNote(pnpRoot)}` : ""}`, suggest(query, candidates));
    });

  program
    .command("update")
    .description("refresh the guide corpus from docs.nestjs.com (the only networked command)")
    .action(async () => {
      const result = await runUpdate(pkg.version, writeLine);
      writeLine(`Updated: ${result.guideCount} guides, ${result.aliasCount} aliases (commit ${result.sourceCommit.slice(0, 7)}), stored in ${result.dataDir}.`);
    });

  return program;
}

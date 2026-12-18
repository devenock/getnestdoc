import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SymbolRecord } from "../core/extract/types.ts";
import { own } from "../core/own.ts";
import { findPackageDir } from "../core/resolve/find-package.ts";
import { splitModuleSpecifier } from "../core/resolve/specifier.ts";
import { loadBundledPackages } from "./bundled-packages.ts";
import { resolvePackageSymbols, resolvePackageSymbolsOrBundled } from "./symbols.ts";
import type { PackageSymbols } from "./symbols.ts";

// The shape of the built bare-symbol-name index: symbol name mapped to the package(s) that export it.
export type NameIndex = {
  version: 1;
  generatedAt: string;
  names: Record<string, string[]>;
};

export function loadNameIndex(dataDir: string): NameIndex {
  const raw = readFileSync(join(dataDir, "names.json"), "utf8");
  return JSON.parse(raw) as NameIndex;
}

// Where a resolved symbol came from, when not the project's own node_modules — rendered as a note under the output.
export type SymbolOrigin = Pick<PackageSymbols, "bundled" | "globalDir" | "pnpRoot">;

function originOf(result: PackageSymbols): SymbolOrigin {
  return {
    ...(result.bundled ? { bundled: true as const } : {}),
    ...(result.globalDir !== undefined ? { globalDir: result.globalDir } : {}),
    ...(result.pnpRoot !== undefined ? { pnpRoot: result.pnpRoot } : {}),
  };
}

export type BareSymbolResolution =
  | { status: "found"; packageName: string; packageVersion: string; symbol: SymbolRecord; origin: SymbolOrigin }
  | { status: "not-installed"; packageName: string; name: string; pnpRoot?: string }
  | { status: "unusable"; message: string }
  | { status: "missing-from-installed"; packageName: string; packageVersion: string; name: string }
  | { status: "ambiguous"; packageNames: string[] }
  | { status: "not-found" };

// Fallback for names outside the shipped index — scans node_modules/@nestjs/* directly, walking up the same way findPackageDir does.
function listInstalledNestPackages(startDir: string): string[] {
  let dir = startDir;
  while (true) {
    const scopeDir = join(dir, "node_modules", "@nestjs");
    if (existsSync(scopeDir)) {
      // Symlinks count — pnpm, workspaces, and `npm link` install packages as symlinks, which a Dirent reports as not a directory.
      return readdirSync(scopeDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map((entry) => `@nestjs/${entry.name}`);
    }
    if (existsSync(join(dir, ".git"))) return [];
    const parent = dirname(dir);
    if (parent === dir) return [];
    dir = parent;
  }
}

// Skips installs at exactly the bundled version — the name index was built from it, so it already says the name isn't there — keeping a typo from cold-extracting every package.
async function scanInstalledPackagesForName(name: string, startDir: string, dataDir: string): Promise<BareSymbolResolution> {
  const candidates = listInstalledNestPackages(startDir);
  const bundled = loadBundledPackages(dataDir).packages;
  const matches: { packageName: string; packageVersion: string; symbol: SymbolRecord; origin: SymbolOrigin }[] = [];

  for (const packageName of candidates) {
    const installedVersion = findPackageDir(packageName, startDir)?.manifest.version;
    if (installedVersion !== undefined && own(bundled, packageName)?.packageVersion === installedVersion) continue;

    const resolved = await resolvePackageSymbols(packageName, startDir);
    if (resolved.status !== "found") continue;
    const symbol = resolved.result.symbols.find((s) => s.name === name);
    if (symbol) matches.push({ packageName, packageVersion: resolved.result.packageVersion, symbol, origin: originOf(resolved.result) });
  }

  if (matches.length === 0) return { status: "not-found" };
  if (matches.length > 1) return { status: "ambiguous", packageNames: matches.map((m) => m.packageName) };
  return { status: "found", ...matches[0]! };
}

// The installed owners whose installed version really exports `name` (extracting, then caching, any not yet cached).
async function installedOwnersExporting(owners: string[], name: string, startDir: string): Promise<string[]> {
  const exporting: string[] = [];
  for (const owner of owners) {
    const resolved = await resolvePackageSymbols(owner, startDir);
    if (resolved.status === "found" && resolved.result.symbols.some((s) => s.name === name)) exporting.push(owner);
  }
  return exporting;
}

// Resolves a bare symbol name to its package; `name` has already had a leading "@" stripped by the caller.
export async function resolveBareSymbol(name: string, dataDir: string, startDir: string): Promise<BareSymbolResolution> {
  const nameIndex = loadNameIndex(dataDir);
  const owners = own(nameIndex.names, name);

  if (!owners) return scanInstalledPackagesForName(name, startDir, dataDir);

  // Several packages export the name, but if exactly one is installed here, that's the one this project imports it from.
  let packageName = owners[0]!;
  if (owners.length > 1) {
    const installed = owners.filter((owner) => findPackageDir(splitModuleSpecifier(owner).packageName, startDir) !== undefined);
    if (installed.length === 0) return { status: "ambiguous", packageNames: owners };
    // Several installed: the index was built from the latest releases, so ask the installed versions themselves — platform-fastify only exports FileInterceptor from 12.3, so on an older project platform-express is the only real answer.
    const exporting = installed.length === 1 ? installed : await installedOwnersExporting(installed, name, startDir);
    if (exporting.length !== 1) return { status: "ambiguous", packageNames: exporting.length > 1 ? exporting : owners };
    packageName = exporting[0]!;
  }

  const resolved = await resolvePackageSymbolsOrBundled(packageName, startDir, dataDir);
  if (resolved.status === "not-installed") return { status: "not-installed", packageName, name, ...(resolved.pnpRoot !== undefined ? { pnpRoot: resolved.pnpRoot } : {}) };
  // Installed but unusable is a local problem to report as such, never "isn't installed".
  if (resolved.status === "unusable") return { status: "unusable", message: resolved.message };
  // The name lives in a subpath entry point the installed version doesn't have yet.
  if (resolved.status === "no-entry-point") return { status: "missing-from-installed", packageName, packageVersion: resolved.packageVersion, name };

  const symbol = resolved.result.symbols.find((s) => s.name === name);
  // The index says this package exports the name, but the installed version doesn't (older, or newer and removed).
  if (!symbol) return { status: "missing-from-installed", packageName, packageVersion: resolved.result.packageVersion, name };

  return { status: "found", packageName, packageVersion: resolved.result.packageVersion, symbol, origin: originOf(resolved.result) };
}

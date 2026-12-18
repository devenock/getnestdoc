// Release smoke test: packs the package exactly as npm would publish it, installs the tarball into a clean throwaway project, and runs real lookups through the installed binary. Networked (the tarball's own dependencies come from the registry).
//
//   node scripts/smoke-pack.ts [--keep]
//
// Catches what the in-repo tests can't: a file missing from `files`, a stale or absent dist/, a lost executable bit, a runtime dependency that only resolved because the repo's own node_modules was there.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const version = (JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string }).version;
const EXPECTED_FILES = ["LICENSE", "README.md", "data/aliases.json", "data/guides.json", "data/names.json", "data/packages.json", "dist/nest-doc.mjs", "package.json"];

const failures: string[] = [];
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}`);
  if (!ok) failures.push(label);
}

function npm(args: string[], cwd: string): string {
  const result = spawnSync("npm", args, { cwd, encoding: "utf8", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} exited ${result.status}:\n${result.stderr}`);
  return result.stdout;
}

const root = mkdtempSync(join(tmpdir(), "getnestdoc-smoke-"));
try {
  // prepack builds dist/ first, so this also proves a clean pack never ships a stale or missing bundle.
  const [packed] = JSON.parse(npm(["pack", "--json", "--pack-destination", root], REPO)) as { filename: string; files: { path: string }[]; size: number }[];
  const files = packed!.files.map((f) => f.path.replaceAll("\\", "/")).sort();
  check(JSON.stringify(files) === JSON.stringify(EXPECTED_FILES), `tarball contains exactly ${EXPECTED_FILES.join(", ")} (got ${files.join(", ")})`);
  console.log(`      packed size ${(packed!.size / 1024).toFixed(0)} KB`);

  const project = join(root, "project");
  mkdirSync(join(project, ".git"), { recursive: true });
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "smoke", version: "1.0.0", private: true }));
  npm(["install", "--no-audit", "--no-fund", join(root, packed!.filename)], project);
  // A real Nest install, from the committed fixtures so the smoke test doesn't depend on which @nestjs/common is latest.
  cpSync(join(REPO, "test", "fixtures", "node_modules", "@nestjs", "common"), join(project, "node_modules", "@nestjs", "common"), { recursive: true });

  const installed = join(project, "node_modules", "getnestdoc", "dist", "nest-doc.mjs");
  if (process.platform !== "win32") check((statSync(installed).mode & 0o111) !== 0, "installed binary is executable");
  check(statSync(join(project, "node_modules", ".bin", process.platform === "win32" ? "nest-doc.cmd" : "nest-doc")).isFile(), "npm linked the nest-doc bin");

  const env = { ...process.env, XDG_CACHE_HOME: join(root, "cache"), XDG_DATA_HOME: join(root, "data"), NO_COLOR: "1" };
  const run = (args: string[]) => spawnSync(process.execPath, [installed, ...args], { cwd: project, encoding: "utf8", env });

  const v = run(["--version"]);
  check(v.status === 0 && v.stdout.trim() === version, `nest-doc --version prints ${version}`);
  const guide = run(["interceptors"]);
  check(guide.status === 0 && guide.stdout.startsWith("Interceptors"), "guide lookup (bundled corpus)");
  const cold = run(["common.Injectable"]);
  check(cold.status === 0 && cold.stdout.startsWith("@nestjs/common@12.0.1"), "symbol lookup against the project's node_modules (cold: loads the installed typescript)");
  const warm = run(["common.Injectable"]);
  check(warm.status === 0 && warm.stdout === cold.stdout, "symbol lookup again (cached)");
  const bundled = run(["throttler.Throttle"]);
  check(bundled.status === 0 && /bundled reference docs for @nestjs\/throttler@/.test(bundled.stdout), "bundled fallback for a package that isn't installed");
  const miss = run(["intercepters"]);
  check(miss.status === 1 && /Did you mean\?\n {2}nest-doc interceptors/.test(miss.stderr), "miss suggests the near match, exit 1");
} catch (err) {
  failures.push(String(err));
  console.error(err);
} finally {
  if (process.argv.includes("--keep")) console.log(`kept ${root}`);
  else rmSync(root, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} smoke check(s) failed`);
  process.exit(1);
}
console.log("\nOK — the packed tarball installs and works in a clean project.");

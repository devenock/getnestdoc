import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pkg from "../../package.json" with { type: "json" };
import { isolatedEnv } from "../helpers/env.ts";

const BIN = fileURLToPath(new URL("../../dist/nest-doc.mjs", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

function scratch(body: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "getnestdoc-reliability-"));
  try {
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Regression: a truncated guides.json in the per-user data directory crashed every command, symbol lookups included, with a stack trace (exit 4) until the user found and deleted it.
test("an unreadable or wrongly-shaped updated corpus falls back to the bundled guides with a warning", () => {
  scratch((root) => {
    const userDir = join(root, "getnestdoc", pkg.version);
    mkdirSync(userDir, { recursive: true });
    for (const [guides, aliases] of [
      ['{"trunc', "{}"],
      ['{"version":1,"guides":{"x":{}}}', '{"version":1,"urlToSlug":{}}'],
      ['{"version":2,"guides":{}}', '{"version":1,"urlToSlug":{}}'],
    ]) {
      writeFileSync(join(userDir, "guides.json"), guides!);
      writeFileSync(join(userDir, "aliases.json"), aliases!);
      const result = spawnSync(process.execPath, [BIN, "interceptors"], { encoding: "utf8", env: { ...isolatedEnv(), XDG_DATA_HOME: root } });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /^Interceptors/);
      assert.match(result.stderr, /updated guide corpus in .* is unreadable; using the bundled guides\. Run `nest-doc update`/);
      assert.ok(!result.stderr.includes("    at "), "no stack trace");
    }
  });
});

// Regression: an offline `nest-doc update` printed a raw TypeError with a full stack and nothing actionable.
test("nest-doc update with no network prints one actionable line, no stack trace, and exits 4", () => {
  scratch((root) => {
    const preload = join(root, "offline.mjs");
    writeFileSync(preload, `globalThis.fetch = async () => { throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND api.github.com") }); };\n`);
    // --import takes a URL: a bare "D:\\..." path is rejected on Windows before the CLI even runs.
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, BIN, "update"], { encoding: "utf8", env: { ...isolatedEnv(), XDG_DATA_HOME: join(root, "data") } });
    assert.equal(result.status, 4);
    assert.match(result.stderr, /^nest-doc: could not reach GitHub to look up the latest docs commit: failed \(getaddrinfo ENOTFOUND api\.github\.com\)\. Check your network connection/);
    assert.match(result.stderr, /existing guides are unchanged/);
    assert.ok(!result.stderr.includes("    at "), "no stack trace");
  });
});

// A copy of the CLI "installed" in <root>/global/node_modules/getnestdoc, so that directory is its global root, plus a package only installed there.
function withGlobalInstall(body: (root: string, bin: string, project: string) => void): void {
  scratch((root) => {
    const install = join(root, "global", "node_modules", "getnestdoc");
    mkdirSync(join(install, "dist"), { recursive: true });
    cpSync(BIN, join(install, "dist", "nest-doc.mjs"));
    cpSync(join(REPO_ROOT, "data"), join(install, "data"), { recursive: true });
    cpSync(join(REPO_ROOT, "package.json"), join(install, "package.json"));
    // A real global install has its runtime dependencies beside it.
    symlinkSync(join(REPO_ROOT, "node_modules", "typescript"), join(root, "global", "node_modules", "typescript"), "junction");
    const globalPkg = join(root, "global", "node_modules", "only-global");
    mkdirSync(globalPkg, { recursive: true });
    writeFileSync(join(globalPkg, "package.json"), JSON.stringify({ name: "only-global", version: "2.0.0", types: "index.d.ts" }));
    writeFileSync(join(globalPkg, "index.d.ts"), "/** From the global install. */\nexport declare function g(): void;\n");
    const project = join(root, "project");
    mkdirSync(join(project, ".git"), { recursive: true });
    body(root, join(install, "dist", "nest-doc.mjs"), project);
  });
}

// Regression: a package found only in a global root rendered exactly like the project's own install, silently breaking the "the version you have installed" guarantee.
test("a package found only in a global root says so", () => {
  withGlobalInstall((root, bin, project) => {
    const result = spawnSync(process.execPath, [bin, "only-global.g"], { encoding: "utf8", cwd: project, env: isolatedEnv({ XDG_CACHE_HOME: join(root, "cache") }) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^only-global@2\.0\.0/);
    assert.match(result.stdout, /\(from the global install in .*global[/\\]node_modules — not found in this project's node_modules\)\n$/);
  });
});

// Regression: in a Yarn Plug'n'Play project (no node_modules) a lookup silently showed some other install's version.
test("in a Yarn Plug'n'Play project a global install isn't passed off as the project's, and the miss explains PnP", () => {
  withGlobalInstall((root, bin, project) => {
    writeFileSync(join(project, ".pnp.cjs"), "");
    const env = isolatedEnv({ XDG_CACHE_HOME: join(root, "cache") });

    // A scoped third-party name reports "not installed" with the PnP explanation, rather than the global install's docs.
    mkdirSync(join(root, "global", "node_modules", "@acme", "lib"), { recursive: true });
    writeFileSync(join(root, "global", "node_modules", "@acme", "lib", "package.json"), JSON.stringify({ name: "@acme/lib", version: "1.0.0", types: "index.d.ts" }));
    writeFileSync(join(root, "global", "node_modules", "@acme", "lib", "index.d.ts"), "export declare const x: 1;\n");
    const scoped = spawnSync(process.execPath, [bin, "@acme/lib"], { encoding: "utf8", cwd: project, env });
    assert.equal(scoped.status, 0, scoped.stderr);
    assert.match(scoped.stdout, /"@acme\/lib" isn't installed here/);
    assert.match(scoped.stdout, /is a Yarn Plug'n'Play project.*nodeLinker: node-modules/);

    // A bare third-party word stays a miss (exit 1), but the miss names PnP as the likely reason.
    const bare = spawnSync(process.execPath, [bin, "only-global"], { encoding: "utf8", cwd: project, env });
    assert.equal(bare.status, 1);
    assert.match(bare.stderr, /No guide or symbol matches "only-global"\.\n.*is a Yarn Plug'n'Play project/);

    const official = spawnSync(process.execPath, [bin, "common.Injectable"], { encoding: "utf8", cwd: project, env });
    assert.equal(official.status, 0, official.stderr);
    assert.match(official.stdout, /bundled reference docs for @nestjs\/common@/);
    assert.match(official.stdout, /is a Yarn Plug'n'Play project/);
  });
});

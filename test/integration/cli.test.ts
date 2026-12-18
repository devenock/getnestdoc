import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pkg from "../../package.json" with { type: "json" };

const BIN = fileURLToPath(new URL("../../dist/nest-doc.mjs", import.meta.url));

test("dist/nest-doc.mjs exists (run `npm run build` first)", () => {
  assert.ok(existsSync(BIN), `${BIN} does not exist`);
});

test("nest-doc --version prints the package version and exits 0", () => {
  const result = spawnSync(process.execPath, [BIN, "--version"], { encoding: "utf8" });

  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), pkg.version);
});

test("nest-doc --help prints usage and exits 0", () => {
  const result = spawnSync(process.execPath, [BIN, "--help"], { encoding: "utf8" });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: nest-doc/);
});

test("nest-doc -v is a shorthand for --version", () => {
  const result = spawnSync(process.execPath, [BIN, "-v"], { encoding: "utf8" });

  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), pkg.version);
});

test("nest-doc --version resolves from an unrelated working directory", () => {
  const result = spawnSync(process.execPath, [BIN, "--version"], {
    encoding: "utf8",
    cwd: tmpdir(), // "/tmp" doesn't exist on Windows
  });

  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), pkg.version);
});

test("--help explains the query forms with runnable examples, without internal jargon", () => {
  const result = spawnSync(process.execPath, [BIN, "--help"], { encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Examples:\n {2}nest-doc interceptors/);
  assert.match(result.stdout, /nest-doc common\.Injectable/);
  assert.doesNotMatch(result.stdout, /steps \d/);
});

test("nest-doc with no query shows usage on stderr and exits 2", () => {
  const result = spawnSync(process.execPath, [BIN], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^error: missing required argument 'query'\n\nUsage: nest-doc/);
});

test("--clear-cache confirms what it cleared, and rejects a query instead of silently ignoring it", () => {
  const cache = mkdtempSync(join(tmpdir(), "getnestdoc-clear-cache-"));
  try {
    writeFileSync(join(cache, "marker"), "");
    const env = { ...process.env, XDG_CACHE_HOME: cache };
    const ok = spawnSync(process.execPath, [BIN, "--clear-cache"], { encoding: "utf8", env });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /^Cleared the symbol cache \(.*getnestdoc\)\.\n$/);
    const withQuery = spawnSync(process.execPath, [BIN, "--clear-cache", "interceptors"], { encoding: "utf8", env });
    assert.equal(withQuery.status, 2);
    assert.match(withQuery.stderr, /--clear-cache doesn't take a query/);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

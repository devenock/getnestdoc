import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractPackage } from "../src/core/extract/barrels.ts";
import { hasUnsafeChars, sanitizeExtractedText, terminalSafe } from "../src/core/extract/sanitize.ts";
import { listEntryPoints } from "../src/core/resolve/entry-types.ts";
import { findPackageDir } from "../src/core/resolve/find-package.ts";
import { isolatedEnv } from "./helpers/env.ts";

const BIN = fileURLToPath(new URL("../dist/nest-doc.mjs", import.meta.url));

const ESC = "\x1b";
const BEL = "\x07";
// OSC 52 asks the terminal to write the clipboard — the payload a malicious package would actually use.
const OSC52 = `${ESC}]52;c;${Buffer.from("rm -rf ~").toString("base64")}${BEL}`;
// The same request with 8-bit C1 controls (OSC U+009D, ST U+009C), honoured by some terminals in UTF-8 mode.
const C1_OSC52 = "\u009d52;c;cHduZWQ=\u009c";
const RLO = "‮";

// Every byte a terminal could act on, other than the plain newline/tab the renderer uses.
// eslint-disable-next-line no-control-regex -- detecting control bytes is the point
const DANGEROUS = /[\x00-\x08\x0B-\x1F\x7F-\x9F‪-‮⁦-⁩]/;

function withProject(files: Record<string, string>, body: (dir: string) => void | Promise<void>): Promise<void> | void {
  const root = mkdtempSync(join(tmpdir(), "getnestdoc-security-"));
  mkdirSync(join(root, ".git"));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  try {
    const result = body(root);
    if (result instanceof Promise) return result.finally(cleanup);
    cleanup();
  } catch (err) {
    cleanup();
    throw err;
  }
}

function run(args: string[], cwd: string) {
  const cache = mkdtempSync(join(tmpdir(), "getnestdoc-security-cache-"));
  try {
    return spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", cwd, env: isolatedEnv({ XDG_CACHE_HOME: cache }) });
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
}

test("terminalSafe keeps the tool's own SGR colour codes and strips every other escape, C1 control, and bidi override", () => {
  const ours = `${ESC}[1;36mHeading${ESC}[0m`;
  assert.equal(terminalSafe(`${ours} a${OSC52}b ${C1_OSC52} ${RLO}x\tok\n`), `${ours} a]52;c;cm0gLXJmIH4=b 52;c;cHduZWQ= x\tok\n`);
  assert.ok(!DANGEROUS.test(terminalSafe(`${OSC52}${C1_OSC52}${RLO}⁦\r\x9b31m`)));
});

test("sanitizeExtractedText strips C1 controls and bidi overrides, not just C0 bytes", () => {
  assert.equal(sanitizeExtractedText(`a${C1_OSC52}b${RLO}c⁧d\x9b`), "a52;c;cHduZWQ=bcd");
  assert.equal(sanitizeExtractedText("plain\ttext\nkept"), "plain\ttext\nkept");
  assert.ok(hasUnsafeChars(`x${ESC}`) && hasUnsafeChars(`x${RLO}`) && !hasUnsafeChars("@nestjs/common"));
});

test("C1 and bidi controls in JSDoc never reach the extracted SymbolRecord", () =>
  withProject({ "pkg/index.d.ts": `/** hi ${C1_OSC52} there ${RLO}evil */\nexport declare function f(): void;\n` }, async (dir) => {
    const [record] = await extractPackage(join(dir, "pkg/index.d.ts"), join(dir, "pkg"));
    assert.ok(record);
    assert.ok(!DANGEROUS.test(JSON.stringify(record)), "no C1/bidi bytes survive extraction");
  }));

test("an exports-map key carrying escape bytes is never listed as an entry point", () => {
  const manifest = { exports: { ".": "./index.js", "./ok": "./ok.js", [`./a${OSC52}`]: "./index.js", [`./b${C1_OSC52}`]: "./index.js", [`./c${RLO}`]: "./index.js" } };
  assert.deepEqual(listEntryPoints(manifest), ["ok"]);
});

test("package.json version has escape bytes stripped, and an escape-bearing types path is treated as absent", () =>
  withProject(
    {
      "node_modules/evil/package.json": JSON.stringify({ name: "evil", version: `1.0.0${OSC52}`, types: `index${ESC}.d.ts` }),
      "node_modules/evil/index.d.ts": "export declare const x: 1;\n",
    },
    (dir) => {
      const found = findPackageDir("evil", dir);
      assert.equal(found?.manifest.version, "1.0.0]52;c;cm0gLXJmIH4=");
      assert.equal(found?.manifest.types, undefined);
    },
  ));

test("no package.json field or JSDoc text can put a terminal escape in the CLI's stdout or stderr", () =>
  withProject(
    {
      "node_modules/evil-exports/package.json": JSON.stringify({ name: "evil-exports", version: "1.0.0", exports: { ".": "./index.js", [`./a${OSC52}`]: "./index.js" } }),
      "node_modules/evil-exports/index.d.ts": "/** ok */\nexport declare function f(): void;\n",
      "node_modules/evil-version/package.json": JSON.stringify({ name: "evil-version", version: `1.0.0${OSC52}${C1_OSC52}`, types: "index.d.ts" }),
      "node_modules/evil-version/index.d.ts": `/** doc ${C1_OSC52}${RLO} */\nexport declare function f(): void;\n`,
    },
    (dir) => {
      for (const args of [["evil-exports"], ["evil-exports/zzz"], ["evil-version"], ["evil-version.f"], ["evil-version.nope"]]) {
        const result = run(args, dir);
        assert.ok(!DANGEROUS.test(result.stdout) && !result.stdout.includes(ESC), `stdout of nest-doc ${args.join(" ")} is clean`);
        assert.ok(!DANGEROUS.test(result.stderr) && !result.stderr.includes(ESC), `stderr of nest-doc ${args.join(" ")} is clean`);
      }
    },
  ));

test("a crafted 20,000-file re-export chain extracts instead of overflowing the call stack", () => {
  const files: Record<string, string> = {};
  const depth = 20_000;
  for (let i = 0; i < depth; i++) files[`pkg/f${i}.d.ts`] = i < depth - 1 ? `export * from "./f${i + 1}.js";\n` : "export declare const end: 1;\n";
  return withProject(files, async (dir) => {
    const records = await extractPackage(join(dir, "pkg/f0.d.ts"), join(dir, "pkg"));
    assert.deepEqual(records.map((r) => r.name), ["end"]);
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractPackage } from "../src/core/extract/barrels.ts";
import type { SymbolRecord } from "../src/core/extract/types.ts";
import { docBlocks } from "../src/nest/doc-text.ts";
import { loadAliases } from "../src/nest/aliases.ts";
import { guideSlugsOf, loadGuides } from "../src/nest/guides/index.ts";
import { renderSymbol } from "../src/nest/render-symbol.ts";

const REPO_DATA = fileURLToPath(new URL("../data", import.meta.url));
const FIXTURES = fileURLToPath(new URL("./fixtures/node_modules/@nestjs", import.meta.url));
const guidesFile = loadGuides(REPO_DATA);
const aliasFile = loadAliases(REPO_DATA);
const guideSlugs = guideSlugsOf(guidesFile);
const plain = { width: 80, color: false };

async function extract(source: string): Promise<SymbolRecord[]> {
  const root = mkdtempSync(join(tmpdir(), "getnestdoc-members-test-"));
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "index.d.ts"), source);
    return await extractPackage(join(root, "index.d.ts"), root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const OPTIONS_SOURCE = `/**
 * Options for the thing.
 * @publicApi
 */
export interface ThingOptions extends BaseOptions {
    plain?: boolean;
    /**
     * How long to wait.
     *
     * @remarks Measured in milliseconds.
     * @default 1_000
     */
    timeout?: number;
    /** @deprecated use timeout */
    wait?: number;
}
export declare class Thing implements Base {
    private readonly secret;
    #hidden;
    protected guard: boolean;
    static create(): Thing;
    constructor(options?: ThingOptions);
    /** Runs it. */
    run(): void;
    run(times: number): void;
    get size(): number;
    set size(value: number);
    protected internal(): void;
}
export declare class Empty {
}
`;

test("a class or interface keeps only its head as the signature; its non-private members are extracted one each, with their JSDoc", async () => {
  const records = await extract(OPTIONS_SOURCE);
  const options = records.find((r) => r.name === "ThingOptions")!;
  assert.equal(options.signature, "export interface ThingOptions extends BaseOptions");
  assert.deepEqual(options.members!.map((m) => [m.kind, m.name, m.signature]), [
    ["property", "plain", "plain?: boolean"],
    ["property", "timeout", "timeout?: number"],
    ["property", "wait", "wait?: number"],
  ]);
  const timeout = options.members![1]!;
  assert.equal(timeout.doc, "How long to wait.");
  assert.deepEqual(timeout.tags.map((t) => t.name), ["remarks", "default"]);

  const thing = records.find((r) => r.name === "Thing")!;
  assert.equal(thing.signature, "export declare class Thing implements Base");
  assert.deepEqual(thing.members!.map((m) => [m.kind, m.name]), [
    ["property", "guard"],
    ["method", "create"],
    ["constructor", "constructor"],
    ["method", "run"],
    ["accessor", "size"],
    ["method", "internal"],
  ], "private and #private members are dropped; overloads and a get/set pair each merge into one");
  const run = thing.members!.find((m) => m.name === "run")!;
  assert.equal(run.signature, "run(): void\nrun(times: number): void");
  assert.equal(run.doc, "Runs it.");
  assert.equal(thing.members!.find((m) => m.name === "size")!.signature, "get size(): number\nset size(value: number)");
});

test("an empty class keeps its full text and carries no members", async () => {
  const empty = (await extract(OPTIONS_SOURCE)).find((r) => r.name === "Empty")!;
  assert.equal(empty.signature, "export declare class Empty { }");
  assert.equal(empty.members, undefined);
});

test("members render one per line with docs, remarks, and default; protected members appear only with --all", async () => {
  const records = await extract(OPTIONS_SOURCE);
  const options = renderSymbol("pkg", "1.0.0", records.find((r) => r.name === "ThingOptions")!, guideSlugs, aliasFile, plain);
  assert.match(options, /^interface ThingOptions extends BaseOptions$/m);
  assert.match(options, /^ {2}Members\n {4}plain\?: boolean\n\n {4}timeout\?: number\n {8}How long to wait\.\n\n {8}Measured in milliseconds\.\n {8}Default: 1_000\n\n {4}wait\?: number\n {8}Deprecated: use timeout$/m);

  const thing = records.find((r) => r.name === "Thing")!;
  const publicOnly = renderSymbol("pkg", "1.0.0", thing, guideSlugs, aliasFile, plain);
  assert.doesNotMatch(publicOnly, /guard|internal|secret|#hidden/);
  assert.match(publicOnly, /\(2 protected members not shown; --all lists them\)/);
  assert.match(publicOnly, /^ {4}static create\(\): Thing$/m);
  const all = renderSymbol("pkg", "1.0.0", thing, guideSlugs, aliasFile, plain, true);
  assert.match(all, /^ {4}protected guard: boolean$/m);
  assert.match(all, /^ {4}protected internal\(\): void$/m);
  assert.doesNotMatch(all, /not shown/);
});

test("a symbol whose only docs are on its members doesn't claim to have no documentation", async () => {
  const records = await extract(`export interface Opts {\n    /** Documented. */\n    a?: string;\n}\nexport interface Bare {\n    a?: string;\n}\n`);
  assert.doesNotMatch(renderSymbol("pkg", "1.0.0", records.find((r) => r.name === "Opts")!, guideSlugs, aliasFile, plain), /No documentation available/);
  assert.match(renderSymbol("pkg", "1.0.0", records.find((r) => r.name === "Bare")!, guideSlugs, aliasFile, plain), /No documentation available/);
});

// Regression: a class "signature" was the whole body flattened into one wrapped paragraph — about 30 lines for ValidationPipe, private members included.
test("@nestjs/common@12.0.1: ValidationPipe renders its head and public members, not its flattened body", async () => {
  const records = await extractPackage(join(FIXTURES, "common", "index.d.ts"), join(FIXTURES, "common"));
  assert.equal(records.length, 206, "member extraction never changes the export count");
  const pipe = records.find((r) => r.name === "ValidationPipe")!;
  assert.equal(pipe.signature, "export declare class ValidationPipe implements PipeTransform");
  const out = renderSymbol("@nestjs/common", "12.0.1", pipe, guideSlugs, aliasFile, plain);
  assert.match(out, /^ {4}transform\(value: unknown, metadata: ArgumentMetadata\): Promise<any>$/m);
  assert.doesNotMatch(out, /^ {4}protected /m, "no protected member signature");
  assert.match(out, /protected members not shown; --all lists them/);
  assert.ok(out.split("\n").every((line) => line.length <= 80 || !line.includes(" ")), "every wrappable line fits the width");
});

test("markdown headings in JSDoc are their own block, never literal ### text", () => {
  assert.deepEqual(docBlocks("Intro.\n\n### Specifying an entry module\n\nPass the module."), [
    { kind: "paragraph", text: "Intro." },
    { kind: "heading", text: "Specifying an entry module" },
    { kind: "paragraph", text: "Pass the module." },
  ]);
  assert.deepEqual(docBlocks("```\n# not a heading\n```"), [{ kind: "code", code: "# not a heading" }]);
});

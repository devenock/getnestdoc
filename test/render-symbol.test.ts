import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { findPackageDir } from "../src/core/resolve/find-package.ts";
import { resolveEntryTypes } from "../src/core/resolve/entry-types.ts";
import { extractPackage } from "../src/core/extract/barrels.ts";
import { renderSymbol } from "../src/nest/render-symbol.ts";
import { renderPackageIndex } from "../src/nest/render-package-index.ts";
import { findGuide, guideSlugsOf, loadGuides, resolveSeeUrl } from "../src/nest/guides/index.ts";
import { loadAliases } from "../src/nest/aliases.ts";
import { visibleLength } from "../src/core/render/ansi.ts";
import type { SymbolRecord } from "../src/core/extract/types.ts";

const FIXTURES_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const REPO_DATA = fileURLToPath(new URL("../data", import.meta.url));

async function extract(name: string): Promise<{ symbols: SymbolRecord[]; version: string }> {
  const found = findPackageDir(name, FIXTURES_ROOT);
  assert.ok(found, `${name} fixture not found`);
  const entry = resolveEntryTypes(found);
  assert.ok(entry.found, `${name}: no entry resolved`);
  return { symbols: await extractPackage(entry.entryFile, entry.packageRoot), version: found.manifest.version ?? "0.0.0" };
}

const guidesFile = loadGuides(REPO_DATA);
const aliasFile = loadAliases(REPO_DATA);
const guideSlugs = guideSlugsOf(guidesFile);

// Real bug caught here during Phase 8 (not a hypothetical): SymbolRecord.signature
// for classes/interfaces with documented members carried the members' own JSDoc
// verbatim (node.getText() includes a node's *entire* span, not just its own
// leading comment) — BadGatewayException's signature was 1301 chars before the
// fix, ~140 after. No rendered line, at any real width, should ever exceed it —
// this is the same invariant test/render.test.ts already enforces for guides.
test("no rendered line (symbol detail or package index) exceeds the configured width, across common/core/swagger", async () => {
  const { symbols: common, version: commonV } = await extract("@nestjs/common");
  const { symbols: core, version: coreV } = await extract("@nestjs/core");
  const { symbols: swagger, version: swaggerV } = await extract("@nestjs/swagger");

  for (const width of [80, 100, 120]) {
    const options = { width, color: false };

    for (const [packageName, packageVersion, symbols] of [
      ["@nestjs/common", commonV, common],
      ["@nestjs/core", coreV, core],
      ["@nestjs/swagger", swaggerV, swagger],
    ] as const) {
      const indexOutput = renderPackageIndex(packageName, packageVersion, symbols, false, options);
      for (const line of indexOutput.split("\n")) {
        assert.ok(visibleLength(line) <= width, `package index for ${packageName} at width ${width}: line exceeds budget: ${line}`);
      }

      for (const symbol of symbols) {
        const detail = renderSymbol(packageName, packageVersion, symbol, guideSlugs, aliasFile, options);
        for (const line of detail.split("\n")) {
          assert.ok(visibleLength(line) <= width, `${packageName}.${symbol.name} at width ${width}: line exceeds budget: ${line}`);
        }
      }
    }
  }
});

test("resolveSeeUrl resolves real docs.nestjs.com URLs through the alias table, ignores external links", () => {
  assert.equal(resolveSeeUrl("https://docs.nestjs.com/providers", guideSlugs, aliasFile), "providers");
  assert.equal(resolveSeeUrl("https://docs.nestjs.com/controllers#routing", guideSlugs, aliasFile), "controllers");
  assert.equal(resolveSeeUrl("https://docs.nestjs.com/fundamentals/custom-providers", guideSlugs, aliasFile), "fundamentals/custom-providers");
  assert.equal(resolveSeeUrl("https://github.com/typestack/class-validator", guideSlugs, aliasFile), undefined);
});

test('findGuide resolves "Module" to the modules guide by default (curated singular alias + case fold)', () => {
  const guide = findGuide("Module", guidesFile, aliasFile);
  assert.ok(guide);
  assert.equal(guide.slug, "modules");
});

test("the DECORATORS bucket heuristic sorts real decorators and non-decorators correctly", async () => {
  const { symbols, version } = await extract("@nestjs/common");
  const output = renderPackageIndex("@nestjs/common", version, symbols, true, { width: 100, color: false });

  const decoratorsSection = output.slice(output.indexOf("DECORATORS"), output.indexOf("CLASSES"));
  assert.match(decoratorsSection, /^ {2}Injectable\b/m, "Injectable (function returning ClassDecorator) should be in DECORATORS");
  assert.match(decoratorsSection, /^ {2}SetMetadata\b/m, "SetMetadata (const returning CustomDecorator) should be in DECORATORS");

  const interfacesSection = output.slice(output.indexOf("INTERFACES"));
  assert.match(interfacesSection, /^ {2}CanActivate\b/m, "CanActivate (interface, not a decorator) should be in INTERFACES");
});

test("an undocumented symbol's detail view shows the fallback line, never a blank doc section", async () => {
  const { symbols, version } = await extract("@nestjs/swagger");
  const apiProperty = symbols.find((s) => s.name === "ApiProperty");
  assert.ok(apiProperty);
  assert.equal(apiProperty.doc, "");

  const output = renderSymbol("@nestjs/swagger", version, apiProperty, guideSlugs, aliasFile, { width: 100, color: false });
  assert.match(output, /No documentation available/);
});

test("an overloaded symbol renders one signature per overload, continuations indented so overloads stay distinct", async () => {
  const { symbols, version } = await extract("@nestjs/common");
  const body = symbols.find((s) => s.name === "Body")!;
  const output = renderSymbol("@nestjs/common", version, body, guideSlugs, aliasFile, { width: 80, color: false });
  const signatureLines = output.split("\n").filter((line) => line.startsWith("function Body("));
  assert.equal(signatureLines.length, 5);
  assert.ok(output.includes("function Body(): ParameterDecorator\n"));
  for (const line of output.split("\n")) assert.ok(line.length <= 80, `line exceeds width: ${line}`);
});

// plainText() flattened the whole doc into one paragraph: separate paragraphs merged, bullet lists ran into prose,
// and a ```typescript fence became "For example: typescript async create(...)" (14 bundled symbols carry one).
test("a symbol's doc keeps its paragraphs, bullet lists, and code examples (SPEC.md §4.1)", async () => {
  const { symbols, version } = await extract("@nestjs/common");
  const render = (name: string) => renderSymbol("@nestjs/common", version, symbols.find((s) => s.name === name)!, guideSlugs, aliasFile, { width: 100, color: false });

  const injectable = render("Injectable");
  assert.match(injectable, /built-in Dependency Injection \(DI\) system\.\n\n {4}When injecting a provider/, "paragraphs stay separate");
  assert.match(injectable, /\n {4}• defining the provider in the same module scope\n/, "list items are bulleted");
  assert.match(injectable, /\n {4}• exporting the provider from one module scope and importing that module into the module scope\n {6}of the class/, "a wrapped item hangs under its text");

  const body = render("Body");
  assert.match(body, /\n {4}For example:\n\n {8}async create\(@Body\(\) createDto: CreateCatDto\)\n/, "the fence renders as an indented code block");
  assert.doesNotMatch(body, /```|typescript async/, "no fence markers or language tag leak into prose");
});

test("the package index summary is the first prose sentence, never a code example", async () => {
  const { docBlocks, firstSentence } = await import("../src/nest/doc-text.ts");
  assert.equal(firstSentence("```ts\nconst x = 1;\n```\nDoes the thing. More."), "Does the thing.");
  assert.deepEqual(docBlocks("One\ntwo.\n\n- a\n  b\n- c\nAfter.\n```ts\n  x();\n```"), [
    { kind: "paragraph", text: "One two." },
    { kind: "list", items: ["a b", "c"] },
    { kind: "paragraph", text: "After." },
    { kind: "code", code: "x();" },
  ]);
});

// Width is floored at 40 (ARCHITECTURE.md §7), and at 40 the package index padded every row to its bucket's longest
// name and the fixed "No documentation" line didn't wrap — 2314 over-width lines across the bundled scope. Only a
// single unbreakable token (an identifier or a runnable `nest-doc …` command) may still exceed it.
test("at the minimum width of 40, every over-width line is one unbreakable identifier or command", async () => {
  const { loadBundledPackages } = await import("../src/nest/bundled-packages.ts");
  const packages = loadBundledPackages(REPO_DATA).packages;
  const width = 40;
  const offenders: string[] = [];
  for (const [name, entry] of Object.entries(packages)) {
    const outputs = [renderPackageIndex(name, entry.packageVersion, entry.symbols, true, { width, color: false })];
    for (const symbol of entry.symbols) outputs.push(renderSymbol(name, entry.packageVersion, symbol, guideSlugs, aliasFile, { width, color: false }));
    for (const line of outputs.flatMap((o) => o.split("\n"))) {
      if (line.length <= width) continue;
      const token = line.trim();
      if (!/^\S+$/.test(token) && !/^nest-doc (--all )?\S+$/.test(token)) offenders.push(`${name}: ${JSON.stringify(line)}`);
    }
  }
  assert.deepEqual(offenders.slice(0, 5), [], `${offenders.length} wrappable lines exceed ${width}`);
});

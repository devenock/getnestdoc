import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findGuideSlug, guideSlugsOf, loadGuides } from "../src/nest/guides/index.ts";
import { loadAliases } from "../src/nest/aliases.ts";
import { loadGuideCorpus } from "../src/nest/update.ts";

const REPO_DATA = fileURLToPath(new URL("../data", import.meta.url));

// The packaged corpus is 11 MB. A symbol lookup decides "not a guide" from aliases.json's slug list alone; a stale
// list would hide a real guide (or claim one that isn't there), so it must match guides.json exactly.
test("the shipped slug index lists exactly the guides in guides.json", () => {
  const aliasFile = loadAliases(REPO_DATA);
  assert.ok(Array.isArray(aliasFile.slugs), "data/aliases.json has a slugs list (npm run build:aliases writes it)");
  assert.deepEqual(aliasFile.slugs, Object.keys(loadGuides(REPO_DATA).guides).sort());
});

test("index-level lookup agrees with the full corpus on slugs, aliases, case, and misses", () => {
  const aliasFile = loadAliases(REPO_DATA);
  const slugs = guideSlugsOf(loadGuides(REPO_DATA));
  assert.equal(findGuideSlug("interceptors", slugs, aliasFile), "interceptors");
  assert.equal(findGuideSlug("providers", slugs, aliasFile), "components");
  assert.equal(findGuideSlug("Interceptors", slugs, aliasFile), "interceptors");
  assert.equal(findGuideSlug("module", slugs, aliasFile), "modules");
  assert.equal(findGuideSlug("common.Injectable", slugs, aliasFile), undefined);
  assert.equal(findGuideSlug("constructor", slugs, aliasFile), undefined, "no prototype member is a guide");
});

// Proof the symbol path never parses guides.json: with an unparseable guides.json, the packaged corpus still loads,
// and only asking for the guides themselves fails.
test("the packaged corpus parses guides.json only when a guide is actually shown", () => {
  const dir = mkdtempSync(join(tmpdir(), "getnestdoc-guide-index-"));
  const previous = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = join(dir, "no-user-corpus");
  try {
    copyFileSync(join(REPO_DATA, "aliases.json"), join(dir, "aliases.json"));
    writeFileSync(join(dir, "guides.json"), "not json");
    const corpus = loadGuideCorpus(dir, "0.0.0-test");
    assert.ok(corpus.guideSlugs.has("interceptors"));
    assert.throws(() => corpus.guides(), SyntaxError);

    // Without a slug list (an older alias file), the corpus is loaded eagerly as before.
    const aliases = JSON.parse(readFileSync(join(REPO_DATA, "aliases.json"), "utf8")) as { slugs?: string[] };
    delete aliases.slugs;
    writeFileSync(join(dir, "aliases.json"), JSON.stringify(aliases));
    assert.throws(() => loadGuideCorpus(dir, "0.0.0-test"), SyntaxError);
  } finally {
    if (previous === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

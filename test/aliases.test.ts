import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { toPosixPath } from "../src/core/posix-path.ts";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { marked } from "marked";
import { buildUrlToSlug, carryForwardAliases } from "../src/nest/update/aliases-transform.ts";
import { transformMarkdown } from "../src/nest/update/guides-transform.ts";
import { rewriteInternalLinks } from "../src/nest/update/rewrite-links.ts";
import type { GuideToken } from "../scripts/lib/guides-types.ts";

const CONTENT_ROOT = fileURLToPath(new URL("./fixtures/docs-snapshot/content", import.meta.url));
const ROUTES_ROOT = fileURLToPath(new URL("./fixtures/docs-snapshot/routes/src/app", import.meta.url));
const APP_ROUTES_PATH = join(ROUTES_ROOT, "app.routes.ts");
const PAGES_ROOT = join(ROUTES_ROOT, "homepage", "pages");

function walkFiles(dir: string, extension: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walkFiles(path, extension));
    else if (entry.endsWith(extension)) out.push(path);
  }
  return out.sort();
}

function isInternalLinkToken(token: GuideToken): token is Extract<GuideToken, { type: "internalLink" }> {
  return token.type === "internalLink" && "slug" in token;
}

function collectInternalLinks(value: unknown, out: Extract<GuideToken, { type: "internalLink" }>[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectInternalLinks(item, out);
    return;
  }
  if (value !== null && typeof value === "object") {
    const obj = value as GuideToken;
    if (isInternalLinkToken(obj)) out.push(obj);
    for (const v of Object.values(value as Record<string, unknown>)) collectInternalLinks(v, out);
  }
}

let guideSlugs: Set<string>;
let guideTokensBySlug: Map<string, GuideToken[]>;
let urlToSlug: Map<string, string>;

before(() => {
  guideSlugs = new Set();
  guideTokensBySlug = new Map();
  for (const filePath of walkFiles(CONTENT_ROOT, ".md")) {
    const file = toPosixPath(relative(CONTENT_ROOT, filePath));
    const slug = file.replace(/\.md$/, "");
    const raw = readFileSync(filePath, "utf8");
    const { tokens } = transformMarkdown(marked, raw, file);
    guideSlugs.add(slug);
    guideTokensBySlug.set(slug, tokens);
  }

  urlToSlug = buildUrlToSlug(ts, APP_ROUTES_PATH, PAGES_ROOT, guideSlugs);
});

test("the four known naive-mapping-defeating entries resolve", () => {
  // Per SPEC.md §2. The fourth was corrected in Phase 2 from a documented
  // identity mapping to the verified real value — see SPEC.md's note there.
  assert.equal(urlToSlug.get("providers"), "components");
  assert.equal(urlToSlug.get("middleware"), "middlewares");
  assert.equal(urlToSlug.get("fundamentals/injection-scopes"), "fundamentals/provider-scopes");
  assert.equal(urlToSlug.get("fundamentals/custom-providers"), "fundamentals/dependency-injection");
});

test("upstream redirects resolve to the guide they land on: strings, movedTo(), splitInto(), relative, chained", () => {
  // movedTo('/application/validation') in techniques.routes.ts
  assert.equal(urlToSlug.get("techniques/validation"), "application/validation");
  // movedTo('/data/mongodb'): the target is a URL, whose guide file is data/mongo.md
  assert.equal(urlToSlug.get("techniques/mongodb"), "data/mongo");
  // splitInto('/data/overview', DATABASE_SECTIONS): the fragment-less default target
  assert.equal(urlToSlug.get("techniques/database"), "data/overview");
  // a plain absolute string: { path: 'sentry', redirectTo: '/observability/error-monitoring' }
  assert.equal(urlToSlug.get("recipes/sentry"), "observability/error-monitoring");
  // a relative empty-path redirect: { path: '', redirectTo: 'overview' } under /mcp
  assert.equal(urlToSlug.get("mcp"), "mcp/overview");
  // a real route always wins over a redirect of the same URL
  assert.equal(urlToSlug.get("providers"), "components");
  assert.ok(![...urlToSlug.keys()].some((url) => url.includes("*")), "the ** wildcard never becomes an alias");
});

test("carryForwardAliases keeps renamed file slugs and earlier carried aliases, never invents a target", () => {
  const slugs = new Set(["data/mongo", "http/sessions", "application/validation"]);
  const table = new Map([
    ["techniques/mongodb", "data/mongo"],
    ["techniques/session", "http/sessions"],
    ["application/validation", "application/validation"],
  ]);
  carryForwardAliases(
    table,
    {
      "techniques/mongodb": "techniques/mongo", // renamed: the same URL now lands on data/mongo
      "techniques/session": "techniques/sessions",
      "old/carried": "application/validation", // carried by an earlier generation, target still exists
      "recipes/necord": "recipes/necord", // removed upstream with no redirect: stays a miss
      "techniques/gone": "techniques/gone-slug",
    },
    slugs,
  );
  assert.equal(table.get("techniques/mongo"), "data/mongo");
  assert.equal(table.get("techniques/sessions"), "http/sessions");
  assert.equal(table.get("old/carried"), "application/validation");
  assert.equal(table.has("recipes/necord"), false);
  assert.equal(table.has("techniques/gone-slug"), false);
  assert.equal(table.get("techniques/mongodb"), "data/mongo", "an entry the new table has is never overwritten");
});

test("every urlToSlug value is a key in the guide corpus", () => {
  for (const [url, slug] of urlToSlug) {
    assert.ok(guideSlugs.has(slug), `"${url}" -> "${slug}", but "${slug}" is not a real guide`);
  }
});

test("every InternalLinkToken.slug across the corpus resolves to a real guide", () => {
  const urlToSlugRecord = Object.fromEntries(urlToSlug);
  let checked = 0;

  for (const [slug, tokens] of guideTokensBySlug) {
    const rewritten = rewriteInternalLinks(tokens, urlToSlugRecord, guideSlugs) as GuideToken[];
    const links: Extract<GuideToken, { type: "internalLink" }>[] = [];
    collectInternalLinks(rewritten, links);
    for (const link of links) {
      assert.ok(guideSlugs.has(link.slug), `${slug}: internal link resolves to "${link.slug}", which is not a real guide`);
      checked++;
    }
  }

  assert.ok(checked > 0, "expected at least one internal link to be found and checked across the fixture corpus");
});

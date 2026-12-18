import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { toPosixPath } from "../core/posix-path.ts";
import { getDataHome } from "../core/cache/paths.ts";
import { UserFacingError } from "../core/errors.ts";
import { loadTypeScript } from "../core/extract/typescript-loader.ts";
import type { Guide, GuidesFile } from "./guides/types.ts";
import type { AliasFile } from "./aliases.ts";
import { loadAliases } from "./aliases.ts";
import { guideSlugsOf, loadGuides, type GuideSlugs } from "./guides/index.ts";
import { fetchAndExtractRepo, fetchSourceCommit } from "./update/fetch-docs-repo.ts";
import { transformMarkdown } from "./update/guides-transform.ts";
import { buildUrlToSlug, carryForwardAliases } from "./update/aliases-transform.ts";
import { rewriteInternalLinks } from "./update/rewrite-links.ts";
import { loadMarked } from "./update/marked-loader.ts";

export type UpdateResult = {
  guideCount: number;
  aliasCount: number;
  sourceCommit: string;
  dataDir: string;
};

// Where `nest-doc update` writes: per user and per tool version, never the package's own install directory, which can be root-owned and is replaced by every reinstall.
export function userGuideDataDir(toolVersion: string): string {
  return join(getDataHome(), toolVersion);
}

// The user's updated corpus for this tool version when both files exist, else the release's own; version-scoping keeps an older update from shadowing a newer release.
export function activeGuideDataDir(packagedDataDir: string, toolVersion: string): string {
  const userDir = userGuideDataDir(toolVersion);
  return existsSync(join(userDir, "guides.json")) && existsSync(join(userDir, "aliases.json")) ? userDir : packagedDataDir;
}

// `guides()` parses guides.json on first call: the packaged corpus is 11 MB, and a symbol lookup never needs it — whether
// a query names a guide is decided from `guideSlugs` and the alias table alone.
export type GuideCorpus = { aliasFile: AliasFile; guideSlugs: GuideSlugs; guides: () => GuidesFile; warning?: string };

function eagerCorpus(guidesFile: GuidesFile, aliasFile: AliasFile, warning?: string): GuideCorpus {
  return { aliasFile, guideSlugs: guideSlugsOf(guidesFile), guides: () => guidesFile, ...(warning !== undefined ? { warning } : {}) };
}

// The release's own corpus is built and tested with the package, so its slug list is trusted and guides.json can wait.
function packagedCorpus(packagedDataDir: string, warning?: string): GuideCorpus {
  const aliasFile = loadAliases(packagedDataDir);
  const slugs = aliasFile.slugs;
  if (!Array.isArray(slugs) || !slugs.every((s) => typeof s === "string")) return eagerCorpus(loadGuides(packagedDataDir), aliasFile, warning);
  let guidesFile: GuidesFile | undefined;
  return {
    aliasFile,
    guideSlugs: new Set(slugs),
    guides: () => (guidesFile ??= loadGuides(packagedDataDir)),
    ...(warning !== undefined ? { warning } : {}),
  };
}

// A parseable file can still be the wrong shape — checks every field a lookup reads before trusting a corpus.
function isUsableCorpus(guidesFile: unknown, aliasFile: unknown): boolean {
  const g = guidesFile as Partial<GuidesFile> | null;
  const a = aliasFile as Partial<AliasFile> | null;
  if (!g || typeof g !== "object" || g.version !== 1 || !g.guides || typeof g.guides !== "object") return false;
  if (!a || typeof a !== "object" || a.version !== 1 || !a.urlToSlug || typeof a.urlToSlug !== "object") return false;
  return Object.values(g.guides).every((guide) => guide !== null && typeof guide === "object" && typeof guide.title === "string" && Array.isArray(guide.tokens) && Array.isArray(guide.headings));
}

// Loads the active guide corpus. An updated corpus that can't be read or has the wrong shape (a truncated write, a hand edit, a newer format) falls back to the release's own with a warning, rather than breaking every lookup until the user finds and deletes it.
export function loadGuideCorpus(packagedDataDir: string, toolVersion: string): GuideCorpus {
  const dir = activeGuideDataDir(packagedDataDir, toolVersion);
  if (dir !== packagedDataDir) {
    try {
      const guidesFile = loadGuides(dir);
      const aliasFile = loadAliases(dir);
      // An updated corpus is the user's own file: loaded and validated in full, as before.
      if (isUsableCorpus(guidesFile, aliasFile)) return eagerCorpus(guidesFile, aliasFile);
    } catch {
      // fall through to the release corpus
    }
    return packagedCorpus(
      packagedDataDir,
      `getnestdoc: the updated guide corpus in ${dir} is unreadable; using the bundled guides. Run \`nest-doc update\` to refresh it.`,
    );
  }
  return packagedCorpus(packagedDataDir);
}

// Symlinks in the downloaded archive are skipped, never followed: one could point at a file outside the extraction directory, or at a parent directory and recurse forever.
function walkMarkdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) out.push(...walkMarkdownFiles(path));
    else if (stat.isFile() && entry.endsWith(".md")) out.push(path);
  }
  return out.sort();
}

// Writes via temp-file-then-rename; not atomic across the pair of files, but each individually is never observed half-written.
function writeAtomic(path: string, contents: string): void {
  const tempPath = `${path}.${process.pid}.tmp`;
  writeFileSync(tempPath, contents);
  renameSync(tempPath, path);
}

// `nest-doc update` is the only networked command, reusing the same fetch/transform pipeline the build scripts run at release time; `ts`/`marked` load through their lazy loaders so other commands never pay to load them. Writes into userGuideDataDir(toolVersion), then removes corpora left by other tool versions.
// `previousAliases` is the packaged table, so queries that worked before an upstream restructure keep working after it.
export async function runUpdate(
  toolVersion: string,
  onProgress: (message: string) => void = () => {},
  previousAliases: Record<string, string> = {},
): Promise<UpdateResult> {
  const dataDir = userGuideDataDir(toolVersion);
  const [ts, marked] = await Promise.all([loadTypeScript(), loadMarked()]);
  const tmpDir = mkdtempSync(join(tmpdir(), "getnestdoc-update-"));

  try {
    onProgress("Looking up the latest docs.nestjs.com commit...");
    const sourceCommit = await fetchSourceCommit();
    onProgress(`Downloading docs at ${sourceCommit.slice(0, 7)}...`);
    const repoRoot = await fetchAndExtractRepo(tmpDir, sourceCommit);

    const contentDir = join(repoRoot, "content");
    const files = walkMarkdownFiles(contentDir);
    if (files.length === 0) {
      throw new UserFacingError("the downloaded docs contain no guides; upstream may have restructured. Your existing guides are unchanged.");
    }

    onProgress(`Processing ${files.length} guides...`);
    const guides: Record<string, Guide> = {};
    for (const filePath of files) {
      const file = toPosixPath(relative(contentDir, filePath));
      const slug = file.replace(/\.md$/, "");
      const raw = readFileSync(filePath, "utf8");
      const { title, headings, tokens } = transformMarkdown(marked, raw, file);
      guides[slug] = { slug, title, file, headings, tokens };
    }

    const guideSlugs = new Set(Object.keys(guides));
    const appRoutesPath = join(repoRoot, "src", "app", "app.routes.ts");
    const pagesRoot = join(repoRoot, "src", "app", "homepage", "pages");
    const table = buildUrlToSlug(ts, appRoutesPath, pagesRoot, guideSlugs);
    carryForwardAliases(table, previousAliases, guideSlugs);
    const urlToSlug = Object.fromEntries(table);

    for (const guide of Object.values(guides)) {
      guide.tokens = rewriteInternalLinks(guide.tokens, urlToSlug, guideSlugs) as typeof guide.tokens;
    }

    const generatedAt = new Date().toISOString();
    const guidesFile: GuidesFile = { version: 1, generatedAt, sourceCommit, guides };
    const aliasFile: AliasFile = { version: 1, generatedAt, sourceCommit, urlToSlug, slugs: Object.keys(guides).sort() };

    try {
      mkdirSync(dataDir, { recursive: true });
      writeAtomic(join(dataDir, "guides.json"), JSON.stringify(guidesFile));
      writeAtomic(join(dataDir, "aliases.json"), JSON.stringify(aliasFile));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new UserFacingError(`could not write the updated guides to ${dataDir} (${detail}). Check that the directory is writable, or point $XDG_DATA_HOME somewhere that is.`, { cause: err });
    }

    for (const entry of readdirSync(getDataHome())) {
      if (entry !== toolVersion) rmSync(join(getDataHome(), entry), { recursive: true, force: true });
    }

    return { guideCount: files.length, aliasCount: Object.keys(urlToSlug).length, sourceCommit, dataDir };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

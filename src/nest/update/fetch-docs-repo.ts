// Fetches and extracts the docs.nestjs.com source tarball, shared by the build scripts and the runtime update command.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { UserFacingError } from "../../core/errors.ts";

const REPO = "nestjs/docs.nestjs.com";
const BRANCH = "master";
// Generous for a slow link, but a stalled connection still ends instead of hanging the terminal indefinitely.
const API_TIMEOUT_MS = 30_000;
const TARBALL_TIMEOUT_MS = 180_000;
const SHA_RE = /^[0-9a-f]{40}$/;

// Turns a fetch rejection into one actionable line: offline/DNS, timeout, or something else, with the underlying cause named.
function networkError(what: string, err: unknown): UserFacingError {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : err instanceof Error ? err.message : String(err);
  const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
  const reason = timedOut ? "timed out" : `failed (${cause})`;
  return new UserFacingError(`could not reach GitHub to ${what}: ${reason}. Check your network connection and try again; your existing guides are unchanged.`, { cause: err });
}

function httpError(what: string, res: Response): UserFacingError {
  const rateLimited = (res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0";
  const hint = rateLimited ? " GitHub's unauthenticated API rate limit is exhausted; try again in an hour." : " Try again later; your existing guides are unchanged.";
  return new UserFacingError(`GitHub returned ${res.status} ${res.statusText} when trying to ${what}.${hint}`);
}

// The commit the branch currently points at; the tarball is then fetched by this exact SHA, so the recorded provenance always matches the content.
export async function fetchSourceCommit(): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  } catch (err) {
    throw networkError("look up the latest docs commit", err);
  }
  if (!res.ok) throw httpError("look up the latest docs commit", res);
  const data = (await res.json()) as { sha?: unknown };
  if (typeof data.sha !== "string" || !SHA_RE.test(data.sha)) throw new UserFacingError("GitHub returned an unexpected response for the latest docs commit. Try again later; your existing guides are unchanged.");
  return data.sha;
}

// Downloads the tarball for `ref` (a commit SHA, or the branch by default) and extracts it into destDir.
export async function fetchAndExtractRepo(destDir: string, ref: string = BRANCH): Promise<string> {
  if (ref !== BRANCH && !SHA_RE.test(ref)) throw new Error(`not a commit SHA: ${ref}`);
  let res: Response;
  try {
    res = await fetch(`https://codeload.github.com/${REPO}/tar.gz/${ref}`, { signal: AbortSignal.timeout(TARBALL_TIMEOUT_MS) });
  } catch (err) {
    throw networkError("download the docs", err);
  }
  if (!res.ok) throw httpError("download the docs", res);

  const tarPath = join(destDir, "docs.tar.gz");
  try {
    writeFileSync(tarPath, Buffer.from(await res.arrayBuffer()));
  } catch (err) {
    throw networkError("download the docs", err);
  }

  const result = spawnSync("tar", ["xzf", tarPath, "-C", destDir]);
  if (result.error) {
    throw new UserFacingError(`could not run \`tar\` to unpack the docs (${result.error.message}). Make sure \`tar\` is on your PATH.`);
  }
  if (result.status !== 0) {
    throw new UserFacingError(`\`tar\` failed to unpack the docs (exit ${result.status}): ${result.stderr.toString().trim()}`);
  }

  const root = readdirSync(destDir).find(
    (entry) => entry.startsWith("docs.nestjs.com-") && statSync(join(destDir, entry)).isDirectory(),
  );
  if (!root) {
    throw new UserFacingError("the downloaded docs archive has an unexpected layout; upstream may have restructured. Your existing guides are unchanged.");
  }
  return join(destDir, root);
}

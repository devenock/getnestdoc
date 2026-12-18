import { test } from "node:test";
import assert from "node:assert/strict";
import { win32, posix } from "node:path";
import { toPosixPath } from "../src/core/posix-path.ts";

// On Windows `path.relative` returns "discover\who-uses.md": as a guide slug that matched no URL, so `nest-doc update`
// failed there, and a symbol's `file` printed with backslashes. Exercised with win32's own separator so it runs anywhere.
test("toPosixPath turns an OS-relative path into the /-separated form slugs and data use", () => {
  assert.equal(toPosixPath(win32.relative("D:\\docs\\content", "D:\\docs\\content\\discover\\who-uses.md"), win32.sep), "discover/who-uses.md");
  assert.equal(toPosixPath(posix.relative("/docs/content", "/docs/content/discover/who-uses.md"), posix.sep), "discover/who-uses.md");
  // On POSIX a backslash is an ordinary filename character, not a separator: left alone.
  assert.equal(toPosixPath("odd\\name.md", "/"), "odd\\name.md");
});

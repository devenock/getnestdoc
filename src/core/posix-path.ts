import { sep } from "node:path";

// Guide slugs, alias keys and a symbol's `file` are "/"-separated on every platform: they're compared against
// docs-site URLs and committed data built on POSIX. `path.relative` uses the OS separator ("\" on Windows), so any
// such value derived from a filesystem path goes through here. A no-op on POSIX.
export function toPosixPath(path: string, separator: string = sep): string {
  return separator === "/" ? path : path.split(separator).join("/");
}

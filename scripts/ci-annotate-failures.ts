// CI only: turns the failing tests in a saved `npm test` log into GitHub annotations, so they're readable from the
// PR's checks (and the public API) without downloading logs. Usage: node scripts/ci-annotate-failures.ts <log-file>
// Handles both reporters Node picks by default: `spec` (Node 23+, and any TTY) and TAP (Node 22 when piped).
import { readFileSync } from "node:fs";

const MAX_ANNOTATIONS = 10; // GitHub shows at most 10 error annotations per step
const MAX_LINES = 40;

const raw = readFileSync(process.argv[2] ?? "test-output.txt", "utf8");
// eslint-disable-next-line no-control-regex
const lines = raw.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/);

type Failure = { title: string; body: string[] };
const failures: Failure[] = [];

const specStart = lines.findIndex((l) => /^✖ failing tests:/.test(l));
if (specStart !== -1) {
  // spec: after the summary header, each failure starts with "test at <file>:<line>:<col>".
  let current: Failure | undefined;
  for (const line of lines.slice(specStart + 1)) {
    if (line.startsWith("test at ")) {
      current = { title: line.slice("test at ".length), body: [] };
      failures.push(current);
    } else if (current) {
      if (current.body.length === 0 && line.startsWith("✖ ")) current.title = `${line.slice(2)} (${current.title})`;
      current.body.push(line);
    }
  }
} else {
  // TAP: a top-level "not ok N - name" followed by its YAML diagnostics, ended by an indented "...".
  for (let i = 0; i < lines.length; i++) {
    const match = /^not ok \d+ - (.*)$/.exec(lines[i]!);
    if (!match) continue;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length && lines[j] !== "  ..."; j++) body.push(lines[j]!);
    failures.push({ title: match[1]!, body });
  }
}

const escape = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (s: string) => escape(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

for (const failure of failures.slice(0, MAX_ANNOTATIONS)) {
  const body = failure.body.filter((l) => l.trim() !== "").slice(0, MAX_LINES).join("\n");
  console.log(`::error title=${escapeProperty(failure.title.slice(0, 200))}::${escape(body || failure.title)}`);
}
if (failures.length > MAX_ANNOTATIONS) console.log(`::error title=More failures::${failures.length - MAX_ANNOTATIONS} more failing tests; see the full log.`);
if (failures.length === 0) console.log("::error title=npm test failed::No failing test found in the log (the runner may have crashed); see the full log.");

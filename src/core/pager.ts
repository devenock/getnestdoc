import { spawn } from "node:child_process";
import { terminalSafe } from "./extract/sanitize.ts";

// `shell` is true only for a user's own $PAGER, which may carry flags ("less -S"); the default `less` is spawned directly so a missing binary raises a catchable spawn error instead of a shell-specific exit code.
export type PagerDecision = { page: true; command: string; shell: boolean } | { page: false };

// Pages only on a real terminal when the content doesn't fit one screen; piped or redirected output is never paged.
// Windows ships no `less`, so there it pages only when the user has configured $PAGER.
export function decidePager(lineCount: number, isTTY: boolean, rows: number | undefined, pagerEnv: string | undefined, platform: NodeJS.Platform = process.platform): PagerDecision {
  if (!isTTY || !rows || lineCount <= rows) return { page: false };
  if (pagerEnv && pagerEnv.length > 0) return { page: true, command: pagerEnv, shell: true };
  if (platform === "win32") return { page: false };
  return { page: true, command: "less", shell: false };
}

// How a shell reports "command not found": POSIX shells exit 127; cmd.exe exits 9009 (or 1, depending on how it's invoked).
export function isShellCommandNotFound(code: number | null, platform: NodeJS.Platform = process.platform): boolean {
  if (code === 127) return true;
  return platform === "win32" && (code === 9009 || code === 1);
}

// F quits if content fits one screen; R preserves ANSI colors. Deliberately no X — it breaks less's alternate-screen redraw, duplicating content on scroll.
export const DEFAULT_LESS_OPTIONS = "FR";

// Spawns the pager with the content piped to its stdin. A missing binary surfaces as Node's 'error' event when spawned directly, or as the shell's not-found exit code when run through one — either way the text is printed instead of lost.
function runPager(command: string, shell: boolean, text: string): Promise<void> {
  return new Promise((resolve) => {
    let handled = false;
    const fallBackToPrint = (): void => {
      if (handled) return;
      handled = true;
      process.stdout.write(`${text}\n`);
      resolve();
    };

    const env = { ...process.env };
    if (!env.LESS) env.LESS = DEFAULT_LESS_OPTIONS;

    const child = spawn(command, { shell, stdio: ["pipe", "inherit", "inherit"], env });

    child.on("error", fallBackToPrint);
    child.on("close", (code) => {
      if (shell && isShellCommandNotFound(code)) fallBackToPrint();
      else if (!handled) {
        handled = true;
        resolve();
      }
    });

    // Quitting the pager before it's read everything closes the pipe early — EPIPE on our end, not a real failure.
    child.stdin.on("error", () => {});
    child.stdin.end(text);
  });
}

// Writes one message to stderr, never paged, through the same terminal-safety filter as stdout.
export function writeError(text: string): void {
  process.stderr.write(terminalSafe(text.endsWith("\n") ? text : `${text}\n`));
}

// Writes a short status line to stdout, never paged.
export function writeLine(text: string): void {
  process.stdout.write(`${terminalSafe(text)}\n`);
}

// Every rendered result goes through terminalSafe first: only the tool's own SGR colour codes reach the terminal.
export async function writeOutput(rawText: string): Promise<void> {
  const text = terminalSafe(rawText);
  const decision = decidePager(text.split("\n").length, process.stdout.isTTY === true, process.stdout.rows, process.env.PAGER);
  if (!decision.page) {
    process.stdout.write(`${text}\n`);
    return;
  }
  await runPager(decision.command, decision.shell, text);
}

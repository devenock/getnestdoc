import { test } from "node:test";
import assert from "node:assert/strict";
import { decidePager, DEFAULT_LESS_OPTIONS, isShellCommandNotFound } from "../src/core/pager.ts";

test("never pages when stdout isn't a real terminal, regardless of length", () => {
  assert.deepEqual(decidePager(500, false, 40, undefined), { page: false });
  assert.deepEqual(decidePager(500, false, undefined, undefined), { page: false });
});

test("never pages content that already fits the terminal", () => {
  assert.deepEqual(decidePager(10, true, 40, undefined), { page: false });
  assert.deepEqual(decidePager(40, true, 40, undefined), { page: false });
});

test("never pages when the terminal height is unknown", () => {
  assert.deepEqual(decidePager(500, true, undefined, undefined), { page: false });
  assert.deepEqual(decidePager(500, true, 0, undefined), { page: false });
});

test("pages content taller than the terminal, defaulting to less", () => {
  assert.deepEqual(decidePager(100, true, 40, undefined, "linux"), { page: true, command: "less", shell: false });
});

test("honours $PAGER over the less default", () => {
  assert.deepEqual(decidePager(100, true, 40, "bat"), { page: true, command: "bat", shell: true });
  assert.deepEqual(decidePager(100, true, 40, "less -S"), { page: true, command: "less -S", shell: true });
});

test("an empty $PAGER falls back to less rather than trying to spawn an empty command", () => {
  assert.deepEqual(decidePager(100, true, 40, "", "linux"), { page: true, command: "less", shell: false });
});

// Regression guard: X ("--no-init") skips less's alternate-screen switch, so
// it never clears between redraws — verified in real use as duplicated
// content on every scroll. Must never come back, even by copying another
// tool's LESS convention (git deliberately sets X, for a reason that doesn't
// apply here).
test("the default LESS options never include X (would break clean redraws while scrolling)", () => {
  assert.ok(!DEFAULT_LESS_OPTIONS.includes("X"), `DEFAULT_LESS_OPTIONS is "${DEFAULT_LESS_OPTIONS}" — must not contain X`);
});

// Regression: the default ran through a shell, and only exit 127 counted as "not found". cmd.exe never exits 127, so on
// Windows (no less by default) every long page was swallowed: the shell printed its own error and the tool exited 0.
test("the default less is spawned without a shell, so a missing binary is a catchable spawn error on every platform", () => {
  assert.deepEqual(decidePager(100, true, 40, undefined, "linux"), { page: true, command: "less", shell: false });
  assert.deepEqual(decidePager(100, true, 40, undefined, "darwin"), { page: true, command: "less", shell: false });
});

test("Windows pages only through a configured $PAGER, since it ships no less", () => {
  assert.deepEqual(decidePager(100, true, 40, undefined, "win32"), { page: false });
  assert.deepEqual(decidePager(100, true, 40, "", "win32"), { page: false });
  assert.deepEqual(decidePager(100, true, 40, "more", "win32"), { page: true, command: "more", shell: true });
});

test("a shell's command-not-found exit is recognised per platform", () => {
  assert.equal(isShellCommandNotFound(127, "linux"), true);
  assert.equal(isShellCommandNotFound(0, "linux"), false);
  assert.equal(isShellCommandNotFound(1, "linux"), false);
  assert.equal(isShellCommandNotFound(9009, "win32"), true);
  assert.equal(isShellCommandNotFound(1, "win32"), true);
  assert.equal(isShellCommandNotFound(0, "win32"), false);
});

#!/usr/bin/env node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { CommanderError } from "commander";
import { UserFacingError } from "./core/errors.ts";
import { writeError } from "./core/pager.ts";
import { createProgram } from "./cli/doc.command.ts";

// Both dist/nest-doc.mjs (bundled) and src/main.ts (dev) sit one directory below the package root.
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

// Reclassified to exit code 2 below — commander's default usage-error exit is 1, indistinguishable from "not found".
const USAGE_ERROR_CODES = new Set([
  "commander.missingArgument",
  "commander.optionMissingArgument",
  "commander.missingMandatoryOptionValue",
  "commander.conflictingOption",
  "commander.unknownOption",
  "commander.excessArguments",
  "commander.unknownCommand",
  "commander.invalidArgument",
]);

const program = createProgram(DATA_DIR);

try {
  // parseAsync, not parse: the action handler is async, and plain parse() would let main() return before it settles.
  await program.parseAsync(process.argv);
} catch (err) {
  if (err instanceof CommanderError) {
    if (err.code === "commander.version" || err.code === "commander.helpDisplayed") {
      process.exitCode = 0;
    } else if (USAGE_ERROR_CODES.has(err.code)) {
      process.exitCode = 2;
    } else {
      process.exitCode = err.exitCode;
    }
  } else if (err instanceof UserFacingError) {
    // A known, explained failure (typescript unavailable, `update` offline): one actionable line, no stack.
    writeError(`nest-doc: ${err.message}`);
    process.exitCode = 4;
  } else {
    // Anything else is a bug: keep the stack, so a report carries enough to fix it.
    writeError(inspect(err));
    process.exitCode = 4;
  }
}

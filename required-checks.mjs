#!/usr/bin/env node
// The one parser of .github/required-checks: one status context per line.
// GitHub Actions posts each check, unless its line starts with "any source:",
// for a status another account posts (codex-review from ops-sync).
// The line "require: up to date" is not a check: it makes main require a
// branch to be up to date with main before it merges (ops-sync refuses
// auto-merge in a repo that declares it until GitHub enforces it).
// check-repo.mjs imports it; settings.sh pipes the file through it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ACTIONS_APP = 15368;
const ANY_SOURCE = /^any source:\s*/;
export const ANY_SOURCE_PREFIX = "any source: ";
export const UP_TO_DATE_LINE = "require: up to date";
const UP_TO_DATE = /^require:\s*up to date$/i;

/**
 * @param {string} text the contents of .github/required-checks
 * @returns {Array<{context: string, integration_id?: number}>} ruleset entries
 */
export function parseRequiredChecks(text) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !UP_TO_DATE.test(line))
    .map((line) =>
      ANY_SOURCE.test(line)
        ? { context: line.replace(ANY_SOURCE, "") }
        : { context: line, integration_id: ACTIONS_APP },
    );
}

/**
 * @param {string} text the contents of .github/required-checks
 * @returns {boolean} whether main must require branches to be up to date
 */
export function requiresUpToDate(text) {
  return text.split("\n").some((line) => UP_TO_DATE.test(line.trim()));
}

// settings.sh: required-checks text on stdin, ruleset entries as JSON on
// stdout, or with --up-to-date, true or false.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = readFileSync(0, "utf8");
  process.stdout.write(JSON.stringify(
    process.argv[2] === "--up-to-date" ? requiresUpToDate(text) : parseRequiredChecks(text),
  ));
}

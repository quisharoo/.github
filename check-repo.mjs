#!/usr/bin/env node
// Checks a repo against STANDARD.md. Usage: node check-repo.mjs [dir] [--fix]
// Needs `gh` signed in (or GH_TOKEN in CI) to read the GitHub description.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, lstatSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { ANY_SOURCE_PREFIX, UP_TO_DATE_LINE, parseRequiredChecks, requiresUpToDate } from "./required-checks.mjs";
import { acceptedHistoryBlob, privateReason } from "./private-data.mjs";

function inspect(path, content, alreadyPublic = () => false) {
  for (const [i, line] of content.split("\n").entries()) {
    const reason = privateReason(line);
    if (reason && !alreadyPublic(line)) fail(`${path}:${i + 1}: ${reason}. Remove from affected commits or mark a harmless example with public-ok: and a reason on that line.`);
  }
}

// Read each reachable blob once, including files deleted before the tip.
// Git frames objects by byte length, even when a file contains newlines or NULs.
async function history(revisions, { alreadyPublic, repository }) {
  const options = { cwd: dir, stdio: ["pipe", "pipe", "inherit"] };
  const list = spawn("git", ["rev-list", "--objects", "--filter=object:type=blob", ...revisions], options);
  const cat = spawn("git", ["cat-file", "--batch=%(objectname) %(objecttype) %(objectsize) %(rest)"], options);
  const done = Promise.all([once(list, "close"), once(cat, "close"), pipeline(list.stdout, cat.stdin)]);
  list.stdin.end();
  let header = null, remaining = 0, chunks = [];
  for await (let chunk of cat.stdout) {
    while (chunk.length) {
      const end = header ? Math.min(remaining, chunk.length) : chunk.indexOf(10) + 1 || chunk.length;
      chunks.push(chunk.subarray(0, end));
      chunk = chunk.subarray(end);
      if (header) {
        remaining -= end;
        if (remaining) continue;
        const [id, type, , path] = header;
        if (type === "blob" && !acceptedHistoryBlob(repository, id)) {
          const exempt = path && alreadyPublic ? (line) => alreadyPublic(path, line) : undefined;
          inspect(`${path || "(blob)"} (${id.slice(0, 12)})`, Buffer.concat(chunks).toString(), exempt);
        }
        header = null;
      } else {
        if (chunks.at(-1).at(-1) !== 10) continue;
        header = Buffer.concat(chunks).toString().trimEnd().match(/^(\S+) (\w+) (\d+) ?(.*)$/)?.slice(1);
        if (!header) throw Error("Cannot read Git object. Fetch missing history and retry.");
        remaining = Number(header[2]) + 1;
      }
      chunks = [];
    }
  }
  const [[a], [b]] = await done;
  if (a || b || header || chunks.length) throw Error("Incomplete privacy scan. Fetch missing history and retry.");
}

const args = process.argv.slice(2);
const fix = args.includes("--fix");
const hook = args[0] === "--pre-push";
const dir = hook ? "." : args.find((a) => !a.startsWith("--")) ?? ".";
const failures = [];
const fail = (message) => failures.push(message);

const sh = (cmd, cmdArgs) =>
  execFileSync(cmd, cmdArgs, { cwd: dir, encoding: "utf8" }).trim();

function githubOrigin(...options) {
  const origin = spawnSync("git", ["remote", "get-url", ...options, "origin"], { cwd: dir, encoding: "utf8" });
  return origin.stdout?.trim().match(/^(?:(?:https?|ssh):\/\/(?:[^/]*@)?github\.com(?::\d+)?\/|(?:git@)?github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i)?.[1];
}

const repository = () => process.env.GITHUB_REPOSITORY ?? githubOrigin();

async function beforePush() {
  const slug = githubOrigin("--push");
  if (!slug) return;
  const tips = readFileSync(0, "utf8").trim().split("\n")
    .map(line => line.split(" ")[1]).filter(id => id && !/^0+$/.test(id));
  if (!tips.length) return;
  const visibility = spawnSync("gh", ["api", "--hostname", "github.com", `repos/${slug}`, "--jq", ".visibility"], { encoding: "utf8" });
  if (visibility.status !== 0 || !["public", "private", "internal"].includes(visibility.stdout.trim())) {
    console.error(`Cannot verify ${slug}. Check gh auth status and connectivity, then retry.`);
    process.exit(1);
  }
  if (visibility.stdout.trim() !== "public") return;
  // Inspect the objects being sent, even on a new branch or a push from a dirty tree.
  // A line already in the same file on the remote is public, so resending it exposes nothing.
  const published = sh("git", ["for-each-ref", "--format=%(objectname)", "refs/remotes/origin"]).split("\n").filter(Boolean);
  const alreadyPublic = (path, line) => published.length > 0 && spawnSync("git",
    ["grep", "-h", "-F", "-e", line, ...published, "--", `:(literal)${path}`], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 })
    .stdout.split("\n").includes(line);
  await history([...tips, "--not", "--remotes=origin"], { alreadyPublic });
}

if (hook || args.includes("--history")) {
  if (hook) await beforePush();
  else {
    if (sh("git", ["rev-parse", "--is-shallow-repository"]) === "true") throw Error("Run git fetch --unshallow before checking history.");
    await history(["--all"], { repository: repository() });
  }
  failures.forEach(message => console.error(message));
  process.exit(failures.length ? 1 : 0);
}

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 }).split("\0").filter(Boolean);
for (const path of tracked) {
  const file = join(dir, path);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) inspect(path, readlinkSync(file));
  else if (stat?.isFile()) inspect(path, readFileSync(file, "utf8"));
}
if (failures.length) {
  failures.forEach(message => console.error(message));
  process.exit(1);
}

const slug = repository();
if (!slug) throw Error("Set GITHUB_REPOSITORY or configure a GitHub origin.");
const name = slug.split("/")[1];
const meta = JSON.parse(sh("gh", ["api", `repos/${slug}`]));
for (const feature of ["secret_scanning", "secret_scanning_push_protection"]) {
  const status = meta.security_and_analysis?.[feature]?.status;
  if (status && status !== "enabled") fail(`enable ${feature} with settings.sh`);
}
const topics = meta.topics ?? [];
// prose and websites aren't tools to install: they don't need a code block
const writing = topics.some((t) => ["writing", "website"].includes(t));

const MAX_LINES = 120;

// readme
const readmePath = join(dir, "README.md");
if (!existsSync(readmePath)) {
  fail("README.md is missing");
} else {
  const readme = readFileSync(readmePath, "utf8");
  const lines = readme.split("\n");
  const blocks = readme.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);

  // "# how i engineer" and "# how-i-engineer" both name how-i-engineer
  const normal = (s) => s.toLowerCase().replace(/[-_\s]+/g, " ").trim();
  if (normal(lines[0].replace(/^# /, "")) !== normal(name) || !lines[0].startsWith("# ")) {
    fail(`README.md must start with "# ${name}" (spaces for hyphens are fine), found "${lines[0]}"`);
  }

  const summary = blocks[1] ?? "";
  if (!summary || summary.startsWith("#") || summary.includes("\n")) {
    fail("the second block of README.md must be a one-line summary");
  } else if (summary.length > 160) {
    fail(`the summary is ${summary.length} characters; keep it under 160`);
  } else if (/\]\(|`/.test(summary)) {
    fail("the summary must be plain text: no links or code");
  } else if (meta.description !== summary) {
    if (fix) {
      sh("gh", ["repo", "edit", slug, "--description", summary]);
      console.log(`fixed: GitHub description set to the README summary`);
    } else {
      fail(`the GitHub description must equal the README summary (run with --fix)\n    readme: ${summary}\n    github: ${meta.description ?? ""}`);
    }
  }

  // A closing fence must use the same character and be at least as long.
  let fence = null;
  const h2 = [];
  const future = /\b(?:roadmap|coming\s+(?:next|soon)|planned|todo|future\s+(?:work|plans))\b/i;
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.*)$/);
    if (!heading) continue;
    const title = heading[2].trim().toLowerCase();
    if (heading[1] === "##") h2.push(title);
    if (future.test(title)) {
      fail(`README.md:${index + 1}: describe only what exists. Delete the section and track it as a bead.`);
    }
  }
  if (h2.at(-1) !== "license") {
    fail(`README.md needs a "## license" section, last\n    found: ${h2.map((s) => `"## ${s}"`).join(", ") || "none"}`);
  }

  // a tool shows how to install, run or check it in at least one code block
  if (!writing && !readme.includes("```")) {
    fail("README.md needs a code block that shows how to install, run or check it");
  }

  if (lines.length > MAX_LINES) fail(`README.md has ${lines.length} lines; keep it to ${MAX_LINES}`);
  if (/img\.shields\.io|badge\.svg|badgen\.net/.test(readme)) fail("README.md has badges; remove them");
  if (/\p{Extended_Pictographic}/u.test(readme.replace(/[©®™]/g, ""))) fail("README.md has emoji; remove them");
}

// license
if (!["LICENSE", "LICENSE.md", "LICENSE.txt"].some((f) => existsSync(join(dir, f)))) {
  fail("LICENSE is missing");
}

// agent instructions: one owner
const claude = join(dir, "CLAUDE.md");
if (existsSync(claude) && readFileSync(claude, "utf8").trim() !== "@AGENTS.md") {
  fail('CLAUDE.md may only contain "@AGENTS.md"; put instructions in AGENTS.md');
}
if (tracked.includes("agents.md")) fail("rename agents.md to AGENTS.md");

// the checks run on their own
// settings: ./settings.sh applies these; the default branch must be protected by them
const rules = JSON.parse(sh("gh", ["api", `repos/${slug}/rules/branches/${meta.default_branch}`]));
const ruleTypes = new Set(rules.map((r) => r.type));
for (const type of ["deletion", "non_fast_forward", "pull_request", "required_status_checks"]) {
  if (!ruleTypes.has(type)) fail(`${meta.default_branch} is missing the ${type} rule: run settings.sh`);
}
const requiredChecks = rules
  .filter((r) => r.type === "required_status_checks")
  .flatMap((r) => r.parameters.required_status_checks);
const required = requiredChecks.map((c) => c.context);
if (!required.includes("standard / check")) fail(`${meta.default_branch} must require the "standard / check" status: run settings.sh`);
// a repo's own required checks live in .github/required-checks; required-checks.mjs owns its syntax
const declaredPath = join(dir, ".github/required-checks");
const declaredText = existsSync(declaredPath) ? readFileSync(declaredPath, "utf8") : "";
const declaredChecks = parseRequiredChecks(declaredText);
const declared = declaredChecks.map((c) => c.context);
// The settings workflow applies a merged change within the hour, so a pull
// request or a fresh push only warns; the weekly run and a local run fail.
const event = process.env.GITHUB_EVENT_NAME;
const settingsPending = (message) =>
  event === "pull_request" || event === "push"
    ? console.log(`::warning::${message}`)
    : fail(message);
const applyNow = "the settings workflow applies it hourly; to apply now run gh workflow run settings.yml -R Quisharoo/.github";
const missing = declared.filter((c) => !required.includes(c));
if (missing.length) settingsPending(`${meta.default_branch} does not require ${missing.map((c) => `"${c}"`).join(", ")} from .github/required-checks: ${applyNow}`);
const wrongSource = declaredChecks.filter((d) => {
  const live = requiredChecks.find((c) => c.context === d.context);
  return live && (live.integration_id ?? null) !== (d.integration_id ?? null);
});
if (wrongSource.length) settingsPending(`${meta.default_branch} requires ${wrongSource.map((c) => `"${c.context}"`).join(", ")} from a different source than .github/required-checks declares: ${applyNow}`);
const liveUpToDate = rules.some((r) => r.type === "required_status_checks" && r.parameters?.strict_required_status_checks_policy === true);
if (requiresUpToDate(declaredText) !== liveUpToDate) settingsPending(liveUpToDate
  ? `${meta.default_branch} requires branches to be up to date, which .github/required-checks does not declare: add the line "${UP_TO_DATE_LINE}", or ${applyNow} to drop it`
  : `${meta.default_branch} does not require branches to be up to date, as .github/required-checks declares with "${UP_TO_DATE_LINE}": ${applyNow}`);
const undeclared = required.filter((c) => c !== "standard / check" && !declared.includes(c));
if (undeclared.length) settingsPending(`${meta.default_branch} requires ${undeclared.map((c) => `"${c}"`).join(", ")}, which .github/required-checks does not list: add them there (prefix "${ANY_SOURCE_PREFIX}" for a status another account posts, such as codex-review), or ${applyNow} to remove the rule`);
// merge settings are only visible with push access, so CI's read-only token skips this
if ("delete_branch_on_merge" in meta && (meta.allow_merge_commit || meta.allow_rebase_merge || !meta.delete_branch_on_merge)) {
  fail("merging must be squash only, deleting the branch after: run settings.sh");
}
// actions settings are only visible with admin access, so CI's read-only token skips these
const admin = (path) => {
  const result = spawnSync("gh", ["api", path], { cwd: dir, encoding: "utf8" });
  return result.status === 0 ? JSON.parse(result.stdout) : null;
};
const tokens = admin(`repos/${slug}/actions/permissions/workflow`);
if (tokens && (tokens.default_workflow_permissions !== "read" || tokens.can_approve_pull_request_reviews)) {
  fail("the default workflow token must be read-only and unable to approve pull requests (least privilege): run settings.sh, and declare permissions: in any workflow that writes");
}
const actions = admin(`repos/${slug}/actions/permissions`);
if (actions && !actions.sha_pinning_required) {
  fail("actions must be pinned to commit SHAs, so a moved tag can't change what runs: pin each uses: to a SHA with a version comment, add .github/dependabot.yml for github-actions, then run settings.sh");
}
if ("allow_auto_merge" in meta && !meta.allow_auto_merge) {
  fail("auto-merge must be allowed so the owner's PRs merge when checks pass: run settings.sh");
}

const caller = join(dir, ".github/workflows/standard.yml");
const workflow = existsSync(caller) ? readFileSync(caller, "utf8") : "";
const standardPath = "/.github/.github/workflows/standard.yml";
if (!["Quisharoo", "quisharoo"].some(owner => workflow.includes(owner + standardPath))) {
  fail(".github/workflows/standard.yml must call Quisharoo/.github/.github/workflows/standard.yml@main");
}
// This repo calls its own workflows from self.yml.
const automergeCaller = slug.toLowerCase() === "quisharoo/.github" ? join(dir, ".github/workflows/self.yml") : caller;
if (existsSync(automergeCaller) && !/workflows\/dependabot-automerge\.yml/.test(readFileSync(automergeCaller, "utf8"))) {
  fail(".github/workflows/standard.yml must also call Quisharoo/.github/.github/workflows/dependabot-automerge.yml@main, so Dependabot PRs merge once checks pass: add a dependabot job with permissions contents: write and pull-requests: write (see that file's header)");
}

if (failures.length) {
  console.error(`${slug} does not meet the standard:\n` + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
console.log(`${slug} meets the standard`);

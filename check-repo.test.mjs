import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("README describes what exists and keeps future work in beads", t => {
  const dir = mkdtempSync(join(tmpdir(), "standard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["remote", "add", "origin", "https://github.com/example/tool"], { cwd: dir });
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, ".github/workflows/standard.yml"),
    "Quisharoo/.github/.github/workflows/standard.yml@main\nQuisharoo/.github/.github/workflows/dependabot-automerge.yml@main");
  writeFileSync(join(dir, "LICENSE"), "MIT");
  writeFileSync(join(dir, "gh"), `#!/bin/sh
case "$2" in
  repos/example/tool) echo '{"description":"A tool.","default_branch":"main"}' ;;
  */rules/branches/main) echo '[{"type":"deletion"},{"type":"non_fast_forward"},{"type":"pull_request"},
    {"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"standard / check"}]}}]' ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });

  function check(body) {
    writeFileSync(join(dir, "README.md"), "# tool\n\nA tool.\n\n" + body + "\n\n```sh\ntool\n```\n\n## license\nMIT\n");
    return spawnSync(process.execPath, [fileURLToPath(new URL("./check-repo.mjs", import.meta.url)), dir], {
      encoding: "utf8", env: { ...process.env, GITHUB_REPOSITORY: "example/tool", PATH: dir + ":" + process.env.PATH },
    });
  }

  const valid = check("## Unplanned outages\nRoadmap and future plans.\n\n````md\n```\n## TODO\n````\n\n~~~\n# Coming next\n~~~");
  assert.equal(valid.status, 0, valid.stderr);
  for (const heading of ["# Roadmap", "## Coming next", "### COMING SOON", "#### Planned features",
    "##### TODO", "###### Future work", "  ## Our future plans"]) {
    const result = check(heading);
    assert.equal(result.status, 1, heading);
    assert.match(result.stderr, /README.md.*delete the section and track it as a bead/i, heading);
  }
});

// hub-b3nuv: codex-review is posted by an account, not GitHub Actions, so a
// required check tied to the Actions app could never pass, and an untied one
// was reported as undeclared and removed.
function rulesRepo(t, liveChecks, declared, slug = "example/tool", upToDate = false) {
  const dir = mkdtempSync(join(tmpdir(), "standard-checks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["remote", "add", "origin", "https://github.com/example/tool"], { cwd: dir });
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, ".github/workflows/standard.yml"),
    "Quisharoo/.github/.github/workflows/standard.yml@main\nQuisharoo/.github/.github/workflows/dependabot-automerge.yml@main");
  if (slug.endsWith("/.github")) {
    writeFileSync(join(dir, ".github/workflows/standard.yml"), slug + "/.github/workflows/standard.yml@main");
    writeFileSync(join(dir, ".github/workflows/self.yml"), "./.github/workflows/dependabot-automerge.yml");
  }
  writeFileSync(join(dir, ".github/required-checks"), declared);
  writeFileSync(join(dir, "LICENSE"), "MIT");
  writeFileSync(join(dir, "README.md"), "# " + slug.split("/")[1] + "\n\nA tool.\n\n```sh\ntool\n```\n\n## license\nMIT\n");
  const rules = [{ type: "deletion" }, { type: "non_fast_forward" }, { type: "pull_request" },
    { type: "required_status_checks", parameters: { strict_required_status_checks_policy: upToDate,
      required_status_checks: [{ context: "standard / check" }, ...liveChecks] } }];
  writeFileSync(join(dir, "gh"), `#!/bin/sh
case "$2" in
  repos/${slug}) echo '{"description":"A tool.","default_branch":"main"}' ;;
  */rules/branches/main) echo '${JSON.stringify(rules)}' ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  return spawnSync(process.execPath, [fileURLToPath(new URL("./check-repo.mjs", import.meta.url)), dir], {
    encoding: "utf8", env: { ...process.env, GITHUB_REPOSITORY: slug, GITHUB_EVENT_NAME: "", PATH: dir + ":" + process.env.PATH },
  });
}

test("required checks declare their source: GitHub Actions, or any source for an account's status", t => {
  const declared = "build\nany source:  codex-review\n"; // two spaces: both readers must agree
  const matching = rulesRepo(t, [{ context: "build", integration_id: 15368 }, { context: "codex-review" }], declared);
  assert.equal(matching.status, 0, matching.stderr);

  const pinned = rulesRepo(t, [{ context: "build", integration_id: 15368 }, { context: "codex-review", integration_id: 15368 }], declared);
  assert.equal(pinned.status, 1);
  assert.match(pinned.stderr, /"codex-review" from a different source/);

  const dropped = rulesRepo(t, [{ context: "build", integration_id: 15368 }], declared);
  assert.equal(dropped.status, 1);
  assert.match(dropped.stderr, /does not require "codex-review"/);

  const undeclared = rulesRepo(t, [{ context: "build", integration_id: 15368 }, { context: "codex-review" }], "build\n");
  assert.equal(undeclared.status, 1);
  assert.match(undeclared.stderr, /prefix "any source: "/);
});

test("settings.sh requires any-source checks without tying them to GitHub Actions", t => {
  const dir = mkdtempSync(join(tmpdir(), "standard-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "required-checks"), "contract\nbuild (22.x)\nany source:  codex-review\n");
  writeFileSync(join(dir, "gh"), `#!/bin/bash
args="$*"
case "$args" in
  *"contents/.github/required-checks"*) cat "${dir}/required-checks" ;;
  *"--jq .security_and_analysis"*) echo "enabled enabled" ;;
  *"actions/permissions --jq"*) echo all ;;
  *"repos/Quisharoo/tool/rulesets --jq"*) echo 7 ;;
  *"-X PUT repos/Quisharoo/tool/rulesets/7"*) cat > "${dir}/ruleset.json" ;;
esac
exit 0
`, { mode: 0o755 });
  const run = spawnSync("bash", [fileURLToPath(new URL("./settings.sh", import.meta.url)), "tool"], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH },
  });
  assert.equal(run.status, 0, run.stderr);
  const ruleset = JSON.parse(readFileSync(join(dir, "ruleset.json"), "utf8"));
  const checks = ruleset.rules.find(r => r.type === "required_status_checks").parameters.required_status_checks;
  assert.deepEqual(checks, [
    { context: "standard / check" },
    { context: "contract", integration_id: 15368 },
    { context: "build (22.x)", integration_id: 15368 },
    { context: "codex-review" },
  ]);
});

// hub-n63h4: settings.sh always wrote strict=false, which undid a
// repo's "require branches up to date" and stopped ops-sync's auto-merge.
test("a repo opts into up-to-date branches in .github/required-checks", t => {
  const declared = "build\nrequire: up to date\n";
  const live = [{ context: "build", integration_id: 15368 }];
  const matching = rulesRepo(t, live, declared, "example/tool", true);
  assert.equal(matching.status, 0, matching.stderr);
  assert.doesNotMatch(matching.stderr + matching.stdout, /"require: up to date"/, "the directive is not a check");

  const notApplied = rulesRepo(t, live, declared, "example/tool", false);
  assert.equal(notApplied.status, 1);
  assert.match(notApplied.stderr, /does not require branches to be up to date/);

  const undeclared = rulesRepo(t, live, "build\n", "example/tool", true);
  assert.equal(undeclared.status, 1);
  assert.match(undeclared.stderr, /add the line "require: up to date"/);
});

test("settings.sh requires up-to-date branches only where a repo declares it", t => {
  for (const [text, strict] of [["build\nrequire: up to date\n", true], ["build\n", false]]) {
    const dir = mkdtempSync(join(tmpdir(), "standard-strict-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "required-checks"), text);
    writeFileSync(join(dir, "gh"), `#!/bin/bash
args="$*"
case "$args" in
  *"contents/.github/required-checks"*) cat "${dir}/required-checks" ;;
  *"--jq .security_and_analysis"*) echo "enabled enabled" ;;
  *"actions/permissions --jq"*) echo all ;;
  *"repos/Quisharoo/tool/rulesets --jq"*) echo 7 ;;
  *"-X PUT repos/Quisharoo/tool/rulesets/7"*) cat > "${dir}/ruleset.json" ;;
esac
exit 0
`, { mode: 0o755 });
    const run = spawnSync("bash", [fileURLToPath(new URL("./settings.sh", import.meta.url)), "tool"], {
      encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH },
    });
    assert.equal(run.status, 0, run.stderr);
    const rule = JSON.parse(readFileSync(join(dir, "ruleset.json"), "utf8")).rules
      .find(r => r.type === "required_status_checks").parameters;
    assert.equal(rule.strict_required_status_checks_policy, strict, text);
    assert.deepEqual(rule.required_status_checks.map(c => c.context), ["standard / check", "build"]);
  }
});

test("the shared repository calls Dependabot from self.yml across owner case changes", t => {
  for (const slug of ["Quisharoo/.github", "quisharoo/.github"]) {
    const result = rulesRepo(t, [], "", slug);
    assert.equal(result.status, 0, result.stderr);
  }
});

// A regenerated file resent an existing public example, so every unchanged
// line was reported as a new leak. Only lines the remote lacks are new.
test("before a push, only lines the remote does not already have are checked", t => {
  const dir = mkdtempSync(join(tmpdir(), "standard-push-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "test");
  git("config", "commit.gpgsign", "false");
  git("remote", "add", "origin", "https://github.com/example/tool");
  writeFileSync(join(dir, "gh"), "#!/bin/sh\necho public\n", { mode: 0o755 });
  const token = ["ghp", "_", "A".repeat(36)].join("");
  writeFileSync(join(dir, "golden.json"), `{"example": "${token}"}\n`);
  git("add", "-A");
  git("commit", "-qm", "published");
  git("update-ref", "refs/remotes/origin/main", "HEAD");

  const push = () => spawnSync(process.execPath,
    [fileURLToPath(new URL("./check-repo.mjs", import.meta.url)), "--pre-push"], {
      cwd: dir, encoding: "utf8", input: `refs/heads/main ${git("rev-parse", "HEAD")} refs/heads/main ${"0".repeat(40)}\n`,
      env: { ...process.env, PATH: dir + ":" + process.env.PATH },
    });

  writeFileSync(join(dir, "golden.json"), `{"example": "${token}"}\n{"count": 2}\n`);
  git("commit", "-qam", "regenerated");
  const resent = push();
  assert.equal(resent.status, 0, resent.stderr);

  writeFileSync(join(dir, "golden.json"), `{"example": "${token}"}\n{"count": 2}\n{"new": "${token}x"}\n`);
  git("commit", "-qam", "new token");
  const leaked = push();
  assert.equal(leaked.status, 1);
  assert.match(leaked.stderr, /golden\.json.*:3: provider token/);

  writeFileSync(join(dir, "moved.json"), `{"example": "${token}"}\n{"moved": true}\n`);
  git("checkout", "-q", "HEAD~1", "--", "golden.json");
  git("add", "-A");
  git("commit", "-qm", "copied to another file");
  const copied = push();
  assert.equal(copied.status, 1);
  assert.match(copied.stderr, /moved\.json.*:1: provider token/);
});

// Simulate Git's batch output so the test never needs the private contents.
test("history accepts only the reviewed full blob ID in its own repository", t => {
  const dir = mkdtempSync(join(tmpdir(), "standard-history-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "git"), `#!/bin/sh
case "$1" in
  rev-parse) echo false ;;
  rev-list) echo "$BLOB" ;;
  cat-file) read -r id; echo "$id blob \${#VALUE} build-viz-data.mjs"; echo "$VALUE" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  const scan = (slug, id) => spawnSync(process.execPath,
    [fileURLToPath(new URL("./check-repo.mjs", import.meta.url)), dir, "--history"], {
      encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH,
        GITHUB_REPOSITORY: slug, BLOB: id, VALUE: "ghp_" + "A".repeat(36) },
    });
  const repo = "Quisharoo/my-family";
  const accepted = "5532d00fc167d9c9238fe46038ddc0387fa02f43";
  const reviewed = scan(repo, accepted);
  assert.equal(reviewed.status, 0, reviewed.stderr);
  for (const result of [scan(repo, accepted.slice(0, -1) + "4"), scan("other/my-family", accepted)]) {
    assert.equal(result.status, 1, "Keep history exceptions scoped to the repository and full blob ID");
    assert.match(result.stderr, /build-viz-data\.mjs.*provider token/);
  }
});

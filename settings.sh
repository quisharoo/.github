#!/usr/bin/env bash
# Apply the shared repo settings to every public, non-archived, non-fork Quisharoo repo.
# Idempotent: run it again after creating a repo. Needs gh with admin on the repos.
#   ./settings.sh            all repos
#   ./settings.sh my-repo    one repo
set -euo pipefail

owner=Quisharoo
ruleset='{
  "name": "standard",
  "target": "branch",
  "enforcement": "active",
  "conditions": {"ref_name": {"include": ["~DEFAULT_BRANCH"], "exclude": []}},
  "bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request"}],
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {"type": "pull_request", "parameters": {
      "required_approving_review_count": 0,
      "dismiss_stale_reviews_on_push": false,
      "require_code_owner_review": false,
      "require_last_push_approval": false,
      "required_review_thread_resolution": false,
      "allowed_merge_methods": ["squash"]}},
    {"type": "required_status_checks", "parameters": {
      "strict_required_status_checks_policy": false,
      "required_status_checks": [{"context": "standard / check"}]}}
  ]
}'

if [ $# -gt 0 ]; then
  repos="$*"
  public="$repos"
else
  public=$(gh repo list "$owner" --visibility public --no-archived --limit 200 --json name --jq '.[].name')
  repos=$(gh repo list "$owner" --visibility public --no-archived --source --limit 200 --json name --jq '.[].name')
fi

# Forks get the same protection without changing how upstream branches merge.
for repo in $public; do
  slug="$owner/$repo"
  gh api -X PATCH "repos/$slug" \
    -f 'security_and_analysis[secret_scanning][status]=enabled' \
    -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled' >/dev/null
  gh api "repos/$slug" --jq '.security_and_analysis | [.secret_scanning.status, .secret_scanning_push_protection.status] | join(" ")' |
    grep -qx 'enabled enabled' || { echo "$slug: enable secret scanning and push protection in GitHub settings" >&2; exit 1; }
done

for repo in $repos; do
  slug="$owner/$repo"
  gh repo edit "$slug" --delete-branch-on-merge --enable-squash-merge --enable-auto-merge \
    --enable-merge-commit=false --enable-rebase-merge=false >/dev/null
  gh api -X PUT "repos/$slug/vulnerability-alerts" >/dev/null
  gh api -X PUT "repos/$slug/automated-security-fixes" >/dev/null
  gh api -X PUT "repos/$slug/private-vulnerability-reporting" >/dev/null
  # Least privilege: a workflow that writes declares its own permissions.
  gh api -X PUT "repos/$slug/actions/permissions/workflow" \
    -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false >/dev/null
  # A moved tag can't change what runs: GitHub refuses actions not pinned to a commit SHA.
  # Keeps the repo's allowed_actions as it is.
  allowed=$(gh api "repos/$slug/actions/permissions" --jq '.allowed_actions // "all"')
  gh api -X PUT "repos/$slug/actions/permissions" \
    -F enabled=true -f allowed_actions="$allowed" -F sha_pinning_required=true >/dev/null
  # A repo adds its own required checks, one status context per line, in
  # .github/required-checks. check-repo.mjs fails when the live rules differ.
  # required-checks.mjs owns the file's syntax, so this and the checker agree.
  # gh prints an error body on stdout, so read the file only when it exists.
  if ! extra=$(gh api -H 'Accept: application/vnd.github.raw+json' \
    "repos/$slug/contents/.github/required-checks" 2>/dev/null); then
    status=$(gh api -i "repos/$slug/contents/.github/required-checks" 2>/dev/null | head -1 || true)
    [[ $status == *" 404 "* ]] ||
      { echo "$slug: cannot read .github/required-checks ($status); retry" >&2; exit 1; }
    extra=""
  fi
  more=$(node "$(dirname -- "${BASH_SOURCE[0]}")/required-checks.mjs" <<<"$extra")
  strict=$(node "$(dirname -- "${BASH_SOURCE[0]}")/required-checks.mjs" --up-to-date <<<"$extra")
  repo_ruleset=$(jq --argjson more "$more" --argjson strict "$strict" '
    (.rules[] | select(.type == "required_status_checks") | .parameters) |=
      (.required_status_checks += $more | .strict_required_status_checks_policy = $strict)' <<<"$ruleset")
  id=$(gh api "repos/$slug/rulesets" --jq '.[] | select(.name == "standard") | .id')
  if [ -n "$id" ]; then
    gh api -X PUT "repos/$slug/rulesets/$id" --input - <<<"$repo_ruleset" >/dev/null
  else
    gh api -X POST "repos/$slug/rulesets" --input - <<<"$repo_ruleset" >/dev/null
  fi
  echo "$slug: settings applied"
done

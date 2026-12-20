import { readFileSync } from "node:fs";
import { check } from "./check.mjs";
import { readGitHub } from "./github.mjs";

const { GITHUB_EVENT_PATH, GITHUB_API_URL, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
const { pull_request, repository } = JSON.parse(readFileSync(GITHUB_EVENT_PATH));
await check(pull_request, repository.default_branch, path =>
  readGitHub(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
    token: GH_TOKEN,
    isPublic: !repository.private,
  }));
console.log("No dependency on another open pull request.");

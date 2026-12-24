// The one owner of what a public Quisharoo repo must not publish. check-repo.mjs
// applies it to tracked files and history; published-text.mjs applies it to a
// PR's title, body and commit messages. Usage: privateReason(line).
import { createHash } from "node:crypto";

// Compare candidates without publishing the owner's identifiers.
export const digest = value => createHash("sha256").update(value.toLowerCase()).digest("hex");
const personal = new Set([
  "151f887799c7ac121e65c74e2894bee567cf148bc06c733b2385eb86bb080c39",
  "e4981f0b83ed316c653535e961c4342dc7f683439d1aac1a5c4e042dd790f528",
  "294aa8d75483b8331e3ba6a7f24aea15202747f36de65197e7bc6194880b2558",
  "047de0f543c7e3596bb6dbd0e65f2c30357720a63eca423f08c52fae314f6806",
  "9fe430e5274621be518924ed90d2355f39eeb1d4d98fb00ea0022f3a26ba5595",
  "07ed400759a0f606a8b5bfa84712aabe7d1b1c45cb6536c8a5727446b6647b84",
  "c00ba46a18301090415137204d384fcd23d85f92a342c81f58f3cc2f5a9421fc",
  "d6a81f224bbf2f7c22baddbd5d40730eb20cfb0b3d74e10cab61788214caceb1",
]);
// Unique machine names, private anywhere in a line. Common nicknames stay in
// personal, private only in host position, so prose about them passes.
const machines = new Set([
  "ad8b7052a10156a1e024f636542b58f33d06e2d81988d289474dce208b543703",
  "120c5ac04b5c15cdf6b471f7b13d4394f1c001d7a5779ab6a10496ce33718ba7",
]);
const privateRules = [
  ["private DNS name", /\b[\w-]+\.ts\.net\b/i],
  ["shared network address", /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){2}\b/],
  ["private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ["provider token", /\b(?:gh[pousr]_[a-z\d]{30,}|github_pat_[a-z\d_]{22,}|xox[baprs]-[a-z\d-]{10,}|sk-(?:proj-)?[a-z\d_-]{24,}|(?:AKIA|ASIA)[A-Z\d]{16}|sk_live_[a-z\d]{20,}|glpat-[\w-]{20,})/i],
  ["raw secret", /^\s*[a-f\d]{64}\s*$/i],
];

/** @returns {string | undefined} why the line must not be published */
export function privateReason(line) {
  if (/\bpublic-ok:\s+\S/.test(line)) return undefined;
  let reason = privateRules.find(([, pattern]) => pattern.test(line))?.[0];
  if (/\/users\/|@/i.test(line)) {
    for (const [candidate] of line.matchAll(/\/Users\/[\w-]+|[\w.+-]{1,64}@[\w.-]{1,128}\.[a-z]+/gi)) {
      if (personal.has(digest(candidate))) reason = "personal address or path";
    }
  }
  for (const [name] of line.matchAll(/\b[a-z\d][\w-]*-[\w-]+\b/gi)) {
    if (machines.has(digest(name))) reason = "private machine name";
  }
  // Common words are private only in host position.
  if (/ssh|scp|sftp|rsync|host|@/i.test(line)) {
    for (const [, host] of line.matchAll(/(?:\b(?:ssh|scp|sftp|rsync|Host(?:Name)?)\s+(?:-[ipFJlo]\s+\S+\s+|-[^\s]+\s+)*|ssh:\/\/|@)(?:[\w.-]+@)?([\w-]+)\b(?!\.[\w-])/gi)) {
      if (personal.has(digest(host))) reason = "private SSH host";
    }
  }
  // A literal synthetic PEM fixture, including its entire body and footer.
  if (reason === "private key" && digest(line) === "aeed38a39e8b6d2438b144cff3950c439e11813e65e25380daf0e001e46217e7") return undefined;
  return reason;
}

// hub-ch6x5: owner-reviewed versions in public history only. A byte change
// produces a different Git blob ID and gets the full scan again.
const acceptedHistory = new Map([
  ["quisharoo/give-yourself-a-raise", new Set([
    "0ef27d4c848baa709975173052f4728275bdb969", // .beads/issues.jsonl
    "4a0be226058f4cc260eeed7b1d0541f5b6c32b2c", // .beads/issues.jsonl
    "d566395d9e9edcd9fbfc79671445705b7cb1cb61", // .beads/issues.jsonl
    "bc3bfa2bc729daa8c260e4c876be47b449a31651", // docs/privacy-policy.md
    "fb8f88b50547176c0b267348c7de59f500927764", // docs/privacy-policy.md
    "7dbdd0175c09750ef98a4a90c6ef1116bb5e4868", // docs/terms-of-service.md
    "c2365a48638dc0cbf324f868721f5567e015f3fe", // docs/terms-of-service.md
    "6550d1536938e18b37db42d44e73d0e218c7588a", // site/privacy/index.html
    "7f0468018aba55964ec77fea17fddd3d852c5c75", // site/privacy/index.html
    "2fc0cfa8296ed926684dbf4cc81d361872806f75", // site/terms/index.html
    "467a8b09a856fcbfb7fdbb377966e07e44ffb906", // site/terms/index.html
    "1782c2b08be739d4a7ede7416cb81b7516b99d33", // src/app/privacy/page.tsx
    "d73f8105d6be82738e1dac440f71f0427fc1ed0b", // src/app/privacy/page.tsx
    "255a08d96a5b9bfa84659a7528280e4e8c47d6c0", // src/app/terms/page.tsx
    "57ed264c389e006f34e839cefab6b9ede3fb3602", // src/lib/legal/documents.ts
  ])],
  ["quisharoo/my-family", new Set([
    "5532d00fc167d9c9238fe46038ddc0387fa02f43", // build-viz-data.mjs
  ])],
]);

export function acceptedHistoryBlob(repository, id) {
  return acceptedHistory.get(repository?.toLowerCase())?.has(id) ?? false;
}

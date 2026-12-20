import test from "node:test";
import assert from "node:assert/strict";
import { readGitHub } from "./github.mjs";

const url = "https://api.github.com/repos/o/r/pulls?state=open&per_page=100&page=1";
const reply = (status, body = []) => ({ status, ok: status < 300, json: async () => body });
const replies = list => {
  const calls = [];
  return { calls, fetch: async (_url, options) => (calls.push(options.headers), list.shift()()) };
};

test("a transient 503 is retried and then succeeds", async () => {
  const f = replies([() => reply(503), () => reply(429), () => reply(200, [1])]);
  assert.deepEqual(await readGitHub(url, { token: "t", fetch: f.fetch, delays: [0, 0, 0] }), [1]);
  assert.equal(f.calls.length, 3);
});

test("a network error is retried", async () => {
  const f = replies([() => { throw new Error("reset"); }, () => reply(200, [2])]);
  assert.deepEqual(await readGitHub(url, { token: "t", fetch: f.fetch, delays: [0] }), [2]);
});

test("a persistent 503 fails after the retries, naming the status", async () => {
  const f = replies([() => reply(503), () => reply(503)]);
  await assert.rejects(readGitHub(url, { token: "t", fetch: f.fetch, delays: [0] }), /GitHub returned 503/);
  assert.equal(f.calls.length, 2);
});

test("a 404 fails at once without retrying", async () => {
  const f = replies([() => reply(404)]);
  await assert.rejects(readGitHub(url, { token: "t", fetch: f.fetch, delays: [0, 0] }), /GitHub returned 404/);
  assert.equal(f.calls.length, 1);
});

test("a public repo's PR list falls back to an anonymous read on 403", async () => {
  const f = replies([() => reply(403), () => reply(200, [3])]);
  assert.deepEqual(await readGitHub(url, { token: "t", isPublic: true, fetch: f.fetch, delays: [] }), [3]);
  assert.deepEqual(f.calls[1], {});
});

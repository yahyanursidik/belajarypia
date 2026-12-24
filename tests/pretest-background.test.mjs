import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const worker = await readFile(new URL("../public/pretest-sync.js", import.meta.url), "utf8");

function queue(fetch) {
  const jobs = new Map();
  const cache = {
    keys: () => Array.from(jobs.keys()),
    match: (key) => jobs.has(key) ? Response.json(jobs.get(key)) : undefined,
    delete: (key) => jobs.delete(key),
  };
  let listener;
  runInNewContext(worker, {
    self: { addEventListener: (name, fn) => { assert.equal(name, "sync"); listener = fn; } },
    URL, AbortSignal, fetch, caches: { open: () => cache },
  });
  return {
    jobs,
    sync() {
      let task;
      listener({ tag: "ypia-pretest-sync-v1", waitUntil: (p) => { task = p; } });
      return task;
    },
  };
}

const sample = {
  id: "one", endpoint: "https://example.test", apiKey: "public-test-key", created: Date.now(),
  body: { p_action: "sync", p_access_key: "one-write", p_answers: { answers: { 72: 1 }, index: 72 } },
};

test("worker only sends unexpired background saves and retries transient errors", async () => {
  let status = 503;
  const calls = [];
  const { jobs, sync } = queue(async (url, request) => {
    assert.equal(url.pathname, "/rest/v1/rpc/admission_pretest_candidate");
    assert.equal(request.credentials, "omit");
    calls.push(JSON.parse(request.body));
    return { status };
  });
  jobs.set("draft", sample);
  jobs.set("expired", { ...sample, created: Date.now() - 86400001 });
  jobs.set("submission", { ...sample, body: { p_action: "submit" } });
  await assert.rejects(sync(), /Retry/);
  assert.deepEqual(Array.from(jobs.keys()), ["draft"]);
  status = 200;
  await sync();
  assert.deepEqual(calls, [sample.body, sample.body]);
  assert.equal(jobs.size, 0);
});

test("a late background reply cannot discard a newer queue entry, stale revisions stop retrying", async () => {
  const { jobs, sync } = queue(async () => {
    jobs.set("draft", { ...sample, id: "two" });
    return { status: 400 };
  });
  jobs.set("draft", sample);
  await sync();
  assert.equal(jobs.get("draft").id, "two");
  await sync();
  assert.equal(jobs.size, 0);
});

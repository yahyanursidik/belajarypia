import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  backupFor, needsSave, pretestDraftKey, readBackup, recoverWork, writeBackup,
} from "../src/lib/pretestDraft.ts";
import { PretestRequestError, PretestSession } from "../src/lib/pretestSession.ts";

const initial = {
  choice_id: "choice", attempt_no: 1, updated_at: "before", status: "pending",
  answers: {}, draft_index: null, can_work: true, score: null, question_count: 80,
  sync_token: "private-write-token",
  questions: Array.from({ length: 80 }, () => ({ prompt: "Private question", options: ["A", "B", "C"] })),
};
const saved = (work, version = "after") => ({
  ...initial, status: "in_progress", answers: work.answers, draft_index: work.index, updated_at: version,
});
const done = { ...initial, can_work: false, submitted: true, score: null, status: "completed", answers: null, questions: null };
const createStorage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
};

function browser(t) {
  globalThis.window = { localStorage: createStorage(), sessionStorage: createStorage() };
  t.after(() => { delete globalThis.window; });
  return globalThis.window;
}

function start(t, request, { server = initial, online = true, background = () => {} } = {}) {
  const session = new PretestSession(server, online, request, background);
  const stop = session.start();
  t.after(stop);
  return { session, stop };
}

test("73/80 survives a lost connection, tab closure, and reopening with an older server draft", async (t) => {
  const device = browser(t);
  let queued;
  const old = start(t, () => assert.fail("offline request"), {
    online: false, background: (_, work) => { queued = work; },
  });
  for (let n = 0; n < 73; n++) old.session.answer(n, n % 3);
  const local = device.localStorage.getItem(pretestDraftKey(initial));
  assert.equal(Object.keys(JSON.parse(local).answers).length, 73);
  assert.equal(JSON.parse(local).index, 72);
  assert(!local.includes("private-write-token") && !local.includes("Private question"));
  assert.equal(queued.index, 72);
  old.stop();
  device.sessionStorage = createStorage();
  const actions = [];
  const { session } = start(t, async (action, _signal, server, work) => {
    actions.push(action);
    assert.equal(server.updated_at, "before");
    assert.equal(Object.keys(work.answers).length, 73);
    assert.equal(work.answers[72], 0);
    return saved(work);
  });
  assert.equal(session.snapshot().work.index, 72);
  await session.flush();
  assert.deepEqual(actions, ["save"]);
  assert.equal(needsSave(session.snapshot().server, session.snapshot().work), false);
  assert.deepEqual(readBackup(session.snapshot().server).answers, {});
});

test("automatic save is coalesced, but every edit and jump is durable immediately", async (t) => {
  browser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const { session } = start(t, async (action, _signal, _server, work) => {
    calls.push(action);
    return saved(work);
  });
  session.go(0);
  session.answer(0, 1);
  session.answer(0, 0);
  session.go(77);
  assert.equal(readBackup(initial).index, 77);
  assert.equal(readBackup(initial).answers[0], 0);
  t.mock.timers.tick(899);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.deepEqual(calls, ["save"]);
  assert.equal(recoverWork(session.snapshot().server, null).index, 77);
  t.mock.timers.tick(5000);
  assert.deepEqual(calls, ["save"]);
});

test("reconnection flushes pending answers without submitting, even when all questions are filled", async (t) => {
  browser(t);
  const actions = [];
  const { session } = start(t, async (action, _signal, _server, work) => {
    actions.push(action);
    return saved(work);
  });
  session.connection(false);
  for (let i = 0; i < 80; i++) session.answer(i, 0);
  await session.submit();
  assert.deepEqual(actions, []);
  session.connection(true);
  session.connection(true);
  await setImmediate();
  assert.deepEqual(actions, ["save"]);
  assert.equal(session.snapshot().server.status, "in_progress");
});

test("a late save cannot undo edits and submit waits for its new revision", async (t) => {
  const storage = browser(t);
  const pending = Promise.withResolvers();
  const actions = [];
  const { session } = start(t, async (action, _signal, server, work) => {
    actions.push([action, server.updated_at, work.answers[0]]);
    if (action === "save") await pending.promise;
    return action === "save" ? saved(work) : done;
  });
  for (let i = 0; i < 80; i++) session.answer(i, 0);
  void session.flush();
  session.answer(0, 2);
  const result = session.submit();
  void session.submit();
  assert.equal(actions.length, 1);
  pending.resolve();
  await result;
  assert.deepEqual(actions, [["save", "before", 0], ["submit", "after", 2]]);
  assert.equal(storage.localStorage.getItem(pretestDraftKey(initial)), null);
  assert.deepEqual(session.snapshot().work.answers, {});
  session.connection(true);
  assert.equal(actions.length, 2);
});

test("an uncertain save re-reads during backoff and keeps edits made after dispatch", async (t) => {
  browser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const actions = [];
  const { session } = start(t, async (action, _signal, server, work) => {
    actions.push([action, server.updated_at]);
    if (actions.length === 1) throw new TypeError("Failed to fetch");
    if (action === "view") return saved({ answers: { 0: 1 }, index: 0 });
    return saved(work, "last");
  });
  session.answer(0, 1);
  await session.flush();
  assert.equal(session.snapshot().phase, "retry");
  session.answer(0, 2);
  session.go(12);
  t.mock.timers.tick(4100);
  await setImmediate();
  t.mock.timers.tick(1);
  await setImmediate();
  assert.deepEqual(actions, [["save", "before"], ["view", "before"], ["save", "after"]]);
  assert.equal(session.snapshot().server.answers[0], 2);
  assert.equal(session.snapshot().server.draft_index, 12);
});

test("recovery handles reverting an answer while its previous value was still in flight", () => {
  const before = { ...initial, answers: { 0: 0 } };
  const local = backupFor(before, { index: 13, answers: { 0: 0 }, started: true, conflicts: [] }, { 0: 2 });
  const next = saved({ index: 12, answers: { 0: 2 } });
  const recovered = recoverWork(next, local);
  assert.deepEqual(recovered.answers, { 0: 0 });
  assert.deepEqual(recovered.conflicts, []);
  assert.equal(needsSave(next, recovered), true);
});

test("overlapping edits pause synchronization until resolved and preserve disjoint edits", async (t) => {
  browser(t);
  const remote = saved({ index: 4, answers: { 0: 1, 1: 2 } });
  const actions = [];
  const { session } = start(t, async (action, _signal, server, work) => {
    actions.push(action);
    if (actions.length === 1) throw new PretestRequestError("refresh", "Draf pre-test sudah berubah.");
    if (action === "view") return remote;
    assert.equal(server.updated_at, "after");
    return saved(work, "merged");
  });
  session.answer(0, 2);
  session.answer(72, 0);
  await session.flush();
  await session.flush();
  assert.deepEqual(session.snapshot().work.conflicts, [0]);
  assert.deepEqual(recoverWork(remote, readBackup(remote)).conflicts, [0]);
  await session.flush();
  await session.submit();
  assert.deepEqual(actions, ["save", "view"]);
  session.answer(0, 1);
  await session.flush();
  assert.deepEqual(session.snapshot().server.answers, { 0: 1, 1: 2, 72: 0 });
  assert.deepEqual(actions, ["save", "view", "save"]);
});

test("a lost final response checks for a hidden score and never automatically submits twice", async (t) => {
  browser(t);
  const actions = [];
  const { session } = start(t, async (action) => {
    actions.push(action);
    if (action === "submit") throw new Error("lost");
    return done;
  });
  for (let n = 0; n < 80; n++) session.answer(n, 0);
  await session.submit();
  assert.ok(readBackup(initial));
  await session.flush();
  assert.equal(session.snapshot().server.submitted, true);
  assert.equal(readBackup(initial), null);
  assert.deepEqual(actions, ["submit", "view"]);
});

test("storage fallback, old session drafts, invalid answers, attempts and choice isolation", (t) => {
  const device = browser(t);
  const key = pretestDraftKey(initial);
  device.sessionStorage.setItem(key, JSON.stringify({ version: "before", answers: { 0: 0, 2: 1 } }));
  const legacy = recoverWork(initial, readBackup(initial));
  assert.equal(legacy.index, 1);
  assert.equal(legacy.answers[0], 0);
  assert.equal(writeBackup(initial, backupFor(initial, legacy)), "device");
  assert.equal(device.sessionStorage.getItem(key), null);
  assert.equal(readBackup({ ...initial, attempt_no: 2 }), null);
  assert.equal(readBackup({ ...initial, choice_id: "other" }), null);
  assert.equal(readBackup(done), null);
  for (const answers of [{ 80: 0 }, { 1: -1 }, { 72: 3 }, { 0: null }, { 0: "0" }, { "01": 1 }, []]) {
    device.localStorage.setItem(key, JSON.stringify({ version: "before", answers }));
    assert.equal(readBackup(initial), null);
  }
  device.localStorage.setItem(key, "invalid");
  assert.equal(readBackup(initial), null);
  device.localStorage.setItem = () => { throw new Error("disabled"); };
  assert.equal(writeBackup(initial, backupFor(initial, legacy)), "tab");
  device.sessionStorage.setItem = device.localStorage.setItem;
  assert.equal(writeBackup(initial, backupFor(initial, legacy)), "none");
});

test("an expired link or a new attempt stops the queue without deleting the original backup", async (t) => {
  browser(t);
  for (const other of [null, { ...initial, attempt_no: 2 }]) {
    const calls = [];
    const { session, stop } = start(t, async (action) => { calls.push(action); return other; });
    session.answer(72, 2);
    await session.flush();
    assert.equal(session.snapshot().phase, "blocked");
    session.connection(true);
    await session.submit();
    assert.deepEqual(calls, ["save"]);
    assert.equal(readBackup(initial).answers[72], 2);
    assert.equal(readBackup({ ...initial, attempt_no: 2 }), null);
    stop();
  }
});

test("with the old RPC a local cursor survives without repeatedly saving the same answers", async (t) => {
  browser(t);
  const server = { ...initial, draft_index: undefined };
  const calls = [];
  const { session } = start(t, async (action, _signal, _server, work) => {
    calls.push(action);
    return { ...saved(work), draft_index: undefined };
  }, { server });
  session.answer(0, 0);
  await session.flush();
  session.go(69);
  await session.flush();
  const current = session.snapshot().server;
  assert.deepEqual(calls, ["save"]);
  assert.equal(recoverWork(current, readBackup(current)).index, 69);
});

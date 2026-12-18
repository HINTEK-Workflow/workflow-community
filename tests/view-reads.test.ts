import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { nodeReads, partKey, partTabReads, placeKey, placeOwner, storeListAddress, storeReads } from "../features/maintenance/maintenance-reads";
import { createReadIntent, FLIGHT_GRACE_MS, joinViewRead, loadViewReads, viewReadsReady, type ViewRead } from "../lib/workflow/view-reads";
import { currentWorkspaceCacheScope, enterWorkspaceCacheScope, noteWorkspaceChange, readWorkspaceCache, resetWorkspaceCacheForTests, workspaceCacheScope, writeWorkspaceCache } from "../lib/workflow/workspace-cache";

// Det man tittar på ligger kvar tills det nya är klart (2026-12-14): what a view needs is read before it is drawn.
const browser = globalThis as { window?: unknown };
const before = browser.window;
let scope: string | null = null;
beforeEach(() => {
  browser.window = globalThis;
  resetWorkspaceCacheForTests();
  scope = workspaceCacheScope({ id: "u-1", organizationId: "org-1", viewAs: null, role: "USER", memberRole: "MEMBER", workflowPermissions: {} });
  enterWorkspaceCacheScope(scope);
  assert.equal(currentWorkspaceCacheScope(), scope);
});
afterEach(() => { resetWorkspaceCacheForTests(); if (before === undefined) delete browser.window; else browser.window = before; });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const signal = () => new AbortController().signal;

/** A read that is answered when the test says so. */
function slowRead(key: string) {
  const calls: { answer: (value: unknown) => void; fail: (cause: Error) => void; signal: AbortSignal }[] = [];
  const read: ViewRead = { key, read: (own) => new Promise((answer, fail) => { calls.push({ answer, fail, signal: own }); }) };
  return { read, calls };
}

test("a view is ready when all of it is kept, also what the answers lead to", async () => {
  const picture: ViewRead = { key: "/picture", read: async () => "drawn" };
  const card: ViewRead<{ picture: boolean }> = { key: "/card", read: async () => ({ picture: true }), then: (answer) => answer.picture ? [picture] : [] };
  assert.equal(viewReadsReady(scope, []), true);
  assert.equal(viewReadsReady(scope, [card]), false);
  writeWorkspaceCache(scope, "/card", { picture: true });
  assert.equal(viewReadsReady(scope, [card]), false, "the card's picture is still missing");
  await loadViewReads(scope, [card], signal());
  assert.equal(viewReadsReady(scope, [card]), true);
  // Something is saved anywhere: what is kept is read again before it is shown under a new name.
  noteWorkspaceChange();
  assert.equal(viewReadsReady(scope, [card]), false);
  assert.ok(readWorkspaceCache(scope, "/card"), "the old answer is still there for the view that shows it");
});

test("the same read is made once, however many ask for it", async () => {
  const { read, calls } = slowRead("/same");
  const first = loadViewReads(scope, [read], signal()), second = loadViewReads(scope, [read], signal());
  const joined = joinViewRead(scope, "/same", signal());
  assert.equal(calls.length, 1);
  calls[0].answer("svar");
  await Promise.all([first, second]);
  assert.equal(await joined, "svar");
  assert.equal(joinViewRead(scope, "/same", signal()), null, "nothing is on its way any more");
});

test("a read nobody waits for is ended after a moment, one that is taken over goes on", async () => {
  const left = slowRead("/left"), taken = slowRead("/taken");
  const leave = new AbortController();
  void loadViewReads(scope, [left.read, taken.read], leave.signal);
  leave.abort();
  const over = joinViewRead(scope, "/taken", signal());
  await wait(FLIGHT_GRACE_MS + 40);
  assert.equal(left.calls[0].signal.aborted, true);
  assert.equal(taken.calls[0].signal.aborted, false);
  taken.calls[0].answer(1);
  assert.equal(await over, 1);
});

test("an answer from before a change is never taken for the new one", async () => {
  const { read, calls } = slowRead("/card");
  const first = loadViewReads(scope, [read], signal());
  noteWorkspaceChange();
  const second = loadViewReads(scope, [read], signal());
  assert.equal(calls.length, 2, "the change begins a read of its own");
  calls[1].answer("new");
  await second;
  calls[0].answer("old");
  await first;
  assert.equal(viewReadsReady(scope, [read]) && readWorkspaceCache(scope, "/card")?.value === "old", false, "the old answer is not trusted");
});

test("a failed read is left to the view", async () => {
  const { read, calls } = slowRead("/fails");
  const load = loadViewReads(scope, [read], signal());
  calls[0].fail(new Error("500"));
  await load;
  assert.equal(viewReadsReady(scope, [read]), false);
});

test("the pointer has to rest on a row, and reads only so many views", async () => {
  let time = 0;
  const started: string[] = [];
  const of = (key: string): ViewRead[] => [{ key, read: async () => { started.push(key); return key; } }];
  const intent = createReadIntent(() => scope, { delayMs: 10, limit: 2, windowMs: 1000, now: () => time });
  intent.point("a", () => of("a")); intent.point("b", () => of("b"));
  await wait(40);
  assert.deepEqual(started, ["b"], "a row passed on the way is not read");
  intent.point(null, () => []); intent.point("b", () => of("b"));
  await wait(40);
  assert.deepEqual(started, ["b"], "what is kept is not read again");
  for (const key of ["c", "d"]) { intent.point(key, () => of(key)); await wait(40); }
  assert.deepEqual(started, ["b", "c"], "the limit");
  time = 2000;
  intent.point("e", () => of("e")); await wait(40);
  assert.deepEqual(started, ["b", "c", "e"]);
  intent.stop();
});

test("what Underhåll's views read, by name", () => {
  const keys = (reads: readonly { key: string }[]) => reads.map((item) => item.key);
  assert.ok(keys(nodeReads(partKey("m1"), false)).includes("/api/maintenance?part=detail&id=m1"));
  assert.ok(keys(nodeReads(partKey("m1"), true)).includes("/api/maintenance?part=image_map&scope=part&id=m1"));
  assert.deepEqual(keys(nodeReads(placeKey("p1"), true)), ["/api/maintenance?part=image_map&scope=place&id=p1"]);
  assert.deepEqual(keys(nodeReads(placeKey("p1"), false)), ["/api/maintenance?part=place_cost&id=p1", "/api/maintenance?part=follow_up&scope=place&id=p1"]);
  assert.equal(placeOwner("none"), null);
  assert.deepEqual(partTabReads("Arbetsordrar", "m1"), [], "read with the card: the tab's number comes from it");
  const list = storeListAddress({ sort: "name", store: "s 1", q: " lager " });
  assert.equal(list, "/api/maintenance?part=store&filter=all&sort=name&store=s+1&q=lager");
  assert.deepEqual(keys(storeReads({ list, store: "s1", article: null, log: true })), [list, "/api/maintenance?part=store_place&id=s1", "/api/maintenance?part=log&store=s1"]);
  assert.deepEqual(keys(storeReads({ list, store: null, article: "a1", log: false })), [list, "/api/maintenance?part=store_article&id=a1"]);
});

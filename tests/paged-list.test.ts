import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appendPage, keepPagedItems, LIST_PAGE_MAX, LIST_PAGE_SIZE, pageAnswer, pageOf, pageRequest, withCursor } from "../lib/paged-list";

// Visa fler (2026-09-26, igen 2026-12-05): "hämta inte data i onödan" and a Visa fler-knapp wherever a list can grow long.
const params = (query: string) => new URLSearchParams(query);

test("a page is asked for with cursor (the offset) and read with one row more than it shows", () => {
  assert.deepEqual(pageRequest(null), { skip: 0, take: LIST_PAGE_SIZE + 1, size: LIST_PAGE_SIZE });
  assert.deepEqual(pageRequest(params("cursor=40"), 20), { skip: 40, take: 21, size: 20 });
  assert.deepEqual(pageRequest(params("cursor=-1"), 20).skip, 0, "a broken cursor is the first page");
  assert.deepEqual(pageRequest(params("cursor=abc"), 20).skip, 0);
  assert.equal(pageRequest(params("size=30"), 20).size, 30, "a list may ask for a size within the bounds");
  assert.equal(pageRequest(params("size=5000"), 20).size, 20, "never more than the bound");
  assert.equal(pageRequest(null, 500).size, LIST_PAGE_MAX, "the server's own size is bounded too");
});

test("the answer says next only when the extra row came", () => {
  const page = { skip: 20, take: 3, size: 2 };
  assert.deepEqual(pageAnswer(["a", "b", "c"], page, 9), { items: ["a", "b"], next: "22", total: 9 });
  assert.deepEqual(pageAnswer(["a", "b"], page), { items: ["a", "b"], next: null });
  const all = Array.from({ length: 7 }, (_, at) => ({ id: String(at) }));
  assert.deepEqual(pageOf(all, pageRequest(params("cursor=5"), 5)), { items: [{ id: "5" }, { id: "6" }], next: null, total: 7 });
  assert.deepEqual(pageOf(all, pageRequest(null, 5), null), { items: all.slice(0, 5), next: "5" }, "no total when the list does not count");
  assert.equal(pageRequest(null, 2).size, 5, "never fewer than five rows a page");
});

test("Visa fler adds the next page without a row twice; read again, the first page keeps the added ones", () => {
  type Page = { items: { id: string }[]; next: string | null; total: number; extra: string };
  const first: Page = { items: [{ id: "a" }, { id: "b" }], next: "2", total: 4, extra: "kept" };
  const more = appendPage<Page, { id: string }>(first, { items: [{ id: "b" }, { id: "c" }], next: null, total: 4, extra: "x" });
  assert.deepEqual(more, { items: [{ id: "a" }, { id: "b" }, { id: "c" }], next: null, total: 4, extra: "kept" });
  const fresh: Page = { items: [{ id: "new" }, { id: "a" }], next: "2", total: 5, extra: "kept" };
  assert.deepEqual(keepPagedItems(fresh, more).items.map((item) => item.id), ["new", "a", "c"], "the pages Visa fler added stay");
  assert.equal(keepPagedItems(fresh, more).next, null);
  const whole: Page = { ...fresh, next: null };
  assert.equal(keepPagedItems(whole, more), whole, "a whole first page is the list");
});

test("the next page's address keeps every choice and sets the cursor", () => {
  assert.equal(withCursor("/api/maintenance?part=store&q=filter", "25"), "/api/maintenance?part=store&q=filter&cursor=25");
  assert.equal(withCursor("/api/maintenance?part=store&cursor=25", "50"), "/api/maintenance?part=store&cursor=50");
  assert.equal(withCursor("/api/x", "5"), "/api/x?cursor=5");
});

test("ShowMore is the one footer: hasMore from the server, the app's row with native, and the hook reads a page at a time", () => {
  const ui = readFileSync("features/kfid/ui.tsx", "utf8");
  assert.match(ui, /export function ShowMore\(\{ shown, total, hasMore, busy = false, onMore, testId, native = false/);
  const hook = readFileSync("features/kfid/use-paged-list.ts", "utf8");
  assert.match(hook, /keepPagedItems/);
  assert.match(hook, /appendPage/);
  // The long lists of 0.99.3 use the shared parts, never a list read whole with a silent cap.
  for (const file of ["features/maintenance/plan-list.tsx", "features/maintenance/maintenance-store.tsx", "features/maintenance/maintenance-history.tsx", "features/maintenance/maintenance-follow-up.tsx", "features/maintenance/store-cards.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /usePagedList/, file);
    assert.match(source, /<ShowMore /, file);
  }
  assert.doesNotMatch(readFileSync("lib/maintenance/plan-server.ts", "utf8"), /ALL_PLANS_LIMIT/);
  assert.doesNotMatch(readFileSync("lib/maintenance/store-server.ts", "utf8"), /orderBy: \{ name: "asc" \}, take: 500,/);
});

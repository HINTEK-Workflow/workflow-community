import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BULK_LIMIT, bulkOutcomeMessage, failureLines, foldEach, limitIds, markedLabel, planBulk, readEach, removeEach, selectedLabel, selectionState, toggleAllOnPage, toggleOne } from "../lib/kfid/bulk-selection";

// Flerval i papperskorgen (2026-10-19): the rules the shared record-archive component and the records route use.
const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

test("selectionState tells none, some and all on the page", () => {
  assert.equal(selectionState([], ["a", "b"]), "none");
  assert.equal(selectionState(["a"], ["a", "b"]), "some");
  assert.equal(selectionState(["a", "b", "x"], ["a", "b"]), "all");
  assert.equal(selectionState(["a"], []), "none");
});

test("Markera alla på sidan keeps marks from other pages and never passes the limit", () => {
  assert.deepEqual(toggleAllOnPage(["x"], ["a", "b"], true), ["x", "a", "b"]);
  assert.deepEqual(toggleAllOnPage(["x", "a", "b"], ["a", "b"], false), ["x"]);
  assert.equal(toggleAllOnPage(ids(90), ids(150), true).length, BULK_LIMIT);
  assert.equal(limitIds(ids(300)).length, BULK_LIMIT);
  assert.deepEqual(toggleOne(["a"], "a", true), ["a"]);
  assert.deepEqual(toggleOne(["a"], "b", true), ["a", "b"]);
  assert.deepEqual(toggleOne(["a", "b"], "a", false), ["b"]);
});

test("the count reads 1 vald / N valda", () => {
  assert.equal(selectedLabel(1), "1 vald");
  assert.equal(selectedLabel(3), "3 valda");
});

test("planBulk checks every post: missing and wrong-state posts fail, the rest goes through", () => {
  const found = [{ id: "a", deletedAt: new Date() }, { id: "b", deletedAt: null }];
  const purge = planBulk("purge", ["a", "b", "zz", "a"], found);
  assert.deepEqual(purge.apply, ["a"]);
  assert.deepEqual(purge.failed.map((f) => f.id), ["b", "zz"]);
  assert.deepEqual(planBulk("restore", ["a", "b"], found).apply, ["a"]);
  assert.deepEqual(planBulk("delete", ["a", "b"], found).apply, ["b"]);
  assert.deepEqual(planBulk("delete", [], found), { apply: [], failed: [] });
});

test("the message says how many went through when something failed", () => {
  assert.deepEqual(bulkOutcomeMessage("restore", { ok: 3, failed: [] }), { text: "3 poster återställda.", error: false });
  assert.deepEqual(bulkOutcomeMessage("purge", { ok: 1, failed: [] }, ["kund", "kunder"]), { text: "1 kund raderad.", error: false });
  const part = bulkOutcomeMessage("purge", { ok: 2, failed: [{ id: "x", reason: "Posten finns inte." }] }, ["kund", "kunder"]);
  assert.equal(part.error, true);
  assert.match(part.text, /^2 av 3 kunder raderade\. 1 gick inte\./);
  assert.match(bulkOutcomeMessage("delete", { ok: 0, failed: [{ id: "x", reason: "Nej." }] }).text, /^Ingen post blev flyttad till papperskorgen\./);
});

// Markera flera i listorna (2026-12-21, 0.99.27): the marked records go one by one through the call that removes a single one.
test("the count in the list's head reads Inget markerat, 1 markerad and N markerade", () => {
  assert.deepEqual([0, 1, 4].map(markedLabel), ["Inget markerat", "1 markerad", "4 markerade"]);
});

test("the message follows the word's gender: borttagen, borttaget, borttagna", () => {
  assert.equal(bulkOutcomeMessage("remove", { ok: 1, failed: [] }, ["rapport", "rapporter"]).text, "1 rapport borttagen.");
  assert.equal(bulkOutcomeMessage("remove", { ok: 1, failed: [] }, ["instrument", "instrument"], "ett").text, "1 instrument borttaget.");
  assert.equal(bulkOutcomeMessage("remove", { ok: 3, failed: [] }, ["instrument", "instrument"], "ett").text, "3 instrument borttagna.");
  assert.equal(bulkOutcomeMessage("delete", { ok: 1, failed: [] }, ["dokument", "dokument"], "ett").text, "1 dokument flyttat till papperskorgen.");
  assert.equal(bulkOutcomeMessage("restore", { ok: 1, failed: [] }, ["dokument", "dokument"], "ett").text, "1 dokument återställt.");
  assert.equal(bulkOutcomeMessage("remove", { ok: 0, failed: [{ id: "a", reason: "Låst." }] }, ["utkast", "utkast"], "ett").text, "Inget utkast blev borttaget. Låst.");
});

test("removeEach: one refused never stops the others, each says its own reason, and the same id is sent once", async () => {
  const sent: string[] = [];
  const outcome = await removeEach(["a", "b", "a", "c"], async (id) => { sent.push(id); if (id === "b") throw new Error("Arbetsordern har ett signerat protokoll."); });
  assert.deepEqual(sent, ["a", "b", "c"]);
  assert.deepEqual(outcome, { ok: 2, failed: [{ id: "b", reason: "Arbetsordern har ett signerat protokoll." }] });
  assert.deepEqual(failureLines(outcome, () => "Byt filter"), ["Byt filter: Arbetsordern har ett signerat protokoll."]);
  assert.deepEqual(failureLines(outcome, () => " "), ["(utan namn): Arbetsordern har ett signerat protokoll."]);
});

test("removeEach stops asking without a session or a connection, and never sends more than the limit", async () => {
  for (const status of [0, 401]) {
    const sent: string[] = [];
    const outcome = await removeEach(["a", "b", "c"], async (id) => { sent.push(id); if (id === "b") throw Object.assign(new Error("Logga in igen."), { status }); });
    assert.deepEqual(sent, ["a", "b"], String(status));
    assert.deepEqual(outcome, { ok: 1, failed: [{ id: "b", reason: "Logga in igen." }, { id: "c", reason: "Logga in igen." }] });
  }
  // Bekräfta att det är du was closed: it must not come back once for every marked row.
  let asked = 0;
  await removeEach(["a", "b", "c"], async () => { asked += 1; throw Object.assign(new Error("Bekräfta att det är du."), { status: 403, details: { reauth: true } }); });
  assert.equal(asked, 1);
  let calls = 0;
  const many = await removeEach(ids(BULK_LIMIT + 2), async () => { calls += 1; });
  assert.equal(calls, BULK_LIMIT);
  assert.equal(many.ok, BULK_LIMIT);
  assert.deepEqual(many.failed.map((failure) => failure.id), [`id${BULK_LIMIT}`, `id${BULK_LIMIT + 1}`]);
});

test("foldEach makes every removal on what the one before left, and a refused one leaves it as it was", async () => {
  const { state, outcome } = await foldEach(["a", "b", "c"], ["a", "b", "c"], (rows, id) => { if (id === "b") throw new Error("Nej."); return rows.filter((row) => row !== id); });
  assert.deepEqual(state, ["b"]);
  assert.deepEqual(outcome, { ok: 2, failed: [{ id: "b", reason: "Nej." }] });
});

test("readEach keeps the order and reads a few at a time", async () => {
  let open = 0, most = 0;
  const answers = await readEach(ids(12), async (id) => { open += 1; most = Math.max(most, open); await new Promise((resolve) => setTimeout(resolve, 1)); open -= 1; return id; }, 5);
  assert.deepEqual(answers, ids(12));
  assert.ok(most <= 5, String(most));
});

test("the lists where a person removes things mark many in one shared way, never without a question", () => {
  const lists = ["features/workflow/report-archive.tsx", "features/workflow/task-work-list.tsx", "features/workflow/form-rounds.tsx", "features/documents/documents-page.tsx", "features/quotes/quotes-list.tsx",
    "features/purchases/purchases-list.tsx", "features/invoice-basis/invoice-bases-list.tsx", "features/news/news-page.tsx", "features/self-inspection/instruments.tsx", "features/boards/boards-page.tsx",
    "features/maintenance/plan-list.tsx", "features/maintenance/maintenance-store.tsx", "features/maintenance/maintenance-plans.tsx", "features/maintenance/maintenance-page.tsx",
    "features/maintenance/image-map/company-symbols-dialog.tsx", "features/documents/documents-panel.tsx", "features/self-inspection/registers.tsx", "features/self-inspection/cards-page.tsx", "features/import/import-page.tsx", "features/import/catalogue-import.tsx", "features/integrations/integration-keys.tsx",
    "features/integrations/machine-profiles.tsx", "features/integrations/machine-rules.tsx", "features/security/company-security.tsx", "features/operator/operator-accounts-admin.tsx"];
  for (const file of lists) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /useListMarks\(/, `${file} marks through the shared hook`);
    assert.match(source, /MarkedButton/, `${file} has its buttons in the list's head`);
  }
  const hook = readFileSync("features/kfid/use-list-marks.tsx", "utf8");
  assert.ok(hook.indexOf("await confirm(question)") < hook.indexOf("await work("), "the question comes before anything is removed");
  // The box is never inside the row's link, and is 44 px.
  assert.match(readFileSync("components/list-marks.tsx", "utf8"), /min-h-11 w-11/);
});

test("the records route keeps session, origin, admin and the 100 limit, and the screens share the component", () => {
  const route = readFileSync("app/api/records/route.ts", "utf8");
  assert.match(route, /checkOrigin\(request\)/);
  assert.match(route, /requireAdmin\(ctx\)/);
  assert.match(route, /max\(BULK_LIMIT\)/);
  assert.match(route, /organizationId: ctx\.organizationId/);
  for (const file of ["features/kfid/record-archive.tsx", "features/kfid/local-records.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /<BulkBar/, `${file} uses the shared bar`);
    assert.doesNotMatch(source, /RotateCcw \/>Återställ<|Trash2 \/>Radera permanent</, `${file} has no button on each row`);
    assert.doesNotMatch(source, /window\.(confirm|alert)\(/);
  }
});

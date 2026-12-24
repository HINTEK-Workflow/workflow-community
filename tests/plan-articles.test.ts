// Förrådsartiklar på underhållsplanen and Intervall (ärende #25, 2026-12-04): the plan's articles, the answer "Hur många
// användes?" (0 too), the work order's day in the withdrawal's choice, the Intervall tabs, "Ingen har tagit uppgiften" and the notice
// to a group. The database side (drawn once, the company border) is in tests/work-groups.integration.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { answerLine, parsePlanArticles, parseUsed, planArticlesText, unanswered, workOrderChoiceLabels } from "../lib/maintenance/plan-articles";
import { intervalTabHref, intervalTabOf, INTERVAL_TAB_LABEL } from "../lib/workflow/interval-tabs";
import { untakenGroupNotifications } from "../lib/workflow/group-notices";
import { groupAssignmentChange } from "../lib/workflow/task-assignment-notice";
import { MENU_ITEM_GROUPS } from "../lib/workflow/menu-items";

test("the plan's articles: a quantity more than 0, each article once", () => {
  assert.deepEqual(parsePlanArticles([{ itemId: "filter", quantity: "3" }, { itemId: "fett", quantity: 0.5, locationId: "hylla" }]),
    [{ itemId: "filter", quantity: 3, locationId: null }, { itemId: "fett", quantity: 0.5, locationId: "hylla" }]);
  assert.throws(() => parsePlanArticles([{ itemId: "filter", quantity: "0" }]), /större än noll/);
  assert.throws(() => parsePlanArticles([{ itemId: "filter", quantity: "1" }, { itemId: "filter", quantity: "2" }]), /två gånger/);
  assert.deepEqual(parsePlanArticles(undefined), []);
  assert.equal(planArticlesText([{ name: "Luftfilter", unit: "st", quantity: 3 }]), "3 st Luftfilter");
});

test("Hur många användes?: 0 is an answer, empty or negative is not; only the unanswered are asked", () => {
  assert.equal(parseUsed("0"), 0);
  assert.equal(parseUsed("1"), 1);
  assert.equal(parseUsed("-1"), null);
  assert.equal(parseUsed(""), null);
  assert.deepEqual(unanswered([{ id: "a", used: null }, { id: "b", used: 0 }, { id: "c", used: 2 }]).map((row) => row.id), ["a"]);
  assert.equal(answerLine({ name: "Luftfilter", unit: "st", used: 1 }), "1 st Luftfilter");
  assert.equal(answerLine({ name: "Luftfilter", unit: "st", used: 0 }), "Inga Luftfilter");
});

test("the withdrawal's choice of work order shows the day when names repeat", () => {
  const labels = workOrderChoiceLabels([
    { id: "a", title: "Byt filter – Fläkt 2", day: "2026-06-01" }, { id: "b", title: "Byt filter – Fläkt 2", day: "2026-12-01" }, { id: "c", title: "Akut läcka", day: "2026-12-05" },
  ]);
  assert.deepEqual(labels, { a: "Byt filter – Fläkt 2 · 2026-06-01", b: "Byt filter – Fläkt 2 · 2026-12-01", c: "Akut läcka" });
});

test("Intervall: the menu button and its two tabs on one address", () => {
  const button = MENU_ITEM_GROUPS.flatMap((group) => group.items as readonly { key: string; label: string }[]).find((item) => item.key === "rounds");
  assert.equal(button?.label, "Intervall");
  assert.deepEqual([INTERVAL_TAB_LABEL.rounds, INTERVAL_TAB_LABEL.plans], ["Driftronder", "Underhållsplaner"]);
  assert.equal(intervalTabOf("plans"), "plans");
  assert.equal(intervalTabOf(null), "rounds");
  assert.equal(intervalTabHref("plans"), "/?view=rounds&tab=plans");
  assert.equal(intervalTabHref("rounds"), "/?view=rounds", "every old link to Driftronder still leads there");
});

test("Ingen har tagit uppgiften: only once the start has come; late says so", () => {
  const rows = [
    { id: "1", title: "Byt filter", kind: "WORK_ORDER", plannedStartDate: "2026-12-01", dueDate: "2026-12-03", assignedToName: "Snickare" },
    { id: "2", title: "Senare", kind: "WORK_ORDER", plannedStartDate: "2026-12-20", dueDate: "", assignedToName: "Snickare" },
  ];
  const items = untakenGroupNotifications(rows, "2026-12-05");
  assert.deepEqual(items.map((item) => [item.id, item.label, item.deadline, item.needsAction]), [["GROUP_UNTAKEN:1", "Ingen har tagit uppgiften", "OVERDUE", true]]);
  assert.match(items[0]!.detail ?? "", /gruppen Snickare/);
});

test("Tilldelad dig to a group: every member but the one saving; Jag tar den tells nobody and clears the others'", () => {
  const members = ["anna", "bo", "boss"];
  assert.deepEqual(groupAssignmentChange({ previousUserId: null, nextUserId: null, previousGroupId: null, nextGroupId: "g", actorId: "boss", groupMemberIds: members }), { notify: ["anna", "bo"], clear: true });
  assert.deepEqual(groupAssignmentChange({ previousUserId: null, nextUserId: "anna", previousGroupId: "g", nextGroupId: "g", actorId: "anna", groupMemberIds: members }), { notify: [], clear: true }, "taken: the others' notices go");
  assert.deepEqual(groupAssignmentChange({ previousUserId: null, nextUserId: "bo", previousGroupId: "g", nextGroupId: "g", actorId: "boss", groupMemberIds: members }), { notify: ["bo"], clear: true }, "handed out: the person is told");
  assert.deepEqual(groupAssignmentChange({ previousUserId: null, nextUserId: null, previousGroupId: "g", nextGroupId: "g", actorId: "boss", groupMemberIds: members }), { notify: [], clear: false }, "saved as it was: nothing new");
  // Without groups it is the old rule.
  assert.deepEqual(groupAssignmentChange({ previousUserId: null, nextUserId: "anna", actorId: "boss" }), { notify: ["anna"], clear: true });
  assert.deepEqual(groupAssignmentChange({ previousUserId: "anna", nextUserId: "anna", actorId: "boss" }), { notify: [], clear: false });
});

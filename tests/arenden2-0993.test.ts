// Ärenden 0.99.3, omgång 2 (testagenternas fynd, godkända 2026-12-06): grupp som ansvarig överallt där ansvarig väljs (#41),
// räknarna Brister utan arbetsorder och Avvikelser (#20/#33), och fynden från 0.99.1 (#39): pausad rond, Intervall 0 i Ny plan,
// Förrådets antal artiklar, reservdelens två tal och Kapacitetens I dag. The database side is tests/arenden2-0993.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assigneeGroupChoices, assigneeValue, groupValue } from "../lib/workflow/work-groups";
import { assignChoice } from "../lib/workflow/assign-work-order";
import { roundPausedOn, roundPausesAfter, roundPausesOf, scheduleOverview, taskRound, type FormScheduleRule } from "../lib/workflow/form-schedule";
import { formValuesSchema, type FormDocument } from "../lib/workflow/form-document";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";
import { planNumberProblems } from "../lib/maintenance/plan-model";
import { spareQuantityTexts, storeFigures } from "../lib/maintenance/model";
import { itemsAtLocations, listStoreItems } from "../lib/maintenance/store-list";
import { PERIOD_TODAY_LABEL } from "../components/ui/period-stepper";

const read = (file: string) => readFileSync(file, "utf8");

// ---------- #41 Grupp som ansvarig ----------

test("#41 Ansvarig lists the company's groups, and the job's own group even when it is not among them", () => {
  const groups = [{ id: "g1", name: "Snickare" }];
  assert.deepEqual(assigneeGroupChoices(groups, { assignedToUserId: null, assignedGroupId: "g1", assignedToName: "Snickare" }), groups);
  // A round's work order owned by a group, opened before the groups are read (or after the group was removed): still shown.
  assert.deepEqual(assigneeGroupChoices([], { assignedToUserId: null, assignedGroupId: "g9", assignedToName: "Elektriker" }), [{ id: "g9", name: "Elektriker" }]);
  assert.deepEqual(assigneeGroupChoices(groups, { assignedToUserId: null, assignedGroupId: null }), groups);
  // The field's value is the group while nobody has taken the job – not "Inte tilldelad".
  assert.equal(assigneeValue({ assignedToUserId: null, assignedGroupId: "g9" }), groupValue("g9"));
});

test("#41 Ny arbetsorder, the work order's own page, its task's work order and Tilldela all offer the groups", () => {
  const basics = read("features/workflow/shared-basics.tsx");
  // The shared Grunduppgifter (Ny arbetsorder, the work order, a draft, the task's work order) shows a group as the group.
  assert.match(basics, /value=\{assigneeValue\(value\)\}/, "the field shows the job's group");
  assert.match(basics, /assigneeGroupChoices\(groups, value\)/);
  assert.match(basics, /<optgroup label="Grupper">/);
  const editor = read("features/workflow/workflow-task-editor.tsx");
  assert.match(editor, /groups: workGroups\.groups,\n  \};/, "the work order's own fields (Ny arbetsorder too) get the groups");
  assert.match(editor, /onResponsible=\{holderResponsible\} groups=\{workGroups\.groups\}/, "a task's work order gets them too");
  // A person chosen on the task's work order leaves the group to the server (kept while the person is in it).
  assert.match(editor, /assignedGroupId: undefined \} : \{ assignedToUserId: null, assignedToName: name \?\? "", assignedGroupId: null \}/);
  assert.match(editor, /<AssignWorkOrderDialog key=\{assigneeValue\(task\)\}[\s\S]{0,700}groups=\{groupChoices\} currentId=\{assigneeValue\(task\) \|\| null\}/);
  assert.match(read("features/workflow/use-holder-work-order.ts"), /"assignedGroupId"/, "the task's work order saves the group");
});

test("#41 Tilldela: a group offered can be chosen and books nobody besides", () => {
  const memberIds = ["anna", "bo"];
  assert.deepEqual(assignChoice({ responsibleId: groupValue("g1"), more: ["bo"], memberIds, canBookMore: true, groupIds: ["g1"] }), { responsibleId: "group:g1", more: [] });
  assert.deepEqual(assignChoice({ responsibleId: groupValue("g2"), more: [], memberIds, canBookMore: true, groupIds: ["g1"] }), { responsibleId: "", more: [] }, "a group not offered");
  assert.deepEqual(assignChoice({ responsibleId: "anna", more: ["bo"], memberIds, canBookMore: true, groupIds: ["g1"] }), { responsibleId: "anna", more: ["bo"] }, "a person as before");
});

// ---------- Brister utan arbetsorder = Avvikelser ----------

const safety = ROUND_FORMS.find((item) => item.id === "hintek-skyddsrond")!.document as FormDocument;

test("#20 Brister utan arbetsorder counts a brist only once its protocol is färdigställt, as Avvikelser does", () => {
  const values = formValuesSchema.parse({ tables: { avvikelser: [{ id: "r3", cells: { punkt: "Nödbelysning", beskrivning: "Trasig", allvarlighet: "Hög" } }] }, round: { scheduleId: "s1", occurrence: "2026-12-03" } });
  const data = { kind: "FORM", details: { document: safety, values } };
  const going = taskRound({ id: "p1", status: "IN_PROGRESS", data });
  assert.equal(going?.openDeviations, 0, "a protocol that is not färdigställt counts no brist");
  assert.equal(going?.occurrence, "2026-12-03", "but still marks its occasion as started");
  const done = taskRound({ id: "p1", status: "COMPLETED", data });
  assert.equal(done?.openDeviations, 1, "färdigställt: the brist counts – and Avvikelser has it");
});

// ---------- #39 (1) Pausad rond ----------

const daily: FormScheduleRule = { frequency: "DAILY", interval: 1, weekdays: [], startDate: "2026-11-01", endDate: "" };

test("#39 a pause is kept from the day it was paused to the day before it was turned on again", () => {
  const paused = roundPausesAfter([], { wasActive: true, active: false, today: "2026-12-01" });
  assert.deepEqual(paused, [{ from: "2026-12-01", to: null }]);
  const resumed = roundPausesAfter(paused, { wasActive: false, active: true, today: "2026-12-05" });
  assert.deepEqual(resumed, [{ from: "2026-12-01", to: "2026-12-04" }]);
  assert.deepEqual(roundPausesAfter(roundPausesAfter([], { wasActive: true, active: false, today: "2026-12-05" }), { wasActive: false, active: true, today: "2026-12-05" }), [], "paused and on again the same day");
  // Paused before the pauses were kept: from the day it was last saved.
  assert.deepEqual(roundPausesAfter([], { wasActive: false, active: true, today: "2026-12-05", since: "2026-12-02" }), [{ from: "2026-12-02", to: "2026-12-04" }]);
  assert.deepEqual(roundPausesAfter(resumed, { wasActive: true, active: true, today: "2026-12-06" }), resumed, "a save that keeps it on changes nothing");
  assert.deepEqual(roundPausesOf("x"), [], "a malformed list is none");
  assert.equal(roundPausedOn("2026-12-03", resumed, true), true);
  assert.equal(roundPausedOn("2026-12-05", resumed, true), false);
  assert.equal(roundPausedOn("2026-11-20", [], false), true, "paused with no pause kept: no day is missed");
});

test("#39 a paused round counts no missed day of the pause – neither while paused nor once on again", () => {
  const before = scheduleOverview(daily, [], "2026-12-06", { now: "12:00" });
  assert.ok(before.missed >= 30, "every past day without a protocol is missed");
  const pauses = [{ from: "2026-12-01", to: "2026-12-04" }];
  const after = scheduleOverview(daily, [], "2026-12-06", { now: "12:00", pauses, active: true });
  assert.equal(before.missed - after.missed, 4, "the four days of the pause are not missed");
  assert.equal(after.history.some((item) => item.date >= "2026-12-01" && item.date <= "2026-12-04"), false);
  assert.ok(after.history.some((item) => item.date === "2026-12-05" && item.state === "missed"), "the day after the pause is the round's again");
  // While paused: nothing from the pause on, today neither.
  const now = scheduleOverview(daily, [], "2026-12-06", { now: "12:00", pauses: [{ from: "2026-12-01", to: null }], active: false });
  assert.equal(now.history.some((item) => item.date >= "2026-12-01"), false);
  assert.equal(now.today, null);
  // A protocol done during the pause still shows.
  const done = scheduleOverview(daily, [{ taskId: "p1", status: "COMPLETED", occurrence: "2026-12-02" }], "2026-12-06", { now: "12:00", pauses, active: true });
  assert.ok(done.history.some((item) => item.date === "2026-12-02" && item.state === "done"));
  // The server keeps the pauses on every switch: Redigera rond, Avsluta driftronden, and Local's file.
  assert.match(read("app/api/form-schedules/route.ts"), /roundPausesAfter\(roundPausesOf\(before\.pauses\)/);
  assert.match(read("lib/kfid/rounds-server.ts"), /export async function stopRound[\s\S]{0,400}roundPausesAfter/);
  assert.match(read("features/kfid/local-workspace-store.ts"), /const pauses = roundPausesAfter\(current\?\.pauses/);
});

// ---------- #39 (2) Intervall 0 ----------

test("#39 Ny plan: Intervall 0 is said in the dialog, under the field", () => {
  const base = { unit: "MONTH" as const, firstRunHours: "", estimatedMinutes: "" };
  assert.equal(planNumberProblems({ ...base, every: "0" }).every, "Intervallet ska vara minst 1.");
  assert.equal(planNumberProblems({ ...base, every: "" }).every, "Skriv hur ofta, till exempel 6.");
  assert.equal(planNumberProblems({ ...base, every: "1,5" }).every, "Intervallet ska vara ett heltal.");
  assert.match(planNumberProblems({ ...base, every: "9999" }).every ?? "", /högst/);
  assert.deepEqual(planNumberProblems({ ...base, every: "6" }), {});
  assert.match(planNumberProblems({ ...base, every: "6", estimatedMinutes: "-5" }).estimatedMinutes ?? "", /heltal/);
  assert.match(planNumberProblems({ ...base, unit: "RUN_HOURS", every: "500", firstRunHours: "x" }).firstRunHours ?? "", /tal/);
  // Since release B (2026-12-07) Ny plan and Ändra are a page with the shared Hur ofta: the interval's problem stands under it.
  const dialog = read("features/maintenance/plan-page.tsx");
  assert.match(dialog, /data-testid="plan-every-error">\{shown\.every\}/);
  assert.match(dialog, /id="plan-every" label="Var … drifttimme" value=\{runEvery\} error=\{shown\.every\}/);
  assert.match(dialog, /data-testid="maintenance-plan-error"/, "a refusal from the server is said on the page too");
});

// ---------- #39 (3) Förrådet: Artiklar ----------

test("#39 Förrådet's Översikt counts the articles as the list does, one without a balance yet too", () => {
  const items: { id: string; name: string; ownNumber: number; articleNo: string; total: number; minQuantity: number | null; low: boolean; balances: Record<string, number>; homeStoreId: string }[] = [
    { id: "a", name: "Filter", ownNumber: 1, articleNo: "", total: 0, minQuantity: null, low: false, balances: {}, homeStoreId: "store" },
    { id: "b", name: "Lager", ownNumber: 2, articleNo: "", total: 2, minQuantity: 5, low: true, balances: { store: 2 }, homeStoreId: "store" },
  ];
  const listed = listStoreItems(itemsAtLocations(items, null), { filter: "all", sort: "name" }).counts;
  const fromBalances = storeFigures({ balances: [{ itemId: "b", quantity: 2 }], lowItems: new Set(["b"]), prices: null, moves: [], now: new Date() });
  assert.equal(fromBalances.articles, 1, "the old count: only articles with a balance row");
  const counted = storeFigures({ balances: [{ itemId: "b", quantity: 2 }], lowItems: new Set(["b"]), prices: null, moves: [], now: new Date(), counted: { articles: listed.all, low: listed.low } });
  assert.deepEqual([counted.articles, counted.low], [2, 1], "the list's numbers");
  assert.match(read("lib/maintenance/store-server.ts"), /articleCounts\(organizationId, locationId \? ids : null\)/);
});

// ---------- #39 (4) Reservdelens två tal ----------

test("#39 a spare part says how many one replacement takes and how many the store has", () => {
  assert.deepEqual(spareQuantityTexts({ quantity: 2, total: 0, unit: "st" }), { perChange: "2 st per byte", inStore: "0 st i förrådet" });
  assert.deepEqual(spareQuantityTexts({ quantity: 1.5, total: 12, unit: "" }), { perChange: "1,5 st per byte", inStore: "12 st i förrådet" });
  const page = read("features/maintenance/maintenance-page.tsx");
  assert.match(page, /data-testid="maintenance-spare-per-change"/);
  assert.match(page, /data-testid="maintenance-spare-total">\{spareQuantityTexts\(spare\)\.inStore\}/);
});

// ---------- #39 (5) Kapacitet ----------

test("#39 Kapacitet steps like the other periods: I dag goes back to this week and is grey while it is shown", () => {
  assert.equal(PERIOD_TODAY_LABEL, "I dag");
  const page = read("features/workflow/capacity-page.tsx");
  assert.doesNotMatch(page, /label: "Denna vecka"/);
  assert.match(page, /label: PERIOD_TODAY_LABEL, onClick: \(\) => state\.setAnchor\(new Date\(\)\), disabled: onThisWeek/);
});

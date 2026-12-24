// Verktygskatalogen etapp 5 (#62, 2026-12-09): Underhåll, offerter, jobben, tiden, driftronderna och läsverktygen som
// saknades. Läsa är fritt; skapa, ändra och ta bort föreslås och väntar på Godkänn; aldrig signera, färdigställa, låsa, skicka
// till kund, sätta gränsvärden eller röra roller, nycklar, inställningar, loggar, purge eller personalliggaren. Påhittade data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { keyMayRun, TOOL_CATALOG, toolScope, type ToolName } from "../lib/tools/catalog";
import { MAINTENANCE_TOOL_CATALOG } from "../lib/tools/catalog-maintenance";
import { QUOTE_TOOL_CATALOG, QUOTES_WRITE_SCOPE } from "../lib/tools/catalog-quotes";
import { WORK_TOOL_CATALOG } from "../lib/tools/catalog-work";
import { INSIGHT_TOOL_CATALOG } from "../lib/tools/catalog-insights";
import { itemSaveBody, locationSaveBody, maintenancePlacesView, maintenanceRunners, newPlanBody, partSaveBody, placeSaveBody, planSaveBody } from "../lib/tools/registry-maintenance";
import { newQuoteBody, quoteRunners, quoteSaveBody } from "../lib/tools/registry-quotes";
import { activitySaveBody, newRoundBody, roundSaveBody, workRunners } from "../lib/tools/registry-work";
import { capacityAnswer, capacityWindow, insightRunners } from "../lib/tools/registry-insights";
import { blockedCall } from "../lib/tools/blocked";
import { ROUTE_GROUPS } from "../lib/tools/route-register";
import { KEY_SCOPES } from "../lib/integrations/key-catalog";
import { AGENT_TOOLS, toolsForOwner, UNDOABLE_TOOLS } from "../lib/agents/tool-policy";
import { fieldLabel } from "../lib/tools/field-labels";

const root = join(__dirname, "..");
const source = (file: string) => readFileSync(join(root, file), "utf8");
const catalogs = { maintenance: MAINTENANCE_TOOL_CATALOG, quotes: QUOTE_TOOL_CATALOG, work: WORK_TOOL_CATALOG, insights: INSIGHT_TOOL_CATALOG };
const NEW = Object.values(catalogs).flatMap((catalog) => Object.keys(catalog)) as ToolName[];
const parse = (name: ToolName, input: unknown) => TOOL_CATALOG[name].input.safeParse(input);

test("every new tool is in the shared catalog with a runner, a Swedish description and the key scope of its area", () => {
  const runners: Record<string, unknown> = { ...maintenanceRunners, ...quoteRunners, ...workRunners, ...insightRunners };
  assert.equal(new Set(NEW).size, NEW.length, "no name twice");
  assert.ok(NEW.length >= 50);
  for (const name of NEW) {
    const tool = TOOL_CATALOG[name] as { title: string; description: string; effect: string; apiScope: string };
    assert.ok(tool, `${name} is spread into TOOL_CATALOG`);
    assert.equal(typeof runners[name], "function", `${name} has a runner`);
    assert.ok(tool.description.length > 40 && /[åäö]/i.test(tool.description), `${name}: a description in Swedish`);
    // Deletes go with the delete scope; MCP takes the scope of the effect.
    if (tool.effect === "delete") assert.equal(tool.apiScope, "delete", name);
    if (tool.effect === "read") assert.match(tool.apiScope, /:read$/, name);
    assert.equal(toolScope("MCP", name), { read: "mcp:read", create: "mcp:write", update: "mcp:write", delete: "mcp:delete" }[tool.effect], name);
    assert.ok(KEY_SCOPES.API.some((scope) => scope.key === tool.apiScope), `${name}: ${tool.apiScope} is a key scope`);
  }
  // Quotes are written with their own scope, off until chosen on a key; reading them is still quotes:read.
  assert.ok(KEY_SCOPES.API.some((scope) => scope.key === QUOTES_WRITE_SCOPE));
  for (const name of ["create_quote", "update_quote", "set_quote_status", "new_quote_version"] as const) {
    assert.equal(TOOL_CATALOG[name].apiScope, QUOTES_WRITE_SCOPE);
    assert.equal(keyMayRun("API", ["quotes:read", "tasks:write"], name), false, "an existing key never starts writing quotes");
  }
  // Agents get every tool whose module is on for an admin (the route checks the rights again on every call).
  const admin = toolsForOwner({ admin: true, rights: [], modulesOn: ["customers", "projects", "planning", "time", "quotes", "invoicing", "purchasing"] });
  for (const name of NEW) assert.ok(admin.includes(name), name);
  assert.ok(!toolsForOwner({ admin: false, rights: ["quotes:read"], modulesOn: ["quotes"] }).includes("create_quote"), "Offerter – läsa does not write");
});

test("a time correction keeps its owner and a deviation cannot be closed by the model", () => {
  const change = { timeEntryId: "e1", startedAt: "2026-10-10T07:00:00Z", endedAt: "2026-10-10T11:00:00Z", reason: "Fel starttid" };
  for (const name of ["correct_time_entry", "create_deviation"] as const) {
    assert.equal(keyMayRun("MCP", ["mcp:write"], name), false);
    assert.equal(keyMayRun("API", ["time:write", "tasks:write"], name), false);
  }
  assert.ok(parse("correct_time_entry", change).success);
  assert.equal(parse("correct_time_entry", { ...change, userId: "other" }).success, false);
  const deviation = { title: "Läckage", description: "Vid pumpen", category: "ROUTINE" };
  assert.ok(parse("create_deviation", deviation).success);
  assert.equal(parse("create_deviation", { ...deviation, status: "DONE" }).success, false);
});

test("nothing on the spärrlista: no send, sign, complete, lock, limit value, purge, role, key, setting or check-in tool", () => {
  for (const name of NEW) assert.doesNotMatch(name, /send|sign|complete|lock|limit|purge|role|permission|key|setting|check_?in|staff|backup|audit/, name);
  assert.equal(parse("set_quote_status", { quoteId: "q1", to: "send" }).success, false, "sending a quote is never a tool");
  assert.equal(parse("update_maintenance_item", { maintenanceItemId: "i1", status: "DONE" }).success, false, "Klar is a person's");
  assert.equal(parse("update_planned_activity", { activityId: "a1", status: "COMPLETED" }).success, false);
  const code = ["lib/tools/registry-maintenance.ts", "lib/tools/registry-quotes.ts", "lib/tools/registry-work.ts", "lib/tools/registry-insights.ts"].map(source).join("\n");
  for (const action of ["send_link", "close_link", "\"settings\"", "project_timer", "\"take\"", "hand_out", "claim_machine_alarm", "\"count\"", "save_map_symbols", "time_type_", "schedule_save", "workday_save", "publish_board", "\"pin\""])
    assert.ok(!code.includes(action), `no tool runs ${action}`);
  // Every route the new tools call passes the central block.
  for (const [method, path, body] of [["POST", "/api/maintenance", { action: "update_part" }], ["POST", "/api/quotes", { action: "save" }], ["POST", "/api/form-schedules", { action: "start_round" }],
    ["DELETE", "/api/workflow-tasks?id=t1", null], ["POST", "/api/workflow-time", { action: "delete" }], ["GET", "/api/record-changes?type=TASK&id=t1", null], ["GET", "/api/my-day?tiles=next", null]] as const)
    assert.equal(blockedCall(method, path, body), null, `${method} ${path}`);
});

test("each runner uses the route's own action names", () => {
  const maintenance = source("lib/tools/registry-maintenance.ts");
  for (const action of ["create_part", "update_part", "delete_part", "create_place", "update_place", "delete_place", "report_fault", "create_item", "update_item", "delete_item", "create_plan", "update_plan", "delete_plan",
    "activate_order", "postpone_order", "add_store_item", "update_store_item", "delete_store_item", "create_location", "update_location", "delete_location", "receive", "withdraw", "return", "order", "link_spare", "unlink_spare"])
    assert.ok(maintenance.includes(`action: "${action}"`), action);
  const quotes = source("lib/tools/registry-quotes.ts");
  for (const action of ["create", "save", "status", "new_version", "work_order", "delete"]) assert.ok(quotes.includes(`action: "${action}"`), action);
  const work = source("lib/tools/registry-work.ts");
  for (const action of ["timer", "reopen", "delete", "save", "start_round", "mark_not_done"]) assert.ok(work.includes(`action: "${action}"`), action);
  assert.ok(work.includes(`callRoute(tasksRoute.DELETE, "DELETE"`), "a job is removed with the tasks route's own DELETE");
  // The groups the tools call are registered with tools (tests/route-register.test.ts scans the same files).
  for (const group of ["maintenance", "quotes", "workflow-tasks", "workflow-time", "planned-activities", "form-schedules", "my-day", "planning-capacity", "project-statistics", "project-portfolio", "task-statistics", "round-follow-ups", "record-changes", "purchases", "news", "boards"])
    assert.equal(ROUTE_GROUPS[group], "tools", group);
});

test("inputs: zod with lengths, ids as text, the rules of the forms", () => {
  assert.equal(parse("create_maintenance_part", { name: "Press 4", status: "IN_SERVICE", runHours: 1200 }).success, true);
  assert.equal(parse("create_maintenance_part", { name: "" }).success, false);
  assert.equal(parse("create_maintenance_part", { name: "x".repeat(121) }).success, false);
  assert.equal(parse("create_maintenance_part", { name: "P", marking: "x".repeat(41) }).success, false, "Märkning högst 40 tecken");
  assert.equal(parse("report_machine_fault", { partId: "p1", fault: "Läcker olja", priority: "HIGH", stopped: true }).success, true);
  assert.equal(parse("report_machine_fault", { partId: "p1", fault: "" }).success, false);
  assert.equal(parse("create_maintenance_item", { partId: "p1", fault: "Byt lager", stoppedAt: "2026-12-09T08:00:00Z", restoredAt: "2026-12-09T10:00:00Z" }).success, true);
  assert.equal(parse("create_maintenance_item", { partId: "p1", stoppedAt: "i går" }).success, false);
  assert.equal(parse("create_maintenance_plan", { partId: "p1", name: "Byt filter", unit: "MONTH", every: 6, startDate: "2026-12-10", checklist: ["Stäng av", "Byt filter"] }).success, true);
  assert.equal(parse("create_maintenance_plan", { partId: "p1", name: "Byt filter", unit: "MONTH", every: 0, startDate: "2026-12-10" }).success, false);
  assert.equal(parse("create_maintenance_plan", { partId: "p1", name: "Byt filter", unit: "MONTH", every: 6, startDate: "2026-12-10", checklist: Array(31).fill("x") }).success, false, "högst 30 punkter");
  assert.equal(parse("update_maintenance_plan", { planId: "pl1", isActive: false }).success, true, "a plan is paused with only that field");
  assert.equal(parse("postpone_maintenance_order", { workOrderId: "w1", day: "2026-12-24" }).success, true);
  assert.equal(parse("add_store_item", { name: "Filter F7" }).success, true);
  assert.equal(parse("add_store_item", { articleId: "a1" }).success, true);
  assert.equal(parse("add_store_item", { articleId: "a1", name: "Filter" }).success, false, "one or the other");
  assert.equal(parse("add_store_item", {}).success, false);
  assert.equal(parse("withdraw_spare_part", { storeItemId: "s1", workOrderId: "w1", quantity: 0 }).success, false);
  assert.equal(parse("withdraw_spare_part", { storeItemId: "s1", workOrderId: "w1", quantity: 2 }).success, true);
  assert.equal(parse("create_quote", { title: "Laddbox", lines: [{ kind: "MATERIAL", name: "Laddbox", quantity: "2", unitPrice: "8 900" }, { kind: "LABOUR", name: "Montage", quantity: "3,5", unit: "tim" }] }).success, true);
  assert.equal(parse("create_quote", { title: "Laddbox", lines: [{ kind: "MATERIAL", name: "Laddbox", quantity: "0" }] }).success, false, "antal över noll");
  assert.equal(parse("update_quote", { quoteId: "q1", lines: [], addLines: [] }).success, false, "replace or add, not both");
  assert.equal(parse("update_quote", { quoteId: "q1", validUntil: "" }).success, true);
  assert.equal(parse("mark_round_not_done", { scheduleId: "r1", occurrence: "2026-12-09", reason: "ok" }).success, false, "minst tre tecken");
  assert.equal(parse("mark_round_not_done", { scheduleId: "r1", occurrence: "2026-12-09", reason: "Pumpen var avställd" }).success, true);
  assert.equal(parse("create_round", { title: "Veckorond", templateId: "f1", startDate: "2026-12-14", frequency: "WEEKLY", weekdays: [1, 4], time: "07:30" }).success, true);
  assert.equal(parse("create_round", { title: "Veckorond", templateId: "f1", startDate: "2026-12-14", time: "7.30" }).success, false);
  assert.equal(parse("list_record_changes", { recordType: "MACHINE", recordId: "p1" }).success, true);
  assert.equal(parse("list_record_changes", { recordType: "CUSTOMER", recordId: "c1" }).success, false);
  assert.equal(parse("delete_time_entry", { timeEntryId: "e1", reason: "x".repeat(501) }).success, false);
});

test("a part, a place, an item and a plan are sent back whole with only the given fields changed", () => {
  const machine = { id: "p1", version: 3, parentId: null, customerId: "c1", placeId: "pl1", name: "Press 4", partType: "Press", marking: "P4", status: "IN_SERVICE", notes: "Olja varje vecka", runHours: 1200 };
  const body = partSaveBody(machine, { status: "OUT_OF_SERVICE", placeId: "pl2" });
  assert.deepEqual(body, { parentId: null, customerId: "c1", name: "Press 4", partType: "Press", marking: "P4", status: "OUT_OF_SERVICE", notes: "Olja varje vecka", placeId: "pl2" });
  assert.ok(!("runHours" in partSaveBody(machine, {})), "the hours are left out, so a machine's value is never overwritten");
  assert.ok(!("placeId" in partSaveBody({ ...machine, parentId: "p0" }, { placeId: "pl2" })), "a part under a machine follows its machine");
  assert.deepEqual(placeSaveBody({ id: "a", parentId: "s", name: "Hall 1", level: "AREA", notes: "" }, { notes: "Ny" }), { parentId: "s", name: "Hall 1", level: "AREA", notes: "Ny" });
  const item = { id: "i1", version: 2, status: "OPEN", workOrderId: "w1", type: "CORRECTIVE", priority: "HIGH", criticality: "", marking: "", fault: "Läcker", cause: "", causeNote: "", reportedAt: "2026-12-08T07:00:00.000Z", stoppedAt: null, restoredAt: null, checklist: [{ text: "x", done: true }] };
  const saved: Record<string, unknown> = itemSaveBody(item, { status: "CANCELLED", cause: "WEAR" });
  assert.equal(saved.status, "CANCELLED");
  assert.equal(saved.cause, "WEAR");
  assert.equal(saved.fault, "Läcker");
  assert.equal(saved.workOrderId, "w1");
  assert.ok(!("checklist" in saved), "the checklist is ticked by a person");
  const plan = { id: "pl", version: 4, partId: "p1", name: "Byt filter", description: "", unit: "MONTH", every: 6, startDate: "2026-01-01", estimatedMinutes: 30, isActive: true, checklist: ["a"], intervalMode: "FROM_DONE", assignedToUserId: null, assignedGroupId: "g1", round: { id: "r1", title: "Rond" } };
  const paused: Record<string, unknown> = planSaveBody(plan, { isActive: false });
  assert.equal(paused.isActive, false);
  assert.equal(paused.assignedGroupId, "g1", "the group stays");
  assert.equal(paused.roundScheduleId, "r1", "the round stays");
  assert.equal(paused.firstRunHours, null);
  assert.ok(!("articles" in paused), "the plan's articles are left out = unchanged");
  const person = planSaveBody(plan, { assignedToUserId: "u2", roundScheduleId: null });
  assert.equal(person.assignedToUserId, "u2");
  assert.equal(person.assignedGroupId, null, "a person takes the group's place");
  assert.equal(person.roundScheduleId, null);
  assert.deepEqual(newPlanBody({ partId: "p1", name: "Smörj", unit: "WEEK", every: 2, startDate: "2026-12-10" }), { partId: "p1", name: "Smörj", unit: "WEEK", every: 2, startDate: "2026-12-10" });
  assert.deepEqual(locationSaveBody({ id: "l1", name: "Bil 1 › Låda", label: "Låda", kind: "VEHICLE", isActive: true }, { isActive: false }), { name: "Låda", kind: "VEHICLE", isActive: false });
  const places = maintenancePlacesView([{ id: "s", parentId: null, name: "Fabriken", level: "SITE" }, { id: "a", parentId: "s", name: "Hall 1", level: "AREA" }, { id: "b", parentId: "s", name: "Lager", level: "AREA" }], "hall", 10);
  assert.equal(places.total, 1);
  assert.equal(places.places[0].path, "Fabriken › Hall 1");
});

test("a quote is saved as the quote page saves it: its lines, VAT and ROT kept; lines replace, addLines add", () => {
  const quote = { id: "q1", revision: 2, title: "Laddbox", description: "", status: "DRAFT", validUntil: "2026-12-31", terms: "30 dagar", customerType: "PRIVATE", vatPercent: 25, rotEnabled: true, rotPercent: 30, rotCap: 50000,
    customer: { id: "c1", name: "Anna" }, facility: null, project: { id: "pr1", name: "Villa" },
    lines: [{ id: "l1", kind: "MATERIAL", name: "Laddbox", quantity: "1", unit: "st", unitPrice: "8900", markupPercent: "", articleNo: "123", catalogue: { supplierName: "Grossisten" } }] };
  const kept = quoteSaveBody(quote, { addLines: [{ kind: "LABOUR", name: "Montage", quantity: "3" }] });
  assert.equal(kept.customerId, "c1");
  assert.equal(kept.facilityId, null);
  assert.equal(kept.projectId, "pr1");
  assert.equal(kept.rotEnabled, true);
  assert.equal(kept.rotPercent, "30");
  assert.equal(kept.vatPercent, "25");
  assert.equal(kept.lines.length, 2);
  assert.ok(!("id" in kept.lines[0]), "the page leaves each line's id out");
  assert.deepEqual((kept.lines[0] as { catalogue?: unknown }).catalogue, { supplierName: "Grossisten" }, "the article data stays");
  assert.deepEqual(kept.lines[1], { kind: "LABOUR", name: "Montage", quantity: "3", unit: "", unitPrice: "", markupPercent: "", articleNo: "" });
  const replaced = quoteSaveBody(quote, { lines: [{ kind: "OTHER", name: "Resa", quantity: "1" }], customerId: null });
  assert.equal(replaced.lines.length, 1);
  assert.equal(replaced.customerId, null);
  assert.deepEqual(newQuoteBody({ title: "Ny" }), { title: "Ny", description: "", customerId: null, facilityId: null, projectId: null, validUntil: "", terms: "", customerType: "COMPANY", lines: [] });
});

test("a booking and a round keep what they have; a person given takes the first place or the group's", () => {
  const activity = { id: "a1", version: 5, title: "Montage", description: "", kind: "TASK", status: "PLANNED", startsAt: "2026-12-10T07:00:00.000Z", endsAt: "2026-12-10T15:00:00.000Z", projectId: "p1", workflowTaskId: "w1",
    assignedToUserId: "u1", assignedToUserIds: ["u1", "u2"], assignments: [{ userId: "u1", plannedMinutes: 240, startsAt: null, endsAt: null }, { userId: "u2", plannedMinutes: 240, startsAt: null, endsAt: null }] };
  const moved = activitySaveBody(activity, { startsAt: "2026-12-11T07:00:00Z", endsAt: "2026-12-11T15:00:00Z" });
  assert.deepEqual(moved.assignedToUserIds, ["u1", "u2"]);
  assert.equal(moved.assignments.length, 2);
  assert.equal(moved.startsAt, "2026-12-11T07:00:00Z");
  assert.equal(moved.workflowTaskId, "w1");
  const swapped = activitySaveBody(activity, { assignedToUserId: "u3" });
  assert.deepEqual(swapped.assignedToUserIds, ["u3", "u2"]);
  assert.deepEqual(swapped.assignments.map((row) => row.userId), ["u2"]);
  const round = { id: "r1", version: 7, title: "Pumprond", templateId: "f1", assignedToUserId: null, assignedToName: "Drift", assignedGroupId: "g1", active: true,
    rule: { frequency: "WEEKLY", interval: 1, weekdays: [1], startDate: "2026-01-05", endDate: "", time: "07:00" }, reminders: { bell: true, email: true } };
  const paused = roundSaveBody(round, { active: false, time: "08:00" }, "");
  assert.equal(paused.active, false);
  assert.equal(paused.assignedGroupId, "g1");
  assert.deepEqual(paused.rule, { ...round.rule, time: "08:00" });
  assert.deepEqual(paused.reminders, { bell: true, email: true });
  const person = roundSaveBody(round, { assignedToUserId: "u1" }, "Anna Berg");
  assert.equal(person.assignedToName, "Anna Berg");
  assert.equal(person.assignedGroupId, null);
  assert.deepEqual(newRoundBody({ title: "Daglig", templateId: "f1", startDate: "2026-12-10" }, ""), { title: "Daglig", templateId: "f1", assignedToUserId: null, assignedToName: "", active: true,
    rule: { frequency: "DAILY", interval: 1, weekdays: [], endDate: "", startDate: "2026-12-10" } });
});

test("Kapacitet: the Swedish week of a day, and the page's own count per person in hours", () => {
  const window = capacityWindow("2026-12-09");
  assert.deepEqual([window.from, window.to], ["2026-12-07", "2026-12-13"]);
  const answer = capacityAnswer({ canViewTeam: true, members: [{ id: "u1", name: "Anna", weeklyWorkMinutes: 2400 }, { id: "u2", name: "Bo", weeklyWorkMinutes: 2400, noFixedHours: true }],
    activities: [{ startsAt: "2026-12-08T07:00:00.000Z", endsAt: "2026-12-08T15:00:00.000Z", assignedToUserId: "u1", assignedToUserIds: ["u1"], status: "PLANNED", projectId: null, id: "a1", title: "Montage" }], absences: [] }, window);
  assert.equal(answer.people.length, 1, "Ingen fast arbetstid has no capacity row");
  assert.equal(answer.people[0].availableHours, 40);
  assert.ok(answer.people[0].plannedHours > 0);
  assert.deepEqual(answer.noFixedHours, ["Bo"]);
});

test("Ångra: each new undoable tool has its opposite tool and a case in the undo", () => {
  const undo = source("lib/api-handlers/ai-proposals.ts");
  for (const [name, opposite] of [["create_quote", "delete_quote"], ["create_round", "delete_round"], ["withdraw_spare_part", "return_spare_part"], ["create_maintenance_part", "delete_maintenance_part"],
    ["create_maintenance_place", "delete_maintenance_place"], ["create_maintenance_item", "delete_maintenance_item"], ["create_maintenance_plan", "delete_maintenance_plan"], ["create_store_location", "delete_store_location"]] as const) {
    assert.ok(UNDOABLE_TOOLS[name], name);
    assert.ok(opposite in TOOL_CATALOG && (AGENT_TOOLS as readonly string[]).includes(opposite), opposite);
    assert.ok(undo.includes(`case "${name}": if (id) await tool(() => runTool("${opposite}"`), `${name} is undone with ${opposite}`);
  }
});

test("the Godkänn card names the new fields in Workflow's words", () => {
  assert.equal(fieldLabel("runHours"), "Drifttimmar");
  assert.equal(fieldLabel("stoppedAt"), "Ur drift");
  assert.equal(fieldLabel("validUntil"), "Giltig till");
  assert.equal(fieldLabel("minQuantity"), "Lägsta saldo");
  assert.equal(fieldLabel("occurrence"), "Tillfälle");
});

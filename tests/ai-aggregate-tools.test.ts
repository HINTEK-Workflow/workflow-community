// Räkneverktygen (#62 etapp 4, 2026-12-09, alternativ A): counts and sums over every row the person may read, instead of the
// model reading a list cut at 12 rows. The grouping is pure (lib/tools/aggregate.ts); the routes do the permission checks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { AGGREGATE_READ_TOOLS, ASSISTANT_READ_TOOLS, assistantToolNames, createAssistantToolRunner } from "../lib/ai/assistant-tools";
import { disabledAiSharingPolicy, type AiSharingPolicy } from "../lib/ai/sharing-policy";
import { defaultPeriod, durationText, GROUPS_MAX, isoWeekKey, monthKey, summarizeTime, summarizeWork, type TimeRow, type WorkRow } from "../lib/tools/aggregate";
import { AGGREGATE_TOOL_CATALOG } from "../lib/tools/catalog-aggregate";
import { toolInputSchema, TOOL_CATALOG, TOOL_NAMES } from "../lib/tools/catalog";
import { ROUTE_GROUPS } from "../lib/tools/route-register";

const everything: AiSharingPolicy = { ...disabledAiSharingPolicy, enabled: true, shareChatContent: true, shareCustomers: true, shareDocuments: true, shareWork: true, shareMachines: true };

test("ISO weeks and months of a day, as Swedish weeks are counted", () => {
  assert.equal(isoWeekKey("2026-12-09"), "2026-v50");
  assert.equal(isoWeekKey("2026-01-01"), "2026-v01", "a Thursday: week 1 of its own year");
  assert.equal(isoWeekKey("2027-01-01"), "2026-v53", "a Friday: the last week of the year before");
  assert.equal(isoWeekKey("2024-12-30"), "2025-v01");
  assert.equal(isoWeekKey(""), "");
  assert.equal(monthKey("2026-12-09"), "2026-12");
  assert.equal(monthKey("inte ett datum"), "");
});

test("count_work's grouping: every row counted, förfallna per group, largest first, the rest summed past 20 groups", () => {
  const today = "2026-12-09";
  const rows: WorkRow[] = [
    { status: "PLANNED", customerName: "Njudung Bygg AB", dueDate: "2026-12-01" },
    { status: "IN_PROGRESS", customerName: "Njudung Bygg AB", dueDate: "2026-12-20" },
    { status: "PLANNED", customerName: "Vetlanda Energi", dueDate: "" },
    { status: "COMPLETED", customerName: "Vetlanda Energi", dueDate: "2026-11-01" },
    { status: "NEEDS_ACTION", customerName: "", dueDate: "2026-12-08" },
  ];
  const byCustomer = summarizeWork(rows, { groupBy: "customer", today });
  assert.equal(byCustomer.total, 5);
  assert.equal(byCustomer.late, 2, "open with a Klart senast before today; a completed one is never late");
  assert.deepEqual(byCustomer.groups[0], { customerName: "Njudung Bygg AB", count: 2, late: 1 });
  assert.deepEqual(byCustomer.groups.find((group) => group.customerName === ""), { customerName: "", count: 1, late: 1 }, "no customer is \"\", never a made-up name");
  const byStatus = summarizeWork(rows, { groupBy: "status", today });
  assert.deepEqual(byStatus.groups[0], { status: "PLANNED", label: "Planerad", count: 2, late: 1 });
  // Weeks in order, not by size; a period keeps only rows with a Klart senast inside it.
  const byWeek = summarizeWork(rows, { groupBy: "due_week", today, dueFrom: "2026-12-01", dueTo: "2026-12-31" });
  assert.equal(byWeek.total, 3);
  assert.deepEqual(byWeek.groups.map((group) => group.week), ["2026-v49", "2026-v50", "2026-v51"]);
  // 30 customers: 20 listed, the other 10 summed.
  const many = Array.from({ length: 30 }, (_, index) => ({ status: "PLANNED", customerName: `Kund ${String(index).padStart(2, "0")}` }));
  const cut = summarizeWork([...many, ...many.slice(0, 1)], { groupBy: "customer", today });
  assert.equal(cut.groups.length, GROUPS_MAX);
  assert.equal(cut.groups[0].count, 2);
  assert.deepEqual(cut.rest, { groups: 10, count: 10 });
});

test("count_time's sums: hours per group, running timers apart, only the period", () => {
  const row = (over: Partial<TimeRow>): TimeRow => ({ userId: "u1", userName: "Erik Holm", startedAt: "2026-12-08T07:00:00Z", day: "2026-12-08", durationSec: 3600, ownerId: "wo1", ownerTitle: "Byt central", ownerKind: "WORK_ORDER", projectId: "p1", projectName: "Kvarnen", ...over });
  const rows = [row({}), row({ durationSec: 5400 }), row({ userId: "u2", userName: "Anna Berg", projectId: "p2", projectName: "Skolan", durationSec: 1800 }), row({ running: true, durationSec: 0 }), row({ day: "2026-10-01", durationSec: 36_000 }),
    row({ ownerId: "p3", ownerKind: "PROJECT", ownerTitle: "Ledning", projectId: "p3", projectName: "Ledning", durationSec: 900 })];
  const byProject = summarizeTime(rows, { groupBy: "project", from: "2026-12-01", to: "2026-12-31" });
  assert.equal(byProject.totalHours, 3.25);
  assert.equal(byProject.total, "3 h 15 min");
  assert.equal(byProject.entries, 4);
  assert.equal(byProject.running, 1);
  assert.deepEqual(byProject.groups[0], { projectId: "p1", projectName: "Kvarnen", entries: 2, hours: 2.5, time: "2 h 30 min" });
  const byPerson = summarizeTime(rows, { groupBy: "person", from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(byPerson.groups.map((group) => [group.userName, group.hours]), [["Erik Holm", 2.75], ["Anna Berg", 0.5]]);
  const byOrder = summarizeTime(rows, { groupBy: "work_order", from: "2026-12-01", to: "2026-12-31" });
  assert.ok(byOrder.groups.some((group) => group.title === "Projekttid" && group.projectName === "Ledning"), "time on a project is Projekttid");
  assert.equal(durationText(45 * 60), "45 min");
  assert.equal(durationText(2 * 3600), "2 h");
  assert.deepEqual(defaultPeriod("2026-12-09"), { from: "2026-11-10", to: "2026-12-09" });
  assert.deepEqual(defaultPeriod("2026-12-09", "2026-12-01"), { from: "2026-12-01", to: "2026-12-09" });
});

test("the counting tools are read tools in the shared catalog, with a described input, and Workflow AI has them under the work choice", () => {
  for (const name of Object.keys(AGGREGATE_TOOL_CATALOG) as (keyof typeof AGGREGATE_TOOL_CATALOG)[]) {
    assert.ok((TOOL_NAMES as readonly string[]).includes(name), name);
    assert.equal(TOOL_CATALOG[name].effect, "read", name);
    assert.ok(["tasks:read", "time:read"].includes(TOOL_CATALOG[name].apiScope), name);
    assert.ok(toolInputSchema(name), name);
  }
  assert.deepEqual([...AGGREGATE_READ_TOOLS].sort(), Object.keys(AGGREGATE_TOOL_CATALOG).sort());
  for (const name of AGGREGATE_READ_TOOLS) assert.ok((ASSISTANT_READ_TOOLS as readonly string[]).includes(name));
  assert.equal(assistantToolNames({ ...everything, shareWork: false }).some((name) => name.startsWith("count_")), false, "only when the company shares its work");
  assert.equal(ROUTE_GROUPS["task-statistics"], "tools");
  assert.equal(AGGREGATE_TOOL_CATALOG.count_work.input.safeParse({ groupBy: "customer", scope: "all", filter: "overdue" }).success, true);
  assert.equal(AGGREGATE_TOOL_CATALOG.count_work.input.safeParse({ groupBy: "lön" }).success, false);
});

test("in the chat: group names become placeholders, 20 groups are not cut at 12, and the team's counts follow Lagöversikt", async () => {
  const groups = Array.from({ length: 20 }, (_, index) => ({ customerName: `Kundbolaget ${index} AB`, count: 20 - index, late: 0 }));
  const ran: unknown[] = [];
  const alias = new AliasMap();
  const tools = createAssistantToolRunner({ policy: everything, alias, maxCalls: 5, run: async (name, input) => { ran.push(input); return { total: 210, late: 0, groupBy: "customer", groups }; } });
  const text = await tools.callTool("count_work", JSON.stringify({ groupBy: "customer", scope: "all", filter: null, kind: null, origin: null, query: null, dueFrom: null, dueTo: null, completedFrom: null }));
  assert.equal(text.includes("Kundbolaget"), false, "no customer name reaches the provider");
  const seen = JSON.parse(text);
  assert.equal(seen.data.groups.length, 20);
  assert.match(seen.data.groups[0].customerName, /^\[Kund \d+\]$/);
  // The admin switched Lagöversikt off: the team's count is refused unrun, the person's own still runs.
  const off = { ...everything, abilities: { ...everything.abilities, teamOverview: false } } as AiSharingPolicy;
  const own = createAssistantToolRunner({ policy: off, alias: new AliasMap(), run: async () => { ran.push("off"); return { total: 1, groups: [] }; } });
  assert.match(JSON.parse(await own.callTool("count_time", JSON.stringify({ scope: "all", from: null, to: null, groupBy: null, projectId: null }))).error, /Lagöversikten är avstängd/);
  assert.equal(ran.includes("off"), false);
  assert.ok(JSON.parse(await own.callTool("count_time", JSON.stringify({ scope: "mine", from: null, to: null, groupBy: null, projectId: null }))).data);
});

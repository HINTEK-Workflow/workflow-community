import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { machineRoundOf } from "../lib/workflow/round-work-orders";

const read = (path: string) => readFileSync(path, "utf8");

/**
 * Allt om en maskin på ett ställe (beslut 2026-12-11): a machine in Underhåll has Översikt, Arbetsordrar, Ronder, Underhållsplaner,
 * Dokument and Bildkarta first; what the card had beside them stays after them. The work orders are the work order list's own
 * rows from the list's own address, the rounds the ones standing at the machine – nothing made up, and a tab the person may not
 * read is not shown.
 */
test("the machine's tabs: the six first, the rest kept after them, Bilder in Dokument and Planer called Underhållsplaner", () => {
  const page = read("features/maintenance/maintenance-page.tsx");
  assert.match(page, /const TABS = \["Översikt", "Arbetsordrar", "Ronder", "Underhållsplaner", "Dokument", "Bildkarta", "Delar", "Historik", "Händelser", "Reservdelar", "Underhållsposter", "Kostnad"\] as const;/);
  assert.doesNotMatch(page, /tab === "Bilder"|tab === "Planer"/, "no tab Bilder or Planer of their own");
  assert.match(page, /tab === "Underhållsplaner" \? <PartPlans partId=\{part\.id\} \/>/);
  assert.match(page, /tab === "Dokument" \? <div className="space-y-6">[\s\S]*?<Images detail=\{detail\}[\s\S]*?<PartDocuments parts=\{parts\}/, "pictures and documents in one tab");
  assert.equal(page.split('data-testid="maintenance-documents-tab"').length - 1, 1, "the tab's test id stands once, on the documents themselves");
  assert.match(page, /Ingen bild – lägg till under Dokument/);
  // The counts where they are already read; a tab the person may not read is left out, on the computer and in the phone's picker.
  assert.match(page, /const hidden = new Set<Tab>\(\[\.\.\.\(workOrders\.denied \? \["Arbetsordrar" as const\] : \[\]\), \.\.\.\(rounds\.denied \? \["Ronder" as const\] : \[\]\)\]\);/);
  assert.match(page, /Arbetsordrar: workOrders\.page \? workOrders\.page\.total : null[\s\S]*?Ronder: rounds\.rounds \? rounds\.rounds\.length : null/);
  assert.match(page, /measure: countedTabMeasure\(key, count\)/, "a count on its way keeps its room, so the row does not move");
  assert.match(page, /\{partTabs\.map\(\(item\) => <option key=\{item\.key\} value=\{item\.key\}>\{item\.label\}<\/option>\)\}/);
});

test("Arbetsordrar on a machine: the work order list's own rows, read from the list's own address with its checks", () => {
  const tab = read("features/maintenance/machine-work-orders.tsx");
  const reads = read("features/maintenance/maintenance-reads.ts");
  assert.match(reads, /`\/api\/work-items\?\$\{new URLSearchParams\(\{ kind: "WORK_ORDER", scope: "all", filter: "all", sort: "updated", machine: partId,/);
  assert.match(tab, /useViewRead\(workOrdersRead\(partId\)/);
  assert.match(tab, /<WorkOrderRows label=\{`Arbetsordrar på \$\{name\}`\} items=\{page\.items\.map\(\(task\) => taskListItem\(task, today\)\)\}/, "the list's own row, so a row opens the order as in Arbetsordrar");
  assert.match(reads, /status === 403\) return \{ denied: true, page: null \}/, "without the right to read work orders the tab is not shown");
  const list = read("features/workflow/work-list.tsx");
  assert.match(list, /export function WorkOrderRows\(/);
  assert.match(list, /columns=\{workColumns\(FIRST_COLUMN\[props\.list\], Boolean\(props\.priorityColumn\), fit, [^)]*\)\}/, "one set of columns for the list and for the rows elsewhere");
  // The server: the same route, tenant and permission checks; only a further filter – the machine, the parts under it, or an item on one.
  const route = read("app/api/work-items/route.ts");
  assert.match(route, /machine: z\.string\(\)\.min\(1\)\.max\(100\)\.optional\(\),/);
  assert.match(route, /select mp\.id from "MachinePart" mp where mp\.id = \$\{input\.machine\} and mp\."organizationId" = \$\{ctx\.organizationId\}/, "the machine is read within the company");
  assert.match(route, /union all select c\.id from "MachinePart" c join sub on c\."parentId" = sub\.id where c\."organizationId" = \$\{ctx\.organizationId\}/);
  assert.match(route, /t\."machinePartId" in \(\$\{machineParts\}\)\s+or exists \(select 1 from "MaintenanceItem" i where i\."organizationId" = t\."organizationId" and i\."workOrderId" = t\.id and i\."partId" in \(\$\{machineParts\}\)\)/);
  assert.ok(route.indexOf("${machineSql}") > route.indexOf("readableTaskSql(can)"), "inside the readable list, never beside it");
  // The demo answers as the server.
  assert.match(read("features/demo/demo-backend.ts"), /const atMachine = \(task: DemoTask\) => !machineId \|\| \(task\.kind === "WORK_ORDER" && Boolean\(machine\)/);
  assert.match(read("features/demo/demo-maintenance.ts"), /export function demoMachineWorkOrders\(/);
});

test("Ronder on a machine: the rounds with a work order standing at it, read with the rounds' own rule", () => {
  const server = read("lib/kfid/rounds-server.ts");
  assert.match(server, /where: \{ organizationId: ctx\.organizationId, kind: "WORK_ORDER", machinePartId: partId, roundScheduleId: \{ not: null \}, status: \{ not: "CANCELLED" \} \}/);
  assert.match(server, /rounds: views\.map\(machineRoundOf\)/);
  assert.match(read("app/api/form-schedules/route.ts"), /canReadRounds\(ctx\.admin, ctx\.workflowPermissions\) \? await loadMachineChecks\(ctx, identifier\.parse\(params\.get\("machine"\)\)\) : \{ checks: \[\], rounds: null \}/, "null: the person may not read rounds, and the tab is not shown");
  const tab = read("features/maintenance/machine-rounds.tsx");
  assert.match(tab, /denied: data \? !data\.rounds : Boolean\(error\)/);
  assert.match(tab, /<Link href=\{roundScanHref\(round\.id\)\}/, "a row opens the round's own page");
  // One reading for the machine: the checks in Översikt come from the same answer.
  assert.match(read("features/maintenance/machine-checks.tsx"), /export function MachineChecks\(\{ checks \}: \{ checks: readonly MachineCheck\[\] \| null \}\)/);
  // The row's facts come from the round's own view.
  const view = { id: "r1", title: "Daglig tillsyn", ruleText: "Varje dag", active: false, templateId: "t1", templateMissing: false,
    overview: { current: { date: "2026-12-11" }, next: "2026-12-12", nextTaskId: null, upcoming: [], usage: null } } as unknown as Parameters<typeof machineRoundOf>[0];
  assert.deepEqual(machineRoundOf(view), { id: "r1", title: "Daglig tillsyn", ruleText: "Varje dag", active: false, templateMissing: false, current: "2026-12-11", next: "2026-12-12", usage: false, action: null });
});

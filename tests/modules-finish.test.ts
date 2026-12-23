import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { test } from "node:test";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { ModulesContext } from "../features/workflow/use-modules";
import type { DealProject } from "../features/workflow/shared-basics";
import { intervalTabs } from "../features/workflow/section-tabs";
import { OperatorApp } from "../features/operator/operator-app";
import { OPERATOR_OFF_TEXT, operatorPageOff } from "../lib/operator/rules";
import { TOOL_CATALOG, TOOL_NAMES, type ToolName } from "../lib/tools/catalog";
import { assistantModuleOffText, moduleHoldingBack, READ_TOOL_MODULES } from "../lib/tools/module-gate";
import { menuButtonHref, menuItemAllowed, roundsAllowed, type MenuAccess } from "../lib/workflow/menu-items";
import { nativeLayoutAllowed } from "../lib/workflow/native-layout";
import { enabledModules, finishesStartedWork, MODULE_FINISHING_ACTIONS, MODULE_KEYS, moduleOfPage, refusesNewLink, type ModuleKey } from "../lib/workflow/modules";
import { defaultWorkflowPermissionProfile, type WorkflowPermissionProfile } from "../lib/workflow/permissions";
import { planningThatHolds, summarizeProjectStatus } from "../lib/workflow/project-status";

// Avstängda moduler (2026-12-21): what is begun can be ended, and nothing of a module that is off is shown or taken in. The pure
// rules and what the code must say; the server is proved by tests/company-modules.integration.ts and tests/round-qr-end.integration.ts.
// The customer field draws a map, whose stylesheet is nothing here.
(Module as unknown as { _extensions: Record<string, () => void> })._extensions[".css"] = () => undefined;
const inPage = (child: ReactNode) => h(AppRouterContext.Provider, { value: {} as never }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, h(PathnameContext.Provider, { value: "/" }, child)));
const read = (file: string) => readFileSync(file, "utf8");
const off = (...keys: ModuleKey[]) => enabledModules(keys);
const admin = (modules: readonly string[] | null, extra: Partial<MenuAccess> = {}): MenuAccess => ({ memberRole: "ADMIN", workflowPermissions: defaultWorkflowPermissionProfile(), modules, ...extra });

test("what only ends something begun goes through; everything else needs the module", () => {
  for (const [key, input] of [
    ["purchasing", { action: "deliver" }], ["purchasing", { action: "status", to: "cancel" }], ["quotes", { action: "status", to: "accept" }], ["quotes", { action: "status", to: "decline" }],
    ["quotes", { action: "status", to: "expire" }], ["quotes", { action: "close_link" }], ["invoicing", { action: "invoice" }], ["invoicing", { action: "paid" }], ["projects", { action: "close" }], ["time", { action: "approve" }],
  ] as const) assert.equal(finishesStartedWork(key, input), true, `${key} ${JSON.stringify(input)}`);
  for (const [key, input] of [
    ["purchasing", { action: "create" }], ["purchasing", { action: "status", to: "order" }], ["purchasing", { action: "status", to: "reopen" }], ["purchasing", { action: "delete" }],
    ["quotes", { action: "create" }], ["quotes", { action: "status", to: "send" }], ["quotes", { action: "status" }], ["quotes", { action: "work_order" }], ["quotes", { action: "reopen_link" }],
    ["invoicing", { action: "create" }], ["invoicing", { action: "issue" }], ["invoicing", { action: "delete" }], ["projects", { action: "archive" }], ["projects", { action: "reopen_project" }],
    ["time", { action: "submit" }], ["time", { action: "reopen" }], ["rounds", { action: "delete" }], ["quotes", { action: "toString" }],
  ] as const) assert.equal(finishesStartedWork(key, input), false, `${key} ${JSON.stringify(input)}`);
  // Every module with such actions asks the table before it refuses.
  const route: Partial<Record<ModuleKey, readonly string[]>> = {
    purchasing: ["app/api/purchases/route.ts"], quotes: ["app/api/quotes/route.ts"], invoicing: ["app/api/invoice-bases/route.ts", "lib/api-handlers/customer-invoices.ts"], projects: ["app/api/projects/route.ts"],
  };
  for (const [key, files] of Object.entries(route)) for (const file of files) assert.ok(read(file).includes(`if (!finishesStartedWork("${key}", input)) requireModule(ctx, "${key}");`), file);
  assert.match(read("app/api/time-periods/route.ts"), /if \(!finishesStartedWork\("time", \{ action \}\)\) requireModule\(ctx, "time"\);/);
  assert.deepEqual(Object.keys(MODULE_FINISHING_ACTIONS).sort(), [...Object.keys(route), "time"].sort());
});

test("a driftrond under way is ended with Driftronder off: the company and the right are checked, not the module", () => {
  const source = read("lib/kfid/rounds-server.ts");
  const start = source.indexOf("export async function requireRoundEnd(");
  const body = source.slice(start, source.indexOf("\n}\n", start));
  assert.equal(/requireModule\(/.test(body), false);
  assert.match(body, /organizationId: ctx\.organizationId/);
  assert.match(body, /roundPlanRefusal\(/);
  // New work in the round still needs it.
  assert.match(read("app/api/form-schedules/route.ts"), /requireModule\(ctx, "rounds"\)/);
});

test("Från ronden is history and is read with Driftronder off; the dialog that leads to a new work order is not", () => {
  const source = read("app/api/round-follow-ups/route.ts");
  assert.ok(source.indexOf("roundFollowUpsOf(ctx, id.parse(workOrderId))") < source.indexOf('requireModule(ctx, "rounds")'));
  assert.ok(source.indexOf('requireModule(ctx, "rounds")') < source.indexOf("followUpChoices(ctx,"));
  const panel = read("features/workflow/workflow-task-editor.tsx").split("\n").find((line) => line.includes("const roundFollowUpPanel ="))!;
  assert.equal(panel.includes("moduleIsOn("), false);
});

test("the question about the store holds no work order back while Underhåll is off", () => {
  assert.match(read("app/api/workflow-tasks/route.ts"), /current\?\.status !== "COMPLETED" && organizationModuleOn\(ctx\.organization, "upkeep"\)\) await requireArticlesAnswered\(/);
});

test("Intervall stays in the menu for Underhållsplaner with Driftronder off, and leads to them", () => {
  assert.equal(menuItemAllowed("rounds", admin(off("rounds"))), true);
  assert.equal(menuButtonHref("rounds", {}, {}, off("rounds")), "/?view=rounds&tab=plans");
  assert.equal(menuButtonHref("rounds", {}, {}, off("upkeep")), "/?view=rounds");
  assert.equal(menuButtonHref("rounds"), "/?view=rounds");
  assert.equal(menuItemAllowed("rounds", admin(off("rounds", "upkeep"))), false, "nothing left to show");
  assert.equal(menuItemAllowed("rounds", admin(off("rounds"), { localStorageMode: true })), false, "no maintenance plans in a company's own file");
  const member = (grants: string[]): MenuAccess => ({ memberRole: "MEMBER", workflowPermissions: { version: 1, grants } as WorkflowPermissionProfile, modules: off("rounds") });
  assert.equal(menuItemAllowed("rounds", member([])), false, "no right to Underhåll, no button");
  assert.equal(menuItemAllowed("rounds", member(["maintenance:read"])), true);
  // Driftronder themselves are still off: no tile, no tab.
  assert.equal(roundsAllowed(admin(off("rounds"))), false);
  assert.equal(roundsAllowed(admin(null)), true);
  assert.equal(nativeLayoutAllowed(admin(off("rounds"))).allowedHome.includes("rounds"), false);
  // The page says what is off by its tab, and the tab that is off has no place beside the one that is on.
  assert.equal(moduleOfPage("rounds", null, "plans"), "upkeep");
  assert.equal(moduleOfPage("rounds", null, null), "rounds");
  assert.deepEqual(intervalTabs({ rounds: false, plans: true }).map((tab) => tab.key), ["plans"]);
  assert.deepEqual(intervalTabs({ rounds: true, plans: true }).map((tab) => tab.key), ["rounds", "plans"]);
});

test("the operator page says at once that Felanmälan is off", () => {
  assert.equal(operatorPageOff({ disabledModules: ["upkeep"] }), OPERATOR_OFF_TEXT);
  assert.equal(operatorPageOff({ disabledModules: ["rounds"] }), null);
  assert.equal(operatorPageOff({}), null);
  const page = (text?: string) => renderToStaticMarkup(h(OperatorApp, { pageKey: "k", company: "Alfa AB", initial: null, microsoft: true, error: "", machine: null, niva: "1", off: text }));
  const shut = page(OPERATOR_OFF_TEXT);
  assert.ok(shut.includes(OPERATOR_OFF_TEXT) && shut.includes("Alfa AB"));
  assert.equal(shut.includes("operator-sign-in"), false, "no sign-in");
  assert.ok(page().includes("operator-sign-in"));
  // Before anything of the operator's is read, and in every call.
  const route = read("app/operator/[key]/page.tsx");
  assert.ok(route.indexOf("operatorPageOff(settings.organization)") > 0 && route.indexOf("operatorPageOff(settings.organization)") < route.indexOf("await currentOperator()"));
  assert.match(read("lib/operator/settings-server.ts"), /disabledModules: true/);
  for (const file of ["lib/operator/sign-in.ts", "lib/operator/reports-server.ts", "app/operator/api/me/route.ts", "app/operator/api/troubleshoot/route.ts"]) assert.match(read(file), /const off = operatorPageOff\([^)]*\);\s+if \(off\) throw new ApiError\(409, off\);/, file);
});

test("a link to a project or a customer that is stored stays; a new one is refused while the module is off", () => {
  assert.equal(refusesNewLink(["projects"], "projects", "p1", []), true);
  assert.equal(refusesNewLink(["projects"], "projects", "p1", [null, undefined]), true);
  assert.equal(refusesNewLink(["projects"], "projects", "p1", ["p1"]), false, "what it has");
  assert.equal(refusesNewLink(["projects"], "projects", "p2", ["p1"]), true, "another one");
  assert.equal(refusesNewLink(["projects"], "projects", null, ["p1"]), false, "taken away");
  assert.equal(refusesNewLink(["customers"], "projects", "p1", []), false, "another module");
  assert.equal(refusesNewLink(undefined, "projects", "p1", []), false, "everything on");
  // The callers get the company's modules from the session, never from the request.
  for (const file of ["app/api/purchases/route.ts", "app/api/quotes/route.ts", "app/api/invoice-bases/route.ts"]) assert.match(read(file), /disabledModules: ctx\.seesAll \? \[\] : ctx\.organization\.disabledModules/, file);
});

test("Grunduppgifter: no project field with Projekt off, and a stored project is shown and kept without others to choose", async () => {
  const { DealBasicsFields } = await import("../features/workflow/shared-basics");
  const option = (id: string, name: string) => ({ id, name, archivedAt: null, closedAt: null }) as unknown as DealProject["options"][number];
  const draw = (modules: readonly string[] | null, project: Partial<DealProject>) => renderToStaticMarkup(inPage(h(ModulesContext.Provider, { value: modules }, h(DealBasicsFields, {
    idPrefix: "qa", title: { value: "", onChange: () => undefined }, customer: { customers: [], customerId: null, facilityId: null, onChange: () => undefined },
    description: { label: "Text", ariaLabel: "Text", value: "", onChange: () => undefined },
    project: { value: null, options: [option("p1", "Projekt ett"), option("p2", "Projekt två")], onChange: () => undefined, testId: "qa-project", ...project },
  }))));
  const on = draw(null, {});
  assert.ok(on.includes("Projekt ett") && on.includes("Projekt två"));
  assert.equal(draw(off("projects"), {}).includes("qa-project"), false);
  assert.equal(draw(off("projects"), { locked: { name: "Inget projekt" } }).includes("Inget projekt"), false, "nor an empty one that is only shown");
  const stored = draw(off("projects"), { value: "p1", current: { id: "p1", name: "Projekt ett" } });
  assert.match(stored, /<option value="p1" selected="">Projekt ett<\/option>/);
  assert.equal(stored.includes("Projekt två"), false);
  // Taken away but not saved: it can be chosen back, also when it is not among the options.
  assert.ok(draw(off("projects"), { value: null, current: { id: "p1", name: "Projekt ett" } }).includes("Projekt ett"));
  assert.ok(draw(off("projects"), { value: "p9", current: { id: "p9", name: "Arkiverat" } }).includes("Arkiverat"));
  assert.ok(draw(null, { value: "p9", current: { id: "p9", name: "Arkiverat" } }).includes("Arkiverat"), "as before with Projekt on");
});

test("a booking nobody can change does not hold a project open", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  const activities = [{ status: "PLANNED", endsAt: "2027-01-10T10:00:00Z", workflowTaskId: null }];
  const status = (organization: { disabledModules?: string[] }) => summarizeProjectStatus({ archivedAt: null, closedAt: null, startDate: "2026-12-01", dueDate: "", tasks: [{ id: "t1", status: "COMPLETED" }], activities: planningThatHolds(activities, organization), now });
  assert.equal(status({}).state, "IN_PROGRESS");
  assert.equal(status({ disabledModules: ["planning"] }).state, "READY_TO_CLOSE");
  assert.equal(status({ disabledModules: ["rounds"] }).state, "IN_PROGRESS");
  for (const file of ["app/api/projects/route.ts", "app/api/project-portfolio/route.ts", "app/api/project-statistics/route.ts", "app/api/overview-kpis/route.ts", "app/api/overview-work/route.ts", "app/api/customer-card/route.ts", "lib/overview/team-server.ts", "lib/workflow/project-attention-server.ts"]) {
    const calls = read(file).split("\n").filter((line) => line.includes("summarizeProjectStatus({"));
    assert.ok(calls.length && calls.every((line) => line.includes("planningThatHolds(")), file);
  }
});

test("the assistant and its agents read nothing in a module that is off; a key, an app and the person still read the history", () => {
  for (const kind of ["AI", "AGENT"] as const) {
    for (const [name, key] of [["list_quotes", "quotes"], ["get_quote", "quotes"], ["list_invoice_bases", "invoicing"], ["propose_invoice_basis", "invoicing"], ["get_maintenance_part", "upkeep"], ["list_maintenance_due", "upkeep"], ["list_store_items", "upkeep"]] as const) {
      assert.equal(moduleHoldingBack(name, kind, [key]), key, `${kind} ${name}`);
      assert.equal(moduleHoldingBack(name, kind, []), null, `${kind} ${name} with the module on`);
    }
    assert.equal(moduleHoldingBack("get_invoicing_overview", kind, ["quotes"]), null, "one of its modules is on");
    assert.equal(moduleHoldingBack("get_invoicing_overview", kind, ["quotes", "invoicing"]), "invoicing");
    assert.equal(moduleHoldingBack("list_my_work", kind, [...MODULE_KEYS]), null, "the work is always on");
  }
  for (const kind of ["API", "MCP", null] as const) assert.equal(moduleHoldingBack("list_quotes", kind, ["quotes"]), null, String(kind));
  assert.match(assistantModuleOffText("quotes"), /^Offerter är avstängt för företaget, så .+ läser inte det som finns där\./);
  assert.match(read("lib/tools/registry.ts"), /await requireToolModule\(name\);\s+return runners\[name\]/);
});

test("every reading tool is either a module's or stated as open here, so a new one cannot be forgotten", () => {
  const open = new Set<ToolName>([
    "search", "list_my_work", "get_task", "list_customers", "get_customer", "list_documents", "list_notifications", "list_task_types", "list_team_work", "search_help", "list_release_notes", "list_social_posts", "get_social_post",
    "list_films", "get_site_analytics", "get_my_day", "get_task_statistics", "list_round_follow_ups", "list_record_changes", "count_work", "count_work_period", "count_deviations",
    "list_connector_library", "test_connector_draft", "list_connector_functions", "run_connector_read",
  ]);
  const reading = TOOL_NAMES.filter((name) => TOOL_CATALOG[name].effect === "read");
  assert.deepEqual(reading.filter((name) => !READ_TOOL_MODULES[name] && !open.has(name)), []);
  for (const name of Object.keys(READ_TOOL_MODULES) as ToolName[]) assert.equal(TOOL_CATALOG[name].effect, "read", name);
});

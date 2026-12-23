import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONNECTION_AREA_KEYS } from "../lib/integrations/connection-areas";
import { SEARCH_COMMANDS } from "../lib/search/commands";
import { settingsTabDefs } from "../lib/workflow/settings-tabs";
import {
  ALL_SETTINGS_AREAS, MY_STEP_PART, markedItem, searchSettings, settingsAreaStatus, settingsAreas, settingsPartHref, settingsPartIds, settingsPartStatus, settingsPartTitle, settingsPlaceNow,
  settingsTaskHref, settingsTaskNow, settingsTasks,
} from "../lib/workflow/settings-structure";
import { SETTINGS_SECTIONS } from "../lib/workflow/native-mode";

// Inställningar som lista med sök (beslut 2026-12-11): the areas in a list, ONE part at a time beside it, a search over single
// settings, one line per area on how it stands and a few guided tasks. lib/workflow/settings-structure.ts is the one source; the
// pages' parts, the list, the search commands and these tests read it.

const admin = { admin: true, cloud: true, ai: true, integrations: true, credits: true };
const member = { ...admin, admin: false };
const local = { ...admin, cloud: false };
const read = (path: string) => readFileSync(path, "utf8");
const between = (source: string, from: string, to: string) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `the source has "${from}" … "${to}"`);
  return source.slice(start, end);
};
const partIds = (source: string) => [...source.matchAll(/<Settings(?:Part|Group|FoldPart) id="([a-z-]+)"|settingsGroup\("([a-z-]+)"/g)].map((match) => match[1] ?? match[2]);
const ids = (areaKey: string, options = admin) => settingsAreas(options).find((area) => area.key === areaKey)?.parts.map((part) => part.id) ?? [];

test("The settings list: the tab row's areas, Mina first and the company's under Företagets; a member has Mina inställningar only", () => {
  const areas = settingsAreas(admin);
  assert.deepEqual(areas.map((area) => area.key), settingsTabDefs(admin).map((tab) => tab.key), "the same areas, in the same order, as the tabs were");
  assert.deepEqual(areas.map((area) => area.scope), ["mine", "company", "company", "company", "company", "company"]);
  assert.deepEqual(settingsAreas(member).map((area) => area.key), ["settings"]);
  for (const area of areas) {
    assert.ok(area.parts.length >= 2, `${area.label} has parts`);
    assert.equal(new Set(area.parts.map((part) => part.id)).size, area.parts.length, `${area.label}: every part id once`);
    const items = area.parts.flatMap((part) => part.items.map((entry) => entry.id));
    assert.equal(new Set(items).size, items.length, `${area.label}: every setting id once (the address &mark=<id> names one)`);
    for (const part of area.parts) assert.ok(part.items.length >= 1, `${area.label} › ${part.title} has something to search for`);
  }
});

test("The parts follow the installation: Local has no Cloud parts, and a part the page leaves out is not listed", () => {
  assert.deepEqual(ids("settings", local), ["appearance", "account", "signin", "notices", "tips", "start"], "no Kalender or Anslutna appar in Local");
  assert.deepEqual(ids("administration", local), ["users"]);
  assert.deepEqual(ids("company_features", local), ["functions", "modules", "values"]);
  assert.equal(settingsAreas(local).find((area) => area.key === "company")!.parts.find((part) => part.id === "billing")!.title, "Uppgradera till Cloud");
  assert.equal(ids("company", { ...admin, credits: false }).includes("billing"), false, "no billing or credits, no Abonnemang");
  assert.equal(ids("company", { ...admin, has: { billing: false } } as typeof admin).includes("billing"), false, "the demo has no payment");
  assert.equal(ids("settings", { ...admin, has: { tips: false } } as typeof admin).includes("tips"), false, "with Workflow AI the tips are in the popup under Utseende");
  assert.deepEqual(ids("advanced", { ...admin, has: { machines: false, web: false } } as typeof admin), ["accounting", "payroll", "api", "library"], "an area of a module that is off is not listed");
  assert.equal(ids("company_features", { ...admin, prices: false } as typeof admin).includes("prices"), false);
  const inDemo = settingsAreas({ ...admin, has: { company_notices: false } } as typeof admin);
  assert.equal(inDemo.some((area) => area.key === "company_notices"), false, "the demo has no page for the company's notices");
  assert.equal(settingsTasks(inDemo).some((task) => task.id === "sms"), false, "and so no SMS task");
  assert.equal(ids("company_features", { ...admin, ai: false }).includes("ai"), false);
});

test("Every SettingsPart and SettingsGroup of a settings page is a part of the structure, and every part is on its page", () => {
  const workspace = read("features/kfid/workspace.tsx");
  const pages: Record<string, string[]> = {
    settings: partIds(between(workspace, `else if (view === "settings") {`, `const helpChapters`)),
    company: [...partIds(read("features/kfid/administration.tsx")), ...partIds(between(workspace, `else if (view === "company" ||`, `else if (view === "company_features"`))],
    administration: [...partIds(read("features/kfid/administration-users.tsx")), ...partIds(between(workspace, `else if (operatorsHere)`, `else if (view === "company" ||`))],
    company_features: [...partIds(read("features/workflow/feature-settings.tsx")), ...partIds(between(workspace, `else if (view === "company_features"`, `else if (view === "advanced"`))],
    company_notices: partIds(read("features/notices/company-notices.tsx")),
    // Kopplingar's areas are the parts (features/integrations/connections.tsx draws the open one alone inside the list).
    advanced: [...CONNECTION_AREA_KEYS],
  };
  for (const area of ALL_SETTINGS_AREAS) {
    const onPage = new Set(pages[area.key]);
    const known = new Set(settingsPartIds(area.key));
    assert.ok(onPage.size > 0, `${area.label}: the page's parts are found in the source`);
    for (const id of onPage) assert.ok(known.has(id), `${area.label}: the page's part "${id}" is missing from lib/workflow/settings-structure.ts`);
    for (const id of known) assert.ok(onPage.has(id), `${area.label}: the part "${id}" of the structure is not drawn by the page`);
  }
  // The keys' groups under Kopplingar are groups inside a part, never parts: the open part shows everything inside it.
  const tabs = read("features/workflow/section-tabs.tsx");
  assert.match(tabs, /hidden=\{open !== null && open !== id\}/, "a part with another id than the open one is hidden");
  assert.ok((tabs.match(/<SettingsOpenPart value=\{null\}>/g) ?? []).length >= 2, "inside a part every nested part and group is shown");
  assert.match(read("features/integrations/connections.tsx"), /if \(inList !== null\) return/, "Kopplingar draws the open area alone inside the settings list: no list inside a list");
});

test("Every older address lands on its part: ?section=, the pages that became parts, ?step= of Mina inställningar", () => {
  const areas = settingsAreas(admin);
  const tabs = settingsTabDefs(admin);
  const at = (view: string, section?: string | null, step?: string | null) => settingsPlaceNow(areas, tabs, view, section, step)!;
  const shown = (view: string, section?: string | null, step?: string | null) => { const place = at(view, section, step); return `${place.area.key}/${place.shown?.id}`; };
  assert.equal(shown("quote_settings"), "company_features/prices");
  assert.equal(shown("ai_settings"), "company_features/ai");
  assert.equal(shown("credits"), "company/billing");
  assert.equal(shown("history_retention"), "company/history");
  assert.equal(shown("company", "billing"), "company/billing");
  assert.equal(shown("administration", "log"), "administration/log");
  assert.equal(shown("advanced", "machines"), "advanced/machines");
  assert.equal(shown("integrations"), "advanced/accounting", "the older address of Kopplingar: its first area");
  assert.equal(shown("company_settings"), "company/details");
  // An area's own address names no part: a wide screen shows the first, a narrow one the list.
  assert.equal(at("company").named, null);
  assert.equal(shown("company"), "company/details");
  assert.equal(shown("company", "finns-inte"), "company/details", "an unknown part is never an empty page");
  // ?step= of Mina inställningar (the phone's rows, links in help and e-mail).
  assert.equal(shown("settings", null, "security"), "settings/signin");
  assert.equal(shown("settings", null, "erase"), "settings/start");
  assert.equal(shown("settings", "notices", "theme"), "settings/notices", "?section= wins");
  for (const section of SETTINGS_SECTIONS) assert.ok(Object.hasOwn(MY_STEP_PART, section), `the phone's row ${section} has a part in the list`);
  for (const part of Object.values(MY_STEP_PART)) assert.ok(settingsPartIds("settings").includes(part));
  // Parts with an address of their own (2026-12-14): the part itself stands there, never a card with only an Öppna button.
  assert.equal(shown("company_values"), "company_features/values");
  assert.equal(shown("risk_questions"), "company_features/risk");
  assert.equal(shown("operator_accounts"), "administration/operators");
  assert.equal(ids("administration", { ...admin, has: { operators: false } } as typeof admin).includes("operators"), false, "the module Underhåll is off: no operator accounts");
  assert.equal(settingsPlaceNow(areas, tabs, "stats"), null, "no settings page");
  assert.equal(settingsPlaceNow(settingsAreas(member), settingsTabDefs(member), "company"), null, "a member has no company pages in the list");
  assert.equal(settingsPartTitle("company_features", "prices"), "Priser och offert");
  assert.equal(settingsPartTitle("company_features", null), null);
});

test("The search finds single settings by label, help text and everyday words, and opens the part with the setting marked", () => {
  const areas = settingsAreas(admin);
  const first = (query: string) => searchSettings(areas, query)[0];
  const rate = first("timpris");
  assert.deepEqual([rate.area.key, rate.part.id, rate.item?.id], ["company_features", "prices", "hourly-rate"]);
  assert.equal(rate.href, "/?view=company_features&section=prices&mark=hourly-rate");
  const twoStep = searchSettings(areas, "tvåsteg").map((hit) => `${hit.area.key}/${hit.item?.id}`);
  assert.ok(twoStep.includes("settings/two-step") && twoStep.includes("administration/require-two-step"), "both the person's own and the company's rule");
  assert.equal(first("logotyp").item?.id, "logo");
  assert.ok(searchSettings(areas, "LOGGA").some((hit) => hit.part.id === "brand"), "everyday words, any case");
  assert.equal(first("moduler").part.id, "modules");
  assert.equal(first("bjud in").item?.id, "invite");
  assert.equal(first("mörkt").item?.id, "theme");
  assert.equal(first("grupper").part.id, "groups");
  assert.equal(first("historik lagring").part.id, "history", "every word must be found");
  assert.deepEqual(searchSettings(areas, "xyzzy"), []);
  assert.deepEqual(searchSettings(areas, "   "), []);
  assert.ok(searchSettings(areas, "a").length <= 12, "a short list");
  // A member's search never offers the company's settings.
  for (const hit of searchSettings(settingsAreas(member), "tvåsteg")) assert.equal(hit.area.key, "settings");
  assert.deepEqual(searchSettings(settingsAreas(member), "timpris"), []);
  // The mark names a setting of the open part only.
  const prices = areas.find((area) => area.key === "company_features")!.parts.find((part) => part.id === "prices")!;
  assert.equal(markedItem(prices, "hourly-rate")?.label, "Timpris (kr)");
  assert.equal(markedItem(prices, "logo"), null);
  assert.equal(markedItem(null, "hourly-rate"), null);
});

test("Guided tasks: a few common ones, each a walk through real parts in order; only what the person can do", () => {
  const areas = settingsAreas(admin);
  const tasks = settingsTasks(areas);
  assert.deepEqual(tasks.map((task) => task.title), ["Bjud in en medarbetare", "Slå på SMS-notiser", "Kräv tvåstegsverifiering", "Ändra timpris", "Byt logotyp på rapporterna"]);
  for (const task of tasks) for (const step of task.steps) {
    const part = areas.find((area) => area.key === step.area)?.parts.find((candidate) => candidate.id === step.part);
    assert.ok(part, `${task.title}: the step's part ${step.area}/${step.part} exists`);
    if (step.mark) assert.ok(markedItem(part, step.mark), `${task.title}: the step marks a setting of its part (${step.mark})`);
    assert.ok(step.text.length > 10 && step.text.length < 120, "one short sentence on what to do here");
  }
  const twoStep = tasks.find((task) => task.id === "two-step")!;
  assert.equal(settingsTaskHref(twoStep, 0), "/?view=settings&section=signin&guide=two-step&gstep=1&mark=two-step");
  assert.equal(settingsTaskHref(twoStep, 1), "/?view=administration&section=security&guide=two-step&gstep=2&mark=require-two-step");
  assert.deepEqual(settingsTaskNow(tasks, "two-step", "2"), { task: twoStep, index: 1 });
  assert.equal(settingsTaskNow(tasks, "two-step", "9")?.index, 0, "a step that does not exist: the first");
  assert.equal(settingsTaskNow(tasks, "finns-inte", "1"), null);
  // One step is a short cut (2026-12-14): the part with the setting marked, and no bar – also for an older address.
  const rate = tasks.find((task) => task.id === "rate")!;
  assert.equal(settingsTaskHref(rate, 0), "/?view=company_features&section=prices&mark=hourly-rate");
  assert.equal(settingsTaskNow(tasks, "rate", "1"), null);
  assert.equal(settingsTaskNow(tasks, null, null), null);
  assert.deepEqual(settingsTasks(settingsAreas(member)), [], "a member: no company tasks");
  // Local: no SMS, no company rule for two steps, no prices; the invitation without the step Grupper.
  const inLocal = settingsTasks(settingsAreas(local));
  assert.deepEqual(inLocal.map((task) => task.id), ["invite", "logo"]);
  assert.deepEqual(inLocal[0].steps.map((step) => step.part), ["users"]);
});

test("One line per area on how it stands, from what is already read; otherwise what the area is for", () => {
  const areas = settingsAreas(admin);
  const area = (key: string) => areas.find((candidate) => candidate.key === key)!;
  assert.equal(settingsAreaStatus(area("settings"), {}), area("settings").intro);
  assert.equal(settingsAreaStatus(area("settings"), { theme: "Mörkt" }), "Tema: Mörkt");
  assert.equal(settingsAreaStatus(area("settings"), { theme: "Ljust", twoStep: true }), "Tema: Ljust · Tvåstegsverifiering: På");
  assert.equal(settingsAreaStatus(area("settings"), { twoStep: false }), "Tvåstegsverifiering: Av");
  assert.equal(settingsAreaStatus(area("company"), { company: "Exempel AB" }), "Exempel AB");
  assert.equal(settingsAreaStatus(area("administration"), { users: 7, requireTwoStep: false }), "7 användare · Kräv tvåstegsverifiering: Av");
  assert.equal(settingsAreaStatus(area("company_features"), { modules: { total: 14, on: 12 } }), "14 moduler, 12 på");
  assert.equal(settingsAreaStatus(area("company_notices"), { sms: true }), "SMS: På");
  assert.equal(settingsAreaStatus(area("company_notices"), {}), area("company_notices").intro);
  // Kopplingar: each area's state on its row, as the page has read it, and the area's line counts them.
  const connections = { accounting: { label: "Påslagen", tone: "success" as const }, payroll: { label: "Av", tone: "neutral" as const }, api: { label: "Behöver åtgärd", tone: "warning" as const, detail: "1 nyckel har gått ut" } };
  assert.equal(settingsAreaStatus(area("advanced"), {}), area("advanced").intro);
  assert.equal(settingsAreaStatus(area("advanced"), { connections }), "1 påslagen · 1 behöver åtgärd");
  assert.equal(settingsAreaStatus(area("advanced"), { connections: { accounting: connections.accounting, payroll: { label: "Påslagen", tone: "success" } } }), "2 påslagna");
  assert.deepEqual(settingsPartStatus("advanced", "api", { connections }), connections.api);
  assert.equal(settingsPartStatus("advanced", "web", { connections }), null, "nothing read: nothing shown");
  assert.equal(settingsPartStatus("company", "accounting", { connections }), null, "only Kopplingar's areas");
  assert.match(readFileSync("features/integrations/connections.tsx", "utf8"), /reportSettingsFacts\(\{ connections:/, "Kopplingar says what it has read");
  assert.equal(settingsAreaStatus(area("advanced"), { sms: true, users: 3 }), area("advanced").intro, "another area's facts say nothing here");
  // The cards say what they have read; the list never asks the server itself.
  const nav = read("features/workflow/settings-nav.tsx");
  assert.doesNotMatch(nav, /\bapi\(|fetch\(/, "the list makes no request of its own");
  for (const [file, fact] of [["features/security/security-settings.tsx", "twoStep"], ["features/security/company-security.tsx", "requireTwoStep"], ["features/notices/company-notices.tsx", "sms"], ["features/kfid/administration-users.tsx", "users"]] as const)
    assert.match(read(file), new RegExp(`reportSettingsFacts\\(\\{ ${fact}:`), `${file} reports ${fact}`);
});

test("The search commands that open a part of a settings page name a part that exists; the parts that had no entry have one", () => {
  const areaKeys = new Set(ALL_SETTINGS_AREAS.map((area) => area.key));
  let checked = 0;
  for (const command of SEARCH_COMMANDS) {
    const address = new URL(command.href, "http://x");
    const view = address.searchParams.get("view") ?? "";
    const section = address.searchParams.get("section");
    if (!areaKeys.has(view) || !section) continue;
    checked += 1;
    assert.ok(settingsPartIds(view).includes(section), `${command.id}: ${command.href} names a part of the structure`);
    assert.equal(command.href, settingsPartHref(view, section));
  }
  assert.ok(checked >= 10, "the commands into the settings pages are found");
  for (const [id, href] of [["user_groups", "/?view=administration&section=groups"], ["company_security", "/?view=administration&section=security"], ["company_goals", "/?view=company_features&section=goals"],
    ["customer_invoicing", "/?view=company_features&section=invoicing"], ["connections_web", "/?view=advanced&section=web"]] as const)
    assert.equal(SEARCH_COMMANDS.find((command) => command.id === id)?.href, href, `${id} opens its part`);
});

test("The list replaces the tab row of Inställningar and never moves the page: every link keeps the scroll, the panes scroll inside themselves", () => {
  const workspace = read("features/kfid/workspace.tsx");
  assert.doesNotMatch(workspace, /<SectionTabs label="Inställningar"/, "no tab row of Inställningar");
  assert.match(workspace, /settingsNav \? <SettingsShell view=\{view\}/);
  // Riskfrågor and Gränsvärden stand in their parts; a card with Öppna is only for the phone's level 1, where the parts follow each other.
  assert.match(workspace, /<SettingsPart id="risk" wide link=\{[\s\S]{0,700}<RiskQuestionsSettings embedded \/>/);
  assert.match(workspace, /<SettingsPart id="values" wide link=\{[\s\S]{0,700}<CloudCompanyValues notify=\{notify\} embedded \/>/);
  assert.match(workspace, /const settingsNav = \(settingsOwnPage \|\| operatorsHere \|\| \(SETTINGS_VIEWS as readonly string\[\]\)\.includes\(view\)\) && !overview\?\.legalRequired && Boolean\(user\) && tabRow/, "by the rule the tab row had: not at the phone's level 1");
  // A form opened as a page from the list (Bjud in, ?page=…) keeps the list under it: without the list the whole page was drawn
  // again and the form that had just been opened was gone (0.99.13). Only a person's and an invitation's own page stand without it.
  // 2026-12-13: a person, an invitation and an operator account are drawn whole beside the list, which never disappears.
  assert.match(workspace, /const settingsOwnPage = usersOwnPage \|\| \(operatorsHere && Boolean\(searchParams\.get\("account"\)\)\);/);
  assert.match(workspace, /single=\{!settingsOwnPage\} notices=\{underHeadingNow\}/, "a notice stands under the part's heading, never over the list");
  assert.match(workspace, /const usersOwnPage = view === "administration" && Boolean\(searchParams\.get\("person"\) \|\| searchParams\.get\("invitation"\)\);/, "a form's ?page= never takes the list away");
  assert.match(workspace, /const usersSubPage = usersOwnPage \|\| \(view === "administration" && Boolean\(searchParams\.get\("page"\)\)\);/, "the tab row's rule is as before");
  assert.match(workspace, /productNav \? <PageMenuShell title="Installation"/, "Installation has the same sub-menu (2026-12-13)");
  assert.match(workspace, /toolsNav \? <PageMenuShell title=\{VIEW_LABEL\.tools\}/, "and so has Mer");
  const nav = read("features/workflow/settings-nav.tsx");
  const links = nav.match(/<Link /g) ?? [];
  assert.ok(links.length >= 6);
  assert.equal((nav.match(/<Link [^>]*scroll=\{false\} data-keep-scroll=""/g) ?? []).length, links.length, "every link of the list keeps the page where it is");
  assert.match(nav, /<SubMenu title="Inställningar" name="listan med inställningar" foldKey="settings\.list"/, "the app's shared sub-menu");
  assert.match(read("components/sub-menu.tsx"), /<SplitPane variant="panes"/, "the same base component as Kopplingar's list, in the variant with two scrolling panes");
  assert.match(read("components/sub-menu.tsx"), /<Link href=\{href\} scroll=\{false\} data-keep-scroll=""/, "the folded rows keep the page where it is too");
  assert.doesNotMatch(nav, /<select/, "narrow screens: the list is the first screen, never a select of thirty rows");
  const css = read("app/globals.css");
  assert.match(css, /\.split-panes \.split-panes-nav-scroll, \.split-panes > \.split-pane-content \{ position: relative; min-height: 0; overflow-y: auto; overscroll-behavior: contain;/);
  assert.match(css, /\.split-panes\[data-chosen\] > \.split-pane-list \{ display: none; \}/, "narrow: a chosen part stands alone");
  const shell = read("components/page-shell.tsx");
  assert.match(shell, /className="split-pane-content thin-scroll min-w-0"/);
  assert.match(read("features/workflow/section-tabs.tsx"), /const alone = useSettingsOpenPart\(\) !== null;/, "nothing rolls the page to a part that stands alone");
});

test("The list and the content scroll with the menu's thin line: one shared class with the menu's own values, never the browser's wide scrollbar", () => {
  const css = read("app/globals.css");
  // The same variable and values as the menu's line (.menu-scroll-line): 30 % of the muted text, 55 % under the pointer.
  assert.match(css, /\.workspace-aside, \.workspace-drawer, \.thin-scroll \{ --menu-scroll: color-mix\(in srgb, var\(--muted-foreground\) 30%, transparent\); \}/);
  assert.match(css, /\.workspace-aside:hover, \.workspace-drawer:hover, \.thin-scroll:hover \{ --menu-scroll: color-mix\(in srgb, var\(--muted-foreground\) 55%, transparent\); \}/);
  assert.match(css, /\.menu-scroll-line \{[^}]*width: 3px; border-radius: 3px; background: var\(--menu-scroll\);/, "the menu's line is 3 px");
  // 7 px with 2 px of nothing on each side is the same 3 px, as a scrollbar that can be dragged.
  assert.match(css, /\.thin-scroll::-webkit-scrollbar \{ width: 7px; height: 7px; \}/);
  assert.match(css, /\.thin-scroll::-webkit-scrollbar-thumb \{ border: 2px solid transparent; border-radius: 7px; background: var\(--menu-scroll\); background-clip: content-box; \}/);
  assert.match(css, /\.thin-scroll::-webkit-scrollbar-button \{ display: none; \}/);
  assert.match(css, /@supports not selector\(::-webkit-scrollbar\) \{ \.thin-scroll \{ scrollbar-width: thin; scrollbar-color: var\(--menu-scroll\) transparent; \} \}/, "other browsers: their own thin scrollbar");
  assert.doesNotMatch(css, /(^|\n)\.thin-scroll \{[^}]*scrollbar-width/, "never scrollbar-width where ::-webkit-scrollbar draws the line (it would switch the line off)");
  assert.equal((css.match(/::-webkit-scrollbar-thumb/g) ?? []).length, 1, "one rule for the line, not one per component");
  assert.match(css, /html \{ overflow-y: scroll; scrollbar-gutter: stable; \}/, "the page's own scrollbar is the browser's");
  // Both things that scroll in the settings layout carry the class: the list under its heading, and the content pane.
  assert.match(read("components/sub-menu.tsx"), /className="split-panes-nav-scroll thin-scroll" data-testid=\{ids\.scroll \?\? "sub-menu-scroll"\}/);
  assert.match(read("components/sub-menu.tsx"), /className="sub-menu-rail-rows thin-scroll"/);
  assert.match(read("components/page-shell.tsx"), /className="split-pane-content thin-scroll min-w-0"/);
});

test("The list is a column like the menu: from the top bar to the foot of the window, against the menu, with nothing under it", () => {
  const css = read("app/globals.css");
  const shell = read("components/page-shell.tsx");
  // The component measures the page's padding around the panes, and the panes are drawn over it on all three sides.
  for (const name of ["--split-panes-h", "--split-up", "--split-left", "--split-down"]) assert.match(shell, new RegExp(`set\\("${name}", `), `${name} is measured`);
  assert.match(shell, /document\.querySelector<HTMLElement>\("\.workspace-header"\)/, "from the top bar's foot");
  assert.match(shell, /const height = Math\.max\(240, Math\.floor\(window\.innerHeight - top \+ up\)\);/, "to the foot of the window: nothing is left under the column");
  assert.match(css, /margin: calc\(-1 \* var\(--split-up, 0px\)\) 0 calc\(-1 \* var\(--split-down, 0px\)\) calc\(-1 \* var\(--split-left, 0px\)\);/);
  assert.match(css, /\.split-panes > \.split-pane-list \{ position: relative; display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var\(--border\); background: var\(--card\); \}/, "a column with one line to the right, no card with a foot");
  // The content gets the page's padding back, so the page's heading stands where it does on every other page.
  assert.match(css, /\.split-panes > \.split-pane-content:not\(:has\(\.page-header\)\) \{ padding-top: max\(2px, var\(--split-up, 0px\)\); \}/);
  // The heading row and the search box stand still; only the rows under them scroll.
  const menu = read("components/sub-menu.tsx");
  assert.ok(menu.indexOf('className="sub-menu-top split-panes-wide"') < menu.indexOf('className="split-panes-nav-fixed"') && menu.indexOf('className="split-panes-nav-fixed"') < menu.indexOf('className="split-panes-nav-scroll thin-scroll"'));
  assert.match(css, /\.split-panes \.split-panes-nav-fixed \{ flex: none;/);
  // A save message is the floating toast, never a row of the page that would shorten the list.
  assert.match(read("features/kfid/workspace.tsx"), /\{toast && \(\s*<ToastCard /);
});

test("The list folds in sideways on the wide layout only: a rail with one icon per area, remembered like the tree's fold", () => {
  const css = read("app/globals.css");
  const nav = read("features/workflow/settings-nav.tsx");
  const shell = read("components/page-shell.tsx");
  // The rail and the heading row with the fold button exist only inside the two-pane rule; narrower, the whole list is shown.
  assert.match(css, /\n\.split-panes-wide, \.split-panes-rail, \.sub-menu-width \{ display: none; \}\n@media \(min-width: 1024px\) \{\n  @container \(min-width: 56rem\) \{/);
  const wide = css.slice(css.indexOf("@container (min-width: 56rem) {", css.indexOf(".split-panes-wide, .split-panes-rail { display: none; }")), css.indexOf("@container (max-width: 55.999rem)"));
  assert.match(wide, /\.split-panes\[data-folded\] \{ grid-template-columns: 3rem minmax\(0, 1fr\); \}/, "48 px");
  assert.match(wide, /\.split-panes\[data-folded\] \.split-panes-full \{ display: none; \}/);
  assert.match(wide, /\.split-panes\[data-folded\] \.split-panes-rail \{ display: flex; flex: 1; min-height: 0; \}/);
  assert.equal((css.match(/\.split-panes\[data-folded\]/g) ?? []).length, (wide.match(/\.split-panes\[data-folded\]/g) ?? []).length, "folding changes nothing outside the wide layout");
  assert.match(shell, /data-folded=\{folded && rail \? "" : undefined\}/);
  // The shared sub-menu: the shared fold button and fold memory (this device, this person – no storage or setting of its own).
  const menu = read("components/sub-menu.tsx");
  assert.match(menu, /const fold = useSideTreeFold\(foldKey\);/);
  assert.match(menu, /const labels = \{ fold: `Fäll in \$\{name\}`, unfold: `Visa \$\{name\}` \};/);
  assert.match(menu, /<SideTreeFoldButton collapsed=\{false\} controls=\{fold\.controls\} onToggle=\{\(\) => \{ choose\(null\); fold\.onToggle\(\); \}\} focus=\{fold\.focus\} labels=\{labels\} testId=\{ids\.fold \?\? "sub-menu-fold"\}/);
  assert.match(menu, /<SideTreeFoldButton collapsed controls=\{fold\.controls\} onToggle=\{fold\.onToggle\} focus=\{fold\.focus\} labels=\{labels\} testId=\{ids\.unfold \?\? "sub-menu-unfold"\}/);
  assert.match(read("components/side-tree-fold.tsx"), /labels\?\.unfold \?\? "Fäll ut trädet" : labels\?\.fold \?\? "Fäll ihop trädet åt sidan"/, "the tree's own words are unchanged");
  // One icon per area: the area's first part, named for the eye and for a screen reader, the open area marked.
  assert.match(nav, /<SubMenuRailLink key=\{area\.key\} href=\{first \? settingsPartHref\(area\.key, first\.id\) : settingsAreaHref\(area\.key\)\} label=\{area\.label\} icon=\{icons\.get\(area\.key\)\}/);
  assert.match(menu, /aria-label=\{label\} title=\{label\} aria-current=\{current \? "true" : undefined\}/);
  assert.doesNotMatch(nav + menu, /localStorage|sessionStorage|fetch\(|api\(/, "no storage of its own and no server setting for the fold");
});

test("No double scroll: beside the list the window has nothing to scroll and no scrollbar, and the list column reaches the window's foot", () => {
  const css = read("app/globals.css");
  const shell = read("components/page-shell.tsx");
  // The component says on <html> when the two panes stand beside each other, and takes it back when they do not or the page goes.
  assert.match(shell, /const two = Boolean\(content && window\.getComputedStyle\(content\)\.overflowY === "auto"\);/);
  assert.match(shell, /html\.dataset\.panes = "1";/);
  assert.match(shell, /\} else if \(html\.dataset\.panes === "1"\) clearPanes\(\);/);
  assert.match(shell, /window\.removeEventListener\("resize", measure\); clearPanes\(\); \};/, "another page gets the window's scrollbar back");
  assert.match(css, /html\[data-panes\] \{ overflow: hidden; scrollbar-gutter: auto; \}/);
  // What is placed absolutely inside a pane scrolls with the pane (it made the window scroll on the long parts).
  assert.match(css, /\.split-pane-content \{ position: relative; min-height: 0; overflow-y: auto;/);
  // The top bar's buttons and the floating buttons stand where they do on every other page (the scrollbar's width is given back).
  assert.match(css, /html\[data-panes\] \.workspace-header \{ padding-right: calc\(2rem \+ var\(--page-scrollbar-w, 0px\)\); \}/);
  assert.match(css, /html\[data-panes\] \.floating-nav\[data-placement="right"\] \{ right: calc\(1\.5rem \+ var\(--page-scrollbar-w, 0px\)\); \}/);
  // The floating buttons float without a band (2026-12-19, ärende #85): both columns reach the window's foot, and the
  // content keeps room of its own below them, so its last row can be scrolled clear of the buttons.
  assert.doesNotMatch(css, /\.floating-nav\[data-placement="right"\]:has\(button\)::before/, "no band along the foot");
  assert.doesNotMatch(css, /\.split-pane-content \{ margin-bottom: 5\.25rem; \}/);
  // More air at the foot on every page (2026-12-19: "mer luft i botten så man kan scrolla förbi lite längre").
  assert.match(css, /\.split-panes > \.split-pane-content \{ --pane-pad-r: [^;]+; --pane-pad-b: 11rem; padding: 0 var\(--pane-pad-r\) var\(--pane-pad-b\) 2rem;/);
  assert.doesNotMatch(shell, /--panes-list-right/);
  // Narrower than the two panes there is one scroll only, the window's: the panes have no scroll of their own outside the wide rule.
  const outside = css.slice(0, css.indexOf("@container (min-width: 56rem) {", css.indexOf(".split-panes-wide, .split-panes-rail { display: none; }")));
  assert.doesNotMatch(outside, /\.split-pane-content \{[^}]*overflow-y: auto/);
});

test("The sub-menu is one shared component, and its top row lines up with the page's top row beside it", () => {
  const css = read("app/globals.css");
  const menu = read("components/sub-menu.tsx");
  assert.match(menu, /export function SubMenu\(/);
  assert.match(menu, /export function SubMenuRailLink\(/);
  // The top row is as high as the app's own top row (the row with the name in the menu, the top bar), with a line under it.
  assert.match(css, /\.sub-menu-top \{ display: flex; flex: none; align-items: center; gap: \.5rem; height: var\(--workspace-header-h\); padding: 0 \.5rem 0 1rem; border-bottom: 1px solid var\(--border\); \}/);
  // The page's top row beside it: the same height, standing still, its line at the same place.
  assert.match(css, /\.split-panes > \.split-pane-content \.page-header \{ position: sticky; top: 0;/);
  assert.match(css, /linear-gradient\(var\(--border\), var\(--border\)\) 0 calc\(var\(--workspace-header-h\) - 1px\) \/ 100% 1px no-repeat,/);
  assert.match(css, /\.split-panes > \.split-pane-content \.page-header \.page-title \{ grid-column: 1; grid-row: 1; height: var\(--workspace-header-h\);/);
  // Never larger than the name at the top of the menu (20 px): the sub-menu's heading 16 px, the page's heading 18 px.
  assert.match(css, /\.workflow-brand-text \{[^}]*font-size: 1\.25rem;/);
  assert.match(css, /\.sub-menu-heading \{[^}]*font-size: 1rem;/);
  assert.match(css, /\.split-pane-content \.page-header \.page-title \{[^}]*font-size: 1\.125rem;/);
  // Folded: 48 px, the rows in the rhythm of the menu's rows (40 px and 4 px; closer on a low screen, as the menu's).
  assert.match(css, /\.sub-menu-rail-row \{[^}]*width: 2\.5rem; height: 2\.5rem;/);
  assert.match(css, /\.sub-menu-rail-rows \{[^}]*gap: \.25rem;/);
  assert.match(css, /@media \(min-width: 1024px\) and \(max-height: 1080px\) and \(pointer: fine\) \{ \.sub-menu-rail-rows \{ gap: 1px; padding-top: 5px; \} \.sub-menu-rail-row \{ height: 2\.125rem; \} \}/);
  // A guided task's bar stands under the page's top row, so the row keeps its place.
  assert.match(read("features/workflow/settings-nav.tsx"), /<SectionTabsPlacement tabs=\{walk \|\| notices \? <>\{walk \? <TaskBar /);
});

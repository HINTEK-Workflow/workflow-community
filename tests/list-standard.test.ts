import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { chipsAllLast, LIST_SORT_FIRST, listSortOptions, orderListSorts, searchPlaceholderProblem, showMoreCountText, showMoreFooterShown, type ListSortKey } from "../lib/list-filter";
import { PROJECT_FILTER_LABEL, PROJECT_LIST_FILTERS, projectInListTab, WORK_LIST_SORTS } from "../lib/workflow/work-list";
import { WORK_ITEM_FILTERS } from "../lib/workflow/work-items";
import { CUSTOMER_FILTERS, CUSTOMER_SORTS } from "../lib/kfid/customer-list";
import { DEVIATION_SORTS } from "../lib/self-inspection/deviation-list";
import { DEVIATION_STATUS_FILTERS } from "../lib/self-inspection/model";
import { QUOTE_FILTERS, QUOTE_SORTS } from "../lib/quotes/model";
import { INVOICE_LIST_FILTERS, INVOICE_LIST_SORTS } from "../lib/customer-invoice/model";
import { INVOICE_BASIS_FILTERS, INVOICE_BASIS_SORTS } from "../lib/invoice-basis/model";
import { PURCHASE_FILTERS, PURCHASE_SORTS } from "../lib/purchases/model";
import { ROUND_FILTERS, ROUND_SORTS } from "../lib/workflow/round-list";
import { comparePlanRowsBy, isMyPlan, PLAN_LIST_FILTERS, PLAN_LIST_SORTS, planListScope, planListSort } from "../lib/maintenance/plan-list";

/**
 * Den gemensamma listvyn (Enhetlighet, släpp C, 2026-12-07; docs/regler/ui-kort.md "Referenserna"): Arbetsordrar is the model
 * for every ordinary list – the same filter bar (Mina/Alla → status with Alla last → Sök → other filters → Sortera → Rader/Kort), the
 * rows in the shared table with column headings, and "Visar X av Y" with Visa fler. One test for all the big lists, so a list that
 * drifts away from the others is caught here instead of by eye.
 */

/** The big lists, their source and their own choices. `table: false` is a documented variant (docs/ui-system.md, Verktygsraden). */
const LISTS: { name: string; file: string; sorts: readonly string[]; filters?: readonly string[]; table?: false }[] = [
  { name: "Arbetsordrar", file: "features/workflow/work-list.tsx", sorts: WORK_LIST_SORTS, filters: WORK_ITEM_FILTERS },
  { name: "Projekt", file: "features/workflow/work-list.tsx", sorts: WORK_LIST_SORTS, filters: PROJECT_LIST_FILTERS },
  { name: "Kunder", file: "features/kfid/customer-register-layout.tsx", sorts: CUSTOMER_SORTS, filters: CUSTOMER_FILTERS },
  { name: "Avvikelser", file: "features/self-inspection/deviations.tsx", sorts: DEVIATION_SORTS, filters: DEVIATION_STATUS_FILTERS },
  { name: "Offerter", file: "features/quotes/quotes-list.tsx", sorts: QUOTE_SORTS, filters: QUOTE_FILTERS },
  { name: "Fakturor", file: "features/customer-invoice/invoices-list.tsx", sorts: INVOICE_LIST_SORTS, filters: INVOICE_LIST_FILTERS },
  { name: "Fakturaunderlag", file: "features/invoice-basis/invoice-bases-list.tsx", sorts: INVOICE_BASIS_SORTS, filters: INVOICE_BASIS_FILTERS },
  { name: "Inköp", file: "features/purchases/purchases-list.tsx", sorts: PURCHASE_SORTS, filters: PURCHASE_FILTERS },
  // Driftronder: Rader stands in the shared table since 2026-12-12; a row holds the round's buttons and occurrences under its name.
  { name: "Driftronder", file: "features/workflow/form-rounds.tsx", sorts: ROUND_SORTS, filters: ROUND_FILTERS },
  { name: "Underhållsplaner", file: "features/maintenance/plan-list.tsx", sorts: PLAN_LIST_SORTS, filters: PLAN_LIST_FILTERS },
];
const read = (file: string) => readFileSync(file, "utf8");
/** Every list's search texts: `search={{ label, placeholder }}` on the filter bar and the work lists' `searchPlaceholder`. */
const placeholders = (source: string) => [...source.matchAll(/search=\{\{[^}]*?placeholder: "([^"]*)"/g), ...source.matchAll(/searchPlaceholder[=:] ?"([^"]*)"/g)].map((match) => match[1]);

test("Alla last: the shared chips move the choice all to the end and keep the others' order", () => {
  const chips = (values: readonly string[]) => values.map((value) => ({ value, label: value }));
  assert.deepEqual(chipsAllLast(chips(["all", "UNPAID", "OVERDUE", "PAID"])).map((chip) => chip.value), ["UNPAID", "OVERDUE", "PAID", "all"]);
  assert.deepEqual(chipsAllLast(chips(["open", "all", "DRAFT", "SENT"])).map((chip) => chip.value), ["open", "DRAFT", "SENT", "all"]);
  assert.deepEqual(chipsAllLast(chips(["ongoing", "closed"])).map((chip) => chip.value), ["ongoing", "closed"], "a list without Alla is unchanged");
  // Every big list with an Alla chip shows it last, through the one StatusChips (computer and the phone's drop-down).
  for (const list of LISTS) if (list.filters?.includes("all")) assert.equal(chipsAllLast(chips(list.filters)).at(-1)?.value, "all", list.name);
  const bar = read("components/list-filter-bar.tsx");
  assert.match(bar, /const chips = chipsAllLast\(given\)/, "StatusChips orders the chips");
  assert.match(bar, /chipsAllLast\(group\.chips\)/, "the app's filter sheet orders them too");
});

test("Sortera: Senast ändrad → Närmaste datum → Namn A–Ö → the list's own, and every big list has Senast ändrad", () => {
  assert.deepEqual(orderListSorts(["number", "due", "title", "updated"]), ["updated", "due", "title", "number"]);
  assert.deepEqual(orderListSorts(["title", "updated", "address", "email"]), ["updated", "title", "address", "email"]);
  assert.deepEqual(listSortOptions(["due", "title", "updated"] as const).map((option) => option.label), ["Senast ändrad", "Närmaste datum", "Namn A–Ö"]);
  for (const list of LISTS) {
    assert.ok(list.sorts.includes("updated"), `${list.name}: Senast ändrad`);
    const shown = orderListSorts(list.sorts);
    const first = LIST_SORT_FIRST.filter((key) => list.sorts.includes(key));
    assert.deepEqual(shown.slice(0, first.length), first, `${list.name}: the shared order first (${shown.join(", ")})`);
  }
  // The list's default stays its own first sort (only the drop-down's order is shared).
  assert.equal(planListSort(null), "due");
  assert.equal(planListSort("updated"), "updated");
  // Underhållsplaner's sorts in memory (the demo) as on the server.
  const rows = [{ id: "a", name: "Byt filter", next: "2026-12-20", updatedAt: "2026-12-01T10:00:00Z" }, { id: "b", name: "Avfetta", next: null, updatedAt: "2026-12-05T10:00:00Z" }, { id: "c", name: "Smörj", next: "2026-12-10", updatedAt: "" }];
  assert.deepEqual([...rows].sort(comparePlanRowsBy("due")).map((row) => row.id), ["c", "a", "b"]);
  assert.deepEqual([...rows].sort(comparePlanRowsBy("updated")).map((row) => row.id), ["b", "a", "c"]);
  assert.deepEqual([...rows].sort(comparePlanRowsBy("title")).map((row) => row.id), ["b", "a", "c"]);
  // The lists build their drop-down with the shared order (the work lists' WORK_LIST_SORTS are already in it).
  assert.deepEqual(orderListSorts(WORK_LIST_SORTS), [...WORK_LIST_SORTS]);
  for (const list of LISTS.filter((item) => item.file !== "features/workflow/work-list.tsx")) assert.match(read(list.file), /listSortOptions\(/, `${list.name}: listSortOptions`);
});

test("Sök: every list's search text begins with Sök and has no three dots", () => {
  assert.equal(searchPlaceholderProblem("Sök rubrik, kund eller nummer"), "");
  assert.equal(searchPlaceholderProblem("Sök"), "");
  assert.match(searchPlaceholderProblem("Rubrik, kund eller nummer"), /Sök/);
  assert.match(searchPlaceholderProblem("Sök rubrik…"), /tre punkter/);
  assert.match(searchPlaceholderProblem("Sök rubrik..."), /tre punkter/);
  // Every page that uses the shared filter bar or the work list, not only the big ones.
  const files = new Set([...LISTS.map((list) => list.file), "features/workflow/task-work-list.tsx", "features/kfid/workflow-projects.tsx",
    "features/boards/boards-page.tsx", "features/kfid/administration-users.tsx", "features/kfid/customer-companies.tsx", "features/operator/operator-accounts-admin.tsx",
    "features/self-inspection/cards-page.tsx", "features/self-inspection/external-page.tsx", "features/self-inspection/roles-page.tsx", "features/agents/agents-page.tsx",
    "features/news/news-page.tsx", "features/youtube/videos-page.tsx", "features/maintenance/maintenance-page.tsx", "features/maintenance/maintenance-store.tsx",
    "features/workflow/report-archive.tsx", "features/workflow/place-register.tsx", "features/workflow/task-notifications.tsx"]);
  let seen = 0;
  for (const file of files) for (const text of placeholders(read(file))) { seen += 1; assert.equal(searchPlaceholderProblem(text), "", `${file}: ${text}`); }
  assert.ok(seen >= 20, `the search texts were found (${seen})`);
});

test("The same parts: the shared filter bar, Rader in the shared table with column headings, and Visar X av Y with Visa fler", () => {
  for (const list of LISTS) {
    const source = read(list.file);
    assert.match(source, /<ListFilterBar\b/, `${list.name}: the shared filter bar`);
    assert.match(source, /sort=\{\{/, `${list.name}: Sortera`);
    assert.match(source, /search=\{\{/, `${list.name}: Sök`);
    if (list.table !== false) {
      assert.match(source, /<ListTable\b/, `${list.name}: Rader in the shared table`);
      assert.doesNotMatch(source, /role="columnheader"/, `${list.name}: no heading row of its own`);
    }
    // Kunder's footer is drawn by its page (record-archive.tsx); the others draw the shared ShowMore themselves – with `always`, so
    // "Visar X av Y" stands on the computer also when everything is shown, as the phone's Offerter and Inköp say it (2026-12-08).
    if (list.name !== "Kunder") assert.match(source, /<ShowMore always\b/, `${list.name}: Visa fler with Visar X av Y always`);
    assert.doesNotMatch(source, /Visar \{/, `${list.name}: "Visar X av Y" only from ShowMore`);
    // The last column's one name (2026-12-08): the shared Öppna or Åtgärder, never a name of the list's own. A plan's row has neither
    // since 2026-12-21: Redigera and Ta bort stand in the list's head, and the last column is Status.
    if (list.table !== false) {
      if (list.name === "Underhållsplaner") assert.doesNotMatch(source, /LIST_(OPEN|ACTIONS)_COLUMN/);
      else assert.match(source, /LIST_(OPEN|ACTIONS)_COLUMN/, `${list.name}: the shared last column`);
      assert.doesNotMatch(source, /label: "(Öppna|Åtgärd|Åtgärder)"/, `${list.name}: no last column of its own`);
    }
  }
  assert.match(read("features/kfid/record-archive.tsx"), /<ShowMore always shown=\{data\.items\.length\} total=\{data\.total\}/, "Kunder: Visa fler on the computer");
  // Tavlor: the shared table too, the menu Åtgärder and the arrow Öppna.
  const boards = read("features/boards/boards-page.tsx");
  assert.match(boards, /<ListTable fluid label="Tavlor"[^>]*LIST_OPEN_COLUMN\]/);
  assert.doesNotMatch(boards, /role="columnheader"/);
  // Rader | Kort where a list has cards; the work list is the model.
  for (const list of LISTS) assert.match(read(list.file), /view=\{/, `${list.name}: Rader | Kort`);
  // The shared table: the heading row in the table's grey from md, the columns as columnheaders, Öppna for screen readers.
  const bar = read("components/list-filter-bar.tsx");
  assert.match(bar, /export function ListTable\(/);
  assert.match(bar, /role="columnheader"/);
  assert.match(bar, /bg-\[var\(--table-head\)\]/);
  assert.match(read("features/kfid/customer-register-layout.tsx"), /label: "Kund" \}, \{ label: "Projekt"/, "Kunder has its heading row");
  // Avvikelser: Allvarlighetsgrad as Arbetsordrar's priority mark, not a tinted whole row.
  const deviations = read("features/self-inspection/deviations.tsx");
  assert.match(deviations, /<PriorityBadge priority=\{severityPriority\(item\)\}/);
  assert.doesNotMatch(deviations.slice(deviations.indexOf("<ListTable")), /severity\.surface/);
  // Ärende #51: Ärenden, Nyheter, Dokument, Agenter and Tavlor had a heading row of their own in white (--panel-header); now the shared table.
  for (const file of ["ee/ui/issues-page.tsx", "features/news/news-page.tsx", "features/documents/documents-page.tsx", "features/agents/agents-page.tsx", "features/boards/boards-page.tsx"]) {
    // Community leaves ee/ (and what it holds out) behind: a file that is not there is not checked (the core gate).
    if (!existsSync(file)) continue;
    const source = read(file);
    assert.match(source, /<ListTable\b/, `${file}: Rader in the shared table`);
    assert.doesNotMatch(source, /role="columnheader"/, `${file}: no heading row of its own`);
  }
});

test("Visar X av Y: the shared footer's text, and on a big list also when everything is shown", () => {
  assert.equal(showMoreCountText(4, 4), "Visar 4 av 4");
  assert.equal(showMoreCountText(12, null), "Visar 12");
  assert.equal(showMoreCountText(5, 5, "företag"), "Visar 5 av 5 företag");
  assert.equal(showMoreFooterShown({ more: true, always: false, shown: 12 }), true, "more to read");
  assert.equal(showMoreFooterShown({ more: false, always: false, shown: 4 }), false, "a small list says nothing when all is shown");
  assert.equal(showMoreFooterShown({ more: false, always: true, shown: 4 }), true, "a big list: Visar 4 av 4");
  // 2026-12-14: every list says how many are shown, also one nobody has thought of; a few facts or choices do not.
  assert.equal(showMoreFooterShown({ more: false, shown: 6 }), true, "a list says it by itself");
  assert.equal(showMoreFooterShown({ more: false, shown: 5 }), false, "a short one does not");
  assert.equal(showMoreFooterShown({ more: false, always: true, shown: 0 }), false, "an empty list says so itself");
  const ui = read("features/kfid/ui.tsx");
  assert.match(ui, /\{more \? <Button/, "the button only while there is more");
  assert.match(ui, /always: native \? false : always/, "the app's lists say it in their own heading");
});

test("Projekt: Alla last with its count, as every list", () => {
  assert.deepEqual([...PROJECT_LIST_FILTERS], ["ongoing", "closed", "archived", "all"]);
  assert.equal(PROJECT_FILTER_LABEL.all, "Alla");
  assert.equal(projectInListTab({ archivedAt: "2026-12-01", closedAt: null }, "all"), true);
  assert.equal(projectInListTab({ archivedAt: "2026-12-01", closedAt: null }, "ongoing"), false);
  assert.match(read("app/api/projects/route.ts"), /z\.enum\(PROJECT_LIST_FILTERS\)/, "the server reads Alla");
});

test("Underhållsplaner: Mina | Alla as Driftronder, by Ansvarig and the person's groups", () => {
  assert.equal(planListScope("mine"), "mine");
  assert.equal(planListScope(null), "all");
  assert.equal(planListScope("team"), "all");
  assert.equal(isMyPlan({ assignedToUserId: "u1" }, "u1"), true);
  assert.equal(isMyPlan({ assignedToUserId: "u2", assignedGroupId: "g1" }, "u1", ["g1"]), false, "a named person wins over the group");
  assert.equal(isMyPlan({ assignedToUserId: null, assignedGroupId: "g1" }, "u1", ["g1"]), true, "my group's plan");
  assert.equal(isMyPlan({ assignedToUserId: null, assignedGroupId: "g1" }, "", ["g1"]), false, "nobody is nobody's");
  const page = read("features/maintenance/plan-list.tsx");
  assert.match(page, /scope=\{prefs\.scope \? \{ value: prefs\.scope, scopes: PLAN_SCOPES/);
  assert.match(read("lib/maintenance/plan-server.ts"), /myWorkGroupIds\(organizationId, caller\.userId\)/);
});

test("Närmaste datum where a list has a date that comes; Inköp and Fakturaunderlag have none (#56)", () => {
  // Inköp keeps only when it was ordered and delivered, Fakturaunderlag when it was invoiced: days that have been, not days that
  // come, so a nearest-date order would say nothing (no delivery or due day to sort by). Documented, not forgotten.
  const withoutDate = new Set(["Inköp", "Fakturaunderlag", "Kunder"]);
  for (const list of LISTS) assert.equal(list.sorts.includes("due"), !withoutDate.has(list.name), `${list.name}: Närmaste datum`);
  // Nummer stands fourth among the shared ones, after Namn A–Ö, in every list that has it.
  for (const list of LISTS.filter((item) => item.sorts.includes("number"))) {
    const shown = orderListSorts(list.sorts);
    assert.equal(shown.indexOf("number"), shown.indexOf("title") + 1, `${list.name}: Nummer after Namn A–Ö (${shown.join(", ")})`);
  }
});

test("ListTable's columns and the priority mark have one source", () => {
  const sorts: readonly ListSortKey[] = ["updated", "due", "title", "number"];
  assert.deepEqual(LIST_SORT_FIRST, sorts);
  assert.match(read("features/workflow/work-list.tsx"), /import \{[^}]*PriorityBadge[^}]*\} from "@\/components\/list-filter-bar"/, "Arbetsordrar uses the shared priority mark");
  assert.doesNotMatch(read("features/workflow/work-list.tsx"), /function PriorityBadge/);
});

test("the lists in cards can be folded, each with its own remembered key", () => {
  const cards: Array<[string, string]> = [
    ["features/workflow/mailings.tsx", "mailings-history"], ["features/workflow/place-page.tsx", "place-history"], ["features/workflow/place-page.tsx", "place-projects"],
    ["features/operator/operator-accounts-admin.tsx", "operator-accounts"], ["features/kfid/work-groups-panel.tsx", "work-groups"],
    ["features/boards/screens-page.tsx", "board-playlists"], ["features/import/import-page.tsx", "import-saved-files"], ["features/workflow/server-jobs.tsx", "server-jobs"],
  ];
  for (const [path, key] of cards) {
    const source = readFileSync(path, "utf8");
    assert.match(source, new RegExp(`collapsible foldKey="${key}"`), `${path}: ${key}`);
  }
  assert.equal(new Set(cards.map(([, key]) => key)).size, cards.length);
});

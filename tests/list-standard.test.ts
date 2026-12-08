import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chipsAllLast, LIST_SORT_FIRST, listSortOptions, orderListSorts, searchPlaceholderProblem, type ListSortKey } from "../lib/list-filter";
import { WORK_LIST_SORTS } from "../lib/workflow/work-list";
import { WORK_ITEM_FILTERS } from "../lib/workflow/work-items";
import { CUSTOMER_FILTERS, CUSTOMER_SORTS } from "../lib/kfid/customer-list";
import { DEVIATION_SORTS } from "../lib/self-inspection/deviation-list";
import { DEVIATION_STATUS_FILTERS } from "../lib/self-inspection/model";
import { QUOTE_FILTERS, QUOTE_SORTS } from "../lib/quotes/model";
import { INVOICE_LIST_FILTERS, INVOICE_LIST_SORTS } from "../lib/customer-invoice/model";
import { INVOICE_BASIS_FILTERS, INVOICE_BASIS_SORTS } from "../lib/invoice-basis/model";
import { PURCHASE_FILTERS, PURCHASE_SORTS } from "../lib/purchases/model";
import { ROUND_FILTERS, ROUND_SORTS } from "../lib/workflow/round-list";
import { comparePlanRowsBy, PLAN_LIST_FILTERS, PLAN_LIST_SORTS, planListSort } from "../lib/maintenance/plan-list";

/**
 * Den gemensamma listvyn (Enhetlighet, släpp C, 2026-12-07; docs/regler/ui-kort.md "Referenserna"): Arbetsordrar is the model
 * for every ordinary list – the same filter bar (Mina/Alla → status with Alla last → Sök → other filters → Sortera → Rader/Kort), the
 * rows in the shared table with column headings, and "Visar X av Y" with Visa fler. One test for all the big lists, so a list that
 * drifts away from the others is caught here instead of by eye.
 */

/** The big lists, their source and their own choices. `table: false` is a documented variant (docs/ui-system.md, Verktygsraden). */
const LISTS: { name: string; file: string; sorts: readonly string[]; filters?: readonly string[]; table?: false }[] = [
  { name: "Arbetsordrar", file: "features/workflow/work-list.tsx", sorts: WORK_LIST_SORTS, filters: WORK_ITEM_FILTERS },
  { name: "Projekt", file: "features/workflow/work-list.tsx", sorts: WORK_LIST_SORTS },
  { name: "Kunder", file: "features/kfid/customer-register-layout.tsx", sorts: CUSTOMER_SORTS, filters: CUSTOMER_FILTERS },
  { name: "Avvikelser", file: "features/self-inspection/deviations.tsx", sorts: DEVIATION_SORTS, filters: DEVIATION_STATUS_FILTERS },
  { name: "Offerter", file: "features/quotes/quotes-list.tsx", sorts: QUOTE_SORTS, filters: QUOTE_FILTERS },
  { name: "Fakturor", file: "features/customer-invoice/invoices-list.tsx", sorts: INVOICE_LIST_SORTS, filters: INVOICE_LIST_FILTERS },
  { name: "Fakturaunderlag", file: "features/invoice-basis/invoice-bases-list.tsx", sorts: INVOICE_BASIS_SORTS, filters: INVOICE_BASIS_FILTERS },
  { name: "Inköp", file: "features/purchases/purchases-list.tsx", sorts: PURCHASE_SORTS, filters: PURCHASE_FILTERS },
  // Driftronder: Rader is the round cards in one column (they hold buttons and occurrences no table row holds) – a documented variant.
  { name: "Driftronder", file: "features/workflow/form-rounds.tsx", sorts: ROUND_SORTS, filters: ROUND_FILTERS, table: false },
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
    "features/workflow/report-archive.tsx", "features/workflow/place-register.tsx"]);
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
    // Kunder's footer is drawn by its page (record-archive.tsx); the others draw the shared ShowMore themselves.
    if (list.name !== "Kunder") assert.match(source, /<ShowMore\b/, `${list.name}: Visa fler`);
    assert.doesNotMatch(source, /Visar \{/, `${list.name}: "Visar X av Y" only from ShowMore`);
  }
  assert.match(read("features/kfid/record-archive.tsx"), /<ShowMore shown=\{data\.items\.length\} total=\{data\.total\}/, "Kunder: Visa fler on the computer");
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
});

test("ListTable's columns and the priority mark have one source", () => {
  const sorts: readonly ListSortKey[] = ["updated", "due", "title"];
  assert.deepEqual(LIST_SORT_FIRST, sorts);
  assert.match(read("features/workflow/work-list.tsx"), /import \{[^}]*PriorityBadge[^}]*\} from "@\/components\/list-filter-bar"/, "Arbetsordrar uses the shared priority mark");
  assert.doesNotMatch(read("features/workflow/work-list.tsx"), /function PriorityBadge/);
});

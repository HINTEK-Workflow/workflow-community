import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { keyFigurePeriodText, keyFigureRows, keyFiguresEmptyText, keyFiguresHaveNoData, machineKeyFigures } from "../lib/machine/key-figures";
import { positionFact } from "../lib/maintenance/location";

// The machine page in Underhåll (2026-12-07: "Strukturera upp knappar och texter bättre … gå igenom alla de flikarna"):
// the card's buttons together at the card, one empty state per tab, compact Nyckeltal, and Ny maskin in the standard form page.

const read = (path: string) => readFileSync(path, "utf8");
const now = new Date("2026-12-07T12:00:00Z");
const noTotals = { events: 0, alarms: 0, faults: 0, stops: 0, stoppedMinutes: 0, hasState: false };

test("Nyckeltal without data say it once for the block, with the chosen period in words", () => {
  const empty = keyFigureRows(machineKeyFigures({ now, periodDays: 90, firstDataAt: null, totals: noTotals, orders: [] }));
  assert.equal(keyFiguresHaveNoData(empty), true);
  const young = keyFigureRows(machineKeyFigures({ now, periodDays: 90, firstDataAt: new Date("2026-12-05T12:00:00Z"), totals: { ...noTotals, events: 3, alarms: 1, faults: 1 }, orders: [] }));
  assert.equal(keyFiguresHaveNoData(young), false, "with data a figure says För lite data, and the rows are shown");
  assert.equal(keyFigurePeriodText(30), "de senaste 30 dagarna");
  assert.equal(keyFigurePeriodText(90), "de senaste 90 dagarna");
  assert.equal(keyFigurePeriodText(365), "de senaste 12 månaderna");
  assert.equal(keyFigurePeriodText(730), "de senaste 24 månaderna");
  assert.equal(keyFiguresEmptyText(90), "Inga händelser från maskinen de senaste 90 dagarna. Nyckeltalen fylls i när den skickar larm eller driftläge.");
});

test("the block: the period in its head, each explanation behind its (i), no Inga data än per figure", () => {
  const block = read("features/integrations/machine-status.tsx");
  const figures = block.slice(block.indexOf("export function PartMachineKeyFigures"));
  assert.match(figures, /data-testid="part-figures-period"/);
  assert.match(figures, /keyFiguresHaveNoData\(data\.rows\)/);
  assert.match(figures, /data-testid="part-figures-empty"/);
  assert.match(figures, /<ContextHelp label=\{row\.label\} text=\{row\.hint\} side="top" \/>/, "the explanation in the shared (i), opening upward");
  assert.doesNotMatch(figures, /\{row\.hint\}<\/dd>/, "no long grey line under each figure");
  assert.match(read("features/workflow/context-help.tsx"), /<Popover\.Content side=\{side\}/, "drawn on top of the page, on the side asked for");
  assert.match(read("app/globals.css"), /\.context-help \{ width: 2\.75rem; height: 2\.75rem;/, "44 px to press on touch");
});

test("the position is a short fact on the card", () => {
  const place = { latitude: 57.7, longitude: 11.97 };
  assert.equal(positionFact(null, false), "Ingen kartnål");
  assert.equal(positionFact({ ...place, from: "machine", placeName: "" }, false), "Egen kartnål");
  assert.equal(positionFact({ ...place, from: "place", placeName: "Hall 2" }, false), "Kartnål från Hall 2");
  assert.equal(positionFact({ ...place, from: "place", placeName: "Hall 2" }, true), "Kartnål från maskinen");
  assert.equal(positionFact(null, true), "Ingen kartnål");
});

test("the card's buttons stand together at the card: Redigera, Visa på karta and Mer with Flytta and Ta bort", () => {
  const page = read("features/maintenance/maintenance-page.tsx");
  const pane = page.slice(page.indexOf("function PartPane"), page.indexOf("function PartsTab"));
  assert.match(pane, /data-testid="maintenance-part-actions"/);
  assert.ok(pane.indexOf("maintenance-part-edit") < pane.indexOf("{machineMap.button}") && pane.indexOf("{machineMap.button}") < pane.indexOf("maintenance-part-more"), "Redigera, Visa på karta, Mer");
  assert.match(pane, /label: "Flytta"[\s\S]*?label: "Ta bort"/);
  // On a computer (beslut 2026-12-11) the page's top row beside the sub-menu has the node's actions; Visa på karta stands beside the facts.
  assert.match(pane, /\{facts\}\{machineMap\.button \? <div className="flex flex-wrap items-center gap-2" data-testid="maintenance-part-actions">\{machineMap\.button\}<\/div> : null\}/);
  assert.match(read("features/maintenance/maintenance-page.tsx"), /nodeTitle, <><div className="contents" inert=\{busy\}>\{bar\}<\/div>\{newMachine\}<\/>/, "the top row: the chosen node's actions, then Ny maskin");
  assert.match(pane, /\{facts\}\{actions\}/, "under the facts on a phone");
  const overview = page.slice(page.indexOf("function Overview"), page.indexOf("function Images"));
  assert.doesNotMatch(overview, /Redigera|Flytta|MachinePositionCard/, "nothing loose in Översikt");
  assert.doesNotMatch(read("features/maintenance/maintenance-location.tsx"), /Visas där maskinen är/);
});

test("every tab: Empty with the tab's action when there is nothing, else TabTop with a short line and the action", () => {
  const page = read("features/maintenance/maintenance-page.tsx");
  for (const [from, to, title] of [["function PartsTab", "function hoursHint", "Inga delar än"], ["function Images", "function PartDocuments", "Inga bilder än"],
    ["function Spares", "function LinkSpareDialog", "Inga reservdelar kopplade"], ["function Items", "export function ItemList", "Inga underhållsposter än"]] as const) {
    const tab = page.slice(page.indexOf(from), page.indexOf(to));
    assert.match(tab, new RegExp(`<Empty title="${title}"`), title);
    assert.match(tab, /<TabTop help=/, `${title}: the top with the tab's action`);
  }
  const images = page.slice(page.indexOf("function Images"), page.indexOf("function PartDocuments"));
  assert.match(images, /<PhotoPicker files=\{\[\]\}.*label="" \/>/, "Ta foto, Välj bilder and the drop of the shared picker, no loose Lägg till");
  assert.match(read("features/maintenance/maintenance-history.tsx"), /<Empty title="Ingen historik än"/);
  assert.match(read("features/maintenance/maintenance-plans.tsx"), /<Empty title="Inga planer än"/);
  assert.match(read("features/integrations/machine-status.tsx"), /<Empty title="Inga händelser än"/);
  const documents = read("features/documents/documents-panel.tsx");
  assert.match(documents, /\{description \? <p className="text-xs text-muted-foreground">\{description\}<\/p> : null\}/, "a list's line under its title");
  assert.match(documents, /<DropHint over=\{over\} what="filer"/);
});

test("Ny maskin: the template library opens in a box, the card only says what is chosen, and the list has Visa fler", () => {
  const picker = read("features/maintenance/plant-template-picker.tsx");
  assert.match(picker, /<Modal open=\{open\} onOpenChange=\{onOpenChange\} title="Välj mall" size="form" autosaves>/, "the ordinary box with its size limit (2026-12-14)");
  assert.ok(picker.indexOf('data-testid="maintenance-template-chosen"') < picker.indexOf("<Modal"), "the choice is read on the page, not only in the box");
  assert.match(picker, /dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/, "the form knows that something is changed");
  assert.doesNotMatch(picker, /max-h-\[26rem\]|overflow-y-auto/);
  assert.match(picker, /<ShowMore .*testId="maintenance-template-more"/);
  // The lists' own top (2026-12-08: "Använd listvyn som är på de sidor med listor"): the shared filter bar – the trades as
  // the status chips on the first row (Alla last), the search under – not a search with loose chips beside it.
  assert.match(picker, /<ListFilterBar testId="maintenance-template" inForm/);
  assert.match(picker, /chips=\{\{ label: "Verksamhet", chips, value: category, onChange: setCategory, testId: "maintenance-template-chips" \}\}/);
  assert.match(picker, /search=\{\{ label: "Sök mall",[^}]*onKeyDown, testId: "maintenance-template-search" \}\}/);
  assert.doesNotMatch(picker, /<StatusChips|<ListSearch/, "no parts of its own beside the bar");
  assert.match(read("components/list-filter-bar.tsx"), /if \(native && !props\.inForm\) return <NativeListFilterBar/, "inside a form the bar stays in the app too");
  // The browser checks are left out of the community edition (its core-only gate runs this file without them).
  if (existsSync("tests/appearance-consistency.browser.cjs")) assert.match(read("tests/appearance-consistency.browser.cjs"), /key: "ny-maskin", path: "\/\?view=maintenance&machine=new", form: true/, "the appearance check covers Ny maskin");
  if (existsSync("tests/page-templates.browser.cjs")) assert.match(read("tests/page-templates.browser.cjs"), /key: "ny-maskin", path: "\/\?view=maintenance&machine=new", primary: "Skapa"/);
});

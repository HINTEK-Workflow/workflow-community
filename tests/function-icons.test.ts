import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import * as Lucide from "lucide-react";
import { areaIconOf } from "../components/area-icon";
import table from "../lib/workflow/function-icons.json";
import { panelAreaColor, panelAreaOfView, type PanelArea } from "../lib/workflow/panel-area";
import { VIEW_ICON } from "../lib/workflow/view-icons";

/**
 * Ikonernas färger (2026-12-18: "gå igenom alla ikoners färger så att ikonen har en bestämd färg som stämmer överallt").
 * The table lib/workflow/function-icons.json is the rule: every function has one colour and one symbol, and that symbol is shown
 * only in that colour. Here: the table is sound, the app's own maps (the area icons, the pages' symbols and colours) follow it, and
 * docs/beslut/design-och-ui.md says the same. tests/icon-colours.browser.cjs checks the drawn pages.
 */
type Row = { name: string; area: PanelArea; icon: string; lucide: string };
const rows = table.functions as Row[];
const lucide = Lucide as unknown as Record<string, unknown>;
const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const byIcon = new Map(rows.map((row) => [row.icon, row]));

test("the table: every symbol is a Lucide icon, used by one function only, with its class name", () => {
  for (const row of rows) {
    assert.ok(lucide[row.icon], `${row.icon} is a Lucide icon`);
    assert.equal(row.lucide, kebab(row.icon), `${row.icon}: the class name`);
  }
  assert.equal(byIcon.size, rows.length, "no symbol belongs to two functions");
  assert.equal(new Set(rows.map((row) => row.name)).size, rows.length, "no function twice");
});

test("each area's own icon (cards without an icon, list rows, the landing page) is its function's symbol in its colour", () => {
  const own: Partial<Record<PanelArea, string>> = {
    "work-order": "ClipboardList", control: "ClipboardCheck", risk: "ShieldAlert", round: "Repeat", time: "Clock", customer: "Users", project: "FolderKanban",
    quote: "FileText", purchase: "ShoppingCart", calendar: "CalendarClock", maintenance: "Wrench", tools: "PencilRuler", instrument: "Gauge",
  };
  for (const [area, icon] of Object.entries(own) as [PanelArea, string][]) {
    assert.equal(areaIconOf(area), lucide[icon], `${area}: ${icon}`);
    assert.equal(panelAreaColor(area), panelAreaColor(byIcon.get(icon)!.area), `${area}: ${icon} in its function's colour`);
  }
});

test("a page's symbol in the menu and Sök: a function's symbol only on a page in that function's colour", () => {
  const symbolOf = new Map(rows.map((row) => [lucide[row.icon], row]));
  const wrong: string[] = [];
  for (const [view, icon] of Object.entries(VIEW_ICON)) {
    const row = symbolOf.get(icon);
    if (row && panelAreaColor(panelAreaOfView(view)) !== panelAreaColor(row.area)) wrong.push(`${view}: ${row.icon} (${row.name}) i ${panelAreaOfView(view)}`);
  }
  assert.deepEqual(wrong, []);
  // The functions' own pages carry their symbols.
  const pages: Record<string, string> = {
    work_orders: "ClipboardList", tasks: "ClipboardCheck", deviations: "OctagonAlert", rounds: "Repeat", time: "Clock", customers: "Users", projects: "FolderKanban",
    stats: "LayoutDashboard", boards: "Presentation", quotes: "FileText", invoice_bases: "Receipt", customer_invoices: "ReceiptText", purchases: "ShoppingCart",
    articles: "Package", planning: "CalendarClock", maintenance: "Wrench", tools: "PencilRuler", instruments: "Gauge", self_inspection: "BadgeCheck",
  };
  for (const [view, icon] of Object.entries(pages)) assert.equal((VIEW_ICON as Record<string, unknown>)[view], lucide[icon], `${view}: ${icon}`);
});

test("docs/beslut/design-och-ui.md has the same table", { skip: !existsSync("docs/beslut/design-och-ui.md") && "docs/ is not part of the Community edition" }, () => {
  const doc = readFileSync("docs/beslut/design-och-ui.md", "utf8");
  const section = doc.slice(doc.indexOf("## Ikonernas färger"));
  const documented = [...section.matchAll(/^\| ([^|]+?) \| [^|]+ \| `([A-Za-z]+)` \|/gm)].map((match) => `${match[1]}=${match[2]}`);
  assert.deepEqual(documented, rows.map((row) => `${row.name}=${row.icon}`));
});

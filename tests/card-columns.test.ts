import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CardColumns, FullWidthCard } from "../components/card-columns";
import { MODULE_HEIGHT, moduleHeight, moduleSteps } from "../components/module-height";

// Kort i två kolumner, staplade tätt (2026-12-14): the one shared component for cards beside each other.
const card = (name: string) => h("p", { key: name }, name);
const html = (node: ReactNode) => renderToStaticMarkup(node);
/** The cards of each column, row by row: "a b | c". */
const rows = (markup: string) => [...markup.matchAll(/data-card-columns=""[^>]*>(.*?)<\/div><\/div>/g)]
  .map((row) => row[1]!.split("</div>").map((column) => [...column.matchAll(/<p>(.*?)<\/p>/g)].map((match) => match[1]).join(" ")).join(" | "));

test("the first half stands to the left and the rest to the right, so the order is the same in one column", () => {
  const markup = html(h(CardColumns, null, card("a"), card("b"), card("c"), card("d"), card("e")));
  assert.deepEqual(rows(markup), ["a b c | d e"]);
  assert.deepEqual([...markup.matchAll(/<p>(.*?)<\/p>/g)].map((match) => match[1]), ["a", "b", "c", "d", "e"]);
});

test("a card that is missing keeps its place, so no other card changes column when it comes", () => {
  assert.deepEqual(rows(html(h(CardColumns, null, card("a"), null, card("c"), card("d")))), ["a | c d"]);
  assert.deepEqual(rows(html(h(CardColumns, null, card("a"), card("b"), card("c"), card("d")))), ["a b | c d"]);
});

test("a full-width card stands alone and the cards after it start two new columns", () => {
  const markup = html(h(CardColumns, null, card("a"), card("b"), h(FullWidthCard, { key: "t", children: card("table") }), card("c"), card("d")));
  assert.deepEqual(rows(markup), ["a | b", "c | d"]);
  assert.match(markup, /data-card-width="full"><p>table<\/p>/);
  assert.ok(markup.indexOf("<p>b</p>") < markup.indexOf("<p>table</p>") && markup.indexOf("<p>table</p>") < markup.indexOf("<p>c</p>"));
});

test("left and right name the column, and two columns come from the cards' own room", () => {
  const markup = html(h(CardColumns, { left: card("a"), right: card("b"), testId: "x" }));
  assert.deepEqual(rows(markup), ["a | b"]);
  assert.match(markup, /@container/);
  assert.match(markup, /@min-\[52rem\]:grid-cols-2/);
  assert.match(html(h(CardColumns, { from: "screen", left: card("a"), right: card("b") })), /lg:grid-cols-2/);
});

test("the pages use the shared columns instead of a grid with rows of their own", () => {
  for (const file of ["features/overview/viz.tsx", "features/overview/me-tab.tsx", "features/kfid/product-overview.tsx", "features/kfid/customer-companies.tsx",
    "features/kfid/job-customer-card.tsx", "features/workflow/workflow-guide.tsx", "features/workflow/mailings.tsx", "features/workflow/project-statistics.tsx",
    "features/operator/operator-accounts-admin.tsx", "features/security/security-settings.tsx", "features/maintenance/plan-page.tsx"])
    assert.match(readFileSync(file, "utf8"), /<CardColumns\b/, file);
});

test("two lone cards beside each other keep their own steps; only without the modules are they stretched (2026-12-16 and 2026-12-20)", () => {
  const two = html(h(CardColumns, null, card("a"), card("b")));
  assert.doesNotMatch(two, /data-even/);
  assert.match(two, /items-start/);
  assert.match(html(h(CardColumns, { left: card("a"), right: card("b"), module: false })), /data-card-columns="" data-even=""[^>]*items-stretch/);
  const three = html(h(CardColumns, null, card("a"), card("b"), card("c")));
  assert.doesNotMatch(three, /data-even/);
  assert.match(three, /items-start/);
});

// #82 Kortens höjd (2026-12-19: "Modulmåtten gäller på alla sidor där innehåll ligger i två kolumner").
test("the module steps are on every page with two columns; said for a page, a stack counts card by card", () => {
  const everywhere = html(h(CardColumns, { left: card("a"), right: card("b"), testId: "x" }));
  assert.match(everywhere, /data-testid="x" data-module-grid=""/);
  assert.doesNotMatch(everywhere, /data-even/, "the steps, not the pair's stretch, give the heights");
  assert.match(html(h(CardColumns, null, card("a"), card("b"), card("c"))), /data-module-grid=""/);
  const said = html(h(CardColumns, { left: card("a"), right: card("b"), module: true, testId: "x" }));
  assert.match(said, /data-testid="x" data-module-grid=""/);
  assert.deepEqual(rows(said), ["a | b"]);
  assert.doesNotMatch(said, /data-even/);
  const off = html(h(CardColumns, { left: card("a"), right: card("b"), module: false, testId: "x" }));
  assert.doesNotMatch(off, /data-module-grid/);
  assert.match(off, /data-even=""/);
});

test("no page turns the modules off", () => {
  for (const file of ["features/kfid/product-overview.tsx", "features/kfid/administration-users.tsx", "features/kfid/workspace.tsx", "features/workflow/mailings.tsx",
    "features/maintenance/plan-page.tsx", "features/operator/operator-accounts-admin.tsx", "features/security/security-settings.tsx"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /<CardColumns[^>]*\bmodule=\{false\}/, file);
});

// #82 i fasta steg (2026-12-20): "Den lägsta höjd som den kan ha är 1 nästa steg 1,5 och 2 osv"; "Egna steg, tomt under".
test("every card gets the smallest step its content fits in, and two cards of 1 are one card of 2", () => {
  assert.equal(moduleSteps(40), 1, "the lowest height is one module");
  assert.equal(moduleSteps(MODULE_HEIGHT), 1);
  assert.equal(moduleSteps(MODULE_HEIGHT + 1, 16), 1.5);
  assert.equal(moduleSteps(moduleHeight(2, 16) - 1, 16), 2);
  assert.equal(moduleSteps(880, 16), 4.5);
  // The air between the cards is part of the steps, so the edges of the two columns meet.
  assert.equal(moduleHeight(1, 16) + 16 + moduleHeight(1, 16), moduleHeight(2, 16));
  assert.equal(moduleHeight(1.5, 16) + 16 + moduleHeight(1.5, 16), moduleHeight(3, 16));
  // No card is stretched to fill the room beside a taller one: the height comes from the card alone.
  const source = readFileSync("components/module-height.tsx", "utf8");
  assert.doesNotMatch(source, /rowHeights|SPAN_SLACK/);
  assert.match(source, /moduleHeight\(moduleSteps\(heights\[index\]\[at\], gap\), gap\)/);
  assert.match(source, /if \(folded\(card\)\) return;/, "a folded card keeps its own height");
});

test("Översikten's cards have the module steps for everyone (#82, 2026-12-19 and 2026-12-20)", () => {
  for (const file of ["features/overview/me-tab.tsx", "features/overview/viz.tsx"]) assert.match(readFileSync(file, "utf8"), /<CardColumns [^>]*\bmodule\b(?!=)/, file);
  assert.doesNotMatch(readFileSync("components/module-height.tsx", "utf8"), /NODE_ENV|localStorage/, "no switch left");
});

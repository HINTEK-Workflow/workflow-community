import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CardColumns, FullWidthCard } from "../components/card-columns";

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

test("two cards beside each other are as high as each other; more cards in a column keep their own heights (2026-12-16)", () => {
  const two = html(h(CardColumns, null, card("a"), card("b")));
  assert.match(two, /data-card-columns="" data-even=""[^>]*items-stretch/);
  assert.match(html(h(CardColumns, { left: card("a"), right: card("b") })), /data-even=""/);
  const three = html(h(CardColumns, null, card("a"), card("b"), card("c")));
  assert.doesNotMatch(three, /data-even/);
  assert.match(three, /items-start/);
});

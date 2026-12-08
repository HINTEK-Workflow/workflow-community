import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isMissingView, VIEW_ALIASES, viewAliasTarget } from "../lib/workflow/view-aliases";

// Ärende #49.10: ?view=invoices, ?view=team and ?view=calculator showed Översikt in silence.

test("the three guessed page names lead to their pages, with the address's other choices kept", () => {
  assert.equal(viewAliasTarget({ view: "invoices" }), "/?view=customer_invoices");
  assert.equal(viewAliasTarget({ view: "team" }), "/?view=stats&tab=team");
  assert.equal(viewAliasTarget({ view: "calculator", id: "x" }), "/?view=calculators&id=x");
  assert.equal(viewAliasTarget({ view: "team", tab: "me" }), "/?view=stats&tab=team");
  assert.equal(viewAliasTarget({ view: "stats" }), null);
  assert.equal(viewAliasTarget({ view: "toString" }), null);
  assert.equal(viewAliasTarget({}), null);
});

test("no alias is the name of a real page, and an unknown name is missing", () => {
  const source = readFileSync("app/page.tsx", "utf8");
  const known = [...source.slice(source.indexOf("const validViews = ["), source.indexOf("];", source.indexOf("const validViews = ["))).matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  assert.ok(known.includes("customer_invoices") && known.includes("calculators"));
  for (const alias of Object.keys(VIEW_ALIASES)) assert.ok(!known.includes(alias), alias);
  assert.equal(isMissingView("invoicez", known), true);
  assert.equal(isMissingView("customer_invoices", known), false);
  assert.equal(isMissingView(undefined, known), false);
  assert.match(source, /missing \? <PageMissing \/> : <Workspace/);
});

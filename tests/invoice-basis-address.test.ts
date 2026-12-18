import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BASIS_PAGE_KEY, basisHref, basisIdOf } from "../lib/invoice-basis/address";
import { backLabelForAddress } from "../lib/workflow/native-nav";
import { backStep, emptyHistory, recordNavigation, type HistoryState } from "../lib/workflow/history-stack";

// Ett fakturaunderlag har en egen adress (enhetligheten, släpp C, 2026-12-07), as the invoice has: the id in the address, so a
// reload, a direct link and a new tab open the same basis. tests/invoice-bases-tenant.integration.ts holds that another company's
// id shows nothing.

const params = (query: string) => new URLSearchParams(query);

test("a basis's address names it and the page it opens on", () => {
  assert.equal(BASIS_PAGE_KEY, "fakturaunderlag");
  assert.equal(basisHref("cm1abc"), "/?view=invoice_bases&basis=cm1abc&page=fakturaunderlag");
  // From the list its own values stay, so closing is one step back to the list as it was.
  assert.equal(basisHref("cm2", { from: params("view=invoice_bases&filter=DRAFT") }), "/?view=invoice_bases&filter=DRAFT&basis=cm2&page=fakturaunderlag");
  // A basis open already: its id and page are replaced, not repeated.
  assert.equal(basisHref("cm3", { from: "view=invoice_bases&basis=cm2&page=fakturaunderlag" }), "/?view=invoice_bases&basis=cm3&page=fakturaunderlag");
  // From another page (an invoice, a job): the plain list, nothing of that page.
  assert.equal(basisHref("cm4", { from: params("view=customer_invoices&invoice=i1&page=fakturan") }), "/?view=invoice_bases&basis=cm4&page=fakturaunderlag");
  assert.equal(basisHref("a&b"), "/?view=invoice_bases&basis=a%26b&page=fakturaunderlag", "an odd id is encoded, never cut");
});

test("the address is read back to the same basis; anything else is none", () => {
  for (const id of ["cm1abc", "clx9_Z-1"]) assert.equal(basisIdOf(params(basisHref(id).split("?")[1]!)), id);
  // The older address (Sök #35) still opens it.
  assert.equal(basisIdOf(params("view=invoice_bases&basis=cm1abc")), "cm1abc");
  assert.equal(basisIdOf(params("view=invoice_bases")), null);
  assert.equal(basisIdOf(params("view=invoice_bases&page=fakturaunderlag")), null);
  assert.equal(basisIdOf(params("view=invoice_bases&basis=")), null);
  assert.equal(basisIdOf(params("view=invoice_bases&basis=%3Cscript%3E")), null, "not an id");
  assert.equal(basisIdOf(params(`view=invoice_bases&basis=${"x".repeat(101)}`)), null, "too long to be an id");
});

test("back from the basis names the list and goes there", () => {
  const visit = (urls: string[]): HistoryState => urls.reduce((state, url, index) => recordNavigation(state, { kind: "push", id: `e${index}`, url }), emptyHistory());
  const labels = { invoice_bases: "Fakturaunderlag", customers: "Kunder" };
  assert.equal(backLabelForAddress(backStep(visit(["/?view=invoice_bases", basisHref("b1")]))?.url, labels), "Fakturaunderlag");
  // The basis can come back from its address, so a step back to it is a real step.
  assert.equal(backStep(visit(["/?view=invoice_bases", basisHref("b1"), "/?view=customers"]))?.url, basisHref("b1"));
});

test("the list's rows and cards are links to the basis, and the view carries its id while it is open", () => {
  const list = readFileSync("features/invoice-basis/invoice-bases-list.tsx", "utf8");
  assert.ok(!list.includes("setTarget({ id: item.id })"), "no row opens a basis without its address");
  assert.equal(list.match(/href=\{hrefOf\(item\.id\)\}/g)?.length, 3, "Rader, Kort and the app's rows");
  assert.ok(list.includes("addressed"), "the list's view is addressed");
  const view = readFileSync("features/invoice-basis/invoice-basis-view.tsx", "utf8");
  assert.ok(/address=\{address\}/.test(view) && view.includes("[BASIS_PARAM]: current.id"), "the view's page carries the id");
});

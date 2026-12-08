import test from "node:test";
import assert from "node:assert/strict";
import { INVOICE_PAGE_KEY, invoiceHref, invoiceIdOf, invoiceSendWanted, withoutSendRequest } from "../lib/customer-invoice/address";
import { backLabelForAddress } from "../lib/workflow/native-nav";
import { backStep, recordNavigation, emptyHistory, type HistoryState } from "../lib/workflow/history-stack";

// En faktura har en egen adress (enhetligheten, släpp A, 2026-12-07): the id in the address, so a reload, a direct link and
// a new tab open the same invoice. tests/customer-invoice.browser.cjs walks it in the browser.

const params = (query: string) => new URLSearchParams(query);

test("an invoice's address names it and the page it opens on", () => {
  assert.equal(INVOICE_PAGE_KEY, "fakturan");
  assert.equal(invoiceHref("cm1abc"), "/?view=customer_invoices&invoice=cm1abc&page=fakturan");
  assert.equal(invoiceHref("cm1abc", { send: true }), "/?view=customer_invoices&invoice=cm1abc&page=fakturan&send=1");
  // From the list its own values stay, so closing is one step back to the list as it was.
  assert.equal(invoiceHref("cm2", { from: params("view=customer_invoices&filter=OVERDUE") }), "/?view=customer_invoices&filter=OVERDUE&invoice=cm2&page=fakturan");
  // An invoice open already (another one from it): its id, page and send request are replaced, not repeated.
  assert.equal(invoiceHref("cm3", { from: "view=customer_invoices&invoice=cm2&page=fakturan&send=1" }), "/?view=customer_invoices&invoice=cm3&page=fakturan");
  // From another page (search, a basis on a job): the plain list, nothing of that page.
  assert.equal(invoiceHref("cm4", { from: params("view=workflow_task&taskId=t1&page=underlag") }), "/?view=customer_invoices&invoice=cm4&page=fakturan");
  // An odd id is encoded, never cut.
  assert.equal(invoiceHref("a&b"), "/?view=customer_invoices&invoice=a%26b&page=fakturan");
});

test("the address is read back to the same invoice; anything else is none", () => {
  for (const id of ["cm1abc", "clx9_Z-1"]) assert.equal(invoiceIdOf(params(invoiceHref(id).split("?")[1]!)), id);
  // The older address (search before 2026-12-07, a link in a mail) still opens it.
  assert.equal(invoiceIdOf(params("view=customer_invoices&invoice=cm1abc")), "cm1abc");
  // The plain list and the old address without an id show the list.
  assert.equal(invoiceIdOf(params("view=customer_invoices")), null);
  assert.equal(invoiceIdOf(params("view=customer_invoices&page=fakturan")), null);
  assert.equal(invoiceIdOf(params("view=customer_invoices&invoice=")), null);
  assert.equal(invoiceIdOf(params("view=customer_invoices&invoice=%3Cscript%3E")), null, "not an id");
  assert.equal(invoiceIdOf(params(`view=customer_invoices&invoice=${"x".repeat(101)}`)), null, "too long to be an id");
});

test("the send request is taken once", () => {
  assert.equal(invoiceSendWanted(params("view=customer_invoices&invoice=cm1&send=1")), true);
  assert.equal(invoiceSendWanted(params("view=customer_invoices&invoice=cm1")), false);
  assert.equal(withoutSendRequest("view=customer_invoices&invoice=cm1&page=fakturan&send=1"), "/?view=customer_invoices&invoice=cm1&page=fakturan");
  assert.equal(withoutSendRequest(""), "/");
});

test("back from the invoice names the list and goes there; back to an invoice names it", () => {
  const visit = (urls: string[]): HistoryState => urls.reduce((state, url, index) => recordNavigation(state, { kind: "push", id: `e${index}`, url }), emptyHistory());
  const labels = { customer_invoices: "Fakturor", customers: "Kunder" };
  const onInvoice = visit(["/?view=customer_invoices", invoiceHref("cm1")]);
  assert.equal(backLabelForAddress(backStep(onInvoice)?.url, labels), "Fakturor");
  // The invoice can come back from its address, so a step back to it is a real step (not a closed form page that leads nowhere).
  const after = visit(["/?view=customer_invoices", invoiceHref("cm1"), "/?view=customers"]);
  assert.equal(backStep(after)?.url, invoiceHref("cm1"));
  assert.equal(backLabelForAddress(backStep(after)?.url, labels), "Fakturan");
});

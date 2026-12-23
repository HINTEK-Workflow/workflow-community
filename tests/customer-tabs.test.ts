import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { projectTabHref } from "../lib/workflow/project-tabs";
import { CUSTOMER_TABS, customerTabAddress, customerTabHref, customerTabOf, customerTabsFor, fromCustomerHref } from "../lib/workflow/customer-tabs";

// Den öppna kunden i undersidor (2026-12-21).
const address = (search: string) => new URLSearchParams(search);
const everything = customerTabsFor({ own: false, projects: true, quotes: true, documents: true });
const own = customerTabsFor({ own: true, projects: true, quotes: true, documents: true });

test("a part is offered only to someone who may see what is in it; the company's own places have only places and jobs", () => {
  assert.deepEqual([...everything], [...CUSTOMER_TABS]);
  assert.deepEqual([...customerTabsFor({ own: false, projects: false, quotes: false, documents: false })], ["oversikt", "uppgifter", "anlaggningar"]);
  assert.deepEqual([...customerTabsFor({ own: false, projects: true, quotes: false, documents: false })], ["oversikt", "uppgifter", "projekt", "anlaggningar"], "Local: no quotes and no documents");
  assert.deepEqual([...own], ["anlaggningar", "uppgifter"]);
});

test("the address says the part: the new names, the older ones, an open place, the form and the phone's screens", () => {
  assert.equal(customerTabOf(address("view=customers&customerId=c1"), everything), "oversikt");
  for (const tab of CUSTOMER_TABS) assert.equal(customerTabOf(address(`tab=${tab}`), everything), tab);
  for (const [old, tab] of [["contact", "oversikt"], ["tasks", "uppgifter"], ["projects", "projekt"], ["quotes", "offerter"], ["documents", "dokument"], ["facilities", "anlaggningar"]]) assert.equal(customerTabOf(address(`tab=${old}`), everything), tab, old);
  assert.equal(customerTabOf(address("place=p1"), everything), "anlaggningar", "a QR label, a job's place and a place's document");
  assert.equal(customerTabOf(address("place=p1&tab=dokument"), everything), "dokument", "a chosen part wins over the open place");
  assert.equal(customerTabOf(address("edit=1&tab=projekt"), everything), "oversikt", "the form stands on Översikt");
  assert.equal(customerTabOf(address("step=jobb"), everything), "uppgifter");
  assert.equal(customerTabOf(address("step=platser&place=p1"), everything), "anlaggningar");
  for (const odd of ["x", "toString", "constructor"]) assert.equal(customerTabOf(address(`tab=${odd}`), everything), "oversikt", odd);
  assert.equal(customerTabOf(address("tab=offerter"), customerTabsFor({ own: false, projects: true, quotes: false, documents: true })), "oversikt", "a part that is not the person's is the first one");
  assert.equal(customerTabOf(address("view=administration&section=places"), own), "anlaggningar");
  assert.equal(customerTabOf(address("tab=projekt"), own), "anlaggningar");
});

test("changing part keeps the rest of the address and leaves what belonged to one visit", () => {
  assert.equal(customerTabAddress("?view=customers&customerId=c1", "uppgifter", everything), "/?view=customers&customerId=c1&tab=uppgifter");
  assert.equal(customerTabAddress("?view=customers&customerId=c1&tab=uppgifter&kind=FORM", "oversikt", everything), "/?view=customers&customerId=c1", "the first part is the plain address");
  assert.equal(customerTabAddress("?view=customers&customerId=c1&place=p1", "oversikt", everything), "/?view=customers&customerId=c1&place=p1&tab=oversikt", "an open place would otherwise lead to Anläggningar");
  assert.equal(customerTabAddress("?view=customers&customerId=c1&scan=1&step=platser&edit=1", "anlaggningar", everything), "/?view=customers&customerId=c1&tab=anlaggningar");
  assert.equal(customerTabAddress("?view=customers&customerId=c1&oppnat=%2F%3Fview%3Dproject%26projectId%3Dp1", "uppgifter", everything), "/?view=customers&customerId=c1&tab=uppgifter", "what one part showed beside it");
  assert.equal(customerTabAddress("?view=administration&section=places", "uppgifter", own), "/?view=administration&section=places&tab=uppgifter", "Företag › Platser keeps its own page");
  assert.equal(customerTabAddress("?view=administration&section=places&tab=uppgifter&place=p1", "anlaggningar", own), "/?view=administration&section=places&place=p1");
  // Where an address leads is the part it was made for, whatever stood in it before.
  for (const before of ["?customerId=c1", "?customerId=c1&place=p1", "?customerId=c1&edit=1", "?customerId=c1&step=krav&tab=tasks"]) for (const tab of everything) assert.equal(customerTabOf(new URL(customerTabAddress(before, tab, everything), "http://x").searchParams, everything), tab, `${before} → ${tab}`);
  assert.equal(customerTabHref("c 1"), "/?view=customers&customerId=c%201");
  assert.equal(customerTabHref("c1", "dokument"), "/?view=customers&customerId=c1&tab=dokument");
});

test("what is opened from the customer keeps the way back, also through the project's parts", () => {
  assert.equal(fromCustomerHref("/?view=quote&quoteId=q1", "c 1"), "/?view=quote&quoteId=q1&fromCustomer=c%201");
  assert.equal(fromCustomerHref("/?view=quote&quoteId=q1", null), "/?view=quote&quoteId=q1", "the company's own places");
  assert.equal(projectTabHref("p1", "tid", "c1"), "/?view=project&projectId=p1&tab=tid&fromCustomer=c1");
  assert.equal(projectTabHref("p1", "oversikt", null), "/?view=project&projectId=p1");
});

test("the lists of one customer are narrowed by the server, never widened", () => {
  const work = readFileSync("app/api/work-items/route.ts", "utf8");
  assert.match(work, /where t\."organizationId" = \$\{ctx\.organizationId\} and \$\{readableTaskSql\(can\)\}[\s\S]*?and t\."customerId" = \$\{input\.customerId\}/, "within the company and what the person may read");
  const projects = readFileSync("app/api/projects/route.ts", "utf8");
  assert.match(projects, /AND: \[tabWhere\[tab\], searchWhere, mineWhere, customerWhere,/);
  const documents = readFileSync("lib/documents/list-server.ts", "utf8");
  assert.match(documents, /customerDocument\.count\(\{ where: \{ organizationId: ctx\.organizationId, customerId, deletedAt: null \} \}\)/);
});

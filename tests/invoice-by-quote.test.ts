import assert from "node:assert/strict";
import { test } from "node:test";
import { basisChoiceView, byQuoteNote, linesByQuote, quoteNumbersIn, quoteSourceKey, quotesToInvoice, type AcceptedQuote } from "../lib/invoice-basis/by-quote";
import { invoiceBasisTotals, linesFromWork, type InvoiceSourceJob } from "../lib/invoice-basis/model";

// Enligt offerten eller enligt tid och material (granskningen 2026-12-23): the quoted work was lost on the way to the invoice, 9 400,60 kr became
// 4 320,60 kr. The numbers here are the ones of that journey.
type Job = InvoiceSourceJob & { status: string };
const job = (id: string, status = "COMPLETED", over: Partial<InvoiceSourceJob> = {}): Job => ({
  id, title: id, status, entries: [], materials: [{ id: "m1", name: "Laddbox", quantity: "1", unit: "st", unitPrice: "3757,04", markupPercent: "15" }], ...over,
});
const quote = (over: Partial<AcceptedQuote> = {}): AcceptedQuote => ({
  number: 3, label: "O-0003", orders: [{ id: "order", status: "COMPLETED" }],
  lines: [
    { id: "q1", kind: "MATERIAL", name: "Laddbox", quantity: "1", unit: "st", unitPrice: "3757,04", markupPercent: "15" },
    { id: "q2", kind: "LABOUR", name: "Elinstallation", quantity: "8", unit: "h", unitPrice: "635", markupPercent: "", rotLabour: true },
  ], ...over,
});
const work = (...all: Job[]) => ({ all, completed: all.filter((item) => item.status === "COMPLETED") });
const options = { taken: new Set<string>(), hourlyRate: "", perJob: false };

test("the quote's own rows and prices become the basis, so the invoice is what was agreed", () => {
  const jobs = work(job("order"));
  const following = quotesToInvoice([quote()], jobs, new Set());
  assert.equal(following.length, 1);
  const byQuote = linesByQuote(following, jobs, options);
  assert.equal(invoiceBasisTotals(byQuote.lines).net, 9400.6);
  assert.equal(invoiceBasisTotals(linesFromWork(jobs.completed, options).lines).net, 4320.6);
  assert.deepEqual(byQuote.lines.map((line) => [line.name, Boolean(line.rotLabour)]), [["Laddbox", false], ["Elinstallation", true]]);
  // The time and material of the job are taken with it, so nothing of it can be invoiced a second time.
  assert.deepEqual(byQuote.sources, ["quote:3", "row:order:m1"]);
  assert.deepEqual(basisChoiceView("quote", following, byQuote.lines, linesFromWork(jobs.completed, options).lines), { by: "quote", quoteLabel: "O-0003", quoteNet: 9400.6, workNet: 4320.6 });
});

test("a quote is followed only once, and never when some of its work is already on a basis", () => {
  const jobs = work(job("order"));
  assert.equal(quotesToInvoice([quote()], jobs, new Set([quoteSourceKey(3)])).length, 0);
  assert.equal(quotesToInvoice([quote()], jobs, new Set(["row:order:m1"])).length, 0);
});

test("a quote waits until every work order made from it is finished and seen", () => {
  const two = quote({ orders: [{ id: "order", status: "COMPLETED" }, { id: "second", status: "OPEN" }] });
  assert.equal(quotesToInvoice([two], work(job("order"), job("second", "OPEN")), new Set()).length, 0);
  // On one of the two orders alone the other is not seen: the quote is then invoiced on the project.
  const done = quote({ orders: [{ id: "order", status: "COMPLETED" }, { id: "second", status: "COMPLETED" }] });
  assert.equal(quotesToInvoice([done], work(job("order")), new Set()).length, 0);
  assert.equal(quotesToInvoice([done], work(job("order"), job("second")), new Set()).length, 1);
  // A cancelled order holds nothing back.
  assert.equal(quotesToInvoice([quote({ orders: [{ id: "order", status: "COMPLETED" }, { id: "gone", status: "CANCELLED" }] })], work(job("order")), new Set()).length, 1);
});

test("on a project the other finished jobs follow with their own time and material", () => {
  const jobs = work(job("order"), job("extra", "COMPLETED", { entries: [{ id: "t1", durationSec: 7200 }], materials: [] }));
  const built = linesByQuote(quotesToInvoice([quote()], jobs, new Set()), jobs, { ...options, hourlyRate: "650", perJob: true });
  assert.deepEqual(built.lines.map((line) => line.name), ["Laddbox", "Elinstallation", "Arbete – extra"]);
  assert.deepEqual(built.sources, ["quote:3", "row:order:m1", "time:t1"]);
});

test("a quote without a work order stands for the whole project, when nothing in it is unfinished", () => {
  const loose = quote({ orders: [] });
  assert.equal(quotesToInvoice([loose], work(job("order"), job("open", "OPEN")), new Set()).length, 0);
  assert.equal(quotesToInvoice([loose], work(), new Set()).length, 0);
  const jobs = work(job("order"));
  assert.deepEqual(linesByQuote(quotesToInvoice([loose], jobs, new Set()), jobs, options).sources, ["quote:3", "row:order:m1"]);
});

test("the basis tells which quote it follows", () => {
  assert.deepEqual(quoteNumbersIn(["quote:3", "row:order:m1", "time:x"]), [3]);
  assert.match(byQuoteNote(["O-0003"]), /offert O-0003/);
  assert.equal(byQuoteNote([]), "");
});

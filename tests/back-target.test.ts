import test from "node:test";
import assert from "node:assert/strict";
import { backStep, emptyHistory, recordNavigation, stepsBack, type HistoryState } from "../lib/workflow/history-stack";
import { backLabelForAddress, resolveBackTarget } from "../lib/workflow/native-nav";
import { floatingNavBack } from "../lib/workflow/floating-nav";

// Ärende #48 and the testers' reports (2026-12-07): the round Tillbaka named one page and opened another. The name, the
// tooltip, the aria-label and the press must come from one target. These are the pure parts; tests/back-target.browser.cjs
// walks the same paths in the browser.

const labels = { rounds: "Intervall", customers: "Kunder", customer_invoices: "Fakturor", tools: "Mer", instruments: "Instrument", documents: "Dokument" } as const;
const visit = (urls: string[]): HistoryState => urls.reduce((state, url, index) => recordNavigation(state, { kind: "push", id: `e${index}`, url }), emptyHistory());
/** What the floating Tillbaka says and where it goes, from the tab's visits alone (no page above). */
const floating = (state: HistoryState) => {
  const here = state.entries[state.index]!.url;
  return floatingNavBack({ ownBack: null, cancel: false, target: resolveBackTarget({ previous: backStep(state)?.url, here, viewLabels: labels }) });
};

test("backStep: the address and the number of steps are one answer, the same as stepsBack", () => {
  const state = visit(["/?view=rounds", "/?view=customers", "/?view=customer_invoices"]);
  assert.deepEqual(backStep(state), { steps: 1, url: "/?view=customers" });
  assert.equal(backStep(state)!.steps, stepsBack(state));
  assert.equal(backStep(visit(["/?view=rounds"])), null, "the first page has no step back");
  assert.equal(backStep(emptyHistory()), null);
  // The back guard's extra entry (the same address again) leads nowhere: back passes it, and the name follows.
  const guarded = visit(["/?view=rounds", "/?view=customers", "/?view=customers"]);
  assert.deepEqual(backStep(guarded), { steps: 2, url: "/?view=rounds" });
});

test("Intervall → Kunder → Fakturor: each page names the page the press goes to", () => {
  const onCustomers = visit(["/?view=rounds", "/?view=customers"]);
  assert.deepEqual(floating(onCustomers), { kind: "history", aria: "Tillbaka till Intervall", href: "/?view=rounds" });
  const onInvoices = visit(["/?view=rounds", "/?view=customers", "/?view=customer_invoices"]);
  assert.deepEqual(floating(onInvoices), { kind: "history", aria: "Tillbaka till Kunder", href: "/?view=customers" });
  // A step back and on to another page: the visits ahead are dropped, the name follows.
  const back = recordNavigation(onInvoices, { kind: "visit", id: "e1", url: "/?view=customers" });
  assert.deepEqual(floating(back), { kind: "history", aria: "Tillbaka till Intervall", href: "/?view=rounds" });
});

test("Mer → Instrument → Mer → Dokument (ärende #48): Tillbaka till Mer, and it opens Mer", () => {
  const state = visit(["/?view=tools", "/?view=instruments", "/?view=tools", "/?view=documents"]);
  const back = floating(state);
  assert.equal(back.aria, "Tillbaka till Mer");
  assert.equal(back.href, "/?view=tools");
  assert.equal(backLabelForAddress(back.href, labels), "Mer", "the name is the name of the address the press opens");
});

test("after a reload the same entry keeps its target", () => {
  const state = visit(["/?view=tools", "/?view=instruments", "/?view=tools", "/?view=documents"]);
  // A reload is a visit to the entry the tab is on (history-nav.tsx install()).
  const reloaded = recordNavigation(state, { kind: "visit", id: "e3", url: "/?view=documents" });
  assert.deepEqual(floating(reloaded), floating(state));
});

test("the name never comes from another page than the target", () => {
  // An unknown target is not named after the breadcrumb: the button just says Tillbaka.
  assert.deepEqual(resolveBackTarget({ previous: "/?view=nope", here: "/?view=documents", parent: { href: "/?view=tools", label: "Mer" }, viewLabels: labels }), { via: "history", href: "/?view=nope", label: null });
  assert.equal(floatingNavBack({ ownBack: null, cancel: false, target: { via: "history", href: "/?view=nope", label: null } }).aria, "Tillbaka");
  // A page outside the workspace (a shared link, a round's QR page) is not "Hem".
  assert.equal(backLabelForAddress("/r/abc", labels), null);
  assert.equal(backLabelForAddress("/visa?x=1", labels), null);
  // Opened directly with returnTo: the page above is the origin, named after it – not the breadcrumb's parent.
  const opened = resolveBackTarget({ previous: null, fallback: "/?view=customers", here: "/?view=documents", parent: { href: "/?view=tools", label: "Mer" }, viewLabels: labels });
  assert.deepEqual(opened, { via: "open", href: "/?view=customers", label: "Kunder" });
  // The breadcrumb's parent names itself when it is the target.
  assert.deepEqual(resolveBackTarget({ previous: null, fallback: "/?view=tools", here: "/?view=documents", parent: { href: "/?view=tools", label: "Mer" }, viewLabels: labels }), { via: "open", href: "/?view=tools", label: "Mer" });
  // The page above is this address: there is nowhere to go.
  assert.equal(resolveBackTarget({ previous: null, fallback: "/?view=tools", here: "/?view=tools", viewLabels: labels }), null);
  // The tab's visit wins over the page above.
  assert.equal(resolveBackTarget({ previous: "/?view=rounds", fallback: "/?view=tools", here: "/?view=documents", viewLabels: labels })?.via, "history");
});

test("floating Tillbaka: the page's own way back and Avbryt name nothing they do not do", () => {
  const target = { via: "history" as const, href: "/?view=rounds", label: "Intervall" };
  assert.deepEqual(floatingNavBack({ ownBack: "Tillbaka till arbetsordern", cancel: true, target }), { kind: "own", aria: "Tillbaka till arbetsordern", href: null });
  // Editing: the page's Avbryt decides where it leads, so no page is named.
  assert.deepEqual(floatingNavBack({ ownBack: null, cancel: true, target }), { kind: "cancel", aria: "Tillbaka", href: null });
  assert.deepEqual(floatingNavBack({ ownBack: null, cancel: false, target }), { kind: "history", aria: "Tillbaka till Intervall", href: "/?view=rounds" });
  assert.deepEqual(floatingNavBack({ ownBack: null, cancel: false, target: null }), { kind: "none", aria: "Tillbaka", href: null });
});

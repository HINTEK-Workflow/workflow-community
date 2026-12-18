import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canAnswerQuoteLink, canCloseQuoteLink, CUSTOMER_LINK_STATE_LABELS, customerLinkSummaryState, quoteLinkActionError, quoteLinkState, quoteLinkStateText, showsQuoteContents, type QuoteLinkStateInput } from "../lib/quotes/customer-link";

// Stänga en offertlänk (2026-12-04). Made-up data.

const input = (closedAt: Date | null, patch: Partial<QuoteLinkStateInput> = {}): QuoteLinkStateInput => ({
  link: { quoteVersion: 1, contentHash: "h1", validUntil: "2026-12-31", revokedAt: null, usedAt: null, closedAt },
  quote: { status: "SENT", version: 1, validUntil: "2026-12-31", superseded: false },
  response: null, contentHash: "h1", today: "2026-12-05", ...patch,
});

test("a closed link is calm, shows nothing of the quote and cannot be answered", () => {
  assert.equal(quoteLinkState(input(null)), "open");
  const state = quoteLinkState(input(new Date()));
  assert.equal(state, "closed");
  assert.equal(canAnswerQuoteLink(state), false);
  assert.equal(showsQuoteContents(state), false, "the quote is not shown behind a closed link");
  assert.equal(quoteLinkStateText(state, { company: "Alfa El", validUntil: "2026-12-31" }), "Länken gäller inte längre. Kontakta Alfa El om du har frågor om offerten.");
  // An answer already given through the link is still shown as given; a newer link or version says so instead.
  assert.equal(quoteLinkState(input(new Date(), { response: { decision: "ACCEPTED", viaThisLink: true } })), "accepted");
  assert.equal(quoteLinkState(input(new Date(), { contentHash: "h2" })), "replaced");
});

test("the seller's view: Stängd, and what can be done with the link", () => {
  const quote = { status: "SENT" as const, version: 1, validUntil: "2026-12-31", superseded: false };
  const link = (closedAt: Date | null, patch: object = {}) => ({ usedAt: null, revokedAt: null, closedAt, validUntil: "2026-12-31", quoteVersion: 1, ...patch });
  assert.equal(customerLinkSummaryState(link(new Date()), quote, "2026-12-05"), "closed");
  assert.equal(CUSTOMER_LINK_STATE_LABELS.closed, "Stängd");
  assert.equal(quoteLinkActionError("close", link(null), quote, "2026-12-05"), null);
  assert.equal(quoteLinkActionError("close", link(new Date()), quote, "2026-12-05"), "Länken är redan stängd.");
  assert.match(quoteLinkActionError("close", link(null, { usedAt: new Date() }), quote, "2026-12-05") ?? "", /fungerar inte längre/);
  assert.match(quoteLinkActionError("close", link(null), { ...quote, status: "ACCEPTED" }, "2026-12-05") ?? "", /redan besvarad/, "ärende #42: an answered quote");
  assert.equal(quoteLinkActionError("close", null, quote, "2026-12-05"), "Offerten har ingen länk till kunden.");
  assert.equal(quoteLinkActionError("reopen", link(new Date()), quote, "2026-12-05"), null);
  assert.equal(quoteLinkActionError("reopen", link(null), quote, "2026-12-05"), "Länken är inte stängd.");
  assert.match(quoteLinkActionError("reopen", link(new Date()), quote, "2027-01-01") ?? "", /kan inte längre besvaras/, "an expired quote is not opened again");
  assert.match(quoteLinkActionError("reopen", link(new Date()), { ...quote, status: "DECLINED" }, "2026-12-05") ?? "", /redan besvarad, så länken kan inte öppnas igen/);
});

// Ärende #42 (2026-12-06): an accepted quote showed "Länken fungerar" and Stäng länken, which the server refused with 409. The view
// and the server now read one rule: the link is "active" – and Stäng länken offered and allowed – only while the quote is Skickad.
test("#42 an answered quote has no working link in the view and no Stäng länken, and the server refuses alike", () => {
  const link = { usedAt: null, revokedAt: null, closedAt: null, validUntil: "2026-12-31", quoteVersion: 1 };
  for (const status of ["ACCEPTED", "DECLINED"] as const) {
    const quote = { status, version: 1, validUntil: "2026-12-31", superseded: false };
    const state = customerLinkSummaryState(link, quote, "2026-12-05");
    assert.equal(state, "answered", status);
    assert.equal(canCloseQuoteLink(state), false, "no Stäng länken in the view");
    assert.equal(CUSTOMER_LINK_STATE_LABELS[state], "Offerten är besvarad");
    assert.notEqual(quoteLinkActionError("close", link, quote, "2026-12-05"), null, "the server refuses the same");
    // A link closed before the quote was answered says the same: the answer is what counts now.
    assert.equal(customerLinkSummaryState({ ...link, closedAt: new Date() }, quote, "2026-12-05"), "answered");
  }
  // The rule the view and the server share: Stäng länken is offered exactly when the server allows it.
  const quotes = ["DRAFT", "SENT", "ACCEPTED", "DECLINED", "EXPIRED"] as const;
  for (const status of quotes) for (const closedAt of [null, new Date()]) for (const today of ["2026-12-05", "2027-01-05"]) {
    const quote = { status, version: 1, validUntil: "2026-12-31", superseded: false };
    const offered = canCloseQuoteLink(customerLinkSummaryState({ ...link, closedAt }, quote, today));
    assert.equal(offered, quoteLinkActionError("close", { ...link, closedAt }, quote, today) === null, `${status} ${closedAt ? "stängd" : "öppen"} ${today}`);
    // Öppna länken igen likewise: shown on "closed" only, allowed by the server exactly then.
    const reopenShown = customerLinkSummaryState({ ...link, closedAt }, quote, today) === "closed";
    assert.equal(reopenShown, quoteLinkActionError("reopen", { ...link, closedAt }, quote, today) === null, `öppna igen ${status} ${today}`);
  }
  // The view's source reads the shared rule, not its own.
  const view = readFileSync("features/quotes/send-quote-dialog.tsx", "utf8");
  assert.match(view, /canCloseQuoteLink\(link\.state\)/);
});

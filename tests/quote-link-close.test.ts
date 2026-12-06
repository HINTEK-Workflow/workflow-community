import assert from "node:assert/strict";
import test from "node:test";
import { canAnswerQuoteLink, CUSTOMER_LINK_STATE_LABELS, customerLinkSummaryState, quoteLinkActionError, quoteLinkState, quoteLinkStateText, showsQuoteContents, type QuoteLinkStateInput } from "../lib/quotes/customer-link";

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
  assert.match(quoteLinkActionError("close", link(null), { ...quote, status: "ACCEPTED" }, "2026-12-05") ?? "", /fungerar inte längre/);
  assert.equal(quoteLinkActionError("close", null, quote, "2026-12-05"), "Offerten har ingen länk till kunden.");
  assert.equal(quoteLinkActionError("reopen", link(new Date()), quote, "2026-12-05"), null);
  assert.equal(quoteLinkActionError("reopen", link(null), quote, "2026-12-05"), "Länken är inte stängd.");
  assert.match(quoteLinkActionError("reopen", link(new Date()), quote, "2027-01-01") ?? "", /kan inte längre besvaras/, "an expired quote is not opened again");
  assert.match(quoteLinkActionError("reopen", link(new Date()), { ...quote, status: "DECLINED" }, "2026-12-05") ?? "", /kan inte längre besvaras/);
});

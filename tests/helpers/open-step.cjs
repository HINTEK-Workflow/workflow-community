// Arbetsordern på dator (2026-12-21): the current step's card is open, the other steps' cards are folded with their
// state. Browser tests about something else open the card they need, as a person does; one that is open is left as it is.
async function openStep(page, title, { timeout = 30000 } = {}) {
  const card = page.locator("section.app-panel").filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) }).first();
  await card.waitFor({ timeout });
  // A finished order has no arrow: its cards are open.
  const folded = card.locator(":scope > .panel-header [role=button][aria-expanded=false]");
  const content = card.locator(":scope > .panel-content");
  // Right after Skapa the simple new page (its card open) gives way to the order's own page (its card folded): look again
  // until the card's content is shown, instead of trusting the first look.
  const until = Date.now() + timeout;
  for (;;) {
    if (await folded.count()) await folded.click({ timeout: 2_000 }).catch(() => undefined);
    if (!(await page.getByTestId("work-order-new").count()) && await content.isVisible()) return;
    if (Date.now() > until) break;
    await page.waitForTimeout(100);
  }
  await content.waitFor({ timeout: 1_000 });
}

module.exports = { openStep };

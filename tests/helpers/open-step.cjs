// Arbetsordern på dator (2026-12-21): the current step's card is open, the other steps' cards are folded with their
// state. Browser tests about something else open the card they need, as a person does; one that is open is left as it is.
async function openStep(page, title, { timeout = 30000 } = {}) {
  const card = page.locator("section.app-panel").filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) }).first();
  await card.waitFor({ timeout });
  // A finished order has no arrow: its cards are open.
  const folded = card.locator(":scope > .panel-header [role=button][aria-expanded=false]");
  if (await folded.count()) await folded.click();
  await card.locator(":scope > .panel-content").waitFor({ timeout });
}

module.exports = { openStep };

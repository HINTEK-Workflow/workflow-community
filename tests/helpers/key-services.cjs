// Tjänster och nycklar shows a list and one service at a time (2026-12-14, lib/workflow/product-parts.ts): a card is reached with
// its row in the list, and Alla tjänster leads back. The row's id is the key's or the card's (stripe_secret, azure, scb, auth …).

/** Opens the service with its row in the list and waits for the way back; the list is on the page already. */
async function openService(page, row) {
  await page.locator(`[data-testid="key-overview-service"][data-service="${row}"]`).getByTestId("key-overview-open").click();
  await page.getByTestId("server-keys-back").waitFor();
  await page.getByTestId("server-keys-overview").waitFor({ state: "hidden" });
}

/** Back to the list with Alla tjänster. */
async function backToServices(page) {
  await page.getByTestId("server-keys-back").click();
  await page.getByTestId("server-keys-overview").waitFor();
}

module.exports = { openService, backToServices };

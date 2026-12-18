/**
 * Säkerhetsavstämningen on a round occurrence's protocol: the check comes before the work, so a test that fills in a round's
 * protocol answers it first. Since 0.98 (2026-12-02) one tap is enough: Inget har ändrats.
 */
async function confirmRoundSafety(page, { timeout = 30_000 } = {}) {
  const panel = page.getByTestId("round-safety");
  await panel.waitFor({ timeout });
  await page.getByTestId("round-safety-unchanged").click();
  // On the phone the panel leaves the protocol once the check is done; elsewhere it stays and says so.
  await page.waitForFunction(() => { const shown = document.querySelector("[data-testid=round-safety]"); return !shown || shown.getAttribute("data-state") === "done"; }, undefined, { timeout });
}

module.exports = { confirmRoundSafety };

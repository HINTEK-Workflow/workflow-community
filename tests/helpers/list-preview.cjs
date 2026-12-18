// Lista med förhandsvisning (2026-12-13): with room for it a press on a row shows the thing beside the list. A test about the
// thing's own page presses Öppna there, as a person does; without the preview (a narrow window, the choice off) the press already opened it.
async function openFromList(page, row, { timeout = 15_000 } = {}) {
  const before = new URL(page.url()).searchParams;
  await row.click();
  const open = page.locator(".work-split-pane-top a").first();
  const left = () => { const now = new URL(page.url()).searchParams; now.delete("oppnat"); const was = new URLSearchParams(before); was.delete("oppnat"); return now.toString() !== was.toString(); };
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await open.isVisible().catch(() => false)) {
      await open.click();
      // The thing's own page is there before the test reads it: until then its name stands in the list and in the preview.
      while (!left() && Date.now() < end) await page.waitForTimeout(100);
      await page.locator(".work-split-pane-top").first().waitFor({ state: "detached", timeout });
      return;
    }
    if (left()) return;
    await page.waitForTimeout(100);
  }
  throw new Error("The row opened neither the preview nor the page");
}
module.exports = { openFromList };

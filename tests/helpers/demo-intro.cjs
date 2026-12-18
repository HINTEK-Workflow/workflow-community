// Shared step for browser tests of the public demo.

/**
 * Demons introduktion (2026-11-29, features/demo/demo-intro.tsx) lies over the Demo page every time the page is loaded. A test that
 * works on the Demo page itself closes it with Esc, the way a visitor can, and stays on the page. Without the box (a link to #maskin,
 * a client step back to the page) nothing happens.
 */
async function closeDemoIntro(page, timeout = 20_000) {
  const box = page.getByTestId("demo-intro");
  try { await box.waitFor({ timeout }); } catch { return false; }
  // A key pressed before the page is hydrated is lost on a slow dev server: press again until the box is gone.
  for (let tries = 0; tries < 20 && await box.count(); tries++) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  await box.waitFor({ state: "detached" });
  return true;
}

module.exports = { closeDemoIntro };

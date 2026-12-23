// Flikar som i Word (2026-12-19, components/editor-ribbon.tsx): an editor's ribbon puts its commands under the tabs Start, Infoga,
// Markerat, Sida and Visa, and only the open tab's buttons are visible. A test asks for a command by its name or key and the helper
// opens the tab it stands under first, so the tests do not have to know which tab each command is on.

/** Opens the tab whose panel holds `target` (a locator that may be hidden) and returns the visible command. */
async function openTabOf(ribbon, target, timeout) {
  await target.first().waitFor({ state: "attached", timeout });
  const tab = await target.first().evaluate((element) => element.closest("[data-ribbon-panel]")?.getAttribute("data-ribbon-panel") ?? null);
  if (tab) {
    const button = ribbon.locator(`[data-ribbon-tab="${tab}"]`).first();
    // A ribbon that is switched off (Läsläge) says so on itself; its tabs still answer, so the command can be read as disabled.
    if (await button.getAttribute("aria-selected") !== "true") await button.click({ force: await ribbon.getAttribute("aria-disabled") === "true" });
    await ribbon.locator(`[data-ribbon-panel="${tab}"][data-open]`).first().waitFor({ timeout });
  }
  return target.locator("visible=true").first();
}

/** A ribbon button by its accessible name, with its tab opened (`exact` as in getByRole; true by default). */
async function ribbonButton(ribbon, name, { exact = true, timeout = 30_000 } = {}) {
  return openTabOf(ribbon, ribbon.getByRole("button", { name, exact, includeHidden: true }), timeout);
}

/** A ribbon button by its key (`data-ribbon-item`), with its tab opened. */
async function ribbonItem(ribbon, key, { timeout = 30_000 } = {}) {
  return openTabOf(ribbon, ribbon.locator(`[data-ribbon-item="${key}"]`), timeout);
}

/** How many commands with this name the ribbon has under any tab (0 when there is none). */
function ribbonButtonCount(ribbon, name, { exact = true } = {}) {
  return ribbon.getByRole("button", { name, exact, includeHidden: true }).count();
}

module.exports = { ribbonButton, ribbonItem, ribbonButtonCount };

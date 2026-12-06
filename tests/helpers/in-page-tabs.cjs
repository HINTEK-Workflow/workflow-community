// Flikraden med Mer (2026-12-05, features/workflow/in-page-tabs.tsx): the tabs that do not fit stand under Mer, so a test
// opens a tab where it is – in the row, or under Mer (the menu is drawn in a portal, so it is looked for on the page).

/**
 * Opens the tab with the test id `tabTestId` in the row whose test id is `row`; `scope` is where the row is (the page or a part of it).
 */
async function openInPageTab(page, tabTestId, { row = "maintenance-tabs", scope = page, timeout = 30_000 } = {}) {
  const tab = scope.getByTestId(tabTestId);
  const more = scope.getByTestId(`${row}-more`);
  await tab.or(more).first().waitFor({ timeout });
  if (await tab.isVisible()) return tab.click({ timeout });
  await more.click({ timeout });
  await page.getByTestId(`${row}-more-menu`).getByTestId(tabTestId).click({ timeout });
}

module.exports = { openInPageTab };

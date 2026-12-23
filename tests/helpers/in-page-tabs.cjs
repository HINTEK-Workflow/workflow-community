// Flikraden med Mer (2026-12-05, features/workflow/in-page-tabs.tsx): the tabs that do not fit stand under Mer, so a test
// opens a tab where it is – in the row, or under Mer (the menu is drawn in a portal, so it is looked for on the page).
// A page's parts in the sub-menu (2026-12-15): a part under Mer or Produktadministration is a row of the sub-menu,
// `menu-<the tab's test id>`, while the sub-menu's list is in sight; the page's own tab only when it is folded or the screen narrow.

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, (found) => `\\${found}`);

/** The visible one of a part's two controls: the sub-menu's row or the page's own tab. */
function partControl(page, tabTestId) {
  return page.locator(`[data-testid="menu-${tabTestId}"]:visible, [data-testid="${tabTestId}"]:visible`).first();
}

/** A part by its visible name: the sub-menu's row, or the page's own tab or link (`role`: "tab" or "link"). */
function partByName(page, name, role = "tab") {
  const exact = new RegExp(`^\\s*${escape(name)}\\s*$`);
  return page.locator('[data-testid="sub-menu"] :is(a, button):visible').filter({ hasText: exact })
    .or(page.getByRole(role, { name, exact: true }).locator("visible=true")).first();
}

/**
 * Opens the tab with the test id `tabTestId` in the row whose test id is `row`; `scope` is where the row is (the page or a part of it).
 * A tab may move while it is being pressed: a badge that arrives late (Ronder's count on a machine) widens the row and moves the last
 * tab under Mer. So each try is short, and a try that misses looks again for where the tab stands now (image-map, 2026-12-16).
 */
async function openInPageTab(page, tabTestId, { row = "maintenance-tabs", scope = page, timeout = 30_000 } = {}) {
  const inMenu = page.locator(`[data-testid="menu-${tabTestId}"]:visible`).first();
  const tab = scope.getByTestId(tabTestId);
  const more = scope.getByTestId(`${row}-more`);
  const deadline = Date.now() + timeout;
  for (;;) {
    const left = Math.max(1_000, deadline - Date.now());
    const step = Math.min(5_000, left);
    await inMenu.or(tab.locator("visible=true")).or(more.locator("visible=true")).first().waitFor({ timeout: left });
    try {
      if (await inMenu.count()) return await inMenu.click({ timeout: step });
      if (await tab.isVisible()) return await tab.click({ timeout: step });
      await more.click({ timeout: step });
      return await page.getByTestId(`${row}-more-menu`).getByTestId(tabTestId).click({ timeout: step });
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await page.keyboard.press("Escape").catch(() => undefined); // a Mer menu left open by the missed try
    }
  }
}

/**
 * Opens one of the project page's parts with its tab (2026-12-14, lib/workflow/project-tabs.ts): `oversikt`, `jobb`, `planering`,
 * `tid`, `ekonomi` or `logg`. Waits until that part is the one shown.
 */
async function openProjectPart(page, part, { timeout = 30_000 } = {}) {
  await openInPageTab(page, `project-tab-${part}`, { row: "project-tabs", timeout });
  await page.locator(`[data-testid="project-part"][data-part="${part}"]`).waitFor({ timeout });
}

/**
 * Opens one of the customer page's parts with its tab (2026-12-21, lib/workflow/customer-tabs.ts): `oversikt`, `uppgifter`,
 * `projekt`, `offerter`, `dokument` or `anlaggningar`. Waits for the read card first (its loading state has the same tabs).
 */
async function openCustomerPart(page, part, { timeout = 30_000 } = {}) {
  await page.getByTestId("customer-part").waitFor({ timeout });
  await openInPageTab(page, `customer-tab-${part}`, { row: "customer-tabs", timeout });
  await page.locator(`[data-testid="customer-part"][data-part="${part}"]`).waitFor({ timeout });
}

module.exports = { openCustomerPart, openInPageTab, openProjectPart, partControl, partByName };

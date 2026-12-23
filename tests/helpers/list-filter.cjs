// Browser test helper (CommonJS).
// Listans filter som menyer (components/list-filter-menu.tsx, 2026-12-22): a filter is a button that folds out a menu, or –
// where it does not fit beside the search – a group under Mer. These helpers choose and read a filter wherever it stands.
// `scope` is the page or a locator around the list; the menu itself opens in the page's portal.

/** Opens the filter's menu (its own button, else Mer) and returns the page the menu opened in. */
async function openFilter(scope, page, testId) {
  const own = scope.getByTestId(testId);
  if (await own.count()) await own.click();
  else await scope.locator("[data-filter-more]").first().click();
  await page.getByTestId(`${testId}-menu`).waitFor();
}

/** Chooses `value` in the filter `testId` (the option's value, as selectOption took it; "" is the first, "all"). */
async function chooseListFilter(scope, page, testId, value) {
  await openFilter(scope, page, testId);
  await page.getByTestId(`${testId}-menu`).locator(`[data-value="${value}"]`).click();
  await page.getByTestId(`${testId}-menu`).waitFor({ state: "detached" });
}

/** What the filter `testId` has chosen (the option's value). */
async function listFilterValue(scope, page, testId) {
  const own = scope.getByTestId(testId);
  if (await own.count()) return await own.getAttribute("data-value");
  await openFilter(scope, page, testId);
  const value = await page.getByTestId(`${testId}-menu`).locator("[role=menuitemradio][data-state=checked]").getAttribute("data-value");
  await page.keyboard.press("Escape");
  return value;
}

/** The texts of the filter `testId`'s choices, in order (as a select's options were read before 2026-12-22). */
async function listFilterLabels(scope, page, testId) {
  await openFilter(scope, page, testId);
  const labels = await page.getByTestId(`${testId}-menu`).locator("[data-value]").allTextContents();
  await page.keyboard.press("Escape");
  await page.getByTestId(`${testId}-menu`).waitFor({ state: "detached" });
  return labels.map((label) => label.trim());
}

module.exports = { chooseListFilter, listFilterLabels, listFilterValue };

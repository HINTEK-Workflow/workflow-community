// A list's status choice (components/list-filter-bar.tsx StatusChips): buttons on one row, and those that do not fit under Mer (
// 2026-12-21). In the app and in a dialog's own select it is a drop-down with the same label. Whichever is shown is used.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (name) => (name instanceof RegExp ? name : new RegExp(`^${escape(name)}`));

/** The shown control: the group of buttons (with Mer when some do not fit) or the drop-down. */
async function statusControl(page, label, { timeout = 30_000 } = {}) {
  const group = page.getByRole("group", { name: label, exact: true });
  const select = page.getByRole("combobox", { name: label, exact: true });
  await group.or(select).first().waitFor({ timeout });
  return (await group.isVisible()) ? { group, more: page.locator(`[data-chips-more="${label}"]`) } : { select };
}

const clean = (text) => text.replace(/\s+/g, " ").trim();

/** Presses the choice where it stands – in the row or under Mer – or only looks for it (`press: false`). False when it is not offered. */
async function findStatus(page, control, want, press) {
  if (control.select) {
    const value = await control.select.locator("option").evaluateAll((items, source) => {
      const test = new RegExp(source.pattern, source.flags);
      return items.find((item) => test.test(item.textContent.replace(/\s+/g, " ").trim()))?.value ?? null;
    }, { pattern: want.source, flags: want.flags });
    if (value === null) return false;
    if (press) await control.select.selectOption(value);
    return true;
  }
  const button = control.group.getByRole("button", { name: want }).first();
  if (await button.count()) { if (press) await button.click({ timeout: 5_000 }); return true; }
  if (!(await control.more.count())) return false;
  await control.more.click({ timeout: 5_000 });
  const menu = page.locator("[data-chips-more-menu]");
  await menu.waitFor({ timeout: 5_000 });
  const items = menu.getByRole("menuitem");
  const at = (await items.allTextContents()).findIndex((text) => want.test(clean(text)));
  if (at >= 0 && press) await items.nth(at).click({ timeout: 5_000 });
  else { await page.keyboard.press("Escape"); await menu.waitFor({ state: "detached", timeout: 5_000 }); }
  return at >= 0;
}

async function untilFound(page, label, name, press, timeout) {
  const end = Date.now() + timeout;
  const want = pattern(name);
  while (Date.now() < end) {
    const control = await statusControl(page, label, { timeout: Math.max(1, end - Date.now()) });
    // A chip may move under Mer as its count comes; a missed press looks again.
    if (await findStatus(page, control, want, press).catch(() => false)) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`The status choice ${want} was not offered under "${label}"`);
}

/** Waits until the choice named `name` (text, or the start of it) is offered, e.g. "Alla (14)". */
const waitForStatus = (page, label, name, { timeout = 30_000 } = {}) => untilFound(page, label, name, false, timeout);
/** Chooses the status named `name` (text, or the start of it), as a person does with what is shown. */
const chooseStatus = (page, label, name, { timeout = 30_000 } = {}) => untilFound(page, label, name, true, timeout);

module.exports = { chooseStatus, statusControl, waitForStatus };

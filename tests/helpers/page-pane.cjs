// A page beside the sub-menu (Inställningar, Mer, Produktadministration; 2026-12-13) scrolls in its own pane, every other page in the window.
/** Scrolls the page to `part` (0–1) of its height and answers where the free part of the page starts and how far it went. */
async function scrollPage(page, part) {
  return page.evaluate((share) => {
    const pane = [...document.querySelectorAll(".split-panes > .split-pane-content")].find((element) => getComputedStyle(element).overflowY === "auto" && element.clientHeight > 0);
    const element = pane ?? document.documentElement;
    element.scrollTop = element.scrollHeight * share;
    return { inPane: Boolean(pane), y: element.scrollTop, top: pane ? pane.getBoundingClientRect().top : 0 };
  }, part);
}
module.exports = { scrollPage };

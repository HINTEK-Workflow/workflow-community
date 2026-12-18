/**
 * Where a page scrolls (2026-12-14). Beside an open sub-menu the page has a pane of its own (.split-pane-content) and the window has
 * nothing to scroll; everywhere else it is the window. A page that moves itself asks here, so it works in both.
 */
function pagePane(): HTMLElement | null {
  const pane = document.querySelector<HTMLElement>(".split-panes > .split-pane-content");
  return pane && window.getComputedStyle(pane).overflowY === "auto" ? pane : null;
}

export function scrollPageToTop() {
  (pagePane() ?? window).scrollTo({ top: 0 });
}

/** Scrolls by what is missing: a place on the screen (`now`) ends at `wanted`, both counted from the window's top. */
export function scrollPagePlace(now: number, wanted: number) {
  const pane = pagePane();
  (pane ?? window).scrollTo({ top: Math.max(0, (pane ? pane.scrollTop : window.scrollY) + now - wanted), behavior: "smooth" });
}

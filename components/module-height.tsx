"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * #82 Kortens höjd i fasta steg (2026-12-20, with a picture of Översikten: "tanken är att korten skall ha fasta steg … behöver
 * inte ai kortet fylla ut resten. Den lägsta höjd som den kan ha är 1 nästa steg 1,5 och 2 osv … korten skall alltid linjera så, så
 * flera kort som är 1 modul blir totalt lika stort som det längsta som finns"). It replaces the rows of equal height of 2026-12-19.
 * - Every card beside another column of cards is as high as the smallest step its content fits in: 1, 1.5, 2, 2.5 … modules.
 * - A module is MODULE_HEIGHT, a small card such as Offerter on Översikten. The steps count the air between the cards, so two cards
 *   of 1 under each other are exactly as high as one card of 2, and the edges of the two columns meet on the whole modules.
 * - No card is stretched to fill the room beside a taller card: under the shorter column the page is simply empty.
 * - A folded card keeps its own low height, and in one column (a phone, a narrow pane) every card keeps its own height.
 */
/** One module, in CSS pixels. */
export const MODULE_HEIGHT = 184;

/** The height of a card of `steps` modules: the modules and the air between them (`gap`), so 1 + 1 makes 2. */
export const moduleHeight = (steps: number, gap = 0, unit = MODULE_HEIGHT) => steps * unit + (steps - 1) * gap;

/** The smallest step (1, 1.5, 2 …) a card of `height` fits in. */
export function moduleSteps(height: number, gap = 0, unit = MODULE_HEIGHT) {
  let steps = 1;
  while (moduleHeight(steps, gap, unit) < height - 0.5) steps += 0.5;
  return steps;
}

const shown = (element: HTMLElement) => element.offsetParent !== null && element.getBoundingClientRect().height > 0;
/** A folded card (Panel with `fold`, closed), also inside a wrapper of its own. */
const folded = (card: HTMLElement) => card.matches(":has(> [data-panel-fold-header]), :has(> :only-child > [data-panel-fold-header])");

/**
 * The cards of a column in order: a stack of cards inside it counts card by card – a grid or column with a gap and two cards or
 * more, or a part of a page that draws several cards under each other (Inloggning and Konton och sätt att logga in).
 */
function cardsOf(column: HTMLElement): HTMLElement[] {
  return [...column.children].flatMap((child) => {
    if (!(child instanceof HTMLElement) || !shown(child)) return [];
    const inner = [...child.children].filter((element): element is HTMLElement => element instanceof HTMLElement && shown(element));
    const style = window.getComputedStyle(child);
    const gapped = (style.display === "grid" || (style.display === "flex" && style.flexDirection === "column")) && parseFloat(style.rowGap) > 0;
    // Under each other, never beside each other: cards in a row of their own inside the column are one thing.
    const under = inner.every((element, index) => index === 0 || element.getBoundingClientRect().top >= inner[index - 1].getBoundingClientRect().bottom - 1);
    const stack = inner.length > 1 && under && !child.matches(".app-panel") && (gapped || inner.every((element) => element.matches(".app-panel") || element.querySelector(".app-panel") !== null));
    return stack ? cardsOf(child) : [child];
  });
}

/** Every pair of columns inside the grid: each card gets the height of its step, or its own in one column. */
function layout(root: HTMLElement) {
  for (const pair of root.querySelectorAll<HTMLElement>("[data-card-columns]")) {
    const columns = [...pair.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
    // Measure every card at its own height first (writes, then reads, then writes: one layout for the pair). A card that has its
    // step keeps its mark – and with it its display – and only lets its height go: taking the mark off and on again drew the
    // card's content anew, which the browser counted as content moving (N3 2026-12-21: back to Översikt, a shift of 0.15).
    const before = [...pair.querySelectorAll<HTMLElement>("[data-module-span]")];
    for (const card of before) card.style.setProperty("--module-row", "0px");
    const unmark = (card: HTMLElement) => { card.removeAttribute("data-module-span"); card.style.removeProperty("--module-row"); };
    const boxes = columns.map((column) => column.getBoundingClientRect());
    const twoColumns = columns.length === 2 && boxes[0].width > 0 && boxes[1].width > 0 && Math.abs(boxes[0].top - boxes[1].top) < 1 && boxes[0].left !== boxes[1].left;
    if (!twoColumns) { before.forEach(unmark); continue; }
    const cards = columns.map(cardsOf);
    const rects = cards.map((column) => column.map((card) => card.getBoundingClientRect()));
    const heights = rects.map((column) => column.map((rect) => rect.height));
    // The air between two cards of a column, as it stands on the screen (the page's --section-gap when no column has two).
    const stacked = rects.find((column) => column.length > 1);
    const gap = stacked ? Math.max(0, stacked[1].top - stacked[0].bottom) : Math.max(0, boxes[1].left - boxes[0].right);
    const wanted = new Map<HTMLElement, number>();
    cards.forEach((column, index) => column.forEach((card, at) => {
      if (folded(card)) return;
      const height = moduleHeight(moduleSteps(heights[index][at], gap), gap);
      if (height > heights[index][at] + 0.5) wanted.set(card, Math.ceil(height));
    }));
    for (const card of before) if (!wanted.has(card)) unmark(card);
    for (const [card, height] of wanted) {
      if (!card.hasAttribute("data-module-span")) card.setAttribute("data-module-span", "");
      card.style.setProperty("--module-row", `${height}px`);
    }
  }
}

/** Clears what the trial set, so the cards are as they were. */
function clear(root: HTMLElement) {
  for (const card of root.querySelectorAll<HTMLElement>("[data-module-span]")) { card.removeAttribute("data-module-span"); card.style.removeProperty("--module-row"); }
}

/**
 * The root of a CardColumns with `module`: lays its rows out in modules and again whenever a card changes (content read, a card
 * folded, a row added) or the window changes width. It measures each card at its own height, never the height it was given, so
 * it never feeds on itself.
 */
export function ModuleGrid({ className, testId, children }: { className?: string; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    const run = () => { window.cancelAnimationFrame(frame); frame = 0; layout(root); watch(); };
    // A resize is answered in the next frame: answering inside the observer would change the observed boxes again.
    const later = () => { if (!frame) frame = window.requestAnimationFrame(run); };
    const resize = new ResizeObserver(later);
    const watch = () => { resize.observe(root); for (const column of root.querySelectorAll<HTMLElement>("[data-card-columns] > *")) for (const card of cardsOf(column)) resize.observe(card); };
    // Content that changes inside a card (rows read, a fold opened) is answered before the next paint.
    const content = new MutationObserver(run);
    content.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "open", "aria-expanded", "data-state"] });
    run();
    return () => { window.cancelAnimationFrame(frame); resize.disconnect(); content.disconnect(); clear(root); };
  }, []);
  return <div ref={ref} className={className} data-testid={testId} data-module-grid="">{children}</div>;
}

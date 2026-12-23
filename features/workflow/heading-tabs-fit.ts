"use client";

import { useLayoutEffect, type RefObject } from "react";
import { headingTabsNeed, tabsInHeading } from "@/lib/workflow/heading-tabs";

/**
 * Flikar i rubrikraden (2026-12-16): whether a heading's tabs fit on its row beside the name and the buttons (the rule:
 * lib/workflow/heading-tabs.ts). Everything is measured at its own width – the name's text, each button, each whole tab – so the
 * answer is the same wherever the tabs stand at the moment, and the row never jumps back and forth (the first try, c6891061, read
 * the title's box, which grows when the tabs leave the row).
 */

const width = (element: Element) => element.getBoundingClientRect().width;

/** The name's own width: its text and icon, not the column it stands in. */
function contentWidth(element: Element | null): number {
  if (!element) return 0;
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

const CONTROL = "button, a, select, input, [role='button']";

/** The buttons' own widths in a row of buttons, also when they stand in a group or a slot of their own, with the row's gap between them. */
function controlsWidth(box: Element | null): number {
  if (!box) return 0;
  const widths: number[] = [];
  const walk = (parent: Element) => {
    for (const child of parent.children) {
      const style = getComputedStyle(child);
      if (style.display === "none" || style.position === "absolute" || style.position === "fixed") continue;
      if (style.display === "contents" || (!child.matches(CONTROL) && child.querySelector(CONTROL))) { walk(child); continue; }
      const own = width(child);
      if (own > 0) widths.push(own);
    }
  };
  walk(box);
  const gap = Number.parseFloat(getComputedStyle(box).columnGap) || 8;
  return widths.reduce((sum, item) => sum + item, 0) + Math.max(0, widths.length - 1) * gap;
}

/** A tab's whole width: what it has now and what its shortened name (…) hides. */
function wholeWidth(tab: Element): number {
  let hidden = 0;
  for (const part of tab.querySelectorAll<HTMLElement>(".truncate")) hidden += Math.max(0, part.scrollWidth - part.clientWidth);
  return width(tab) + hidden;
}

/** The tabs' whole widths and Mer's, read from the row's hidden copy when it has one (InPageTabs), else from the tabs themselves. */
function tabWidths(root: Element, beside: boolean): { tabs: number[]; more: number; extra: number } {
  const copy = root.querySelector("[data-tabs-measure]");
  const list = copy ?? root.querySelector("[role='tablist'], nav");
  let tabs: number[] = [];
  let more = 72;
  if (copy) {
    const items = [...copy.children];
    tabs = items.slice(0, -1).map(width);
    if (items.length) more = width(items[items.length - 1]);
  } else if (list) {
    tabs = [...list.children].filter((tab) => width(tab) > 0).map(wholeWidth);
  }
  // What stands beside the tabs in the row (Underhåll's Bildkarta button), with the row's gap.
  let extra = 0;
  if (beside) for (const child of root.children) {
    if (list && child.contains(list)) continue;
    const own = width(child);
    if (own > 0) extra += own + 12;
  }
  return { tabs, more, extra };
}

/** A tab's name without a count after it ("Uppgifter 3", "Öppna (3)"). */
const tabName = (tab: Element) => (tab.textContent ?? "").replace(/\s+/g, " ").replace(/\s*\(?\d+\)?$/, "").trim();
let measurer: CanvasRenderingContext2D | null = null;

/**
 * Flikarna står still (#80, 2026-12-17: "flikarna ca 29 px vid växling Arbetsordrar ↔ Uppgifter"): when the page's name is one of
 * its tabs' names (sister pages, each named as its tab), the name's column is as wide as the widest of those names would be, so the
 * tabs stand at the same place on each of the pages. 0 when the name is not one of the tabs (Inställningar's own tabs): as before.
 */
export function siblingTitleWidth(head: HTMLElement, tabs: Element | null): number {
  const title = head.querySelector<HTMLElement>(".page-title");
  if (!title || !tabs) return 0;
  const own = (title.textContent ?? "").replace(/\s+/g, " ").trim();
  const list = tabs.querySelector("[role='tablist'], nav");
  const names = list ? [...list.children].map(tabName).filter(Boolean) : [];
  if (!own || !names.includes(own)) return 0;
  measurer ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!measurer) return 0;
  const style = getComputedStyle(title);
  measurer.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const text = (value: string) => measurer!.measureText(value).width;
  const widest = Math.max(...names.map(text));
  return Math.ceil(contentWidth(title) + Math.max(0, widest - text(own))) + 1;
}

/** Whether `tabs` fit on the row of the heading `head`; `before` is where they stand now. */
export function tabsFitHeading(head: HTMLElement, tabs: Element, before: boolean, beside = false): boolean {
  const style = getComputedStyle(head);
  const inner = head.clientWidth - Number.parseFloat(style.paddingLeft || "0") - Number.parseFloat(style.paddingRight || "0");
  const { tabs: widths, more, extra } = tabWidths(tabs, beside);
  return tabsInHeading({
    width: inner,
    title: Math.max(contentWidth(head.querySelector(".page-title")), siblingTitleWidth(head, tabs)),
    actions: controlsWidth(head.querySelector(":scope > .page-actions")),
    need: headingTabsNeed(widths, more, extra),
    before,
  });
}

/**
 * The page heading's own tab row (PageHeader): marks the heading `data-tabs-below` when its tabs do not fit on the row, and the
 * stylesheet gives them a line of their own under it (app/globals.css). Only where the heading is one row (a grid, from 1024 px);
 * narrower the tabs already stand under it. Measured before the browser paints, so the page never shows the tabs in the wrong place.
 */
export function useTabsBelowHeading(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const head = ref.current;
    if (!head) return;
    let inHead = !head.hasAttribute("data-tabs-below");
    const measure = () => {
      // The name's own width, so the title's column never keeps more room than the name needs while the buttons wrap beside it
      // (Avvikelser beside the empty preview: four buttons in two rows next to a short name, app/globals.css).
      const title = Math.ceil(contentWidth(head.querySelector(".page-title"))) + 1;
      if (head.style.getPropertyValue("--page-title-w") !== `${title}px`) head.style.setProperty("--page-title-w", `${title}px`);
      const tabs = head.querySelector(":scope > [data-section-tabs-slot] > *");
      const span = siblingTitleWidth(head, tabs);
      const spanValue = span ? `${span}px` : "";
      if (head.style.getPropertyValue("--page-title-span") !== spanValue) {
        if (spanValue) head.style.setProperty("--page-title-span", spanValue); else head.style.removeProperty("--page-title-span");
      }
      const grid = getComputedStyle(head).display === "grid";
      const next = !tabs || !grid ? true : tabsFitHeading(head, tabs, inHead);
      // The tabs on the title's row: the sentence is the one after the heading, which scrolls away with the page (PageHeader).
      const onRow = Boolean(tabs) && grid && next;
      if (head.hasAttribute("data-tabs-row") !== onRow) head.toggleAttribute("data-tabs-row", onRow);
      if (next === inHead && head.hasAttribute("data-tabs-below") === !next) return;
      inHead = next;
      head.toggleAttribute("data-tabs-below", !next);
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(head);
    const actions = head.querySelector(":scope > .page-actions");
    if (actions) resize?.observe(actions);
    // The tab row arrives in its place after the heading (SectionTabsPlacement), and its tabs and the buttons may change.
    const changes = typeof MutationObserver === "undefined" ? null : new MutationObserver(measure);
    changes?.observe(head, { childList: true, subtree: true });
    return () => { resize?.disconnect(); changes?.disconnect(); };
  }, [ref]);
}

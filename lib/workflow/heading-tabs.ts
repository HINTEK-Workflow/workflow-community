import { TAB_GAP } from "@/lib/workflow/tabs-in-row";

/**
 * Flikar i rubrikraden (2026-12-16: "får knapparna och flikarna inte plats flyttar flikarna ner på en egen rad under rubriken").
 * From 1024 px a page's tabs stand on its heading's row, between the name and the buttons. Where the name and the buttons leave the
 * tabs too little room – all of them, or the first three and Mer when there are more – the tabs stand on a line of their own under the
 * heading instead. Every width here is the thing's own (the name's text, each button, each whole tab), never what the row gives it at
 * the moment, so where the tabs stand cannot change what is measured; and coming back up asks for a little more room than staying,
 * so a window at the very edge (a scrollbar that comes and goes) never makes the row jump back and forth.
 */

/** Between the three columns (column-gap 1rem twice) and the tabs' own margin before them (1.5rem), app/globals.css. */
export const HEADING_TABS_GAPS = 16 * 2 + 24;
/** What the tabs must win over the room they need before they move back up from their own line. */
export const HEADING_TABS_HYSTERESIS = 32;
/** How many tabs stand in the heading at the least, with Mer, before the row moves down. */
export const HEADING_TABS_LEAST = 3;

/** The room the tabs need on the heading's row: every tab, or the first few and Mer when there are more. `extra`: what stands beside the tabs. */
export function headingTabsNeed(tabs: readonly number[], more: number, extra = 0): number {
  if (!tabs.length) return extra;
  const span = (widths: readonly number[]) => widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * TAB_GAP;
  const all = span(tabs);
  const least = tabs.length > HEADING_TABS_LEAST ? span(tabs.slice(0, HEADING_TABS_LEAST)) + TAB_GAP + more : all;
  return Math.min(all, least) + extra;
}

/** Whether the tabs stand on the heading's row. `before`: where they stand now (true at first). */
export function tabsInHeading({ width, title, actions, need, before }: { width: number; title: number; actions: number; need: number; before: boolean }): boolean {
  const room = width - title - actions - HEADING_TABS_GAPS;
  return room >= need + (before ? 0 : HEADING_TABS_HYSTERESIS);
}

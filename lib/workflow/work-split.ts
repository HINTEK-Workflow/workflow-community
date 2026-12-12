import { splitDetailHref } from "@/lib/workflow/app-feel";

/**
 * Arbetsordern bredvid listan (beslut 2026-12-11; features/workflow/work-order-split.tsx): the rules without the screen –
 * when there is room for the pane, how wide it is, which addresses open in it and how the list's rows are drawn beside it.
 */

/** The list's own width from which an order opens beside it: room for the list's narrow rows and the pane (a 1280 px window with the menu out). */
export const WORK_SPLIT_MIN_WIDTH = 900;
/** The pane's width: 36 % of the room, between 24 and 36 rem (features/workflow/work-order-views.css draws the same). */
export const workSplitPaneWidth = (room: number) => Math.min(576, Math.max(384, room * 0.36));

/** The id of the work order an address opens, or null for anything else (another kind of job, a new order). */
export function workOrderIdOf(href: string | null | undefined): string | null {
  const detail = splitDetailHref("work_orders", href);
  if (!detail) return null;
  const params = new URL(detail, "http://local").searchParams;
  return params.get("taskType") === "WORK_ORDER" ? params.get("taskId") : null;
}

/**
 * How the rows of a list are drawn when the list has only a part of the window (an order open beside it): "wide" as the
 * window says, "medium" as on a tablet (no Kund, Ansvarig and Datum columns), "narrow" as on a phone (status and progress
 * under the title).
 */
export type WorkSplitRows = "wide" | "medium" | "narrow";

const DROPPED: Record<WorkSplitRows, RegExp | null> = { wide: null, medium: /^(xl|2xl|3xl):/, narrow: /^(md|lg|xl|2xl|3xl):/ };
/**
 * Class names without the variants of screens wider than the list's column: the rows' layouts follow the window's width
 * (md:, xl:), and beside an open order the list has only a part of it – the rows then take the layout of a narrower window.
 */
export function rowClasses(classes: string, rows: WorkSplitRows) {
  const dropped = DROPPED[rows];
  return dropped ? classes.split(/\s+/).filter((name) => name && !dropped.test(name)).join(" ") : classes;
}
/** The rows' layout for a list column of `width` pixels: the widest needs the room of a 1280 px window, the tablet's of a 1024 px one. */
export const splitRowsFor = (width: number): WorkSplitRows => width >= 960 ? "wide" : width >= 760 ? "medium" : "narrow";

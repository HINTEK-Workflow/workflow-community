import { splitDetailHref } from "@/lib/workflow/app-feel";

/**
 * Lista med förhandsvisning (beslut 2026-12-11; components/list-split.tsx): the rules without the screen –
 * when there is room for the pane, how wide it is, which addresses open in it and how the list's rows are drawn beside it.
 */

/**
 * Förhandsvisning när platsen inte räcker (2026-12-18: "finns inget utrymme kvar bör ju sidans innehåll prioriteras, menyn
 * fällas ihop eller minska till att börja med och förhandsvisningen minska"). The list keeps WORK_SPLIT_LIST_MIN: its rows as on a
 * phone, its search and its view buttons. When the standard pane leaves it less, the menus first go to their narrowest
 * (WORK_SPLIT_MENU_MIN, for as long as the pane is open; what the person chose is kept), then the pane narrows to
 * WORK_SPLIT_PANE_MIN; with less room still, a press opens the thing's page as on a narrow screen.
 */
export const WORK_SPLIT_LIST_MIN = 420;
export const WORK_SPLIT_PANE_MIN = 320;
/** The list column's own margins beside the pane: the page's on the left and the room before the pane's line. */
export const WORK_SPLIT_GAP = 48;
/** The menus' width while they make room for the pane (lib/workflow/sub-menu-width.ts: both menus' least). */
export const WORK_SPLIT_MENU_MIN = 200;
/** The list's own width from which a thing opens beside it. */
export const WORK_SPLIT_MIN_WIDTH = WORK_SPLIT_LIST_MIN + WORK_SPLIT_PANE_MIN + WORK_SPLIT_GAP;
/** The pane's standard width: 36 % of the room, between 24 and 36 rem. */
const standardPane = (room: number) => Math.min(576, Math.max(384, room * 0.36));
/** The pane's width: the standard, narrowed (never under WORK_SPLIT_PANE_MIN) so the list keeps its least (components/list-split.css). */
export const workSplitPaneWidth = (room: number) => Math.round(Math.max(WORK_SPLIT_PANE_MIN, Math.min(standardPane(room), room - WORK_SPLIT_GAP - WORK_SPLIT_LIST_MIN)));
/** The standard pane would leave the list less than its least: the menus make room first. */
export const workSplitNeedsMenus = (room: number) => room - WORK_SPLIT_GAP - standardPane(room) < WORK_SPLIT_LIST_MIN;
/** What the menus can give: each one's width over WORK_SPLIT_MENU_MIN (0 for a folded menu, a drawer or no sub-menu). */
export const workSplitMenuSlack = (mainMenu: number, subMenu: number) => Math.max(0, mainMenu - WORK_SPLIT_MENU_MIN) + Math.max(0, subMenu - WORK_SPLIT_MENU_MIN);

/** The layout beside a list of `room` pixels (its own width, the menus at their chosen widths) when the menus can give `slack`. */
export function workSplitLayout(room: number, slack: number) {
  const squeeze = workSplitNeedsMenus(room) && slack > 0;
  const usable = room + (squeeze ? slack : 0);
  const fits = usable >= WORK_SPLIT_MIN_WIDTH;
  const pane = workSplitPaneWidth(usable);
  return { fits, squeeze: fits && squeeze, pane, list: usable - pane - WORK_SPLIT_GAP };
}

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
/**
 * The rows' layout without the pane (2026-12-18): as the window says, unless a wide menu leaves the list less than that
 * layout needs – under 600 px as on a phone, and in a window wide enough for the widest rows (1280 px, xl:) under 900 px as on a tablet.
 */
export function listRowsFor(room: number, windowWidth: number): WorkSplitRows {
  if (room <= 0) return "wide";
  if (room < 600) return "narrow";
  return windowWidth >= 1280 && room < 900 ? "medium" : "wide";
}
/**
 * The rows' layout for a list column of `width` pixels beside the pane. All eight columns and the box for Markera flera leave the name
 * under 150 px in a list of 1060 px (a 1920 px window, 2026-12-21), so the widest layout starts at 1160; under that kund, ansvarig
 * and datum stand under the name and the name has the room.
 */
export const splitRowsFor = (width: number): WorkSplitRows => width >= 1160 ? "wide" : width >= 760 ? "medium" : "narrow";

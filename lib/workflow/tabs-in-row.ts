/** The gap between the tabs (gap-1). */
export const TAB_GAP = 4;

/**
 * Which tabs stand in the row and which go under Mer (2026-12-05, "ikonerna får inte rum, gör den menyraden på ett annat
 * sätt", features/workflow/in-page-tabs.tsx): the tabs keep their whole names; as many as fit stand in order, the rest go under
 * Mer at the end. The open tab always stands in the row – if it would fall under Mer it takes a place instead. `widths` are the
 * tabs' own widths, `room` the row's, `more` Mer's. Returns the indexes in the row, in order; the rest go under Mer.
 */
export function tabsInRow(widths: readonly number[], room: number, more: number, current: number, alwaysMore = false): number[] {
  const all = widths.map((_, index) => index);
  const span = (indexes: readonly number[]) => indexes.reduce((sum, index) => sum + widths[index], 0) + Math.max(0, indexes.length - 1) * TAB_GAP;
  // `alwaysMore`: Mer stands anyway (it holds the list's filters that did not fit, 2026-12-22), so the tabs share the row with it.
  if (span(all) <= (alwaysMore ? room - more - TAB_GAP : room)) return all;
  const left = room - more - TAB_GAP;
  // The open tab first, so its place is kept; then the others in order while they fit.
  const shown: number[] = current >= 0 && current < widths.length ? [current] : [];
  for (const index of all) {
    if (index === current) continue;
    if (span([...shown, index]) <= left) shown.push(index); else break;
  }
  return shown.sort((a, b) => a - b);
}

/** A tab with a count (Arbetsordrar, Ronder): only the name while the count is on its way (`null`), then "Ronder (3)". */
export function countedTabLabel(name: string, count: number | null): string {
  return count === null ? name : `${name} (${count})`;
}

/** The name such a tab is measured with: while the count is on its way it keeps room for one digit, so the row does not move when it comes. */
export function countedTabMeasure(name: string, count: number | null): string {
  return countedTabLabel(name, count ?? 0);
}

/** Whether the tabs all fit in `room` without Mer. */
export function tabsFit(widths: readonly number[], room: number): boolean {
  return widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * TAB_GAP <= room;
}

/** The space between the parts of a list's search line (gap-2). */
export const LINE_GAP = 8;
/** The search keeps at least this much (px) before the filters stand beside it, and before the views lose their names. */
export const SEARCH_MIN = 240;
export type ViewsMode = "named" | "icons" | "stacked";
/** Below this the search is too short beside icons, and the views take a line of their own. */
const SEARCH_SHORTEST = 160;

/**
 * Where the parts of the search's line go (pure, for MenuFilterRow): `line` is the line's width, `named` and `icons` the views'
 * widths with names and as icons (0 = no views). The views keep their names while the search keeps SEARCH_MIN beside them; then
 * icons while it keeps SEARCH_SHORTEST; else they stack. The filters stand beside the search all or none (`fit`, 2026-12-23):
 * as soon as one of them has no room, every filter and the sort go under the list's one Mer together.
 */
export function placeLine({ line, named, icons, widths, search }: { line: number; named: number; icons: number; widths: readonly number[]; search: boolean }): { fit: boolean; mode: ViewsMode } {
  const beside = (views: number) => views ? line - views - LINE_GAP : line;
  const mode: ViewsMode = !named || beside(named) >= SEARCH_MIN ? "named" : beside(icons) >= SEARCH_SHORTEST ? "icons" : "stacked";
  const left = mode === "named" ? beside(named) : mode === "icons" ? beside(icons) : line;
  const room = left - (search ? Math.min(SEARCH_MIN, left) : 0);
  return { fit: widths.reduce((sum, width) => sum + LINE_GAP + width, 0) <= room, mode };
}

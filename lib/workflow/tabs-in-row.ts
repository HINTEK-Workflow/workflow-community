/** The gap between the tabs (gap-1). */
export const TAB_GAP = 4;

/**
 * Which tabs stand in the row and which go under Mer (2026-12-05, "ikonerna får inte rum, gör den menyraden på ett annat
 * sätt", features/workflow/in-page-tabs.tsx): the tabs keep their whole names; as many as fit stand in order, the rest go under
 * Mer at the end. The open tab always stands in the row – if it would fall under Mer it takes a place instead. `widths` are the
 * tabs' own widths, `room` the row's, `more` Mer's. Returns the indexes in the row, in order; the rest go under Mer.
 */
export function tabsInRow(widths: readonly number[], room: number, more: number, current: number): number[] {
  const all = widths.map((_, index) => index);
  const span = (indexes: readonly number[]) => indexes.reduce((sum, index) => sum + widths[index], 0) + Math.max(0, indexes.length - 1) * TAB_GAP;
  if (span(all) <= room) return all;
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

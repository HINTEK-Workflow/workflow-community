/** The gap between the tab pills (gap-1.5). */
export const PILL_GAP = 6;

/**
 * Which tabs stand in the row and which go under Mer (2026-12-05, "ikonerna får inte rum, gör den menyraden på ett annat
 * sätt", features/workflow/in-page-tabs.tsx): the pills keep their whole names; as many as fit stand in order, the rest go under
 * Mer at the end. The open tab always stands in the row – if it would fall under Mer it takes a place instead. `widths` are the
 * pills' own widths, `room` the row's, `more` the Mer pill's. Returns the indexes in the row, in order; the rest go under Mer.
 */
export function tabsInRow(widths: readonly number[], room: number, more: number, current: number): number[] {
  const all = widths.map((_, index) => index);
  const span = (indexes: readonly number[]) => indexes.reduce((sum, index) => sum + widths[index], 0) + Math.max(0, indexes.length - 1) * PILL_GAP;
  if (span(all) <= room) return all;
  const left = room - more - PILL_GAP;
  // The open tab first, so its place is kept; then the others in order while they fit.
  const shown: number[] = current >= 0 && current < widths.length ? [current] : [];
  for (const index of all) {
    if (index === current) continue;
    if (span([...shown, index]) <= left) shown.push(index); else break;
  }
  return shown.sort((a, b) => a - b);
}

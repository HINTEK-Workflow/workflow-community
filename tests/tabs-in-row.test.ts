import assert from "node:assert/strict";
import test from "node:test";
import { countedTabLabel, countedTabMeasure, LINE_GAP, placeLine, SEARCH_MIN, TAB_GAP, tabsFit, tabsInRow } from "../lib/workflow/tabs-in-row";

// Flikraden med Mer (2026-12-05): whole names, as many as fit, the rest under Mer; the open tab always in the row.

const widths = [100, 100, 100, 100, 100];
const span = (count: number) => count * 100 + (count - 1) * TAB_GAP;

test("every tab stands when they all fit, with no Mer", () => {
  assert.deepEqual(tabsInRow(widths, span(5), 70, 0), [0, 1, 2, 3, 4]);
});

test("those that do not fit go under Mer, in order", () => {
  // Room for three tabs and Mer.
  const room = span(3) + TAB_GAP + 70;
  assert.deepEqual(tabsInRow(widths, room, 70, 0), [0, 1, 2]);
  assert.deepEqual(tabsInRow(widths, room - 1, 70, 0), [0, 1], "one pixel short: one tab fewer");
});

test("the open tab is always in the row, even when it would fall under Mer", () => {
  const room = span(3) + TAB_GAP + 70;
  assert.deepEqual(tabsInRow(widths, room, 70, 4), [0, 1, 4]);
  assert.deepEqual(tabsInRow(widths, 10, 70, 3), [3], "too narrow for anything: still the open one");
  assert.deepEqual(tabsInRow(widths, 10, 70, -1), [], "no open tab known");
});

test("a count on its way keeps its room: the measured name is the same before and after a one-digit count comes (Bildkarta, 2026-12-16)", () => {
  assert.equal(countedTabLabel("Ronder", null), "Ronder");
  assert.equal(countedTabMeasure("Ronder", null), "Ronder (0)");
  for (let count = 0; count <= 9; count += 1) {
    assert.equal(countedTabLabel("Ronder", count), `Ronder (${count})`);
    assert.equal(countedTabMeasure("Ronder", count).length, countedTabMeasure("Ronder", null).length);
  }
  assert.equal(countedTabMeasure("Arbetsordrar", 12), "Arbetsordrar (12)");
});
// Mer tar alla filter (2026-12-23): when the chips need Mer the list's filters go under it too, all at once.
test("the chips say whether they fit without Mer", () => {
  assert.equal(tabsFit(widths, span(5)), true);
  assert.equal(tabsFit(widths, span(5) - 1), false, "one pixel short: the chips need Mer");
  assert.equal(tabsFit([], 0), true, "no chips need no room");
});

test("Mer that stands anyway (the list's filters under it) takes its room from the tabs", () => {
  const room = span(5);
  assert.deepEqual(tabsInRow(widths, room, 70, 0), [0, 1, 2, 3, 4]);
  assert.deepEqual(tabsInRow(widths, room, 70, 0, true), [0, 1, 2, 3], "one tab goes under Mer to give Mer its place");
  assert.deepEqual(tabsInRow(widths, room + TAB_GAP + 70, 70, 0, true), [0, 1, 2, 3, 4], "room for all and Mer");
});

// Sökraden i alla bredder (2026-12-22, "se till att knappar och fält hamnar på ett snyggt sätt"): the filters go under Mer first,
// all at once (2026-12-23), then the views lose their names, and only on a phone do the views take a line of their own.
test("the search line: named views, then icons, then stacked; the filters stand all or none", () => {
  const base = { named: 200, icons: 80, widths: [100, 100], search: true };
  const wide = SEARCH_MIN + 2 * (100 + LINE_GAP) + LINE_GAP + 200;
  assert.deepEqual(placeLine({ ...base, line: wide }), { fit: true, mode: "named" });
  assert.deepEqual(placeLine({ ...base, line: wide - 1 }), { fit: false, mode: "named" }, "one filter short: all of them go under Mer, before the views lose their names");
  assert.deepEqual(placeLine({ ...base, line: SEARCH_MIN + LINE_GAP + 200 }), { fit: false, mode: "named" });
  assert.equal(placeLine({ ...base, line: SEARCH_MIN + LINE_GAP + 199 }).mode, "icons", "then the views show icons alone");
  assert.equal(placeLine({ ...base, line: 160 + LINE_GAP + 80 }).mode, "icons");
  assert.equal(placeLine({ ...base, line: 160 + LINE_GAP + 79 }).mode, "stacked", "only a phone stacks the views under the search");
  assert.equal(placeLine({ ...base, named: 0, icons: 0, line: 300 }).mode, "named", "a list without views keeps one line");
});

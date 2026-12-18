import assert from "node:assert/strict";
import test from "node:test";
import { countedTabLabel, countedTabMeasure, TAB_GAP, tabsInRow } from "../lib/workflow/tabs-in-row";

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
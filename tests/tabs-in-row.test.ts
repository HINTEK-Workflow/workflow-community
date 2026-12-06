import assert from "node:assert/strict";
import test from "node:test";
import { PILL_GAP, tabsInRow } from "../lib/workflow/tabs-in-row";

// Flikraden med Mer (2026-12-05): whole names, as many as fit, the rest under Mer; the open tab always in the row.

const widths = [100, 100, 100, 100, 100];
const span = (count: number) => count * 100 + (count - 1) * PILL_GAP;

test("every tab stands when they all fit, with no Mer", () => {
  assert.deepEqual(tabsInRow(widths, span(5), 70, 0), [0, 1, 2, 3, 4]);
});

test("those that do not fit go under Mer, in order", () => {
  // Room for three pills and Mer.
  const room = span(3) + PILL_GAP + 70;
  assert.deepEqual(tabsInRow(widths, room, 70, 0), [0, 1, 2]);
  assert.deepEqual(tabsInRow(widths, room - 1, 70, 0), [0, 1], "one pixel short: one tab fewer");
});

test("the open tab is always in the row, even when it would fall under Mer", () => {
  const room = span(3) + PILL_GAP + 70;
  assert.deepEqual(tabsInRow(widths, room, 70, 4), [0, 1, 4]);
  assert.deepEqual(tabsInRow(widths, 10, 70, 3), [3], "too narrow for anything: still the open one");
  assert.deepEqual(tabsInRow(widths, 10, 70, -1), [], "no open tab known");
});

import assert from "node:assert/strict";
import test from "node:test";
import { HEADING_TABS_GAPS, HEADING_TABS_HYSTERESIS, headingTabsNeed, tabsInHeading } from "../lib/workflow/heading-tabs";
import { TAB_GAP } from "../lib/workflow/tabs-in-row";

// Flikar i rubrikraden (2026-12-16): the tabs leave the heading's row when the name and the buttons leave them too little room.

test("a short row needs all its tabs; a long one its first three and Mer", () => {
  assert.equal(headingTabsNeed([100, 100], 70), 200 + TAB_GAP);
  assert.equal(headingTabsNeed([100, 100, 100, 100, 100], 70), 300 + 3 * TAB_GAP + 70);
  assert.equal(headingTabsNeed([50, 50, 50, 50], 300), 200 + 3 * TAB_GAP, "all of them, when that is less than three and Mer");
  assert.equal(headingTabsNeed([100], 70, 40), 140, "what stands beside the tabs counts");
});

test("the tabs stand on the row while they fit, and under it when they do not", () => {
  const need = 300;
  const width = 1000;
  const fits = width - HEADING_TABS_GAPS - need;
  assert.equal(tabsInHeading({ width, title: 200, actions: fits - 200, need, before: true }), true);
  assert.equal(tabsInHeading({ width, title: 200, actions: fits - 199, need, before: true }), false, "one pixel short: under the heading");
});

test("coming back up asks for more room than staying, so the row never jumps at the edge", () => {
  const need = 300;
  const width = 1000;
  const fits = width - HEADING_TABS_GAPS - need;
  assert.equal(tabsInHeading({ width, title: 0, actions: fits, need, before: false }), false);
  assert.equal(tabsInHeading({ width, title: 0, actions: fits - HEADING_TABS_HYSTERESIS, need, before: false }), true);
  // A scrollbar that comes when the tabs move down (the row 15 px narrower) does not bring them back up.
  assert.equal(tabsInHeading({ width: width - 15, title: 0, actions: fits - 10, need, before: false }), false);
});

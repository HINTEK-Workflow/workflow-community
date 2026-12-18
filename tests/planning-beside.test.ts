import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Planering (2026-12-14): Att boka beside the calendar when the calendar's own block has the room, folded under it otherwise.
test("Att boka stands beside the calendar by the block's own width, with one card in one place in the tree", () => {
  const beside = readFileSync("features/workflow/calendar-beside.tsx", "utf8");
  assert.match(beside, /element\.clientWidth >= CALENDAR_BESIDE_MIN/, "the container is measured");
  assert.doesNotMatch(beside, /window\.innerWidth|matchMedia/, "never the window");
  assert.match(beside, /useLayoutEffect/, "decided before the first paint, so nothing jumps");
  const page = readFileSync("features/kfid/workflow-projects.tsx", "utf8");
  assert.equal(page.match(/<PlanningToBook /g)?.length, 1, "one card, the same state in both places");
  assert.match(page, /collapsible=\{!beside\} defaultCollapsed foldKey="planning-to-book"/);
});

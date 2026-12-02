import assert from "node:assert/strict";
import test from "node:test";
import { jobHasUnsavedChange } from "../lib/workflow/new-job-change";

// What the editor's fields did while a new round protocol opened on a phone (Starta rond, 2026-11-30), as logged in the demo:
// the blank start, the work order's customer and place filled in, the form arriving and the task starting over, the work
// order's customer and place (and the place's name in the protocol) filled in again. Nothing of it was the person's.
const OPENING_ROUND = [
  { step: "blank start", differs: false },
  { step: "the work order's customer and place", differs: true },
  { step: "the form arrives, the task starts over", differs: false },
  { step: "the work order's customer and place again, the place's name in the protocol", differs: true },
];

test("Rond på telefon: what a new job fills in by itself while it opens is no change, so nothing asks", () => {
  const active = OPENING_ROUND.map(({ differs }) => jobHasUnsavedChange({ saved: false, touched: false, differs }));
  assert.deepEqual(active, [false, false, false, false]);
  // The cause: the unsaved guard switched on, off and on again within a few tenths of a second, and the phone's back guard
  // took its own step off its history entry for the person's Bakåt ("Kasta ändringarna?" before anything was done).
  const flips = active.slice(1).filter((on, index) => on !== active[index]).length;
  assert.equal(flips, 0, "the guard never switches while a new job opens");
});

test("Rond på telefon: what the person has typed, picked or tapped is still asked about", () => {
  assert.equal(jobHasUnsavedChange({ saved: false, touched: true, differs: true }), true);
  // Touched, but everything is as it started: nothing to throw away.
  assert.equal(jobHasUnsavedChange({ saved: false, touched: true, differs: false }), false);
});

test("Rond på telefon: a saved job's every difference from what was saved is a change", () => {
  assert.equal(jobHasUnsavedChange({ saved: true, touched: false, differs: true }), true);
  assert.equal(jobHasUnsavedChange({ saved: true, touched: false, differs: false }), false);
});

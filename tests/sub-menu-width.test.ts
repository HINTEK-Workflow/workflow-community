import assert from "node:assert/strict";
import test from "node:test";
import { FOLD_AT, MAIN_MENU_WIDTH, MENU_WIDTH, clampMainMenuWidth, clampMenuWidth, foldsAt, grownMenuWidth, parseMenuWidth } from "../lib/workflow/sub-menu-width";

test("The sub-menu grows with its names up to a limit, and never shrinks by itself", () => {
  assert.equal(grownMenuWidth(320, 0, 1920), 320);
  assert.equal(grownMenuWidth(320, 40, 1920), 361);
  assert.equal(grownMenuWidth(320, 900, 1920), MENU_WIDTH.textMax, "a very long name is cut with …");
  assert.equal(grownMenuWidth(600, 900, 1920), 600, "an already wider menu stays");
  assert.ok(grownMenuWidth(320, 900, 800) <= 440, "the page keeps its room (55 %)");
});

test("A dragged width stays inside the limits, and a strange stored value is no choice", () => {
  assert.equal(clampMenuWidth(10, 1920), MENU_WIDTH.min);
  assert.equal(clampMenuWidth(5000, 1920), MENU_WIDTH.max);
  assert.equal(clampMenuWidth(500, 1920), 500);
  assert.equal(parseMenuWidth("400"), 400);
  for (const raw of [null, "", "abc", "-5", "99999"]) assert.equal(parseMenuWidth(raw), null);
});

test("Both menus can be dragged wider than before, and narrower than FOLD_AT they fold (2026-12-15)", () => {
  assert.ok(MENU_WIDTH.max > 640 && MENU_WIDTH.min < 240, "the sub-menu's range is wider");
  assert.equal(clampMainMenuWidth(10, 1920), MAIN_MENU_WIDTH.min);
  assert.equal(clampMainMenuWidth(5000, 1920), MAIN_MENU_WIDTH.max);
  assert.ok(clampMainMenuWidth(5000, 1100) <= 440, "the page keeps its room (40 %)");
  assert.equal(foldsAt(FOLD_AT - 1), true);
  assert.equal(foldsAt(FOLD_AT), false);
  assert.ok(FOLD_AT < Math.min(MENU_WIDTH.min, MAIN_MENU_WIDTH.min), "a width the person can keep never folds");
  assert.equal(parseMenuWidth("300", MAIN_MENU_WIDTH), 300);
  assert.equal(parseMenuWidth("600", MAIN_MENU_WIDTH), null);
});

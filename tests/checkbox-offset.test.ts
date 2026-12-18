import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CHECKBOX_TEXT_SIZES, MANROPE_METRICS, checkboxOffset, checkboxOffsetFor, opticalMiddleBelowLineMiddle } from "../lib/ui/checkbox-offset";

// Kryssruta + text linjerar (2026-12-03): the box's middle meets the optical middle of the first text line.

test("kryssrutan: förskjutningen för textstorlekarna (xs 1 px, sm 3 px, base 5 px för rutan på 16 px)", () => {
  assert.equal(checkboxOffsetFor("xs"), 1);
  assert.equal(checkboxOffsetFor("sm"), 3);
  assert.equal(checkboxOffsetFor("base"), 5);
  assert.deepEqual(Object.fromEntries(Object.entries(CHECKBOX_TEXT_SIZES).map(([key, size]) => [key, [size.fontSize, size.lineHeight]])), { xs: [12, 16], sm: [14, 20], base: [16, 24] });
});

test("kryssrutan: Manropes optiska mitt ligger 0,068 em under radens mitt", () => {
  assert.ok(Math.abs(opticalMiddleBelowLineMiddle(14) - 0.952) < 1e-9);
  assert.ok(Math.abs(opticalMiddleBelowLineMiddle(100) - 6.8) < 1e-9);
  // The middle of the box (offset + 8) lands within half a pixel of the optical middle for every size.
  for (const { fontSize, lineHeight } of Object.values(CHECKBOX_TEXT_SIZES)) {
    const optical = lineHeight / 2 + opticalMiddleBelowLineMiddle(fontSize);
    assert.ok(Math.abs(checkboxOffset(fontSize, lineHeight) + 8 - optical) <= 0.5, `${fontSize}/${lineHeight}`);
  }
});

test("kryssrutan: större ruta, högre rad och en ruta högre än raden", () => {
  assert.equal(checkboxOffset(14, 20, 20), 1);
  assert.equal(checkboxOffset(14, 24), 5);
  assert.equal(checkboxOffset(12, 12, 20), 0, "never moved up past the top of the row");
});

test("kryssrutan: måtten är Manropes, samma som next/font använder", () => {
  const table = JSON.parse(readFileSync(require.resolve("next/dist/server/capsize-font-metrics.json"), "utf8")) as Record<string, { unitsPerEm: number; ascent: number; descent: number; capHeight: number; xHeight: number }>;
  const manrope = table.manrope;
  assert.ok(manrope, "Manrope is in next's table");
  assert.deepEqual({ unitsPerEm: manrope.unitsPerEm, ascent: manrope.ascent, descent: -manrope.descent, capHeight: manrope.capHeight, xHeight: manrope.xHeight }, { ...MANROPE_METRICS });
  assert.match(readFileSync("app/layout.tsx", "utf8"), /Manrope\(/, "the app's text font is still Manrope");
});

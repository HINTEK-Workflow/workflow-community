import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canvasPixels, MAX_CANVAS_PIXELS, MAX_PIXEL_RATIO, pagePixelRatio } from "../lib/pdf-templates/page-pixels";

/**
 * 2026-12-03: the preview in PDF-mallar was blurry – the page was drawn for the column's width but shown inside a 1 px border,
 * at most twice the screen's pixels, and never again after a zoom. Now one bitmap pixel is one device pixel of the canvas's own box.
 */
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the pixel ratio is the screen's own, up to 4 (a 3x phone and browser zoom are no longer cut to 2)", () => {
  assert.equal(pagePixelRatio(1), 1);
  assert.equal(pagePixelRatio(2.625), 2.625);
  assert.equal(pagePixelRatio(3), 3);
  assert.equal(pagePixelRatio(6), MAX_PIXEL_RATIO);
  assert.equal(pagePixelRatio(0.5), 0.5, "zoomed out: fewer pixels, still one per device pixel");
  assert.equal(pagePixelRatio(undefined), 1);
  assert.equal(pagePixelRatio(Number.NaN), 1);
});

test("the canvas: whole pixels from the box it fills, and a CSS size that maps them one to one", () => {
  // The page box inside its border (a 600 px column with a 1 px border on each side is 598 px).
  const sharp = canvasPixels({ width: 598, height: 845.7 }, 1.5);
  assert.deepEqual([sharp.width, sharp.height], [897, 1269]);
  assert.equal(sharp.cssWidth * 1.5, sharp.width, "no scaling between the bitmap and the screen");
  assert.equal(sharp.cssHeight * 1.5, sharp.height);
  const phone = canvasPixels({ width: 342.4, height: 484.2 }, 3);
  assert.equal(phone.width, Math.round(342.4 * 3));
  assert.ok(Math.abs(phone.cssWidth - 342.4) < 1 / 3, "within one device pixel of the box");
  // A box too large for a phone's canvas gets fewer pixels instead of a blank page.
  const huge = canvasPixels({ width: 2000, height: 2828 }, 4);
  assert.ok(huge.width * huge.height <= MAX_CANVAS_PIXELS * 1.001);
  assert.ok(Math.abs(huge.cssWidth - 2000) < 1, "the same size on the screen");
  assert.deepEqual([canvasPixels({ width: 0, height: 0 }, 2).width, canvasPixels({ width: 0, height: 0 }, 2).height], [1, 1]);
});

test("the editor and the board card draw with the box, the ratio and a redraw when it changes; only pages near the window", () => {
  const editor = source("features/pdf-templates/pdf-page-canvas.tsx");
  assert.doesNotMatch(editor, /Math\.min\(2, window\.devicePixelRatio/, "no cap at 2");
  assert.match(editor, /canvasPixels\(box, ratio\)/);
  assert.match(editor, /innerBox\(visible\?\.parentElement/, "the box inside the page's border, not the column");
  assert.match(editor, /visible\.style\.width = `\$\{pixels\.cssWidth\}px`/, "the canvas's CSS size is set exactly");
  assert.match(editor, /matchMedia\(`\(resolution: \$\{window\.devicePixelRatio \|\| 1\}dppx\)`\)/, "a new pixel ratio is noticed");
  assert.match(editor, /\[data, width, ratio\]\)/, "and the pages are drawn again");
  assert.match(editor, /near\.current\.has\(index\)/, "only pages near the window are drawn");
  const card = source("features/boards/cards/file.tsx");
  assert.doesNotMatch(card, /Math\.min\(2, window\.devicePixelRatio/);
  assert.match(card, /usePagePixelRatio\(\)/);
  assert.match(card, /\[doc, page, size, ratio, data\.fileId\]\)/);
});

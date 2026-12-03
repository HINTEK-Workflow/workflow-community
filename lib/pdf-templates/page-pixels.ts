/**
 * Skarpa PDF-sidor på skärmen (2026-12-03: förhandsgranskningen i PDF-mallar var suddig). A page drawn on a canvas is sharp
 * only when its bitmap has exactly one pixel per device pixel of the canvas's own CSS box: the size is taken from the box the canvas
 * fills (inside the page's border), times the screen's pixel ratio, and the canvas's CSS size is set back from the rounded pixels so
 * nothing is scaled again. Used by the PDF templates' editor and a board's PDF card. Pure, so it is tested without a browser.
 */

/** Sharper than this is not visible, and the canvas grows with its square. */
export const MAX_PIXEL_RATIO = 4;
/** The largest canvas a phone draws (iOS Safari draws a bigger one blank: 16 777 216 pixels). */
export const MAX_CANVAS_PIXELS = 16_000_000;

/** The screen's pixel ratio as the canvas uses it: the browser's own (zoom included), at most MAX_PIXEL_RATIO. */
export function pagePixelRatio(devicePixelRatio: number | undefined): number {
  const ratio = typeof devicePixelRatio === "number" && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(MAX_PIXEL_RATIO, ratio);
}

/**
 * The canvas for a CSS box: its bitmap (`width`, `height`, whole pixels) and the CSS size to give it (`cssWidth`, `cssHeight`), so
 * one bitmap pixel is one device pixel. A box too large for a phone's canvas is drawn with fewer pixels instead of none.
 */
export function canvasPixels(box: { width: number; height: number }, ratio: number) {
  const width = Math.max(0, box.width);
  const height = Math.max(0, box.height);
  let scale = ratio > 0 && Number.isFinite(ratio) ? ratio : 1;
  if (width * height * scale * scale > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
  const pixelWidth = Math.max(1, Math.round(width * scale));
  const pixelHeight = Math.max(1, Math.round(height * scale));
  return { width: pixelWidth, height: pixelHeight, cssWidth: pixelWidth / scale, cssHeight: pixelHeight / scale, scale };
}

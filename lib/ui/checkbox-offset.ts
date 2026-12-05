/**
 * Where a tick box sits beside its text (2026-12-03: "det är en checkbox och text – här linjerar det inte").
 *
 * The box (components/ui/checkbox.tsx, 16 px) is placed at the top of the row and pushed down so that its middle lies
 * on the optical middle of the FIRST line of text, not on the line's geometric middle. Manrope (app/layout.tsx,
 * next/font) puts its letters low in the line: the baseline lies (ascent − descent) / 2 below the middle of the line
 * box, and the eye reads the middle of mixed text halfway between the middle of the small letters (x-height / 2) and
 * the middle of the capitals (cap height / 2) above the baseline. For text-sm (14/20) that is 0.95 px below the line's
 * middle, so the box needs 3 px from the top (it had 2 px, `mt-0.5`, and looked about a pixel too high; with none, as in
 * some rows, 3–4 px).
 *
 * Metrics: Manrope (all weights the same), from next's capsize table (node_modules/next/dist/server/
 * capsize-font-metrics.json): unitsPerEm 2000, ascent 2132, descent −600, capHeight 1440, xHeight 1080.
 */
export const MANROPE_METRICS = { unitsPerEm: 2000, ascent: 2132, descent: 600, capHeight: 1440, xHeight: 1080 } as const;

export type FontMetrics = { unitsPerEm: number; ascent: number; descent: number; capHeight: number; xHeight: number };

/** The optical middle of a line of text, in px below the middle of its line box (≈ 0.068 em for Manrope). */
export function opticalMiddleBelowLineMiddle(fontSize: number, metrics: FontMetrics = MANROPE_METRICS): number {
  const baselineBelowMiddle = ((metrics.ascent - metrics.descent) / 2 / metrics.unitsPerEm) * fontSize;
  const middleAboveBaseline = ((metrics.xHeight + metrics.capHeight) / 4 / metrics.unitsPerEm) * fontSize;
  return baselineBelowMiddle - middleAboveBaseline;
}

/**
 * How far (whole px) a box of `boxSize` px is moved down from the top of the row so that its middle meets the optical
 * middle of the first text line (font size and line height in px). Whole pixels keep the box's border sharp.
 */
export function checkboxOffset(fontSize: number, lineHeight: number, boxSize = 16, metrics: FontMetrics = MANROPE_METRICS): number {
  const middle = lineHeight / 2 + opticalMiddleBelowLineMiddle(fontSize, metrics);
  return Math.max(0, Math.round(middle - boxSize / 2));
}

/** The text sizes a row with a tick box uses (Tailwind 4: text-xs 12/16, text-sm 14/20, text-base 16/24). */
export const CHECKBOX_TEXT_SIZES = {
  xs: { fontSize: 12, lineHeight: 16, className: "text-xs" },
  sm: { fontSize: 14, lineHeight: 20, className: "text-sm" },
  base: { fontSize: 16, lineHeight: 24, className: "text-base" },
} as const;

export type CheckboxTextSize = keyof typeof CHECKBOX_TEXT_SIZES;

/** The offset for one of the row sizes: xs 1 px, sm 3 px, base 5 px for the 16 px box. */
export function checkboxOffsetFor(size: CheckboxTextSize, boxSize = 16): number {
  const { fontSize, lineHeight } = CHECKBOX_TEXT_SIZES[size];
  return checkboxOffset(fontSize, lineHeight, boxSize);
}

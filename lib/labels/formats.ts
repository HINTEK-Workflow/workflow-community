/**
 * QR-etiketter – formaten (2026-12-10): the sizes a label sheet can be printed in. Pure, so the print view, the direct
 * printer adapters and the tests read the same numbers.
 *
 * Two kinds, and nothing in the base depends on a printer's make:
 * - `sheet`: a page (A4) holding a grid of labels – plain paper or a sheet of ready-cut labels, printed through the
 *   operating system's own print dialog.
 * - `roll`: one label per page, the page exactly the label's size – a label printer (DYMO, Brother, Zebra, TSC …) through
 *   its own driver, or straight to a printer's local program where an adapter exists (lib/labels/dymo.ts).
 *
 * Sizes are physical facts in millimetres. A make's name only says which labels fit (`fits`) and, for the DYMO adapter, the
 * technical paper name its program expects (`dymo`); no text, table or picture from a maker's documents is copied
 *.
 */

export type LabelFormatKind = "sheet" | "roll";

/** The paper of a DYMO LabelWriter as its own program names it, and how the label lies in the printer. */
export type DymoPaper = {
  /** The paper name the local DYMO program knows the label by (its technical name). */
  paper: string;
  /** Across the print head and along the feed, in mm: how the program's label file describes the paper. */
  acrossMm: number;
  alongMm: number;
};

export type LabelFormat = {
  id: string;
  /** What the person sees in the list, in Swedish. */
  name: string;
  kind: LabelFormatKind;
  /** One label, in mm, as it is read in the landscape position (the text runs along the width). */
  widthMm: number;
  heightMm: number;
  /** Sheets: the page, the margin to the first label and the gaps between labels. */
  pageWidthMm?: number;
  pageHeightMm?: number;
  marginTopMm?: number;
  marginLeftMm?: number;
  gapXMm?: number;
  gapYMm?: number;
  /** Sheets: a fixed grid (ready-cut sheets); without it the grid holds as many as fit. */
  columns?: number;
  rows?: number;
  /** A thin frame around each label to cut along (plain paper); never on ready-cut labels. */
  frame?: boolean;
  /** Which labels fit, as technical names (the list's grey text). */
  fits?: string;
  /** The DYMO adapter's paper; without it the format is printed through the print dialog only. */
  dymo?: DymoPaper;
};

export const A4 = { widthMm: 210, heightMm: 297 } as const;

/** A size the person enters: a label printer's roll (one per page) or an A4 sheet filled with as many as fit. */
export type CustomFormat = {
  id: string;
  name: string;
  kind: LabelFormatKind;
  widthMm: number;
  heightMm: number;
  /** Sheets: the page margin and the gap between labels. */
  marginMm: number;
  gapMm: number;
};

/** The limits of an own size: from a small square label up to a whole A4 page. */
export const CUSTOM_LIMITS = { minMm: 10, maxWidthMm: 210, maxHeightMm: 297, maxMarginMm: 30, maxGapMm: 20 } as const;

function a4(marginTopMm: number, marginLeftMm: number, gapXMm: number, gapYMm: number) {
  return { pageWidthMm: A4.widthMm, pageHeightMm: A4.heightMm, marginTopMm, marginLeftMm, gapXMm, gapYMm };
}

/**
 * The formats Workflow offers. The first two are the A4 sheets the label page always had (small three per row, large two per
 * row, on plain paper with a frame to cut along), so an older habit prints as before; the default is the first.
 */
export const LABEL_FORMATS: readonly LabelFormat[] = [
  { id: "a4-small", name: "A4-papper, små (3 per rad)", kind: "sheet", widthMm: 60.6, heightMm: 36, ...a4(10, 10, 4, 4), frame: true },
  { id: "a4-large", name: "A4-papper, stora (2 per rad)", kind: "sheet", widthMm: 93, heightMm: 53, ...a4(10, 10, 4, 4), frame: true },
  { id: "a4-21", name: "A4-ark, 21 etiketter (63,5 × 38,1 mm)", kind: "sheet", widthMm: 63.5, heightMm: 38.1, ...a4(15.15, 7.2, 2.5, 0), columns: 3, rows: 7, fits: "Färdigstansade ark 3 × 7" },
  { id: "a4-8", name: "A4-ark, 8 etiketter (99,1 × 67,7 mm)", kind: "sheet", widthMm: 99.1, heightMm: 67.7, ...a4(13.1, 4.65, 2.5, 0), columns: 2, rows: 4, fits: "Färdigstansade ark 2 × 4" },
  { id: "roll-89x28", name: "Etikettskrivare 28 × 89 mm", kind: "roll", widthMm: 89, heightMm: 28, fits: "DYMO 99010", dymo: { paper: "30252 Address", acrossMm: 28, alongMm: 89 } },
  { id: "roll-89x36", name: "Etikettskrivare 36 × 89 mm", kind: "roll", widthMm: 89, heightMm: 36, fits: "DYMO 99012", dymo: { paper: "30321 Large Address", acrossMm: 36, alongMm: 89 } },
  { id: "roll-54x25", name: "Etikettskrivare 25 × 54 mm", kind: "roll", widthMm: 54, heightMm: 25, fits: "DYMO 11352", dymo: { paper: "30336 1 in x 2-1/8 in", acrossMm: 25.4, alongMm: 54 } },
  { id: "roll-57x32", name: "Etikettskrivare 32 × 57 mm", kind: "roll", widthMm: 57, heightMm: 32, fits: "DYMO 11354", dymo: { paper: "30334 2-1/4 in x 1-1/4 in", acrossMm: 57, alongMm: 32 } },
  { id: "roll-25x25", name: "Etikettskrivare 25 × 25 mm", kind: "roll", widthMm: 25, heightMm: 25, fits: "DYMO S0929120", dymo: { paper: "30332 1 in x 1 in", acrossMm: 25.4, alongMm: 25.4 } },
  { id: "roll-101x54", name: "Etikettskrivare 54 × 101 mm", kind: "roll", widthMm: 101, heightMm: 54, fits: "DYMO 99014", dymo: { paper: "30323 Shipping", acrossMm: 54, alongMm: 101 } },
  { id: "roll-90x29", name: "Etikettskrivare 29 × 90 mm", kind: "roll", widthMm: 90, heightMm: 29, fits: "Brother DK-11201" },
  { id: "roll-54x17", name: "Etikettskrivare 17 × 54 mm", kind: "roll", widthMm: 54, heightMm: 17, fits: "Brother DK-11204" },
  { id: "roll-62x29", name: "Etikettskrivare 62 × 29 mm", kind: "roll", widthMm: 62, heightMm: 29, fits: "Brother, 62 mm löpande rulle" },
  { id: "roll-51x25", name: "Etikettskrivare 51 × 25 mm (2 × 1 tum)", kind: "roll", widthMm: 50.8, heightMm: 25.4, fits: "Zebra, TSC m.fl." },
  { id: "roll-102x51", name: "Etikettskrivare 102 × 51 mm (4 × 2 tum)", kind: "roll", widthMm: 101.6, heightMm: 50.8, fits: "Zebra, TSC m.fl." },
  { id: "roll-102x152", name: "Etikettskrivare 102 × 152 mm (4 × 6 tum)", kind: "roll", widthMm: 101.6, heightMm: 152.4, fits: "Zebra, TSC m.fl." },
];

export const DEFAULT_FORMAT_ID = "a4-small";
/** The size being entered under Eget mått, before it is saved under a name. */
export const CUSTOM_FORMAT_ID = "custom";
/** Saved own formats: `own-<n>`. */
export const OWN_ID = /^own-[a-z0-9]{1,24}$/;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const round1 = (value: number) => Math.round(value * 10) / 10;
const numberOr = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** An own size made safe: numbers in range, a name of reasonable length. */
export function sanitizeCustom(input: Partial<CustomFormat>): CustomFormat {
  return {
    id: typeof input.id === "string" && OWN_ID.test(input.id) ? input.id : CUSTOM_FORMAT_ID,
    name: (typeof input.name === "string" ? input.name : "").replace(/\s+/g, " ").trim().slice(0, 60),
    kind: input.kind === "sheet" ? "sheet" : "roll",
    widthMm: round1(clamp(numberOr(input.widthMm, 50), CUSTOM_LIMITS.minMm, CUSTOM_LIMITS.maxWidthMm)),
    heightMm: round1(clamp(numberOr(input.heightMm, 25), CUSTOM_LIMITS.minMm, CUSTOM_LIMITS.maxHeightMm)),
    marginMm: round1(clamp(numberOr(input.marginMm, 10), 0, CUSTOM_LIMITS.maxMarginMm)),
    gapMm: round1(clamp(numberOr(input.gapMm, 3), 0, CUSTOM_LIMITS.maxGapMm)),
  };
}

/** What is wrong with an own size as entered, in the page's words, or null. */
export function customProblem(input: { widthMm: number; heightMm: number; kind: LabelFormatKind; marginMm?: number }): string | null {
  const { widthMm, heightMm } = input;
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return "Ange bredd och höjd i millimeter.";
  if (widthMm < CUSTOM_LIMITS.minMm || heightMm < CUSTOM_LIMITS.minMm) return `Minst ${CUSTOM_LIMITS.minMm} mm åt varje håll.`;
  if (widthMm > CUSTOM_LIMITS.maxWidthMm || heightMm > CUSTOM_LIMITS.maxHeightMm) return "Högst 210 × 297 mm.";
  if (input.kind === "sheet") {
    const margin = input.marginMm ?? 10;
    if (widthMm > A4.widthMm - 2 * margin || heightMm > A4.heightMm - 2 * margin) return "Etiketten får inte plats på A4 med den marginalen.";
  }
  return null;
}

/** "36" or "63,5": millimetres the Swedish way, at most one decimal. */
export function formatMm(value: number): string {
  return String(round1(value)).replace(".", ",");
}

/** An own size as a format the layout reads. */
export function customToFormat(custom: CustomFormat): LabelFormat {
  const size = `${formatMm(custom.widthMm)} × ${formatMm(custom.heightMm)} mm`;
  const name = custom.name ? `${custom.name} (${size})` : `Eget mått ${size}`;
  return custom.kind === "sheet"
    ? { id: custom.id, name, kind: "sheet", widthMm: custom.widthMm, heightMm: custom.heightMm, ...a4(custom.marginMm, custom.marginMm, custom.gapMm, custom.gapMm) }
    : { id: custom.id, name, kind: "roll", widthMm: custom.widthMm, heightMm: custom.heightMm };
}

/** The format with this id among the built-in ones, the saved own ones and the one being entered; otherwise the default. */
export function findFormat(id: string, own: readonly CustomFormat[] = [], entered?: CustomFormat): LabelFormat {
  const builtIn = LABEL_FORMATS.find((format) => format.id === id);
  if (builtIn) return builtIn;
  if (id === CUSTOM_FORMAT_ID && entered) return customToFormat({ ...entered, id: CUSTOM_FORMAT_ID });
  const custom = own.find((format) => format.id === id);
  return custom ? customToFormat(custom) : LABEL_FORMATS.find((format) => format.id === DEFAULT_FORMAT_ID)!;
}

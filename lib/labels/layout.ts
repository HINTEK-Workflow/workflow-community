import { A4, type LabelFormat } from "./formats";

/**
 * QR-etiketter – layouten (2026-12-10): where every label lies on a page and where its QR code and text lie on the label,
 * all in millimetres. The preview, the printed copy and the picture sent to a label printer's program are drawn from the same
 * numbers, so what is seen is what is printed, at its real size and without scaling. Pure.
 */

export type Orientation = "landscape" | "portrait";

/**
 * One label to print, as the page that offers it describes it: a name, a few lines under it and the QR code as a picture
 * (an SVG from this server, or a data address made in the browser). The test ids keep the pages' own names in the preview.
 */
export type LabelItem = {
  key: string;
  title: string;
  details: string[];
  qrSrc: string;
  qrAlt: string;
  testId?: string;
  detailTestIds?: (string | undefined)[];
  /** The test label: a line this long, to measure that the label came out at its real size. */
  scaleBarMm?: number;
};
export type LabelContent = { showTitle: boolean; showDetails: boolean };

export const MM_PER_INCH = 25.4;
export const PT_PER_MM = 72 / MM_PER_INCH;
/** What the browser counts as a CSS pixel per mm (96 per inch). */
export const CSS_PX_PER_MM = 96 / MM_PER_INCH;

export type PageLayout = {
  kind: LabelFormat["kind"];
  pageWidthMm: number;
  pageHeightMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  columns: number;
  rows: number;
  perPage: number;
  /** The top left corner of each place on a page, row by row. */
  slots: { xMm: number; yMm: number }[];
  frame: boolean;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * The page of a format. A roll is one label per page, the page exactly the label (turned when the orientation asks for it: the
 * long side across for Liggande, upright for Stående). A sheet is an A4 page with a fixed grid, or as many as fit.
 */
export function pageLayout(format: LabelFormat, orientation: Orientation = "landscape"): PageLayout {
  if (format.kind === "roll") {
    const long = Math.max(format.widthMm, format.heightMm);
    const short = Math.min(format.widthMm, format.heightMm);
    const [width, height] = orientation === "portrait" ? [short, long] : [long, short];
    return { kind: "roll", pageWidthMm: width, pageHeightMm: height, labelWidthMm: width, labelHeightMm: height, columns: 1, rows: 1, perPage: 1, slots: [{ xMm: 0, yMm: 0 }], frame: Boolean(format.frame) };
  }
  const pageWidthMm = format.pageWidthMm ?? A4.widthMm;
  const pageHeightMm = format.pageHeightMm ?? A4.heightMm;
  const top = format.marginTopMm ?? 10;
  const left = format.marginLeftMm ?? 10;
  const gapX = format.gapXMm ?? 0;
  const gapY = format.gapYMm ?? 0;
  const fit = (room: number, size: number, gap: number) => Math.max(1, Math.floor((room + gap + 0.01) / (size + gap)));
  const columns = format.columns ?? fit(pageWidthMm - 2 * left, format.widthMm, gapX);
  const rows = format.rows ?? fit(pageHeightMm - 2 * top, format.heightMm, gapY);
  const slots: PageLayout["slots"] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) slots.push({ xMm: round2(left + column * (format.widthMm + gapX)), yMm: round2(top + row * (format.heightMm + gapY)) });
  }
  return { kind: "sheet", pageWidthMm, pageHeightMm, labelWidthMm: format.widthMm, labelHeightMm: format.heightMm, columns, rows, perPage: columns * rows, slots, frame: Boolean(format.frame) };
}

export type ContentLayout = {
  /** The QR code's square. */
  qr: { xMm: number; yMm: number; sizeMm: number };
  /** The text's box, or null when no text is shown. */
  text: { xMm: number; yMm: number; widthMm: number; heightMm: number } | null;
  /** Text beside the code (a wide label) or under it (a tall or square one). */
  direction: "row" | "column";
  titlePt: number;
  detailPt: number;
};

/** The largest text sizes: the label page's own sizes before 2026-12-10 (13 pt name, 7.5 pt details). */
export const TITLE_PT_MAX = 13;
export const DETAIL_PT_MAX = 7.5;

/**
 * Where the code and the text lie on one label. The code is as large as the label allows; on a wide label the text stands
 * beside it, on a tall or square one under it; without text the code fills the label, centred.
 */
export function contentLayout(widthMm: number, heightMm: number, paddingMm: number, content: LabelContent, hasDetails: boolean): ContentLayout {
  const padding = clamp(paddingMm, 0, Math.min(widthMm, heightMm) / 4);
  const innerW = Math.max(1, widthMm - 2 * padding);
  const innerH = Math.max(1, heightMm - 2 * padding);
  const wantsText = content.showTitle || (content.showDetails && hasDetails);
  if (!wantsText) {
    const size = Math.min(innerW, innerH);
    return { qr: { xMm: round2(padding + (innerW - size) / 2), yMm: round2(padding + (innerH - size) / 2), sizeMm: round2(size) }, text: null, direction: "row", titlePt: TITLE_PT_MAX, detailPt: DETAIL_PT_MAX };
  }
  if (innerW >= innerH * 1.25) {
    const size = Math.min(innerH, innerW * 0.5);
    const gap = clamp(size * 0.08, 1.5, 3);
    const text = { xMm: round2(padding + size + gap), yMm: round2(padding), widthMm: round2(innerW - size - gap), heightMm: round2(innerH) };
    return { qr: { xMm: round2(padding), yMm: round2(padding + (innerH - size) / 2), sizeMm: round2(size) }, text, direction: "row", ...textSizes(text.widthMm, text.heightMm) };
  }
  const size = Math.min(innerW, innerH * 0.62);
  const gap = 1.5;
  const text = { xMm: round2(padding), yMm: round2(padding + size + gap), widthMm: round2(innerW), heightMm: round2(Math.max(0, innerH - size - gap)) };
  return { qr: { xMm: round2(padding + (innerW - size) / 2), yMm: round2(padding), sizeMm: round2(size) }, text, direction: "column", ...textSizes(text.widthMm, text.heightMm) };
}

function textSizes(widthMm: number, heightMm: number) {
  const titlePt = Math.round(clamp(Math.min(TITLE_PT_MAX, heightMm * PT_PER_MM * 0.3, widthMm * PT_PER_MM * 0.16), 5, TITLE_PT_MAX) * 10) / 10;
  return { titlePt, detailPt: Math.round(clamp(titlePt * 0.58, 4.5, DETAIL_PT_MAX) * 10) / 10 };
}

/**
 * A text broken into lines that fit `maxWidth` (as `measure` counts), at most `maxLines`; a cut line ends with "…". Long
 * words are broken too, as the preview does (`overflow-wrap: anywhere`).
 */
export function wrapText(text: string, maxWidth: number, maxLines: number, measure: (value: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const push = (value: string) => { lines.push(value); line = ""; };
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) { line = candidate; continue; }
    if (line) push(line);
    let rest = word;
    while (measure(rest) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut -= 1;
      push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(1, maxLines));
  let last = `${kept[kept.length - 1]}…`;
  while (last.length > 1 && measure(last) > maxWidth) last = `${last.slice(0, -2)}…`;
  kept[kept.length - 1] = last;
  return kept;
}

/** Every label as many times as asked, in order, cut into pages. */
export function paginate<T>(items: readonly T[], copies: number, perPage: number): T[][] {
  const count = clamp(Math.floor(copies) || 1, 1, MAX_COPIES);
  const all = items.flatMap((item) => Array.from({ length: count }, () => item));
  const pages: T[][] = [];
  const size = Math.max(1, Math.floor(perPage));
  for (let start = 0; start < all.length; start += size) pages.push(all.slice(start, start + size));
  return pages;
}

export const MAX_COPIES = 50;
/** Below this the code is hard to scan from a little distance; below the second it is too small to rely on. */
export const QR_SMALL_MM = 15;
export const QR_TOO_SMALL_MM = 10;

/** A word about the code's size, or null when it is fine. */
export function qrWarning(sizeMm: number): string | null {
  if (sizeMm < QR_TOO_SMALL_MM) return `QR-koden blir bara ${formatSize(sizeMm)} mm och kan bli svår att skanna. Välj en större etikett eller mindre marginal, eller ta bort texten.`;
  if (sizeMm < QR_SMALL_MM) return `QR-koden blir ${formatSize(sizeMm)} mm. Den går att skanna på nära håll.`;
  return null;
}

const formatSize = (value: number) => String(Math.round(value * 10) / 10).replace(".", ",");

/** The size of one module (dot) of a code of `modules` modules, quiet zone included, printed `sizeMm` wide. */
export const qrModuleMm = (sizeMm: number, modules: number) => sizeMm / Math.max(1, modules);

/**
 * The print rules: only the printed copy (a node directly in <body>, so the app's frame neither shows nor cuts it), each
 * page exactly the format's page with no margin of the browser's own, so nothing is scaled.
 */
export function printCss(layout: Pick<PageLayout, "pageWidthMm" | "pageHeightMm">): string {
  const size = `${round2(layout.pageWidthMm)}mm ${round2(layout.pageHeightMm)}mm`;
  return `@media print { html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; margin: 0 !important; padding: 0 !important; }
body > *:not(.label-print) { display: none !important; } .label-print { display: block !important; }
@page { size: ${size}; margin: 0; }
.label-print .label-page { break-after: page; page-break-after: always; } .label-print .label-page:last-child { break-after: auto; page-break-after: auto; } }`;
}

/**
 * Line drawings for Egna symboler (2026-12-14: the AI's suggestions were poor). A model draws badly when it must trace the
 * outline of every line as a filled shape; it draws well when it may say "a circle here, a line there". So the model answers with
 * plain parts in the same 24 × 24 line grid as the built-in symbols, and the code here does the exact work: it turns the parts into
 * one path, measures it and places it centred and large enough in the grid. Pure; tested in tests/map-symbols.test.ts.
 */
export const LINE_VIEWBOX = "0 0 24 24";
/** The drawing's longest side and its middle in the grid: the built-in symbols fill 20 of the 24 units. */
const TARGET = 20;
const MIDDLE = 12;

export type SymbolParts = {
  strokes: string[];
  circles: { cx: number; cy: number; r: number }[];
  rects: { x: number; y: number; width: number; height: number; radius: number }[];
};

/** Circles and rounded rectangles as path data beside the strokes: everything is one path of centre lines. */
export function partsToPath({ strokes, circles, rects }: SymbolParts): string {
  return [
    ...rects.filter((rect) => rect.width > 0 && rect.height > 0).map(({ x, y, width, height, radius }) => {
      const r = Math.max(0, Math.min(radius, width / 2, height / 2));
      if (!r) return `M${x} ${y}H${x + width}V${y + height}H${x}Z`;
      const arc = (toX: number, toY: number) => `A${r} ${r} 0 0 1 ${toX} ${toY}`;
      return `M${x + r} ${y}H${x + width - r}${arc(x + width, y + r)}V${y + height - r}${arc(x + width - r, y + height)}H${x + r}${arc(x, y + height - r)}V${y + r}${arc(x + r, y)}Z`;
    }),
    ...circles.filter((circle) => circle.r > 0).map(({ cx, cy, r }) => `M${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}Z`),
    ...strokes,
  ].join(" ");
}

const ARGUMENTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
type Segment = { command: string; values: number[] };

/** Sanitised path data (map-symbols.ts sanitizeSymbolPath) as absolute commands. */
function absolute(path: string): Segment[] {
  const out: Segment[] = [];
  let x = 0, y = 0, startX = 0, startY = 0;
  for (const [, letter, rest] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const relative = letter === letter.toLowerCase();
    const kind = letter.toUpperCase();
    const size = ARGUMENTS[kind];
    const numbers = rest.trim() ? rest.trim().split(/\s+/).map(Number) : [];
    if (kind === "Z") { out.push({ command: "Z", values: [] }); x = startX; y = startY; continue; }
    for (let at = 0; at < numbers.length; at += size) {
      const command = kind === "M" && at ? "L" : kind;
      const values = numbers.slice(at, at + size).map((value, index) => {
        if (!relative) return value;
        if (kind === "H") return value + x;
        if (kind === "V") return value + y;
        if (kind === "A") return index === 5 ? value + x : index === 6 ? value + y : value;
        return value + (index % 2 ? y : x);
      });
      if (kind === "H") x = values[0];
      else if (kind === "V") y = values[0];
      else { x = values[size - 2]; y = values[size - 1]; }
      if (command === "M") { startX = x; startY = y; }
      out.push({ command, values });
    }
  }
  return out;
}

/** Points on an arc, so a drawing made of arcs is measured as it looks (the SVG specification's centre form). */
function arcPoints(x1: number, y1: number, [rx0, ry0, turn, large, sweep, x2, y2]: number[]): [number, number][] {
  let rx = Math.abs(rx0), ry = Math.abs(ry0);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x2, y2]];
  const angle = turn * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const px = cos * (x1 - x2) / 2 + sin * (y1 - y2) / 2, py = -sin * (x1 - x2) / 2 + cos * (y1 - y2) / 2;
  const grow = Math.sqrt(Math.max(1, (px / rx) ** 2 + (py / ry) ** 2));
  rx *= grow; ry *= grow;
  const root = Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * py) ** 2 + (ry * px) ** 2) - 1)) * (large === sweep ? -1 : 1);
  const cxp = root * rx * py / ry, cyp = -root * ry * px / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const from = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let span = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  return Array.from({ length: 33 }, (_, index) => {
    const t = from + span * index / 32;
    return [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  });
}

function bounds(segments: Segment[]) {
  let x = 0, y = 0, startX = 0, startY = 0;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const see = (px: number, py: number) => { left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py); };
  for (const { command, values } of segments) {
    if (command === "Z") { x = startX; y = startY; continue; }
    if (command === "H") x = values[0];
    else if (command === "V") y = values[0];
    else if (command === "A") { for (const point of arcPoints(x, y, values)) see(...point); [x, y] = values.slice(5); }
    else {
      // A curve lies within its control points; close enough to place a small symbol.
      for (let at = 0; at < values.length; at += 2) see(values[at], values[at + 1]);
      [x, y] = values.slice(-2);
    }
    if (command === "M") { startX = x; startY = y; }
    see(x, y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** The drawing centred in the grid with its longest side 20 units, or null when there is no drawing to speak of. */
export function fitLinePath(path: string): string | null {
  const segments = absolute(path);
  const box = bounds(segments);
  const longest = Math.max(box.width, box.height);
  if (!Number.isFinite(longest) || longest < 2) return null;
  const scale = TARGET / longest;
  const dx = MIDDLE - (box.left + box.width / 2) * scale, dy = MIDDLE - (box.top + box.height / 2) * scale;
  const round = (value: number) => Number(value.toFixed(2));
  return segments.map(({ command, values }) => `${command}${values.map((value, index) => {
    if (command === "H") return round(value * scale + dx);
    if (command === "V") return round(value * scale + dy);
    if (command === "A") return index < 2 ? round(value * scale) : index < 5 ? value : round(value * scale + (index === 5 ? dx : dy));
    return round(value * scale + (index % 2 ? dy : dx));
  }).join(" ")}`).join(" ");
}

import { MAX_WALLS, newPlanId, type FloorPlan, type Wall } from "./floor-plan";

/**
 * DXF-import till bildkartans planritning (2026-12-07: "ta med allt … dxf"): an AutoCAD drawing saved as DXF (ASCII) read in
 * the browser – nothing is sent to anyone else – into walls of the drawn plan (./floor-plan.ts). DWG is a closed format and is not
 * read: the person saves the drawing as DXF in their CAD program.
 *
 * Read: LINE, LWPOLYLINE and POLYLINE (straight segments; a bulge is drawn straight), ARC and CIRCLE (as short segments), each with its
 * layer. INSERT (blocks) is counted but not drawn. The units come from the header's $INSUNITS (mm, cm, m, inches, feet …) and can be
 * changed by the person; DXF's y axis points up, the map's down, so y is turned. Pure functions, tested in tests/dxf.test.ts.
 */

export type DxfSegment = { layer: string; x1: number; y1: number; x2: number; y2: number };
export type DxfDrawing = { segments: DxfSegment[]; layers: { name: string; count: number }[]; insunits: number | null; blocks: number };
export const DXF_MAX_BYTES = 15 * 1024 * 1024;
/** More segments than this are refused before anything is drawn (a plan holds at most MAX_WALLS walls). */
export const DXF_MAX_SEGMENTS = 50_000;
/** $INSUNITS → mm per drawing unit. 0 (no unit) is left to the person (mm assumed). */
export const DXF_UNITS: Record<number, { label: string; mm: number }> = {
  4: { label: "mm", mm: 1 }, 5: { label: "cm", mm: 10 }, 14: { label: "dm", mm: 100 }, 6: { label: "m", mm: 1000 },
  1: { label: "tum", mm: 25.4 }, 2: { label: "fot", mm: 304.8 },
};
export class DxfError extends Error {}

/** The file's text as (group code, value) pairs. */
function pairsOf(text: string): [number, string][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: [number, string][] = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index].trim());
    if (!Number.isInteger(code)) throw new DxfError("Filen är ingen DXF i textformat. Spara ritningen som DXF (ASCII) i ert CAD-program.");
    out.push([code, lines[index + 1].trim()]);
  }
  return out;
}

const ARC_STEP = Math.PI / 18;
function arcSegments(layer: string, cx: number, cy: number, r: number, from: number, to: number): DxfSegment[] {
  let end = to;
  while (end <= from) end += Math.PI * 2;
  const steps = Math.max(2, Math.ceil((end - from) / ARC_STEP));
  const out: DxfSegment[] = [];
  for (let step = 0; step < steps; step += 1) {
    const a = from + (end - from) * step / steps, b = from + (end - from) * (step + 1) / steps;
    out.push({ layer, x1: cx + r * Math.cos(a), y1: cy + r * Math.sin(a), x2: cx + r * Math.cos(b), y2: cy + r * Math.sin(b) });
  }
  return out;
}

/** Reads the drawing; throws DxfError with a text for the person when it cannot. */
export function parseDxf(text: string): DxfDrawing {
  if (text.length > DXF_MAX_BYTES) throw new DxfError("Filen är för stor. Högst 15 MB.");
  if (text.startsWith("AutoCAD Binary DXF") || /^AC10\d\d/.test(text)) throw new DxfError("Filen är en DWG eller en binär DXF. Spara ritningen som DXF (ASCII) i ert CAD-program.");
  const pairs = pairsOf(text);
  if (!pairs.some(([code, value]) => code === 0 && value === "SECTION")) throw new DxfError("Filen är ingen DXF. Spara ritningen som DXF i ert CAD-program.");
  let insunits: number | null = null;
  const segments: DxfSegment[] = [];
  let blocks = 0;
  let section = "";
  const push = (segment: DxfSegment) => {
    if (segments.length >= DXF_MAX_SEGMENTS) throw new DxfError(`Ritningen har fler än ${DXF_MAX_SEGMENTS.toLocaleString("sv-SE")} linjer. Spara en enklare version, till exempel bara väggarnas lager.`);
    segments.push(segment);
  };
  for (let index = 0; index < pairs.length; index += 1) {
    const [code, value] = pairs[index];
    if (code === 0 && value === "SECTION") { section = pairs[index + 1]?.[1] ?? ""; continue; }
    if (code === 0 && value === "ENDSEC") { section = ""; continue; }
    if (section === "HEADER" && code === 9 && value === "$INSUNITS") { insunits = Number(pairs[index + 1]?.[1]); continue; }
    if (section !== "ENTITIES" || code !== 0) continue;
    // One entity: its pairs up to the next code 0.
    const body: [number, string][] = [];
    let next = index + 1;
    while (next < pairs.length && pairs[next][0] !== 0) body.push(pairs[next++]);
    const layer = body.find(([key]) => key === 8)?.[1] || "0";
    const num = (key: number, fallback = 0) => { const found = body.find(([item]) => item === key); return found ? Number(found[1]) : fallback; };
    if (value === "LINE") push({ layer, x1: num(10), y1: num(20), x2: num(11), y2: num(21) });
    else if (value === "LWPOLYLINE") {
      const xs = body.filter(([key]) => key === 10).map(([, item]) => Number(item));
      const ys = body.filter(([key]) => key === 20).map(([, item]) => Number(item));
      const points = xs.map((x, at) => ({ x, y: ys[at] ?? 0 }));
      for (let at = 1; at < points.length; at += 1) push({ layer, x1: points[at - 1].x, y1: points[at - 1].y, x2: points[at].x, y2: points[at].y });
      if ((num(70) & 1) && points.length > 2) push({ layer, x1: points.at(-1)!.x, y1: points.at(-1)!.y, x2: points[0].x, y2: points[0].y });
    } else if (value === "POLYLINE") {
      const closed = (num(70) & 1) === 1;
      const points: { x: number; y: number }[] = [];
      // The vertices follow as their own entities up to SEQEND.
      while (next < pairs.length && !(pairs[next][0] === 0 && pairs[next][1] === "SEQEND")) {
        if (pairs[next][0] === 0 && pairs[next][1] === "VERTEX") {
          const vertex: [number, string][] = [];
          let at = next + 1;
          while (at < pairs.length && pairs[at][0] !== 0) vertex.push(pairs[at++]);
          points.push({ x: Number(vertex.find(([key]) => key === 10)?.[1] ?? 0), y: Number(vertex.find(([key]) => key === 20)?.[1] ?? 0) });
          next = at;
        } else next += 1;
      }
      for (let at = 1; at < points.length; at += 1) push({ layer, x1: points[at - 1].x, y1: points[at - 1].y, x2: points[at].x, y2: points[at].y });
      if (closed && points.length > 2) push({ layer, x1: points.at(-1)!.x, y1: points.at(-1)!.y, x2: points[0].x, y2: points[0].y });
    } else if (value === "ARC") for (const segment of arcSegments(layer, num(10), num(20), num(40), num(50) * Math.PI / 180, num(51) * Math.PI / 180)) push(segment);
    else if (value === "CIRCLE") for (const segment of arcSegments(layer, num(10), num(20), num(40), 0, Math.PI * 2)) push(segment);
    else if (value === "INSERT") blocks += 1;
    index = next - 1;
  }
  const finite = segments.filter((segment) => [segment.x1, segment.y1, segment.x2, segment.y2].every(Number.isFinite) && (segment.x1 !== segment.x2 || segment.y1 !== segment.y2));
  if (!finite.length) throw new DxfError(blocks ? "Ritningen har bara block (INSERT). Bryt upp blocken (Explode) och spara som DXF igen." : "Ritningen har inga linjer att läsa in.");
  const counts = new Map<string, number>();
  for (const segment of finite) counts.set(segment.layer, (counts.get(segment.layer) ?? 0) + 1);
  return { segments: finite, layers: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, "sv")), insunits: Number.isFinite(insunits) ? insunits : null, blocks };
}

/** mm per drawing unit from the header (0 or unknown: mm). */
export const unitMm = (insunits: number | null) => (insunits !== null && DXF_UNITS[insunits]?.mm) || 1;

/**
 * The chosen layers as walls of a plan, in mm with y turned, placed with a margin on a sheet that holds them (its size and aspect,
 * within the map's 0.2–5). Throws DxfError when nothing is chosen or there are more lines than a plan holds.
 */
export function dxfToPlan(drawing: DxfDrawing, options: { layers: readonly string[]; mmPerUnit: number; thickness: number }): { plan: FloorPlan; aspect: number } {
  const chosen = new Set(options.layers);
  const lines = drawing.segments.filter((segment) => chosen.has(segment.layer));
  if (!lines.length) throw new DxfError("Välj minst ett lager med linjer.");
  if (lines.length > MAX_WALLS) throw new DxfError(`De valda lagren har ${lines.length.toLocaleString("sv-SE")} linjer; en ritning rymmer högst ${MAX_WALLS.toLocaleString("sv-SE")}. Välj färre lager.`);
  const k = options.mmPerUnit;
  const xs = lines.flatMap((line) => [line.x1, line.x2]).map((value) => value * k);
  const ys = lines.flatMap((line) => [line.y1, line.y2]).map((value) => -value * k);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = Math.max(1, maxX - minX), height = Math.max(1, maxY - minY);
  const margin = Math.max(500, Math.round(Math.max(width, height) * 0.05 / 100) * 100);
  let sheetW = width + 2 * margin, sheetH = height + 2 * margin;
  if (sheetW / sheetH > 5) sheetH = sheetW / 5;
  if (sheetW / sheetH < 0.2) sheetW = sheetH * 0.2;
  const ox = (sheetW - width) / 2 - minX, oy = (sheetH - height) / 2 - minY;
  const walls: Wall[] = lines.map((line) => ({
    id: newPlanId("w"), thickness: options.thickness,
    x1: Math.round(line.x1 * k + ox), y1: Math.round(-line.y1 * k + oy), x2: Math.round(line.x2 * k + ox), y2: Math.round(-line.y2 * k + oy),
  })).filter((wall) => wall.x1 !== wall.x2 || wall.y1 !== wall.y2);
  return { plan: { mmPerWidth: Math.round(sheetW), walls, openings: [], rooms: [] }, aspect: Math.round(sheetW / sheetH * 1000) / 1000 };
}

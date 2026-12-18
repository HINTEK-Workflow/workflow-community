import { z } from "zod";

/**
 * Bildkartans planritning (2026-12-07: "en planritning måste man kunna bygga – väggar, portar, dörrar – och zooma ut", "flytta
 * väggar och se måtten och skalan i mm", "Bildkartan kan även innehålla skala"): the drawn floor plan and the scale of a map, without a
 * database – shared by the server (./image-map-server.ts, which keeps it in MaintenanceImageMap.plan), the editor
 * (features/maintenance/image-map/) and the unit tests (tests/floor-plan.test.ts).
 *
 * The plan is vector data in millimetres, measured from the top left corner of the map's sheet. The sheet is the map's picture box: its
 * real width is `mmPerWidth` (the scale) and its height that width divided by the map's aspect, so one millimetre is as long across as
 * down. Walls are segments with a thickness; a door or a gate (port) is an opening in one wall, placed by its centre's distance from the
 * wall's start; a room name is a label whose room – the smallest closed ring of walls round it – gives its area in m². Kept simple on
 * purpose: no layers, no floors, no CAD.
 *
 * The map's other elements (buttons, areas, symbols) stay in per cent of the sheet, so old maps open unchanged.
 */

export type Point = { x: number; y: number };
export type Wall = { id: string; x1: number; y1: number; x2: number; y2: number; /** mm */ thickness: number };
/** A door, a gate (port) or – since 2026-12-07 – a window (fönster): an opening in a wall. */
export type OpeningKind = "door" | "gate" | "window";
export type Opening = { id: string; wallId: string; kind: OpeningKind; /** mm from the wall's start to the opening's centre */ offset: number; /** mm */ width: number; /** The door swings to the other side. */ flip: boolean };
export type RoomLabel = { id: string; name: string; x: number; y: number };
export type FloorPlan = {
  /** The sheet's real width in mm (the scale); null when a picture has no scale yet. */
  mmPerWidth: number | null;
  /** The first floor's walls, doors, gates, windows and room names (./floors.ts). */
  walls: Wall[];
  openings: Opening[];
  rooms: RoomLabel[];
  /** Våningar (./floors.ts): the first floor's name (default Plan 1) and the other floors, each with its own drawing. */
  floorName?: string;
  floors?: { id: string; name: string; walls: Wall[]; openings: Opening[]; rooms: RoomLabel[] }[];
};

export const OPENING_LABEL: Record<OpeningKind, string> = { door: "Dörr", gate: "Port", window: "Fönster" };
export const DEFAULT_WALL_MM = 150;
export const OUTER_WALL_MM = 200;
export const DEFAULT_OPENING_MM: Record<OpeningKind, number> = { door: 900, gate: 3000, window: 1200 };
/** The grid that a point snaps to while drawing. */
export const GRID_MM = 100;
/** A picture without a scale is taken as this wide, so drawing still works (the editor says the scale is not set). */
export const ASSUMED_WIDTH_MM = 20_000;
/** Rita fritt: an empty sheet of 20 × 12.5 m. */
export const FREE_SHEET = { width: 20_000, height: 12_500 };
export const MAX_WALLS = 2000;
export const MAX_OPENINGS = 1000;
export const MAX_ROOMS = 300;
/** Endpoints closer than this are the same corner. */
export const JOIN_MM = 1;

export const emptyPlan = (mmPerWidth: number | null = null): FloorPlan => ({ mmPerWidth, walls: [], openings: [], rooms: [] });
let planIdCount = 0;
/** A new id for a wall, an opening or a room name: unique also when thousands are made at once (a DXF import). */
export const newPlanId = (prefix: "w" | "o" | "r" | "f") => `${prefix}-${Date.now().toString(36)}-${(planIdCount++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

// ---------- What the server accepts ----------

const id = z.string().trim().min(1).max(100);
const mm = z.number().finite().min(-10_000_000).max(10_000_000);
const drawingShape = {
  walls: z.array(z.object({ id, x1: mm, y1: mm, x2: mm, y2: mm, thickness: z.number().finite().min(10).max(2000).default(DEFAULT_WALL_MM) })).max(MAX_WALLS, `Högst ${MAX_WALLS} väggar på en ritning.`).default([]),
  openings: z.array(z.object({ id, wallId: id, kind: z.enum(["door", "gate", "window"]), offset: z.number().finite().min(0).max(10_000_000), width: z.number().finite().min(100).max(50_000), flip: z.boolean().default(false) }))
    .max(MAX_OPENINGS, `Högst ${MAX_OPENINGS} dörrar, portar och fönster på en ritning.`).default([]),
  rooms: z.array(z.object({ id, name: z.string().max(60).default(""), x: mm, y: mm })).max(MAX_ROOMS, `Högst ${MAX_ROOMS} rumsnamn på en ritning.`).default([]),
};
export const floorPlanSchema = z.object({
  mmPerWidth: z.number().finite().min(100).max(10_000_000).nullable().default(null),
  ...drawingShape,
  floorName: z.string().max(40).optional(),
  floors: z.array(z.object({ id, name: z.string().max(40).default(""), ...drawingShape })).max(19, "Högst 20 våningar på en karta.").optional(),
}).superRefine((plan, context) => {
  for (const drawing of [plan, ...(plan.floors ?? [])]) {
    const walls = new Set(drawing.walls.map((wall) => wall.id));
    if (drawing.openings.some((opening) => !walls.has(opening.wallId))) context.addIssue({ code: "custom", path: ["openings"], message: "En dörr eller port sitter på en vägg som inte finns." });
  }
  const floorIds = (plan.floors ?? []).map((floor) => floor.id);
  if (new Set(floorIds).size !== floorIds.length || floorIds.includes("plan-1")) context.addIssue({ code: "custom", path: ["floors"], message: "Två våningar har samma id." });
});

// ---------- Numbers in Swedish ----------

/** "12 500 mm" (a no-break space between the thousands, as Swedish writes them). */
export const formatMm = (value: number) => `${Math.round(value).toLocaleString("sv-SE").replace(/\s/g, " ")} mm`;
/** "12,5 m", "120 m". */
export const formatM = (valueMm: number) => `${(Math.round(valueMm / 100) / 10).toLocaleString("sv-SE")} m`;
/** "24,5 m²". */
export const formatArea = (squareMm: number) => `${(Math.round(squareMm / 100_000) / 10).toLocaleString("sv-SE")} m²`;
/**
 * A length typed by a person: "4500" (mm), "4 500", "4,5 m", "4.5m", "450 cm" → mm; null when it cannot be read or is not positive.
 * `unit` is what a bare number means.
 */
export function parseLength(text: string, unit: "mm" | "m" = "mm"): number | null {
  const match = text.trim().toLowerCase().replace(/\s/g, "").replace(",", ".").match(/^(\d+(?:\.\d+)?|\.\d+)(mm|cm|m)?$/);
  if (!match) return null;
  const value = Number(match[1]) * ({ mm: 1, cm: 10, m: 1000 }[match[2] ?? unit] ?? 1);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

// ---------- The sheet and the scale ----------

/** The sheet's real size in mm: its width from the scale (or the assumed width), its height from the aspect. */
export function sheetOf(plan: FloorPlan | null | undefined, aspect: number) {
  const width = plan?.mmPerWidth ?? ASSUMED_WIDTH_MM;
  return { width, height: width / (aspect || 1) };
}
/** Per cent of the sheet ↔ mm. */
export const percentToMm = (point: Point, sheet: { width: number; height: number }): Point => ({ x: point.x / 100 * sheet.width, y: point.y / 100 * sheet.height });
export const mmToPercent = (point: Point, sheet: { width: number; height: number }): Point => ({ x: point.x / sheet.width * 100, y: point.y / sheet.height * 100 });

/**
 * Sätt skala: two points on the picture (per cent of its width and height) and the real distance between them in mm give the sheet's
 * real width. The picture's aspect turns a step down into the same unit as a step across. Null when the points are (almost) the same.
 */
export function calibrate(a: Point, b: Point, realMm: number, aspect: number): number | null {
  const across = (b.x - a.x) / 100;
  const down = (b.y - a.y) / 100 / (aspect || 1);
  const widths = Math.hypot(across, down);
  if (!(widths > 0.002) || !(realMm > 0)) return null;
  return Math.round(realMm / widths);
}
/**
 * A new scale on a picture: the drawn walls, doors and names stay where they lie on the picture, so their lengths in mm follow the new
 * scale (a scanned plan traced before the scale was set gets its right measures).
 */
export function rescalePlan(plan: FloorPlan, mmPerWidth: number): FloorPlan {
  const factor = mmPerWidth / (plan.mmPerWidth ?? ASSUMED_WIDTH_MM);
  const s = (value: number) => Math.round(value * factor);
  return {
    mmPerWidth,
    walls: plan.walls.map((wall) => ({ ...wall, x1: s(wall.x1), y1: s(wall.y1), x2: s(wall.x2), y2: s(wall.y2) })),
    openings: plan.openings.map((opening) => ({ ...opening, offset: s(opening.offset), width: Math.max(100, s(opening.width)) })),
    rooms: plan.rooms.map((room) => ({ ...room, x: s(room.x), y: s(room.y) })),
  };
}

/**
 * The scale bar: a round length (1, 2 or 5 × 10ⁿ mm) that is about `targetPx` long on the screen, with its label ("0–10 m", "0–500 mm").
 * `mmPerPx` is how many mm one screen pixel shows now (the zoom included).
 */
export function scaleBar(mmPerPx: number, targetPx = 110): { mm: number; px: number; label: string } {
  const want = Math.max(1, mmPerPx * targetPx);
  const power = 10 ** Math.floor(Math.log10(want));
  const step = [1, 2, 5, 10].map((factor) => factor * power).filter((value) => value <= want).at(-1) ?? power;
  return { mm: step, px: step / mmPerPx, label: step >= 1000 ? `0–${formatM(step)}` : `0–${formatMm(step)}` };
}

// ---------- Walls ----------

const round = (value: number) => Math.round(value);
export const wallLength = (wall: Pick<Wall, "x1" | "y1" | "x2" | "y2">) => Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const same = (a: Point, b: Point, tolerance = JOIN_MM) => distance(a, b) <= tolerance;
const ends = (wall: Wall): [Point, Point] => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }];

/** Where a point lies along a wall: `t` 0–1 from the start, `offset` in mm, the nearest point on it and the distance to it. */
export function projectOnWall(wall: Wall, point: Point) {
  const length = wallLength(wall);
  if (!length) return { t: 0, offset: 0, at: { x: wall.x1, y: wall.y1 }, distance: distance(point, { x: wall.x1, y: wall.y1 }) };
  const dx = (wall.x2 - wall.x1) / length;
  const dy = (wall.y2 - wall.y1) / length;
  const along = Math.min(length, Math.max(0, (point.x - wall.x1) * dx + (point.y - wall.y1) * dy));
  const at = { x: wall.x1 + dx * along, y: wall.y1 + dy * along };
  return { t: along / length, offset: along, at, distance: distance(point, at) };
}
/** The wall nearest a point within `tolerance` mm (its body, thickness included), or null. */
export function nearestWall(plan: FloorPlan, point: Point, tolerance: number): Wall | null {
  let best: { wall: Wall; distance: number } | null = null;
  for (const wall of plan.walls) {
    const hit = projectOnWall(wall, point).distance - wall.thickness / 2;
    if (hit <= tolerance && (!best || hit < best.distance)) best = { wall, distance: hit };
  }
  return best?.wall ?? null;
}

/**
 * A corner moved: every wall end lying at `from` (within JOIN_MM) goes to `to`, so walls that meet stay joined. Doors and gates keep
 * their place along their wall, kept inside it.
 */
export function moveJoint(plan: FloorPlan, from: Point, to: Point): FloorPlan {
  const target = { x: round(to.x), y: round(to.y) };
  const walls = plan.walls.map((wall) => {
    const [start, end] = ends(wall);
    return { ...wall, ...(same(start, from) ? { x1: target.x, y1: target.y } : {}), ...(same(end, from) ? { x2: target.x, y2: target.y } : {}) };
  });
  return withOpeningsInside({ ...plan, walls });
}
/** A whole wall moved by (dx, dy) mm: its two corners move, and the walls joined to them stretch with them. */
export function moveWall(plan: FloorPlan, wallId: string, dx: number, dy: number): FloorPlan {
  const wall = plan.walls.find((item) => item.id === wallId);
  if (!wall) return plan;
  const [start, end] = ends(wall);
  const corners = [start, end];
  const walls = plan.walls.map((item) => {
    const [a, b] = ends(item);
    const moveA = corners.some((corner) => same(corner, a));
    const moveB = corners.some((corner) => same(corner, b));
    return { ...item, ...(moveA ? { x1: round(a.x + dx), y1: round(a.y + dy) } : {}), ...(moveB ? { x2: round(b.x + dx), y2: round(b.y + dy) } : {}) };
  });
  return withOpeningsInside({ ...plan, walls });
}
/** Längd: the wall gets an exact length; its start stays, its end moves along the wall (and the walls joined there follow). */
export function setWallLength(plan: FloorPlan, wallId: string, lengthMm: number): FloorPlan {
  const wall = plan.walls.find((item) => item.id === wallId);
  const length = wall ? wallLength(wall) : 0;
  if (!wall || !(lengthMm > 0)) return plan;
  const dir = length ? { x: (wall.x2 - wall.x1) / length, y: (wall.y2 - wall.y1) / length } : { x: 1, y: 0 };
  return moveJoint(plan, { x: wall.x2, y: wall.y2 }, { x: wall.x1 + dir.x * lengthMm, y: wall.y1 + dir.y * lengthMm });
}
/** A wall removed, with its doors and gates. */
export function removeWall(plan: FloorPlan, wallId: string): FloorPlan {
  return { ...plan, walls: plan.walls.filter((wall) => wall.id !== wallId), openings: plan.openings.filter((opening) => opening.wallId !== wallId) };
}

// ---------- Doors and gates ----------

/** An opening kept inside its wall: never wider than the wall, its centre at least half its width from each end. */
export function clampOpening(opening: Opening, wall: Wall): Opening {
  const length = wallLength(wall);
  const width = Math.max(1, Math.min(opening.width, Math.floor(length)));
  const offset = Math.min(length - width / 2, Math.max(width / 2, opening.offset));
  return { ...opening, width, offset: round(offset) };
}
function withOpeningsInside(plan: FloorPlan): FloorPlan {
  const walls = new Map(plan.walls.map((wall) => [wall.id, wall]));
  return { ...plan, openings: plan.openings.flatMap((opening) => { const wall = walls.get(opening.wallId); return wall ? [clampOpening(opening, wall)] : []; }) };
}
/** A new door or gate on a wall, centred where the point meets it, kept inside the wall. */
export function openingOnWall(wall: Wall, point: Point, kind: OpeningKind, id = newPlanId("o")): Opening {
  return clampOpening({ id, wallId: wall.id, kind, offset: projectOnWall(wall, point).offset, width: DEFAULT_OPENING_MM[kind], flip: false }, wall);
}
/**
 * The pieces of a wall that are drawn: the wall minus its openings, as segments in mm (an opening is a gap). The openings in order
 * along the wall, overlapping ones merged.
 */
export function wallPieces(wall: Wall, openings: readonly Opening[]): { x1: number; y1: number; x2: number; y2: number }[] {
  const length = wallLength(wall);
  if (!length) return [];
  const gaps = openings.filter((opening) => opening.wallId === wall.id).map((opening) => [Math.max(0, opening.offset - opening.width / 2), Math.min(length, opening.offset + opening.width / 2)] as const)
    .sort((a, b) => a[0] - b[0]);
  const at = (along: number) => ({ x: wall.x1 + (wall.x2 - wall.x1) * along / length, y: wall.y1 + (wall.y2 - wall.y1) * along / length });
  const pieces: { x1: number; y1: number; x2: number; y2: number }[] = [];
  let from = 0;
  for (const [start, end] of gaps) {
    if (start > from) { const a = at(from), b = at(start); pieces.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
    from = Math.max(from, end);
  }
  if (from < length) { const a = at(from), b = at(length); pieces.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
  return pieces;
}

// ---------- Snapping ----------

export type SnapKind = "corner" | "midpoint" | "wall" | "perpendicular" | "angle" | "grid" | "free";
export type Snap = { point: Point; kind: SnapKind; corner?: Point; /** The wall the point lies on (midpoint, wall, perpendicular). */ wallId?: string };
/** What the mark by the pointer says about where the point landed. */
export const SNAP_LABEL: Record<SnapKind, string> = { corner: "Hörn", midpoint: "Mitt på vägg", wall: "På vägg", perpendicular: "Vinkelrätt", angle: "Rät vinkel", grid: "Rutnät", free: "Fritt" };

/** How far along a ray (from `from` in the unit direction `dir`) it meets a wall's centre line, or null when it never does. */
function rayMeetsWall(from: Point, dir: Point, wall: Wall): number | null {
  const ex = wall.x2 - wall.x1, ey = wall.y2 - wall.y1;
  const cross = dir.x * ey - dir.y * ex;
  if (Math.abs(cross) < 1e-9) return null;
  const qx = wall.x1 - from.x, qy = wall.y1 - from.y;
  const t = (qx * ey - qy * ex) / cross;
  const s = (qx * dir.y - qy * dir.x) / cross;
  return s >= 0 && s <= 1 && t > 0 ? t : null;
}
/**
 * Where a drawn point lands (2026-12-07: snap to 90°/45°, a 100 mm grid and existing wall ends, with a visible mark; more
 * since 2026-12-10, "fler CAD-funktioner"):
 * 1. an existing corner within `tolerance` mm wins, then the middle of a wall (`walls`);
 * 2. then, while a wall is drawn from `from` with `ortho` (the default), the direction snaps to the nearest 45° – and the new wall
 *    ends exactly on a wall it meets near the pointer, else its length snaps to the grid;
 * 3. else (no `from`, or `ortho` off) a wall under the pointer takes the point: at the foot of the perpendicular from `from` when
 *    the pointer is near it, else at a round distance from the wall's start;
 * 4. else the point snaps to the grid.
 * `free` (Alt held) skips 2–4; `objects: false` skips the corners, middles and walls (only the angle and the grid are left).
 * Without `walls` the answer is what it was before 2026-12-10.
 */
export function snapPoint(point: Point, options: { corners: readonly Point[]; walls?: readonly Wall[]; from?: Point | null; tolerance: number; grid?: number; free?: boolean; ortho?: boolean; objects?: boolean }): Snap {
  const grid = options.grid ?? GRID_MM;
  const objects = options.objects ?? true;
  const walls = objects ? options.walls ?? [] : [];
  if (objects) {
    let best: Point | null = null;
    for (const corner of options.corners) if (distance(corner, point) <= options.tolerance && (!best || distance(corner, point) < distance(best, point))) best = corner;
    if (best) return { point: { ...best }, kind: "corner", corner: best };
    let middle: { at: Point; wallId: string; d: number } | null = null;
    for (const wall of walls) {
      const at = { x: round((wall.x1 + wall.x2) / 2), y: round((wall.y1 + wall.y2) / 2) };
      const d = distance(at, point);
      if (d <= options.tolerance && (!middle || d < middle.d)) middle = { at, wallId: wall.id, d };
    }
    if (middle) return { point: middle.at, kind: "midpoint", wallId: middle.wallId };
  }
  if (options.free) return { point: { x: round(point.x), y: round(point.y) }, kind: "free" };
  const from = options.from ?? null;
  if (from && (options.ortho ?? true)) {
    const dx = point.x - from.x;
    const dy = point.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length > 0) {
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      // A wall the new wall meets near the pointer: it ends exactly there (an inner wall up to an outer one).
      const along = dx * dir.x + dy * dir.y;
      let meets: { t: number; wallId: string } | null = null;
      for (const wall of walls) {
        const t = rayMeetsWall(from, dir, wall);
        if (t !== null && t > JOIN_MM && Math.abs(t - along) <= options.tolerance && (!meets || Math.abs(t - along) < Math.abs(meets.t - along))) meets = { t, wallId: wall.id };
      }
      if (meets) return { point: { x: round(from.x + dir.x * meets.t), y: round(from.y + dir.y * meets.t) }, kind: "wall", wallId: meets.wallId };
      const snapped = Math.max(grid, Math.round(length / grid) * grid);
      return { point: { x: round(from.x + dir.x * snapped), y: round(from.y + dir.y * snapped) }, kind: "angle" };
    }
  }
  let on: { wall: Wall; offset: number; d: number } | null = null;
  for (const wall of walls) {
    if (wallLength(wall) < JOIN_MM) continue;
    const hit = projectOnWall(wall, point);
    if (hit.distance <= options.tolerance && (!on || hit.distance < on.d)) on = { wall, offset: hit.offset, d: hit.distance };
  }
  if (on) {
    const { wall, offset } = on;
    const length = wallLength(wall);
    const at = (along: number) => ({ x: round(wall.x1 + (wall.x2 - wall.x1) * along / length), y: round(wall.y1 + (wall.y2 - wall.y1) * along / length) });
    if (from) {
      const foot = projectOnWall(wall, from);
      if (foot.t > 0 && foot.t < 1 && foot.distance > JOIN_MM && distance(foot.at, point) <= options.tolerance) return { point: at(foot.offset), kind: "perpendicular", wallId: wall.id };
    }
    const even = Math.min(length, Math.max(0, Math.round(offset / grid) * grid));
    return { point: at(Math.abs(even - offset) <= options.tolerance ? even : offset), kind: "wall", wallId: wall.id };
  }
  return { point: { x: round(point.x / grid) * grid, y: round(point.y / grid) * grid }, kind: "grid" };
}
/** Every wall end, once. */
export function cornersOf(plan: FloorPlan, except?: Point): Point[] {
  const out: Point[] = [];
  for (const wall of plan.walls) for (const end of ends(wall)) if ((!except || !same(end, except)) && !out.some((known) => same(known, end))) out.push(end);
  return out;
}
/** The point `lengthMm` from `from` towards `toward` (Enter after a typed length while drawing). */
export function pointAtLength(from: Point, toward: Point, lengthMm: number): Point {
  const length = distance(from, toward);
  const dir = length ? { x: (toward.x - from.x) / length, y: (toward.y - from.y) / length } : { x: 1, y: 0 };
  return { x: round(from.x + dir.x * lengthMm), y: round(from.y + dir.y * lengthMm) };
}

// ---------- Angles and typed measures while drawing (2026-12-10) ----------

/**
 * The direction from `a` to `b` in degrees as it looks on the sheet: 0° to the right, 90° straight up, counted anticlockwise, 0–360
 * with one decimal. (The sheet's y grows downwards, so the sign is turned.)
 */
export function angleOf(a: Point, b: Point): number {
  if (a.x === b.x && a.y === b.y) return 0;
  const degrees = Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI;
  return (Math.round(degrees * 10) / 10 + 360) % 360;
}
/** "45°", "22,5°". */
export const formatAngle = (degrees: number) => `${(Math.round(degrees * 10) / 10).toLocaleString("sv-SE")}°`;
/** The point `lengthMm` from `from` in the direction `degrees` (as angleOf counts them). */
export function pointAtAngle(from: Point, lengthMm: number, degrees: number): Point {
  const radians = degrees * Math.PI / 180;
  return { x: round(from.x + Math.cos(radians) * lengthMm), y: round(from.y - Math.sin(radians) * lengthMm) };
}
/**
 * What is typed while a wall is drawn: a length ("4500", "4,5 m") or a length and a direction with `<` between them ("4500<30":
 * 4 500 mm at 30°). Null when it cannot be read.
 */
export function parseDrawInput(text: string): { length: number; angle: number | null } | null {
  const parts = text.split("<");
  if (parts.length > 2) return null;
  const length = parseLength(parts[0]);
  if (!length) return null;
  if (parts.length === 1) return { length, angle: null };
  const raw = parts[1].trim().replace("°", "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return null;
  return { length, angle: ((Number(raw) % 360) + 360) % 360 };
}

/**
 * Dela väggen: one wall becomes two that meet at the point of it nearest `at`, so a part of it can be moved or removed and another
 * wall can be joined there. Doors, gates and windows stay where they sit, each on the piece that holds its middle. Nothing happens
 * closer than `margin` mm to an end.
 */
export function splitWall(plan: FloorPlan, wallId: string, at: Point, newId: string = newPlanId("w"), margin = 50): FloorPlan {
  const wall = plan.walls.find((item) => item.id === wallId);
  if (!wall) return plan;
  const length = wallLength(wall);
  const hit = projectOnWall(wall, at);
  if (hit.offset < margin || hit.offset > length - margin) return plan;
  const cut = { x: round(hit.at.x), y: round(hit.at.y) };
  const first: Wall = { ...wall, x2: cut.x, y2: cut.y };
  const second: Wall = { ...wall, id: newId, x1: cut.x, y1: cut.y };
  const walls = plan.walls.flatMap((item) => item.id === wallId ? [first, second] : [item]);
  const openings = plan.openings.map((opening) => {
    if (opening.wallId !== wallId) return opening;
    return opening.offset <= hit.offset ? clampOpening(opening, first) : clampOpening({ ...opening, wallId: newId, offset: opening.offset - hit.offset }, second);
  });
  return { ...plan, walls, openings };
}

// ---------- A rectangular premises (Ny ritning → Rektangulär lokal) ----------

/**
 * Rektangulär lokal: the four outer walls of a `widthMm` × `lengthMm` room, with a margin round it, and the sheet that holds it (its
 * size in mm and aspect – within the map's 0.2–5). A 4 × 5 m room and a 120 × 60 m hall are made the same way.
 */
export function rectanglePlan(widthMm: number, lengthMm: number, thickness = OUTER_WALL_MM): { plan: FloorPlan; aspect: number } {
  const margin = Math.max(1000, Math.round(Math.max(widthMm, lengthMm) * 0.08 / 100) * 100);
  let sheetW = widthMm + 2 * margin;
  let sheetH = lengthMm + 2 * margin;
  // The map's aspect is kept within 0.2–5: a long corridor gets a taller sheet.
  if (sheetW / sheetH > 5) sheetH = sheetW / 5;
  if (sheetW / sheetH < 0.2) sheetW = sheetH * 0.2;
  const x0 = round((sheetW - widthMm) / 2), y0 = round((sheetH - lengthMm) / 2);
  const corners = [{ x: x0, y: y0 }, { x: x0 + widthMm, y: y0 }, { x: x0 + widthMm, y: y0 + lengthMm }, { x: x0, y: y0 + lengthMm }];
  const walls = corners.map((corner, index) => {
    const next = corners[(index + 1) % 4];
    return { id: newPlanId("w"), x1: corner.x, y1: corner.y, x2: next.x, y2: next.y, thickness };
  });
  return { plan: { mmPerWidth: round(sheetW), walls, openings: [], rooms: [] }, aspect: Math.round(sheetW / sheetH * 1000) / 1000 };
}
// ---------- The example premises (Prova med exempel on a machine or part) ----------

/** The example's sheet: 24 × 15 m (the proportions of SAMPLE_ASPECT in ./image-map.ts). */
export const SAMPLE_SHEET = { width: 24_000, height: 15_000 };
/**
 * Prova med exempel (2026-12-11: "förslagsritningen måste vara mycket bättre"): a drawn premises of 21 × 12 m in real
 * measures, made of the same walls, doors, gates, windows and room names as the person draws – so everything in it can be chosen,
 * measured, moved and removed. A pump hall with an entrance and a gate, an electrical room, a control room, an office and a store
 * with its own gate. Own invented premises; not a picture and not from any drawing.
 */
export function samplePremises(): FloorPlan {
  const wall = (x1: number, y1: number, x2: number, y2: number, thickness = DEFAULT_WALL_MM): Wall => ({ id: newPlanId("w"), x1, y1, x2, y2, thickness });
  const top = wall(1500, 1500, 22_500, 1500, OUTER_WALL_MM), right = wall(22_500, 1500, 22_500, 13_500, OUTER_WALL_MM);
  const bottom = wall(1500, 13_500, 22_500, 13_500, OUTER_WALL_MM), left = wall(1500, 1500, 1500, 13_500, OUTER_WALL_MM);
  // The wall between the hall and the rooms on the right, the rooms' own walls and the entrance in the hall's corner.
  const middle = wall(13_000, 1500, 13_000, 13_500), underElectrical = wall(13_000, 6000, 22_500, 6000), overStore = wall(13_000, 10_000, 22_500, 10_000);
  const office = wall(18_000, 6000, 18_000, 10_000), entranceSide = wall(5000, 10_500, 5000, 13_500), entranceTop = wall(1500, 10_500, 5000, 10_500);
  const opening = (on: Wall, kind: OpeningKind, offset: number, width = DEFAULT_OPENING_MM[kind], flip = false): Opening => ({ id: newPlanId("o"), wallId: on.id, kind, offset, width, flip });
  const room = (name: string, x: number, y: number): RoomLabel => ({ id: newPlanId("r"), name, x, y });
  return {
    mmPerWidth: SAMPLE_SHEET.width,
    walls: [top, right, bottom, left, middle, underElectrical, overStore, office, entranceSide, entranceTop],
    openings: [
      opening(bottom, "door", 1700, 1000, true), opening(bottom, "gate", 7500, 3000), opening(bottom, "gate", 16_300, 2400),
      opening(entranceTop, "door", 2100), opening(middle, "door", 2300), opening(middle, "door", 6700, 900, true), opening(middle, "door", 10_300),
      opening(office, "door", 2800),
      opening(top, "window", 3000, 1500), opening(top, "window", 7000, 1500), opening(left, "window", 2500, 1500), opening(left, "window", 6000, 1500),
      opening(right, "window", 6500, 1500),
    ],
    rooms: [room("Pumprum", 8600, 2900), room("Elrum", 17_750, 2600), room("Kontrollrum", 15_500, 6900), room("Kontor", 20_250, 6900), room("Entré", 3250, 11_400)],
  };
}

/** The box round every wall and name, or null for an empty plan. */
export function planBounds(plan: FloorPlan): { x: number; y: number; w: number; h: number } | null {
  const xs = [...plan.walls.flatMap((wall) => [wall.x1, wall.x2]), ...plan.rooms.map((room) => room.x)];
  const ys = [...plan.walls.flatMap((wall) => [wall.y1, wall.y2]), ...plan.rooms.map((room) => room.y)];
  if (!xs.length) return null;
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// ---------- Rooms: the closed ring of walls round a name ----------

/** The polygon's area (shoelace), positive or negative by its direction. */
export function signedArea(polygon: readonly Point[]): number {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index], b = polygon[(index + 1) % polygon.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}
export function insidePolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The closed areas the walls make (the faces of the plan as a planar graph): wall ends within JOIN_MM are one corner, and a wall that
 * ends on another wall's middle (a T) splits that wall there. Crossing walls without a shared corner are not split. Each face is a
 * polygon along the wall centre lines; the outside of each group of walls is a face too (the largest of its group).
 */
export function planFaces(plan: FloorPlan): Point[][] {
  const vertices: Point[] = [];
  const vertexOf = (point: Point) => {
    const known = vertices.findIndex((vertex) => same(vertex, point));
    if (known >= 0) return known;
    vertices.push({ x: point.x, y: point.y });
    return vertices.length - 1;
  };
  const allEnds = plan.walls.flatMap(ends);
  const edges = new Set<string>();
  for (const wall of plan.walls) {
    if (wallLength(wall) < JOIN_MM) continue;
    // The T-joins on this wall: other walls' ends that lie on its middle.
    const stops = allEnds.map((end) => ({ end, hit: projectOnWall(wall, end) })).filter(({ hit }) => hit.distance <= JOIN_MM && hit.t > 0.0001 && hit.t < 0.9999)
      .sort((a, b) => a.hit.t - b.hit.t).map(({ hit }) => hit.at);
    const chain = [{ x: wall.x1, y: wall.y1 }, ...stops, { x: wall.x2, y: wall.y2 }].map(vertexOf);
    for (let index = 1; index < chain.length; index += 1) {
      const a = chain[index - 1], b = chain[index];
      if (a !== b) edges.add(a < b ? `${a}:${b}` : `${b}:${a}`);
    }
  }
  // Each corner's ways out, sorted by angle.
  const out = new Map<number, number[]>();
  for (const edge of edges) {
    const [a, b] = edge.split(":").map(Number);
    out.set(a, [...(out.get(a) ?? []), b]);
    out.set(b, [...(out.get(b) ?? []), a]);
  }
  const angle = (from: number, to: number) => Math.atan2(vertices[to].y - vertices[from].y, vertices[to].x - vertices[from].x);
  for (const [vertex, list] of out) list.sort((a, b) => angle(vertex, a) - angle(vertex, b));
  // Walk every directed edge once: at each corner turn to the next way out after the one we came by.
  const used = new Set<string>();
  const faces: Point[][] = [];
  for (const edge of edges) {
    const [a, b] = edge.split(":").map(Number);
    for (const [start, next] of [[a, b], [b, a]]) {
      if (used.has(`${start}>${next}`)) continue;
      const face: number[] = [];
      let from = start, to = next;
      for (let steps = 0; steps < 10_000 && !used.has(`${from}>${to}`); steps += 1) {
        used.add(`${from}>${to}`);
        face.push(from);
        const ways = out.get(to) ?? [];
        const back = ways.indexOf(from);
        const turn = ways[(back - 1 + ways.length) % ways.length];
        from = to;
        to = turn;
      }
      if (face.length >= 3) faces.push(face.map((index) => vertices[index]));
    }
  }
  return faces;
}
/** The room round a point: the smallest closed ring of walls that holds it, and its area in mm²; null when the walls do not close round it. */
export function roomAt(plan: FloorPlan, point: Point): { polygon: Point[]; area: number } | null {
  return roomIn(planFaces(plan), point);
}
/** roomAt for faces worked out once (planFaces), when many names are looked up in one plan. */
export function roomIn(faces: readonly Point[][], point: Point): { polygon: Point[]; area: number } | null {
  let best: { polygon: Point[]; area: number } | null = null;
  for (const face of faces) {
    const area = Math.abs(signedArea(face));
    if (area > 0 && insidePolygon(point, face) && (!best || area < best.area)) best = { polygon: face, area };
  }
  return best;
}

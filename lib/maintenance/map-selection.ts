import { clampOpening, emptyPlan, JOIN_MM, newPlanId, sheetOf, type FloorPlan, type Opening, type Point, type RoomLabel, type Wall } from "./floor-plan";
import { movedElement, newElementId, type ImageMap, type MapElement } from "./image-map";

/**
 * Markera flera på bildkartan (2026-12-07): what a box drawn with Skift holds, and moving, removing, aligning and spreading
 * several things at once – elements (per cent of the sheet) and the drawn plan (mm) together. Pure functions, tested in
 * tests/map-selection.test.ts.
 */

/** A box in per cent of the sheet. */
export type PercentBox = { x1: number; y1: number; x2: number; y2: number };
const inside = (point: Point, box: PercentBox) => point.x >= Math.min(box.x1, box.x2) && point.x <= Math.max(box.x1, box.x2) && point.y >= Math.min(box.y1, box.y2) && point.y <= Math.max(box.y1, box.y2);
/** Where an element is for a box: a point by its place, an area by its middle, a line by its middle. */
export function elementAnchor(element: MapElement): Point {
  if (element.type === "area") return { x: element.x + element.w / 2, y: element.y + element.h / 2 };
  if (element.type === "line") return { x: (element.x1 + element.x2) / 2, y: (element.y1 + element.y2) / 2 };
  return { x: element.x, y: element.y };
}

/** Whether the segment a–b lies in or crosses the box (clipped against its four edges). */
function segmentTouches(a: Point, b: Point, box: PercentBox): boolean {
  const minX = Math.min(box.x1, box.x2), maxX = Math.max(box.x1, box.x2), minY = Math.min(box.y1, box.y2), maxY = Math.max(box.y1, box.y2);
  const dx = b.x - a.x, dy = b.y - a.y;
  let from = 0, to = 1;
  for (const [p, q] of [[-dx, a.x - minX], [dx, maxX - a.x], [-dy, a.y - minY], [dy, maxY - a.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > to) return false; if (r > from) from = r; } else { if (r < from) return false; if (r < to) to = r; }
  }
  return true;
}
/**
 * How a box marks (2026-12-10): `inside` takes what lies wholly in it (a box drawn to the right), `touch` also what it only crosses
 * (a box drawn to the left) – a long wall is then marked without the box holding all of it.
 */
export type BoxMode = "inside" | "touch";

/**
 * Everything the box marks: elements by their anchor, walls with both ends inside (and their doors), room names. With `touch` also
 * the walls and lines the box crosses and the areas it overlaps.
 */
export function itemsInBox(map: ImageMap, box: PercentBox, mode: BoxMode = "inside"): string[] {
  const sheet = sheetOf(map.plan, map.aspect);
  const pct = (x: number, y: number) => ({ x: x / sheet.width * 100, y: y / sheet.height * 100 });
  const plan = map.plan;
  const touch = mode === "touch";
  const walls = plan ? plan.walls.filter((wall) => {
    const a = pct(wall.x1, wall.y1), b = pct(wall.x2, wall.y2);
    return touch ? segmentTouches(a, b, box) : inside(a, box) && inside(b, box);
  }).map((wall) => wall.id) : [];
  const wallSet = new Set(walls);
  const minX = Math.min(box.x1, box.x2), maxX = Math.max(box.x1, box.x2), minY = Math.min(box.y1, box.y2), maxY = Math.max(box.y1, box.y2);
  const touched = (element: MapElement) => element.type === "line" ? segmentTouches({ x: element.x1, y: element.y1 }, { x: element.x2, y: element.y2 }, box)
    : element.type === "area" ? element.x <= maxX && element.x + element.w >= minX && element.y <= maxY && element.y + element.h >= minY
    : inside(elementAnchor(element), box);
  return [
    ...map.elements.filter((element) => touch ? touched(element) : inside(elementAnchor(element), box)).map((element) => element.id),
    ...walls,
    ...(plan ? plan.openings.filter((opening) => wallSet.has(opening.wallId)).map((opening) => opening.id) : []),
    ...(plan ? plan.rooms.filter((room) => inside(pct(room.x, room.y), box)).map((room) => room.id) : []),
  ];
}
/** Everything on the map (Ctrl+A): the elements, the walls with their doors, and the room names. */
export function allItems(map: ImageMap): string[] {
  return [...map.elements.map((element) => element.id), ...(map.plan ? [...map.plan.walls, ...map.plan.openings, ...map.plan.rooms].map((item) => item.id) : [])];
}

/** The box round the chosen things in per cent of the sheet (Zooma till markerat, and the middle they turn round), or null. */
export function selectionBounds(map: ImageMap, ids: readonly string[]): PercentBox | null {
  const chosen = new Set(ids);
  const sheet = sheetOf(map.plan, map.aspect);
  const points: Point[] = [];
  for (const element of map.elements) {
    if (!chosen.has(element.id)) continue;
    if (element.type === "area") points.push({ x: element.x, y: element.y }, { x: element.x + element.w, y: element.y + element.h });
    else if (element.type === "line") points.push({ x: element.x1, y: element.y1 }, { x: element.x2, y: element.y2 });
    else points.push({ x: element.x, y: element.y });
  }
  const pct = (x: number, y: number) => ({ x: x / sheet.width * 100, y: y / sheet.height * 100 });
  for (const wall of map.plan?.walls ?? []) if (chosen.has(wall.id)) points.push(pct(wall.x1, wall.y1), pct(wall.x2, wall.y2));
  for (const room of map.plan?.rooms ?? []) if (chosen.has(room.id)) points.push(pct(room.x, room.y));
  for (const opening of map.plan?.openings ?? []) {
    const wall = chosen.has(opening.id) ? map.plan!.walls.find((item) => item.id === opening.wallId) : null;
    const length = wall ? Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) : 0;
    if (wall && length) points.push(pct(wall.x1 + (wall.x2 - wall.x1) * opening.offset / length, wall.y1 + (wall.y2 - wall.y1) * opening.offset / length));
  }
  if (!points.length) return null;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

/**
 * The chosen things moved by (dx, dy) per cent of the sheet: elements as one, walls by their corners – a wall left out that meets a
 * moved corner stretches with it, so walls stay joined – and room names; doors follow their walls.
 */
export function moveSelection(map: ImageMap, ids: readonly string[], dx: number, dy: number): ImageMap {
  const chosen = new Set(ids);
  const elements = map.elements.map((element) => chosen.has(element.id) ? movedElement(element, "move", dx, dy) : element);
  if (!map.plan) return { ...map, elements };
  const sheet = sheetOf(map.plan, map.aspect);
  const mx = Math.round(dx / 100 * sheet.width), my = Math.round(dy / 100 * sheet.height);
  const corners: Point[] = map.plan.walls.filter((wall) => chosen.has(wall.id)).flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]);
  const atCorner = (x: number, y: number) => corners.some((corner) => Math.hypot(corner.x - x, corner.y - y) <= JOIN_MM);
  const plan: FloorPlan = {
    ...map.plan,
    walls: map.plan.walls.map((wall) => ({
      ...wall,
      ...(atCorner(wall.x1, wall.y1) ? { x1: wall.x1 + mx, y1: wall.y1 + my } : {}),
      ...(atCorner(wall.x2, wall.y2) ? { x2: wall.x2 + mx, y2: wall.y2 + my } : {}),
    })),
    rooms: map.plan.rooms.map((room) => chosen.has(room.id) ? { ...room, x: room.x + mx, y: room.y + my } : room),
  };
  return { ...map, elements, plan };
}

/** The chosen things removed; a removed wall takes its doors and gates with it. */
export function removeSelection(map: ImageMap, ids: readonly string[]): ImageMap {
  const chosen = new Set(ids);
  const elements = map.elements.filter((element) => !chosen.has(element.id));
  if (!map.plan) return { ...map, elements };
  const walls = map.plan.walls.filter((wall) => !chosen.has(wall.id));
  const kept = new Set(walls.map((wall) => wall.id));
  return { ...map, elements, plan: { ...map.plan, walls, openings: map.plan.openings.filter((opening) => kept.has(opening.wallId) && !chosen.has(opening.id)), rooms: map.plan.rooms.filter((room) => !chosen.has(room.id)) } };
}

export type Align = "left" | "centerX" | "right" | "top" | "middleY" | "bottom";
const isPoint = (element: MapElement): element is Extract<MapElement, { x: number; y: number }> & { type: "button" | "symbol" | "goto" } =>
  element.type === "button" || element.type === "symbol" || element.type === "goto";
/** The chosen symbols, buttons and Gå till on one line: their left, middle or right edge (by their place), or top, middle or bottom. */
export function alignPoints(elements: readonly MapElement[], ids: readonly string[], how: Align): MapElement[] {
  const chosen = elements.filter((element) => ids.includes(element.id) && isPoint(element)) as { x: number; y: number }[];
  if (chosen.length < 2) return [...elements];
  const xs = chosen.map((element) => element.x), ys = chosen.map((element) => element.y);
  const value = { left: Math.min(...xs), right: Math.max(...xs), centerX: (Math.min(...xs) + Math.max(...xs)) / 2, top: Math.min(...ys), bottom: Math.max(...ys), middleY: (Math.min(...ys) + Math.max(...ys)) / 2 }[how];
  const across = how === "left" || how === "right" || how === "centerX";
  return elements.map((element) => ids.includes(element.id) && isPoint(element) ? { ...element, ...(across ? { x: Math.round(value * 10) / 10 } : { y: Math.round(value * 10) / 10 }) } : element);
}
/** The chosen symbols, buttons and Gå till spread evenly between the outermost two, across or down (three or more). */
export function distributePoints(elements: readonly MapElement[], ids: readonly string[], axis: "x" | "y"): MapElement[] {
  const chosen = elements.filter((element) => ids.includes(element.id) && isPoint(element)) as ({ id: string; x: number; y: number })[];
  if (chosen.length < 3) return [...elements];
  const sorted = [...chosen].sort((a, b) => a[axis] - b[axis]);
  const first = sorted[0][axis], last = sorted.at(-1)![axis];
  const at = new Map(sorted.map((element, index) => [element.id, Math.round((first + (last - first) * index / (sorted.length - 1)) * 10) / 10]));
  return elements.map((element) => at.has(element.id) ? { ...element, [axis]: at.get(element.id)! } as MapElement : element);
}

// ---------- Kopiera, klistra in, rotera, spegla, ordning (2026-12-10: "fler CAD-funktioner", högerklicksmenyn) ----------

const clampPct = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100) / 100));
type Sheet = { width: number; height: number };
/** An element with every one of its points sent through `to` (per cent → per cent); an area keeps its box round the two moved corners. */
function mappedElement(element: MapElement, to: (point: Point) => Point): MapElement {
  if (element.type === "line") {
    const a = to({ x: element.x1, y: element.y1 }), b = to({ x: element.x2, y: element.y2 });
    return { ...element, x1: clampPct(a.x), y1: clampPct(a.y), x2: clampPct(b.x), y2: clampPct(b.y) };
  }
  if (element.type === "area") {
    const a = to({ x: element.x, y: element.y }), b = to({ x: element.x + element.w, y: element.y + element.h });
    const x = clampPct(Math.min(a.x, b.x)), y = clampPct(Math.min(a.y, b.y));
    return { ...element, x, y, w: Math.min(100, Math.max(1, Math.round(Math.abs(b.x - a.x) * 100) / 100)), h: Math.min(100, Math.max(1, Math.round(Math.abs(b.y - a.y) * 100) / 100)) };
  }
  const at = to({ x: element.x, y: element.y });
  return { ...element, x: clampPct(at.x), y: clampPct(at.y) };
}

/**
 * What Kopiera holds: the chosen elements (per cent of the sheet they came from), walls, room names and doors – a door, gate or
 * window alone keeps its wall's id, so a copy lands beside it on the same wall. Plain data: it can be pasted on another floor.
 */
export type MapClip = { sheet: Sheet; elements: MapElement[]; walls: Wall[]; openings: Opening[]; rooms: RoomLabel[] };
export function copySelection(map: ImageMap, ids: readonly string[]): MapClip | null {
  const chosen = new Set(ids);
  const plan = map.plan;
  const walls = plan ? plan.walls.filter((wall) => chosen.has(wall.id)) : [];
  const held = new Set(walls.map((wall) => wall.id));
  const clip: MapClip = {
    sheet: sheetOf(plan, map.aspect),
    elements: map.elements.filter((element) => chosen.has(element.id)),
    walls,
    openings: plan ? plan.openings.filter((opening) => held.has(opening.wallId) || chosen.has(opening.id)) : [],
    rooms: plan ? plan.rooms.filter((room) => chosen.has(room.id)) : [],
  };
  return clip.elements.length + clip.walls.length + clip.openings.length + clip.rooms.length ? clip : null;
}
/** The middle of what the clip holds, in mm of the sheet it came from (Klistra in här puts that point under the pointer), or null. */
export function clipCentre(clip: MapClip): Point | null {
  const points: Point[] = [
    ...clip.walls.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]),
    ...clip.rooms.map((room) => ({ x: room.x, y: room.y })),
    ...clip.elements.flatMap((element) => (element.type === "line" ? [{ x: element.x1, y: element.y1 }, { x: element.x2, y: element.y2 }]
      : element.type === "area" ? [{ x: element.x, y: element.y }, { x: element.x + element.w, y: element.y + element.h }] : [{ x: element.x, y: element.y }])
      .map((point) => ({ x: point.x / 100 * clip.sheet.width, y: point.y / 100 * clip.sheet.height }))),
  ];
  if (!points.length) return null;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
export const clipCount = (clip: MapClip | null) => clip ? clip.elements.length + clip.walls.length + clip.rooms.length + clip.openings.filter((opening) => !clip.walls.some((wall) => wall.id === opening.wallId)).length : 0;

/**
 * Klistra in: the clip as new things with new ids, moved by (dx, dy) mm (kept on the sheet), in their real size also on a sheet of another size. A door
 * copied alone lands beside the original on its wall (and is left out when that wall is gone). Returns the map and the new ids, to
 * mark them.
 */
export function pasteClip(map: ImageMap, clip: MapClip, options: { dx?: number; dy?: number; newId?: (kind: "el" | "w" | "o" | "r") => string } = {}): { map: ImageMap; ids: string[] } {
  const newId = options.newId ?? ((kind) => kind === "el" ? newElementId() : newPlanId(kind));
  const plan = map.plan ?? null;
  const sheet = sheetOf(plan, map.aspect);
  // Walls and room names are never cut, so a paste that would land outside the sheet is pushed back until they fit (or begin at its edge).
  const fit = (values: number[], move: number, max: number) => {
    if (!values.length) return move;
    const low = -Math.min(...values), high = max - Math.max(...values);
    return Math.min(Math.max(move, low), Math.max(low, high));
  };
  const dx = fit([...clip.walls.flatMap((wall) => [wall.x1, wall.x2]), ...clip.rooms.map((room) => room.x)], options.dx ?? 0, sheet.width);
  const dy = fit([...clip.walls.flatMap((wall) => [wall.y1, wall.y2]), ...clip.rooms.map((room) => room.y)], options.dy ?? 0, sheet.height);
  const ids: string[] = [];
  const fresh = (kind: "el" | "w" | "o" | "r") => { const id = newId(kind); ids.push(id); return id; };
  const elements = clip.elements.map((element) => ({
    ...mappedElement(element, (point) => ({ x: (point.x / 100 * clip.sheet.width + dx) / sheet.width * 100, y: (point.y / 100 * clip.sheet.height + dy) / sheet.height * 100 })),
    id: fresh("el"),
  } as MapElement));
  const wallIds = new Map(clip.walls.map((wall) => [wall.id, fresh("w")]));
  const walls = clip.walls.map((wall) => ({ ...wall, id: wallIds.get(wall.id)!, x1: wall.x1 + dx, y1: wall.y1 + dy, x2: wall.x2 + dx, y2: wall.y2 + dy }));
  const rooms = clip.rooms.map((room) => ({ ...room, id: fresh("r"), x: room.x + dx, y: room.y + dy }));
  const openings = clip.openings.flatMap((opening): Opening[] => {
    const copied = wallIds.get(opening.wallId);
    if (copied) return [{ ...opening, id: fresh("o"), wallId: copied }];
    const wall = plan?.walls.find((item) => item.id === opening.wallId);
    return wall ? [clampOpening({ ...opening, id: fresh("o"), offset: opening.offset + opening.width + 200 }, wall)] : [];
  });
  const drawn = walls.length + rooms.length + openings.length > 0;
  const base = plan ?? (drawn ? emptyPlan(null) : null);
  return {
    map: { ...map, elements: [...map.elements, ...elements], plan: base ? { ...base, walls: [...base.walls, ...walls], openings: [...base.openings, ...openings], rooms: [...base.rooms, ...rooms] } : map.plan },
    ids,
  };
}

export type Turn = "cw" | "ccw" | "flipX" | "flipY";
/**
 * Rotera och spegla: the chosen things turned a quarter (`cw` clockwise, `ccw` anticlockwise, as seen on the sheet) or mirrored
 * (`flipX` left ↔ right, `flipY` up ↔ down) round the middle of the box they fill – worked out in mm, so a quarter turn keeps every
 * length on a sheet that is wider than high. Only the chosen walls turn (a wall left out stays), their doors follow them and a
 * mirrored door swings to its other side.
 */
export function transformSelection(map: ImageMap, ids: readonly string[], how: Turn): ImageMap {
  const bounds = selectionBounds(map, ids);
  if (!bounds) return map;
  const chosen = new Set(ids);
  const sheet = sheetOf(map.plan, map.aspect);
  const cx = Math.round((bounds.x1 + bounds.x2) / 2 / 100 * sheet.width), cy = Math.round((bounds.y1 + bounds.y2) / 2 / 100 * sheet.height);
  const turn = (point: Point): Point => how === "cw" ? { x: cx - (point.y - cy), y: cy + (point.x - cx) }
    : how === "ccw" ? { x: cx + (point.y - cy), y: cy - (point.x - cx) }
    : how === "flipX" ? { x: 2 * cx - point.x, y: point.y } : { x: point.x, y: 2 * cy - point.y };
  const turnPct = (point: Point): Point => {
    const at = turn({ x: point.x / 100 * sheet.width, y: point.y / 100 * sheet.height });
    return { x: at.x / sheet.width * 100, y: at.y / sheet.height * 100 };
  };
  const elements = map.elements.map((element) => chosen.has(element.id) ? mappedElement(element, turnPct) : element);
  if (!map.plan) return { ...map, elements };
  const mirrored = how === "flipX" || how === "flipY";
  const turned = new Set(map.plan.walls.filter((wall) => chosen.has(wall.id)).map((wall) => wall.id));
  const plan: FloorPlan = {
    ...map.plan,
    walls: map.plan.walls.map((wall) => {
      if (!turned.has(wall.id)) return wall;
      const a = turn({ x: wall.x1, y: wall.y1 }), b = turn({ x: wall.x2, y: wall.y2 });
      return { ...wall, x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y) };
    }),
    openings: map.plan.openings.map((opening) => mirrored && (turned.has(opening.wallId) || chosen.has(opening.id)) ? { ...opening, flip: !opening.flip } : opening),
    rooms: map.plan.rooms.map((room) => { if (!chosen.has(room.id)) return room; const at = turn(room); return { ...room, x: Math.round(at.x), y: Math.round(at.y) }; }),
  };
  return { ...map, elements, plan };
}

/** Lägg överst / underst: the chosen elements drawn last (over the others) or first (under them), in the order they had. */
export function orderElements(elements: readonly MapElement[], ids: readonly string[], where: "front" | "back"): MapElement[] {
  const chosen = elements.filter((element) => ids.includes(element.id));
  const rest = elements.filter((element) => !ids.includes(element.id));
  return where === "front" ? [...rest, ...chosen] : [...chosen, ...rest];
}

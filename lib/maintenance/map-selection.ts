import { JOIN_MM, sheetOf, type FloorPlan, type Point } from "./floor-plan";
import { movedElement, type ImageMap, type MapElement } from "./image-map";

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

/** Everything inside the box: elements by their anchor, walls with both ends inside (and their doors), room names. */
export function itemsInBox(map: ImageMap, box: PercentBox): string[] {
  const sheet = sheetOf(map.plan, map.aspect);
  const pct = (x: number, y: number) => ({ x: x / sheet.width * 100, y: y / sheet.height * 100 });
  const plan = map.plan;
  const walls = plan ? plan.walls.filter((wall) => inside(pct(wall.x1, wall.y1), box) && inside(pct(wall.x2, wall.y2), box)).map((wall) => wall.id) : [];
  const wallSet = new Set(walls);
  return [
    ...map.elements.filter((element) => inside(elementAnchor(element), box)).map((element) => element.id),
    ...walls,
    ...(plan ? plan.openings.filter((opening) => wallSet.has(opening.wallId)).map((opening) => opening.id) : []),
    ...(plan ? plan.rooms.filter((room) => inside(pct(room.x, room.y), box)).map((room) => room.id) : []),
  ];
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

import { newPlanId, rescalePlan, type FloorPlan } from "./floor-plan";
import type { ImageMap, MapElement } from "./image-map";

/**
 * Våningar på bildkartan (2026-12-07: "flera våningar"): a map may have floors – Plan 1, Plan 2 … – switched with tabs. Each
 * floor has its own walls, doors, gates, windows and room names, and its own symbols and buttons; the picture, the sheet and its scale
 * are shared.
 *
 * Kept additive, inside what a map already stores: the first floor is the plan's own walls, openings and rooms (every map saved before
 * is a one-floor map, "Plan 1"), its name is `plan.floorName`, and the other floors are `plan.floors`. An element on another floor
 * than the first carries that floor's id in `floor`. The editor works on one floor at a time as an ordinary map (floorView) and puts it
 * back (withFloorView). Pure functions, tested in tests/floors.test.ts.
 */
export const FIRST_FLOOR = "plan-1";
export const FIRST_FLOOR_NAME = "Plan 1";
export const MAX_FLOORS = 20;
export type Floor = { id: string; name: string };
type FloorDrawing = Pick<FloorPlan, "walls" | "openings" | "rooms">;
const empty: FloorDrawing = { walls: [], openings: [], rooms: [] };

/** The map's floors in order: the first, then the added ones. */
export function floorsOf(map: Pick<ImageMap, "plan">): Floor[] {
  return [{ id: FIRST_FLOOR, name: map.plan?.floorName?.trim() || FIRST_FLOOR_NAME }, ...(map.plan?.floors ?? []).map((floor) => ({ id: floor.id, name: floor.name }))];
}
/** A known floor, else the first. */
export const floorOr = (map: Pick<ImageMap, "plan">, id: string | null | undefined) => id && floorsOf(map).some((floor) => floor.id === id) ? id : FIRST_FLOOR;
export const floorOfElement = (element: Pick<MapElement, "floor">) => element.floor ?? FIRST_FLOOR;
/** The floor an element lies on, or the first when it is not found. */
export const floorOfId = (map: ImageMap, id: string | null | undefined) => {
  const element = id ? map.elements.find((item) => item.id === id) : null;
  return element ? floorOr(map, floorOfElement(element)) : FIRST_FLOOR;
};

const drawingOf = (plan: FloorPlan | null | undefined, floor: string): FloorDrawing => {
  if (!plan) return empty;
  if (floor === FIRST_FLOOR) return { walls: plan.walls, openings: plan.openings, rooms: plan.rooms };
  const found = plan.floors?.find((item) => item.id === floor);
  return found ? { walls: found.walls, openings: found.openings, rooms: found.rooms } : empty;
};
/** An element tagged for its floor: no `floor` on the first (so a one-floor map stays exactly as before). */
function tagged(element: MapElement, floor: string): MapElement {
  const copy = { ...element };
  delete copy.floor;
  return floor === FIRST_FLOOR ? copy : { ...copy, floor };
}

/** One floor as an ordinary map: its walls and elements, the shared picture and scale. No floor fields inside. */
export function floorView(map: ImageMap, floor: string): ImageMap {
  const id = floorOr(map, floor);
  const elements = map.elements.filter((element) => floorOfElement(element) === id).map((element) => tagged(element, FIRST_FLOOR));
  const hasDrawing = Boolean(map.plan);
  return { background: map.background, aspect: map.aspect, elements, plan: hasDrawing ? { mmPerWidth: map.plan!.mmPerWidth, ...drawingOf(map.plan, id) } : null };
}

/** A floor's view put back into the map: its elements and drawing replace the floor's, the picture, proportions and scale are shared. */
export function withFloorView(map: ImageMap, floor: string, view: ImageMap): ImageMap {
  const id = floorOr(map, floor);
  const others = map.elements.filter((element) => floorOfElement(element) !== id);
  const elements = [...others, ...view.elements.map((element) => tagged(element, id))];
  const drawing = drawingOf(view.plan, FIRST_FLOOR);
  const base: FloorPlan | null = map.plan ?? (view.plan ? { mmPerWidth: null, walls: [], openings: [], rooms: [] } : null);
  if (!base) return { ...map, background: view.background, aspect: view.aspect, elements };
  const plan: FloorPlan = id === FIRST_FLOOR ? { ...base, ...drawing, mmPerWidth: view.plan?.mmPerWidth ?? base.mmPerWidth }
    : { ...base, mmPerWidth: view.plan?.mmPerWidth ?? base.mmPerWidth, floors: (base.floors ?? []).map((item) => item.id === id ? { ...item, ...drawing } : item) };
  return { ...map, background: view.background, aspect: view.aspect, elements, plan };
}

/** Ny våning: an empty floor after the others, "Plan N". Returns the map and the new floor's id. */
export function addFloor(map: ImageMap, name?: string): { map: ImageMap; id: string } {
  const floors = floorsOf(map);
  if (floors.length >= MAX_FLOORS) return { map, id: floors.at(-1)!.id };
  const id = newPlanId("f");
  const plan: FloorPlan = map.plan ?? { mmPerWidth: null, walls: [], openings: [], rooms: [] };
  const taken = new Set(floors.map((floor) => floor.name));
  let number = floors.length + 1;
  while (taken.has(`Plan ${number}`)) number += 1;
  return { map: { ...map, plan: { ...plan, floors: [...(plan.floors ?? []), { id, name: name?.trim() || `Plan ${number}`, ...empty }] } }, id };
}
export function renameFloor(map: ImageMap, floor: string, name: string): ImageMap {
  if (!map.plan && floor !== FIRST_FLOOR) return map;
  const plan: FloorPlan = map.plan ?? { mmPerWidth: null, walls: [], openings: [], rooms: [] };
  const clean = name.slice(0, 40);
  return { ...map, plan: floor === FIRST_FLOOR ? { ...plan, floorName: clean } : { ...plan, floors: (plan.floors ?? []).map((item) => item.id === floor ? { ...item, name: clean } : item) } };
}
/** Ta bort våningen: a floor after the first, with its drawing and its elements. The first floor stays. */
export function removeFloor(map: ImageMap, floor: string): ImageMap {
  if (floor === FIRST_FLOOR || !map.plan?.floors) return map;
  return { ...map, elements: map.elements.filter((element) => floorOfElement(element) !== floor), plan: { ...map.plan, floors: map.plan.floors.filter((item) => item.id !== floor) } };
}
/** A new scale for the picture: every floor's drawing stays on the picture (rescalePlan on each). */
export function rescaleAll(map: ImageMap, mmPerWidth: number): ImageMap {
  const plan: FloorPlan = map.plan ?? { mmPerWidth: null, walls: [], openings: [], rooms: [] };
  const first = rescalePlan(plan, mmPerWidth);
  return { ...map, plan: { ...plan, ...first, floors: (plan.floors ?? []).map((floor) => ({ ...floor, ...drawingOf(rescalePlan({ ...floor, mmPerWidth: plan.mmPerWidth }, mmPerWidth), FIRST_FLOOR) })) } };
}

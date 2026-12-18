import assert from "node:assert/strict";
import test from "node:test";
import { addFloor, FIRST_FLOOR, floorOfId, floorsOf, floorView, removeFloor, renameFloor, rescaleAll, withFloorView } from "../lib/maintenance/floors";
import { floorPlanSchema, wallLength } from "../lib/maintenance/floor-plan";
import { imageMapInputSchema, type ImageMap } from "../lib/maintenance/image-map";

// Våningar (2026-12-07): Plan 1, Plan 2 … each with its own drawing and symbols; old maps are one floor, unchanged.

const wall = (id: string, x2: number) => ({ id, x1: 0, y1: 0, x2, y2: 0, thickness: 150 });
const oneFloor = (): ImageMap => ({ background: { kind: "plan" }, aspect: 2, elements: [{ id: "s1", type: "symbol", label: "", x: 10, y: 10, symbol: "pump", target: null }],
  plan: { mmPerWidth: 20_000, walls: [wall("w1", 4000)], openings: [], rooms: [] } });

test("a map saved before is one floor, Plan 1, and its view is itself", () => {
  const map = oneFloor();
  assert.deepEqual(floorsOf(map), [{ id: FIRST_FLOOR, name: "Plan 1" }]);
  const view = floorView(map, FIRST_FLOOR);
  assert.deepEqual(view.elements, map.elements);
  assert.deepEqual(view.plan?.walls, map.plan?.walls);
  assert.deepEqual(withFloorView(map, FIRST_FLOOR, view), map, "put back unchanged: nothing new is stored");
});

test("a new floor has its own drawing and symbols; the first keeps its own", () => {
  const { map, id } = addFloor(oneFloor());
  assert.deepEqual(floorsOf(map).map((floor) => floor.name), ["Plan 1", "Plan 2"]);
  const second = floorView(map, id);
  assert.equal(second.elements.length, 0);
  assert.equal(second.plan?.walls.length, 0);
  assert.equal(second.plan?.mmPerWidth, 20_000, "the scale is shared");
  const drawn = withFloorView(map, id, { ...second, elements: [{ id: "g", type: "goto", label: "", x: 50, y: 50, target: { kind: "all", floor: FIRST_FLOOR } }], plan: { ...second.plan!, walls: [wall("w2", 8000)] } });
  assert.equal(drawn.elements.find((element) => element.id === "g")?.floor, id, "tagged with its floor");
  assert.equal(drawn.elements.find((element) => element.id === "s1")?.floor, undefined, "the first floor's elements carry nothing");
  assert.deepEqual(floorView(drawn, FIRST_FLOOR).plan?.walls.map((item) => item.id), ["w1"]);
  assert.deepEqual(floorView(drawn, id).plan?.walls.map((item) => item.id), ["w2"]);
  assert.equal(floorOfId(drawn, "g"), id);
  assert.equal(floorOfId(drawn, "nope"), FIRST_FLOOR);
  // The server accepts it all.
  assert.ok(imageMapInputSchema.safeParse(drawn).success);
  assert.ok(floorPlanSchema.safeParse(drawn.plan).success);
});

test("rename, remove (never the first) and a new scale on every floor", () => {
  const { map, id } = addFloor(oneFloor(), "Källare");
  const named = renameFloor(renameFloor(map, FIRST_FLOOR, "Bottenvåning"), id, "Källaren");
  assert.deepEqual(floorsOf(named).map((floor) => floor.name), ["Bottenvåning", "Källaren"]);
  const withWall = withFloorView(named, id, { ...floorView(named, id), plan: { mmPerWidth: 20_000, walls: [wall("w2", 2000)], openings: [], rooms: [] } });
  const twice = rescaleAll(withWall, 40_000);
  assert.equal(wallLength(floorView(twice, FIRST_FLOOR).plan!.walls[0]), 8000);
  assert.equal(wallLength(floorView(twice, id).plan!.walls[0]), 4000, "the other floor follows too");
  assert.equal(floorsOf(removeFloor(twice, FIRST_FLOOR)).length, 2, "the first floor stays");
  const removed = removeFloor(twice, id);
  assert.equal(floorsOf(removed).length, 1);
  assert.ok(!removed.elements.some((element) => element.floor === id));
});

test("the server refuses a door on a missing wall on any floor, and two floors with one id", () => {
  const { map, id } = addFloor(oneFloor());
  const bad = { ...map.plan!, floors: map.plan!.floors!.map((floor) => ({ ...floor, openings: [{ id: "o", wallId: "nope", kind: "door" as const, offset: 1, width: 900, flip: false }] })) };
  assert.equal(floorPlanSchema.safeParse(bad).success, false);
  assert.equal(floorPlanSchema.safeParse({ ...map.plan!, floors: [...map.plan!.floors!, { ...map.plan!.floors![0] }] }).success, false);
  assert.ok(id);
});

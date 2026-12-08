import assert from "node:assert/strict";
import test from "node:test";
import type { ImageMap, MapElement } from "../lib/maintenance/image-map";
import { alignPoints, distributePoints, itemsInBox, moveSelection, removeSelection } from "../lib/maintenance/map-selection";

// Markera flera (2026-12-07): a box, moving several at once with the walls kept joined, removing, aligning and spreading.

const symbol = (id: string, x: number, y: number): MapElement => ({ id, type: "symbol", label: "", x, y, symbol: "pump", target: null });
const map = (): ImageMap => ({
  background: { kind: "plan" }, aspect: 2,
  elements: [symbol("s1", 10, 10), symbol("s2", 30, 22), symbol("s3", 80, 80), { id: "a", type: "area", label: "", x: 5, y: 5, w: 10, h: 10, target: null }],
  // A 20 m wide, 10 m high sheet: 1 % across is 200 mm, 1 % down is 100 mm.
  plan: {
    mmPerWidth: 20_000,
    walls: [{ id: "w1", x1: 1000, y1: 1000, x2: 5000, y2: 1000, thickness: 150 }, { id: "w2", x1: 5000, y1: 1000, x2: 5000, y2: 4000, thickness: 150 }],
    openings: [{ id: "o1", wallId: "w1", kind: "door", offset: 2000, width: 900, flip: false }],
    rooms: [{ id: "r1", name: "Rum", x: 3000, y: 2500 }],
  },
});

test("a box holds the elements by their anchor, the walls with both ends inside and their doors, and the names", () => {
  const ids = itemsInBox(map(), { x1: 0, y1: 0, x2: 26, y2: 45 });
  assert.deepEqual(ids.sort(), ["a", "o1", "r1", "s1", "w1", "w2"].sort());
  assert.deepEqual(itemsInBox(map(), { x1: 70, y1: 70, x2: 90, y2: 90 }), ["s3"], "drawn from any corner");
});

test("several moved at once: elements by per cent, walls by mm, and a wall left out stretches so the walls stay joined", () => {
  const moved = moveSelection(map(), ["s1", "w1", "r1"], 5, 10);
  assert.deepEqual(moved.elements.slice(0, 2).map((element) => element.type === "symbol" ? [element.x, element.y] : null), [[15, 20], [30, 22]]);
  const [w1, w2] = moved.plan!.walls;
  assert.deepEqual([w1.x1, w1.y1, w1.x2, w1.y2], [2000, 2000, 6000, 2000], "5 % = 1 000 mm across, 10 % = 1 000 mm down");
  assert.deepEqual([w2.x1, w2.y1, w2.x2, w2.y2], [6000, 2000, 5000, 4000], "the joined wall's corner followed, its other end stayed");
  assert.deepEqual([moved.plan!.rooms[0].x, moved.plan!.rooms[0].y], [4000, 3500]);
});

test("several removed: a wall takes its door", () => {
  const removed = removeSelection(map(), ["s2", "w1"]);
  assert.deepEqual(removed.elements.map((element) => element.id), ["s1", "s3", "a"]);
  assert.deepEqual(removed.plan!.walls.map((wall) => wall.id), ["w2"]);
  assert.equal(removed.plan!.openings.length, 0);
});

test("align and spread symbols; areas and fewer than needed are left alone", () => {
  const left = alignPoints(map().elements, ["s1", "s2", "a"], "left");
  assert.deepEqual(left.slice(0, 2).map((element) => element.type === "symbol" ? element.x : null), [10, 10]);
  assert.equal(left[3].type === "area" ? left[3].x : null, 5, "an area is not moved");
  const middle = alignPoints(map().elements, ["s1", "s2"], "middleY");
  assert.deepEqual(middle.slice(0, 2).map((element) => element.type === "symbol" ? element.y : null), [16, 16]);
  assert.deepEqual(alignPoints(map().elements, ["s1"], "left"), map().elements, "one is nothing to align");
  const spread = distributePoints([symbol("p", 0, 0), symbol("q", 90, 0), symbol("r", 10, 0)], ["p", "q", "r"], "x");
  assert.deepEqual(spread.map((element) => element.type === "symbol" ? element.x : null), [0, 90, 45]);
  assert.deepEqual(distributePoints(map().elements, ["s1", "s2"], "x"), map().elements, "two is nothing to spread");
});

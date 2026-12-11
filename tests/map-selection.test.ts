import assert from "node:assert/strict";
import test from "node:test";
import type { ImageMap, MapElement } from "../lib/maintenance/image-map";
import {
  alignPoints, allItems, clipCentre, clipCount, copySelection, distributePoints, itemsInBox, moveSelection, orderElements, pasteClip, removeSelection, selectionBounds, transformSelection,
} from "../lib/maintenance/map-selection";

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

// ---------- 2026-12-10: "fler CAD-funktioner" – a box that also takes what it crosses, copy and paste, turn and mirror, order ----------

test("a box drawn to the left also takes the walls it only crosses; Markera allt takes everything", () => {
  const box = { x1: 20, y1: 5, x2: 10, y2: 15 };
  assert.deepEqual(itemsInBox(map(), box).sort(), ["a", "s1"], "wholly inside: the wall runs out of the box on both sides");
  assert.deepEqual(itemsInBox(map(), box, "touch").sort(), ["a", "o1", "s1", "w1"], "crossed: the wall and its door");
  assert.deepEqual(itemsInBox(map(), { x1: 60, y1: 60, x2: 70, y2: 70 }, "touch"), []);
  assert.deepEqual(allItems(map()), ["s1", "s2", "s3", "a", "w1", "w2", "o1", "r1"]);
});

test("the box round the marked things, in per cent: walls by their ends, a door by its place on the wall", () => {
  assert.deepEqual(selectionBounds(map(), ["w1", "r1"]), { x1: 5, y1: 10, x2: 25, y2: 25 });
  assert.deepEqual(selectionBounds(map(), ["o1"]), { x1: 15, y1: 10, x2: 15, y2: 10 });
  assert.deepEqual(selectionBounds(map(), ["a"]), { x1: 5, y1: 5, x2: 15, y2: 15 });
  assert.equal(selectionBounds(map(), []), null);
  assert.equal(selectionBounds(map(), ["gone"]), null);
});

test("Kopiera and Klistra in: new things with new ids beside the original, a wall with its door; the original is untouched", () => {
  const clip = copySelection(map(), ["s1", "w1", "r1"])!;
  assert.equal(clipCount(clip), 3, "the door follows its wall and is not counted alone");
  assert.deepEqual(clipCentre(clip), { x: 3000, y: 1750 });
  let count = 0;
  const pasted = pasteClip(map(), clip, { dx: 500, dy: 500, newId: (kind) => `${kind}-new-${++count}` });
  assert.deepEqual(pasted.ids, ["el-new-1", "w-new-2", "r-new-3", "o-new-4"]);
  assert.equal(pasted.map.elements.length, 5);
  const copy = pasted.map.elements.at(-1)!;
  assert.deepEqual(copy.type === "symbol" ? [copy.id, copy.x, copy.y, copy.symbol] : null, ["el-new-1", 12.5, 15, "pump"], "500 mm = 2.5 % across and 5 % down");
  assert.deepEqual(pasted.map.plan!.walls.at(-1), { id: "w-new-2", x1: 1500, y1: 1500, x2: 5500, y2: 1500, thickness: 150 });
  assert.deepEqual(pasted.map.plan!.openings.at(-1), { id: "o-new-4", wallId: "w-new-2", kind: "door", offset: 2000, width: 900, flip: false });
  assert.deepEqual(pasted.map.plan!.rooms.at(-1), { id: "r-new-3", name: "Rum", x: 3500, y: 3000 });
  assert.deepEqual(pasted.map.plan!.walls.slice(0, 2), map().plan!.walls);
  assert.equal(copySelection(map(), []), null);
  assert.equal(copySelection(map(), ["gone"]), null);
});

test("Klistra in: real size on a sheet of another size, kept on the sheet, a door alone beside the original, and on a map without a drawing", () => {
  const clip = copySelection(map(), ["s1", "w1", "r1"])!;
  // A 10 × 10 m sheet: the symbol stood 2 000 mm in and 1 000 mm down, and still does.
  const small: ImageMap = { background: { kind: "plan" }, aspect: 1, elements: [], plan: { mmPerWidth: 10_000, walls: [], openings: [], rooms: [] } };
  const onSmall = pasteClip(small, clip).map;
  const moved = onSmall.elements[0];
  assert.deepEqual(moved.type === "symbol" ? [moved.x, moved.y] : null, [20, 10]);
  assert.deepEqual([onSmall.plan!.walls[0].x1, onSmall.plan!.walls[0].x2], [1000, 5000], "the wall is as long as it was");
  // Far outside the sheet: pushed back until the walls fit.
  const far = pasteClip(map(), clip, { dx: 30_000, dy: -9000 }).map;
  assert.deepEqual([far.plan!.walls.at(-1)!.x1, far.plan!.walls.at(-1)!.x2, far.plan!.walls.at(-1)!.y1], [16_000, 20_000, 0]);
  const farSymbol = far.elements.at(-1)!;
  assert.deepEqual(farSymbol.type === "symbol" ? [farSymbol.x, farSymbol.y] : null, [85, 0]);
  // A door alone: on the same wall, beside the one it was copied from.
  const door = copySelection(map(), ["o1"])!;
  assert.equal(clipCount(door), 1);
  assert.equal(clipCentre(door), null);
  const withDoor = pasteClip(map(), door, { dx: 5000, dy: 5000 });
  assert.equal(withDoor.ids.length, 1);
  const added = withDoor.map.plan!.openings.at(-1)!;
  assert.deepEqual([added.wallId, added.offset, added.width], ["w1", 3100, 900]);
  assert.deepEqual(pasteClip(small, door).ids, [], "its wall is not here");
  // A map that is only a picture gets a drawing when walls are pasted, and none when only a symbol is.
  const picture: ImageMap = { background: { kind: "sample" }, aspect: 2, elements: [], plan: null };
  assert.equal(pasteClip(picture, clip).map.plan!.walls.length, 1);
  assert.equal(pasteClip(picture, copySelection(map(), ["s2"])!).map.plan, null);
});

test("Rotera: a quarter turn round the middle of the marked keeps every length, and back again is where it began", () => {
  const turned = transformSelection(map(), ["w1"], "cw");
  const [w1, w2] = turned.plan!.walls;
  assert.deepEqual([w1.x1, w1.y1, w1.x2, w1.y2], [3000, -1000, 3000, 3000], "the right end went down: clockwise as it looks on the sheet");
  assert.deepEqual(w2, map().plan!.walls[1], "a wall that is not marked stays");
  assert.deepEqual(transformSelection(turned, ["w1"], "ccw").plan!.walls, map().plan!.walls);
  // A box 2 000 × 1 000 mm on a sheet twice as wide as high: still 2 000 × 1 000 mm, now standing.
  const area = transformSelection(map(), ["a"], "cw").elements[3];
  assert.deepEqual(area.type === "area" ? [area.x, area.y, area.w, area.h] : null, [7.5, 0, 5, 20]);
  const untouched = map();
  assert.equal(transformSelection(untouched, [], "cw"), untouched, "nothing marked, nothing turned");
});

test("Spegla: left becomes right round the middle of the marked, and a mirrored door swings to its other side", () => {
  const flipped = transformSelection(map(), ["s1", "s2", "w1"], "flipX");
  assert.deepEqual(flipped.elements.slice(0, 2).map((element) => element.type === "symbol" ? element.x : null), [25, 5]);
  assert.deepEqual([flipped.plan!.walls[0].x1, flipped.plan!.walls[0].x2, flipped.plan!.walls[0].y1], [6000, 2000, 1000]);
  assert.equal(flipped.plan!.openings[0].flip, true);
  const down = transformSelection(map(), ["s1", "s2"], "flipY");
  assert.deepEqual(down.elements.slice(0, 2).map((element) => element.type === "symbol" ? element.y : null), [22, 10]);
  const door = transformSelection(map(), ["o1"], "flipX");
  assert.equal(door.plan!.openings[0].flip, true, "a door alone: Vänd dörren");
  assert.deepEqual(door.plan!.walls, map().plan!.walls);
});

test("Lägg överst and underst: the marked are drawn last or first, in the order they had", () => {
  const ids = (elements: MapElement[]) => elements.map((element) => element.id);
  assert.deepEqual(ids(orderElements(map().elements, ["s1"], "front")), ["s2", "s3", "a", "s1"]);
  assert.deepEqual(ids(orderElements(map().elements, ["a", "s3"], "back")), ["s3", "a", "s1", "s2"]);
  assert.deepEqual(ids(orderElements(map().elements, [], "front")), ["s1", "s2", "s3", "a"]);
});

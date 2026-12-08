import assert from "node:assert/strict";
import test from "node:test";
import {
  calibrate, clampOpening, cornersOf, emptyPlan, floorPlanSchema, formatArea, formatM, formatMm, moveJoint, moveWall, openingOnWall, parseLength, planFaces, pointAtLength,
  rectanglePlan, removeWall, rescalePlan, roomAt, scaleBar, setWallLength, sheetOf, snapPoint, wallLength, wallPieces, type FloorPlan, type Wall,
} from "../lib/maintenance/floor-plan";

// Bildkartans planritning (2026-12-07): walls in mm, measures, scale, snapping, doors and gates on walls, rooms with areas.

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, x1, y1, x2, y2, thickness: 150 });
const square = (size = 4000): FloorPlan => ({ ...emptyPlan(20_000), walls: [wall("a", 0, 0, size, 0), wall("b", size, 0, size, size), wall("c", size, size, 0, size), wall("d", 0, size, 0, 0)] });

test("lengths and areas in Swedish: mm with a space between thousands, m and m²", () => {
  assert.equal(wallLength(wall("x", 0, 0, 3000, 4000)), 5000);
  assert.equal(formatMm(12500), "12 500 mm");
  assert.equal(formatM(12500), "12,5 m");
  assert.equal(formatM(120_000), "120 m");
  assert.equal(formatArea(4000 * 5000), "20 m²");
  assert.equal(formatArea(3500 * 7000), "24,5 m²");
});

test("a typed length: mm by default, m and cm when said, a comma as decimal sign", () => {
  assert.equal(parseLength("4500"), 4500);
  assert.equal(parseLength("4 500"), 4500);
  assert.equal(parseLength("4,5 m"), 4500);
  assert.equal(parseLength("4.5m"), 4500);
  assert.equal(parseLength("450 cm"), 4500);
  assert.equal(parseLength("12,5", "m"), 12500);
  assert.equal(parseLength("0"), null);
  assert.equal(parseLength("abc"), null);
  assert.equal(parseLength("-3"), null);
});

test("the sheet: its width from the scale, its height from the aspect, per cent ↔ mm", () => {
  assert.deepEqual(sheetOf({ ...emptyPlan(16_000) }, 1.6), { width: 16_000, height: 10_000 });
  assert.equal(sheetOf(null, 2).width, 20_000, "a picture without a scale is drawn on the assumed width");
});

test("Sätt skala: two points and the real distance give the sheet's width, also on a slant", () => {
  // 10 % of the width is 5 m → the whole width is 50 m.
  assert.equal(calibrate({ x: 10, y: 50 }, { x: 20, y: 50 }, 5000, 1.6), 50_000);
  // Straight down: 16 % of the height of a 1.6 picture is 10 % of its width.
  assert.equal(calibrate({ x: 30, y: 10 }, { x: 30, y: 26 }, 5000, 1.6), 50_000);
  // A 3-4-5 slant on a square picture: 5 % of the width is 5 m.
  assert.equal(calibrate({ x: 0, y: 0 }, { x: 3, y: 4 }, 5000, 1), 100_000);
  assert.equal(calibrate({ x: 10, y: 10 }, { x: 10, y: 10 }, 5000, 1), null, "the same point twice");
});

test("a new scale keeps the drawing on the picture: its measures follow", () => {
  const plan = { ...square(4000), mmPerWidth: 20_000, openings: [{ id: "o", wallId: "a", kind: "door" as const, offset: 2000, width: 900, flip: false }], rooms: [{ id: "r", name: "Pumprum", x: 2000, y: 2000 }] };
  const twice = rescalePlan(plan, 40_000);
  assert.equal(twice.mmPerWidth, 40_000);
  assert.equal(wallLength(twice.walls[0]), 8000);
  assert.equal(twice.openings[0].offset, 4000);
  assert.deepEqual([twice.rooms[0].x, twice.rooms[0].y], [4000, 4000]);
  // A picture without a scale was drawn on the assumed width.
  assert.equal(wallLength(rescalePlan({ ...plan, mmPerWidth: null }, 10_000).walls[0]), 2000);
});

test("the scale bar is a round length about 110 px long", () => {
  assert.deepEqual(scaleBar(100), { mm: 10_000, px: 100, label: "0–10 m" });
  assert.equal(scaleBar(10).mm, 1000);
  assert.equal(scaleBar(4).label, "0–200 mm");
  assert.equal(scaleBar(25).mm, 2000);
});

test("moving a corner keeps the walls that meet there joined", () => {
  const moved = moveJoint(square(), { x: 4000, y: 0 }, { x: 5000, y: -500 });
  assert.deepEqual([moved.walls[0].x2, moved.walls[0].y2], [5000, -500], "the first wall's end");
  assert.deepEqual([moved.walls[1].x1, moved.walls[1].y1], [5000, -500], "the next wall's start follows");
  assert.deepEqual([moved.walls[2].x1, moved.walls[3].x1], [4000, 0], "the others stay");
});

test("moving a whole wall stretches the walls joined to it", () => {
  const moved = moveWall(square(), "b", 1000, 0);
  assert.deepEqual([moved.walls[1].x1, moved.walls[1].x2], [5000, 5000]);
  assert.equal(moved.walls[0].x2, 5000, "the top wall follows its corner");
  assert.equal(moved.walls[2].x1, 5000, "the bottom wall follows its corner");
  assert.equal(wallLength(moved.walls[0]), 5000);
});

test("an exact length moves the wall's end along it, and the joined wall follows", () => {
  const plan = setWallLength(square(), "a", 6500);
  assert.equal(wallLength(plan.walls[0]), 6500);
  assert.deepEqual([plan.walls[1].x1, plan.walls[1].y1], [6500, 0]);
  const base = square();
  assert.equal(setWallLength(base, "a", 0), base, "no length is no change");
});

test("a door or gate stays inside its wall, and a wall removed takes its openings", () => {
  const top = square().walls[0];
  const door = openingOnWall(top, { x: 100, y: 300 }, "door", "o1");
  assert.equal(door.width, 900);
  assert.equal(door.offset, 450, "pushed in from the corner by half its width");
  assert.equal(openingOnWall(top, { x: 3990, y: 0 }, "door").offset, 3550);
  const gate = openingOnWall(wall("short", 0, 0, 2000, 0), { x: 1000, y: 0 }, "gate");
  assert.equal(gate.width, 2000, "a gate never wider than its wall");
  assert.equal(clampOpening({ ...door, offset: 99_999 }, top).offset, 3550);
  // Shortening the wall keeps the door inside it.
  const plan = setWallLength({ ...square(), openings: [{ ...door, offset: 3500 }] }, "a", 2000);
  assert.ok(plan.openings[0].offset + plan.openings[0].width / 2 <= 2000);
  assert.equal(removeWall({ ...square(), openings: [door] }, "a").openings.length, 0);
});

test("a wall is drawn in pieces round its openings", () => {
  const top = square().walls[0];
  const pieces = wallPieces(top, [{ id: "o", wallId: "a", kind: "door", offset: 2000, width: 1000, flip: false }]);
  assert.deepEqual(pieces.map((piece) => [piece.x1, piece.x2]), [[0, 1500], [2500, 4000]]);
  assert.equal(wallPieces(top, []).length, 1);
});

test("snapping: a corner first, then 45° and the 100 mm grid from the wall's start, else the grid", () => {
  const corners = cornersOf(square());
  assert.equal(corners.length, 4);
  assert.deepEqual(snapPoint({ x: 3960, y: 30 }, { corners, tolerance: 100 }), { point: { x: 4000, y: 0 }, kind: "corner", corner: { x: 4000, y: 0 } });
  const angled = snapPoint({ x: 2540, y: 140 }, { corners, from: { x: 0, y: 0 }, tolerance: 50 });
  assert.equal(angled.kind, "angle");
  assert.deepEqual(angled.point, { x: 2500, y: 0 }, "nearly straight across becomes straight across, 2 500 mm long");
  const diagonal = snapPoint({ x: 1000, y: 1080 }, { corners: [], from: { x: 0, y: 0 }, tolerance: 50 });
  assert.equal(Math.round(Math.atan2(diagonal.point.y, diagonal.point.x) * 180 / Math.PI), 45);
  assert.deepEqual(snapPoint({ x: 1234, y: 5678 }, { corners: [], tolerance: 10 }).point, { x: 1200, y: 5700 });
  assert.deepEqual(snapPoint({ x: 1234, y: 5678 }, { corners: [], tolerance: 10, free: true }).point, { x: 1234, y: 5678 });
  assert.deepEqual(pointAtLength({ x: 0, y: 0 }, { x: 0, y: 10 }, 4500), { x: 0, y: 4500 });
});

test("Rektangulär lokal: four joined outer walls, a 4 × 5 m room and a 120 × 60 m hall alike", () => {
  for (const [w, l] of [[4000, 5000], [120_000, 60_000]]) {
    const { plan, aspect } = rectanglePlan(w, l);
    assert.equal(plan.walls.length, 4);
    assert.deepEqual(plan.walls.map(wallLength), [w, l, w, l]);
    assert.ok(plan.mmPerWidth && plan.mmPerWidth > w, "a margin round it");
    const sheet = sheetOf(plan, aspect);
    assert.ok(plan.walls.every((item) => item.x1 >= 0 && item.x1 <= sheet.width && item.y1 >= 0 && item.y1 <= sheet.height), "inside the sheet");
    assert.equal(Math.round(roomAt(plan, { x: plan.walls[0].x1 + 10, y: plan.walls[0].y1 + 10 })!.area / 1e6), w * l / 1e6, "its area");
  }
  assert.ok(rectanglePlan(200_000, 3000).aspect <= 5, "a long corridor keeps the map's aspect");
});

test("rooms: the smallest closed ring of walls round a name gives its area, also with a T-join", () => {
  const plan = square(4000);
  assert.equal(roomAt(plan, { x: 2000, y: 2000 })!.area, 16_000_000);
  assert.equal(roomAt(plan, { x: 5000, y: 2000 }), null, "outside");
  // A wall across the middle, from the left wall's middle to the right wall's middle (two T-joins), splits it in two rooms.
  const split = { ...plan, walls: [...plan.walls, wall("m", 0, 1000, 4000, 1000)] };
  assert.equal(roomAt(split, { x: 2000, y: 500 })!.area, 4_000_000);
  assert.equal(roomAt(split, { x: 2000, y: 3000 })!.area, 12_000_000);
  // An open ring is no room.
  assert.equal(roomAt({ ...plan, walls: plan.walls.slice(0, 3) }, { x: 2000, y: 2000 }), null);
  assert.ok(planFaces(split).length >= 3);
});

test("the server's schema: a plan with doors on its walls passes; a door on a missing wall does not", () => {
  const plan = { ...square(), openings: [{ id: "o", wallId: "a", kind: "door", offset: 2000, width: 900 }] };
  const parsed = floorPlanSchema.safeParse(plan);
  assert.ok(parsed.success);
  assert.equal(parsed.data.openings[0].flip, false);
  assert.equal(floorPlanSchema.safeParse({ ...plan, openings: [{ ...plan.openings[0], wallId: "x" }] }).success, false);
  assert.equal(floorPlanSchema.safeParse({ ...plan, walls: [{ ...plan.walls[0], x1: Number.NaN }] }).success, false);
  assert.deepEqual(floorPlanSchema.parse({}), emptyPlan());
});

test("Skriv ut: the map as large as fits on A4 or A3 in landscape, its proportions kept", async () => {
  const { printBox } = await import("../features/maintenance/image-map/image-map-print");
  const wide = printBox("A4", 2);
  assert.equal(wide.widthMm, 277, "a wide map fills the paper's width");
  assert.ok(Math.abs(wide.heightMm - 138.5) < 0.01);
  const tall = printBox("A4", 1);
  assert.equal(tall.heightMm, 166, "a square map fills the height left under the title");
  assert.ok(printBox("A3", 1.6).widthMm > printBox("A4", 1.6).widthMm, "A3 is larger");
});

test("a window is an opening like a door: 1 200 mm by default, kept inside its wall, accepted by the server", async () => {
  const { openingOnWall, floorPlanSchema, OPENING_LABEL } = await import("../lib/maintenance/floor-plan");
  const window = openingOnWall(wall("a", 0, 0, 4000, 0), { x: 2000, y: 0 }, "window", "o");
  assert.equal(window.width, 1200);
  assert.equal(window.offset, 2000);
  assert.equal(OPENING_LABEL.window, "Fönster");
  assert.equal(openingOnWall(wall("b", 0, 0, 800, 0), { x: 400, y: 0 }, "window").width, 800, "never wider than its wall");
  assert.ok(floorPlanSchema.safeParse({ ...square(), openings: [{ ...window, wallId: "a" }] }).success);
});

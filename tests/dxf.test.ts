import assert from "node:assert/strict";
import test from "node:test";
import { DXF_MAX_SEGMENTS, DxfError, dxfToPlan, parseDxf, unitMm } from "../lib/maintenance/dxf";
import { MAX_WALLS, wallLength } from "../lib/maintenance/floor-plan";

// DXF-import (2026-12-07): an AutoCAD DXF read in the browser into the drawn plan's walls; DWG is refused with a clear text.

const dxf = (header: string, entities: string) => ["0", "SECTION", "2", "HEADER", header, "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", entities, "0", "ENDSEC", "0", "EOF"].filter(Boolean).join("\n");
const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => ["0", "LINE", "8", layer, "10", x1, "20", y1, "11", x2, "21", y2].join("\n");
const units = (code: number) => `9\n$INSUNITS\n70\n${code}`;

test("lines, polylines, arcs and circles are read with their layers; blocks are counted", () => {
  const poly = ["0", "LWPOLYLINE", "8", "Väggar", "90", "4", "70", "1", "10", "0", "20", "0", "10", "4000", "20", "0", "10", "4000", "20", "3000", "10", "0", "20", "3000"].join("\n");
  const old = ["0", "POLYLINE", "8", "Väggar", "70", "0", "0", "VERTEX", "8", "Väggar", "10", "0", "20", "0", "0", "VERTEX", "8", "Väggar", "10", "0", "20", "-1000", "0", "SEQEND"].join("\n");
  const arc = ["0", "ARC", "8", "Dörrar", "10", "0", "20", "0", "40", "900", "50", "0", "51", "90"].join("\n");
  const circle = ["0", "CIRCLE", "8", "Pelare", "10", "100", "20", "100", "40", "50"].join("\n");
  const insert = ["0", "INSERT", "8", "0", "2", "Bord", "10", "0", "20", "0"].join("\n");
  const drawing = parseDxf(dxf(units(4), [line("Väggar", 0, 0, 1000, 0), poly, old, arc, circle, insert].join("\n")));
  assert.equal(drawing.insunits, 4);
  assert.equal(drawing.blocks, 1);
  const count = Object.fromEntries(drawing.layers.map((layer) => [layer.name, layer.count]));
  assert.equal(count["Väggar"], 1 + 4 + 1, "a line, a closed four-corner polyline and an old polyline");
  assert.ok(count["Dörrar"] >= 2 && count["Pelare"] >= 12, "an arc and a circle as short segments");
});

test("units from $INSUNITS: cm, m, inches; none means mm", () => {
  assert.equal(unitMm(5), 10);
  assert.equal(unitMm(6), 1000);
  assert.equal(unitMm(1), 25.4);
  assert.equal(unitMm(0), 1);
  assert.equal(unitMm(null), 1);
});

test("the chosen layers become walls in mm, y turned, inside a sheet with a margin", () => {
  const drawing = parseDxf(dxf(units(6), [line("A", 0, 0, 12, 0), line("A", 12, 0, 12, 8), line("Möbler", 1, 1, 2, 2)].join("\n")));
  const { plan, aspect } = dxfToPlan(drawing, { layers: ["A"], mmPerUnit: unitMm(drawing.insunits), thickness: 150 });
  assert.equal(plan.walls.length, 2, "only the chosen layer");
  assert.deepEqual(plan.walls.map(wallLength), [12_000, 8000], "metres as mm");
  const [first, second] = plan.walls;
  assert.equal(first.y1, first.y2);
  assert.ok(second.y2 < second.y1, "up in the drawing is up on the map");
  assert.ok(plan.mmPerWidth! > 12_000 && aspect > 0.2 && aspect <= 5);
  assert.ok(plan.walls.every((wall) => wall.x1 >= 0 && wall.y1 >= 0 && wall.x1 <= plan.mmPerWidth!), "inside the sheet");
  assert.equal(new Set(plan.walls.map((wall) => wall.id)).size, plan.walls.length, "unique ids");
});

test("clear refusals: DWG, binary DXF, not a DXF, only blocks, no layer, too many lines", () => {
  assert.throws(() => parseDxf("AC1032\u0000\u0001binary"), (error: Error) => error instanceof DxfError && /DWG/.test(error.message));
  assert.throws(() => parseDxf("AutoCAD Binary DXF\r\n"), /DXF \(ASCII\)/);
  assert.throws(() => parseDxf("hello\nworld"), DxfError);
  assert.throws(() => parseDxf(dxf("", ["0", "INSERT", "8", "0", "2", "Bord"].join("\n"))), /Explode/);
  const drawing = parseDxf(dxf("", line("A", 0, 0, 1, 0)));
  assert.throws(() => dxfToPlan(drawing, { layers: [], mmPerUnit: 1, thickness: 100 }), /minst ett lager/);
  const many = Array.from({ length: MAX_WALLS + 1 }, (_, index) => line("A", index, 0, index, 10)).join("\n");
  assert.throws(() => dxfToPlan(parseDxf(dxf("", many)), { layers: ["A"], mmPerUnit: 1, thickness: 100 }), /Välj färre lager/);
  assert.ok(DXF_MAX_SEGMENTS > MAX_WALLS);
});

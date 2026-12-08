import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Ärende #54: in the public demo Grupper and Bildkarta asked the visitor to make something without a button to do it.

const call = async <T>(method: string, path: string, body?: unknown) => {
  const { handleDemoRequest } = await import("../features/demo/demo-backend");
  const response = await handleDemoRequest(method, new URL(path, "http://localhost"), body === undefined ? null : JSON.stringify(body));
  return { status: response.status, json: await response.json() as T };
};

test("Bildkarta in the demo: the admin draws and saves a map in the visit's memory, without pictures", async () => {
  const { setDemoUser } = await import("../features/demo/demo-backend");
  setDemoUser("demo-elna");
  type Answer = { map: { version: number; elements: unknown[] } | null; canEdit: boolean; owners: string[] };
  const empty = await call<Answer>("GET", "/api/maintenance?part=image_map&scope=all");
  assert.equal(empty.status, 200);
  assert.equal(empty.json.canEdit, true);
  assert.equal(empty.json.map, null);
  const map = { background: { kind: "plan" }, aspect: 1.6, elements: [], plan: null };
  const owner = { kind: "all" };
  assert.equal((await call("POST", "/api/maintenance", { action: "save_image_map", owner, version: 1, map })).status, 409);
  const saved = await call<{ version: number }>("POST", "/api/maintenance", { action: "save_image_map", owner, version: null, map });
  assert.deepEqual(saved.json, { version: 1 });
  const read = await call<Answer>("GET", "/api/maintenance?part=image_map&scope=all");
  assert.equal(read.json.map?.version, 1);
  assert.deepEqual(read.json.owners, ["all"]);
  const picture = await call<{ error: string }>("POST", "/api/maintenance", { action: "save_image_map", owner, version: 1, map: { ...map, background: { kind: "upload", imageId: "x", name: "x.png" } } });
  assert.equal(picture.status, 403);
  assert.match(picture.json.error, /demon/);
  assert.equal((await call("POST", "/api/maintenance", { action: "delete_image_map", owner, version: 1 })).status, 200);
  assert.equal((await call<Answer>("GET", "/api/maintenance?part=image_map&scope=all")).json.map, null);
  assert.equal((await call("GET", "/api/maintenance?part=image_map&scope=part&id=nope")).status, 404);
});

test("Grupper in the demo says that groups cannot be tried there, instead of asking for a button that is not there", async () => {
  const groups = await call<{ canEdit: boolean; demo?: boolean }>("GET", "/api/work-groups");
  assert.equal(groups.json.canEdit, false);
  assert.equal(groups.json.demo, true);
  const panel = readFileSync("features/kfid/work-groups-panel.tsx", "utf8");
  assert.match(panel, /Grupper går inte att prova i demon/);
});

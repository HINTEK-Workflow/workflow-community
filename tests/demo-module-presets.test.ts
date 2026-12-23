import assert from "node:assert/strict";
import test from "node:test";

// Snabbval av moduler and Påminn om 7 dagar in the demo (2026-12-21): the same rules as Cloud, in the visitor's memory only.
async function demo() {
  const backend = await import("../features/demo/demo-backend");
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await backend.handleDemoRequest(method, new URL(path, "http://localhost"), body === undefined ? null : JSON.stringify(body));
    return { status: response.status, data: await response.json() as Record<string, never> & { [key: string]: unknown } };
  };
  return { ...backend, call };
}

test("the demo saves a quick choice in memory, for the administrator only, and counts what is under way", async () => {
  const { call, setDemoUser, demoDisabledModules } = await demo();
  const { modulePresetChanges, MODULE_KEYS } = await import("../lib/workflow/modules");
  setDemoUser("demo-elis");
  assert.equal((await call("POST", "/api/workspace", { action: "modules", data: modulePresetChanges("rounds") })).status, 403);
  assert.equal((await call("GET", "/api/workspace?action=module_impact&module=customers")).status, 403);
  setDemoUser("demo-elna");
  assert.equal(demoDisabledModules(), undefined, "everything is on from the start");
  const { impact } = (await call("GET", "/api/workspace?action=module_impact&module=customers&module=projects&module=okand")).data as unknown as { impact: { key: string; rows: { label: string; count: number }[] }[] };
  assert.deepEqual(impact.map((part) => part.key), ["customers", "projects"]);
  assert.ok(impact.every((part) => part.rows[0].count > 0));
  const saved = await call("POST", "/api/workspace", { action: "modules", data: modulePresetChanges("rounds") });
  assert.equal(saved.status, 200);
  assert.deepEqual(demoDisabledModules(), MODULE_KEYS.filter((key) => key !== "rounds"));
  assert.deepEqual(((await call("GET", "/api/workspace")).data as unknown as { organization: { disabledModules: string[] } }).organization.disabledModules, demoDisabledModules());
  await call("POST", "/api/workspace", { action: "modules", data: modulePresetChanges("all") });
  assert.deepEqual(demoDisabledModules(), []);
});

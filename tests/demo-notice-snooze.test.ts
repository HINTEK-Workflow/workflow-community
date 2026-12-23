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

test("the demo puts a notice off and takes it back, and refuses one that may not wait", async () => {
  const { call, setDemoUser } = await demo();
  const { canSnooze } = await import("../lib/workflow/notification-list");
  setDemoUser("demo-elna");
  const list = async () => {
    const [mine, team] = await Promise.all(["mine", "team"].map((tab) => call("GET", `/api/task-notifications?tab=${tab}&state=unread`)));
    return [mine, team].flatMap((answer) => { const data = answer.data as unknown as { required: never[]; items: never[] }; return [...data.required, ...data.items]; }) as (Parameters<typeof canSnooze>[0])[];
  };
  const before = await list();
  const waits = before.find(canSnooze), never = before.find((item) => !canSnooze(item));
  assert.ok(waits && never, "the demo has both kinds");
  assert.equal((await call("POST", "/api/task-notifications", { action: "snooze", id: never.id })).status, 409);
  const answer = (await call("POST", "/api/task-notifications", { action: "snooze", id: waits.id })).data as unknown as { until: string };
  assert.ok(Math.abs(Date.parse(answer.until) - Date.now() - 7 * 86_400_000) < 60_000);
  assert.ok(!(await list()).some((item) => item.id === waits.id));
  await call("POST", "/api/task-notifications", { action: "unsnooze", id: waits.id });
  assert.deepEqual((await list()).map((item) => item.id), before.map((item) => item.id));
});

test("the demo marks notices read and unread again and removes them from the visitor's list, as in an inbox (2026-12-22)", async () => {
  const { call, setDemoUser } = await demo();
  const { requiresAction } = await import("../lib/workflow/notification-list");
  setDemoUser("demo-elna");
  type Row = { id: string; kind: string; urgent?: boolean; read?: boolean };
  const rows = async (state: string) => { const data = (await call("GET", `/api/task-notifications?tab=mine&state=${state}`)).data as unknown as { required: Row[]; items: Row[]; states: Record<string, number> }; return { ids: [...data.required, ...data.items].map((row) => row.id), rows: [...data.required, ...data.items], states: data.states }; };
  const start = await rows("unread");
  const one = start.rows.find((row) => !requiresAction(row as never));
  assert.ok(one, "the demo has an unread notice that does not require action");
  const read = (await call("POST", "/api/task-notifications", { action: "read_many", ids: [one.id] })).data as unknown as { done: string[] };
  assert.deepEqual(read.done, [one.id]);
  const after = await rows("unread");
  assert.ok(!after.ids.includes(one.id) && (await rows("read")).ids.includes(one.id), "Oläst no longer has it, Läst has it");
  assert.equal(after.states.unread, start.states.unread - 1);
  await call("POST", "/api/task-notifications", { action: "unread_many", ids: [one.id] });
  assert.ok((await rows("unread")).ids.includes(one.id), "unread again");
  const hidden = (await call("POST", "/api/task-notifications", { action: "hide", ids: [one.id, "not-there"] })).data as unknown as { done: string[]; missing: string[] };
  assert.deepEqual(hidden.done, [one.id]);
  assert.deepEqual(hidden.missing, ["not-there"]);
  assert.ok(!(await rows("all")).ids.includes(one.id), "gone from the visitor's list");
});

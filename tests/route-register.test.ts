// Spärrlistan och registret över API-grupperna (#62, 2026-12-09): what Workflow AI, MCP, API keys and agents never do is
// blocked in one place (callRoute), every group under app/api has a decision, and no tool calls a blocked group.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { blockedCall, BLOCKED_ROUTES } from "../lib/tools/blocked";
import { callRoute, ToolError } from "../lib/tools/call-route";
import { ROUTE_GROUPS } from "../lib/tools/route-register";
import { AI_NAME } from "../lib/ai/assistant-name";

const root = join(__dirname, "..");
const groups = readdirSync(join(root, "app/api"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

test("every group under app/api has a decision in the register, and the register names no group that is gone", () => {
  assert.deepEqual(groups.filter((group) => !(group in ROUTE_GROUPS)), [], "add the new group to lib/tools/route-register.ts");
  // Community (no ee/) lacks Cloud's own groups (billing, stripe, pricing, report, analytics): the register may name them there.
  if (existsSync(join(root, "ee"))) assert.deepEqual(Object.keys(ROUTE_GROUPS).filter((group) => !groups.includes(group)), []);
});

test("a group marked never is blocked in full, for reading and for changing", () => {
  for (const [group, status] of Object.entries(ROUTE_GROUPS)) {
    if (status !== "never") continue;
    for (const method of ["GET", "POST", "DELETE"]) assert.ok(blockedCall(method, `/api/${group}`, { action: "anything" }), `${method} /api/${group}`);
  }
  for (const rule of BLOCKED_ROUTES) assert.match(rule.path, /^\/api\/[a-z0-9-]+(\/[a-z0-9-]+)*$/);
});

test("the narrow list: roles, permissions, keys, backup, logs, security, purge and the personalliggare are blocked; the rest is not", () => {
  // Roles and permissions, also in an invitation; the user or invitation itself goes on (to Godkänn).
  assert.ok(blockedCall("POST", "/api/administration", { action: "member_save", userId: "u1", role: "ADMIN" }));
  assert.ok(blockedCall("POST", "/api/administration", { action: "invitation_create", email: "a@b.se", workflowPermissions: {} }));
  assert.equal(blockedCall("POST", "/api/administration", { action: "invitation_create", email: "a@b.se" }), null);
  assert.equal(blockedCall("GET", "/api/administration", null), null);
  // Keys, connections, backup, logs and security.
  for (const path of ["/api/integration-keys", "/api/ai/company-key", "/api/oauth/connections", "/api/cloud-workspace/export", "/api/history-retention", "/api/security/company", "/api/profile", "/api/linkedin", "/api/youtube/callback", "/api/superadmin/server-jobs"])
    assert.ok(blockedCall("POST", path, {}), path);
  assert.ok(blockedCall("POST", "/api/meta", { action: "disconnect" }));
  assert.equal(blockedCall("POST", "/api/meta/posts", { action: "draft" }), null, "a post draft is not the connection");
  assert.equal(blockedCall("GET", "/api/youtube/videos", null), null);
  assert.ok(blockedCall("POST", "/api/ai/policy", { enabled: true }));
  assert.equal(blockedCall("GET", "/api/ai/policy", null), null, "reading the AI's own rules is not changing them");
  // Permanent delete; archiving, Ta bort and the customer's other actions are not.
  assert.ok(blockedCall("POST", "/api/records", { action: "purge", id: "r1" }));
  assert.equal(blockedCall("POST", "/api/records", { action: "archive", id: "r1" }), null);
  assert.ok(blockedCall("POST", "/api/workspace", { action: "customer_purge", id: "c1" }));
  assert.equal(blockedCall("POST", "/api/workspace", { action: "customer_delete", id: "c1" }), null);
  assert.ok(blockedCall("POST", "/api/erasure", {}));
  // The personalliggare: reading yes, checking in or out no.
  assert.equal(blockedCall("GET", "/api/staff-register?day=2026-12-09", null), null);
  assert.ok(blockedCall("POST", "/api/staff-register", { action: "check_in" }));
  // A record's history is free to read; ordinary work is never blocked.
  assert.equal(blockedCall("GET", "/api/record-changes?type=TASK&id=t1", null), null);
  assert.equal(blockedCall("POST", "/api/workflow-tasks", { action: "update" }), null);
  // A full address and a trailing slash read the same.
  assert.ok(blockedCall("GET", "http://localhost:3000/api/security/", null));
});

test("callRoute refuses a blocked route before the route is run, with the reason in Swedish", async () => {
  let ran = false;
  const handler = async () => { ran = true; return new Response("{}"); };
  await assert.rejects(callRoute(handler, "POST", "/api/integration-keys", { action: "issue" }), (error: unknown) => {
    assert.ok(error instanceof ToolError);
    assert.equal(error.status, 403);
    assert.match(error.message, new RegExp(String.raw`kan inte göras via ${AI_NAME}, MCP eller en API-nyckel \(nycklar och kopplingar\)`));
    return true;
  });
  assert.equal(ran, false);
});

test("no tool calls a group marked never, and every group a tool calls is registered with tools", () => {
  const files = readdirSync(join(root, "lib/tools")).filter((name) => /^registry.*\.ts$/.test(name));
  const called = new Set<string>();
  for (const file of files) for (const match of readFileSync(join(root, "lib/tools", file), "utf8").matchAll(/callRoute\([^,]+,\s*"[A-Z]+",\s*[`"]\/api\/([a-z0-9-]+)/g)) called.add(match[1]);
  assert.ok(called.size >= 10, "the scan finds the tools' routes");
  for (const group of called) {
    assert.notEqual(ROUTE_GROUPS[group], "never", `a tool calls the blocked group ${group}`);
    assert.equal(ROUTE_GROUPS[group], "tools", `${group} has tools: mark it "tools" in lib/tools/route-register.ts`);
  }
});

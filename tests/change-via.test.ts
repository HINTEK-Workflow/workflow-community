// "via Workflow AI" i Ändringshistorik (#62, 2026-12-09): a change through Workflow AI, MCP, an API key or an agent says so,
// the channel is part of the change chain only when set (the rows from before keep their hash), and Workflow AI's own tool calls
// run as a caller that is not the person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aiPrincipal, currentPrincipal, currentVia, runAsAi, runAsPrincipal, runVia } from "../lib/integrations/principal";
import { canonicalRow } from "../lib/traceability/chain";
import { changeViaLabel } from "../lib/traceability/record-changes";
import { keyMayRun } from "../lib/tools/catalog";
import { AI_NAME } from "../lib/ai/assistant-name";

const row = { id: "rc_1", organizationId: "org", entityType: "TASK", entityId: "t1", action: "UPDATED", actorId: "u1", changes: "[]", createdAt: new Date("2026-12-09T10:00:00.000Z") };

test("a change made by the person has no channel; Workflow AI, an approved proposal, a key and an agent each name theirs", async () => {
  assert.equal(currentVia(), null);
  assert.equal(await runAsAi({ organizationId: "org", userId: "u1" }, async () => currentVia()), "AI");
  assert.equal(await runVia("AI", async () => currentVia()), "AI", `Godkänn in the chat runs in the person's session, via ${AI_NAME}`);
  assert.equal(await runAsPrincipal({ keyId: "k", keyName: "Nyckel", kind: "MCP", organizationId: "org", actingUserId: "u1", scopes: [] }, async () => currentVia()), "MCP");
  assert.equal(await runAsPrincipal({ keyId: "agent:m1", keyName: "Bevakning", kind: "AGENT", organizationId: "org", actingUserId: "u1", scopes: [] }, async () => currentVia()), "AGENT");
  assert.equal(changeViaLabel("AI"), `via ${AI_NAME}`);
  assert.equal(changeViaLabel("API"), "via API-nyckel");
  assert.equal(changeViaLabel(null), null);
});

test("Workflow AI acts as the person, with the person's rights, but as a caller that is not the person", async () => {
  const principal = aiPrincipal({ organizationId: "org", userId: "u1" });
  assert.equal(principal.kind, "AI");
  assert.equal(principal.actingUserId, "u1");
  assert.equal(keyMayRun("AI", [], "get_task"), true, "no key scopes: the routes check the person's own rights");
  assert.equal((await runAsAi({ organizationId: "org", userId: "u1" }, async () => currentPrincipal()))?.kind, "AI");
  assert.equal(currentPrincipal(), null, "outside the call the person is themselves again");
});

test("the channel is part of a change's link only when set, so every row from before keeps its text and hash", () => {
  const before = canonicalRow({ log: "change", row });
  assert.equal(canonicalRow({ log: "change", row: { ...row, via: null } }), before);
  assert.doesNotMatch(before, /via=/);
  const viaAi = canonicalRow({ log: "change", row: { ...row, via: "AI" } });
  assert.equal(viaAi, `${before}\nvia=2:AI`, "the same form as every other field, as the trigger writes it");
});

// Godkänn för MCP (#62 etapp 6, 2026-12-09): a write tool called through MCP is never run. It is saved as the chat's pending
// ACTION proposal for the person the key or app acts for, and the client is told "Väntar på Godkänn i Workflow" with the link. API keys
// still write directly. Pure rules with the database steps passed in, and the source; the database and the page are tried in
// tests/mcp-api.browser.cjs and tests/invoice-basis-tools.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isMcpPayload, MCP_APPROVAL_PATH, MCP_PENDING_MAX, MCP_PENDING_OUTPUT_SCHEMA, MCP_PROPOSAL_FRESH_MS, mcpPendingAnswer, mcpSourceName, proposeMcpWrite, type McpActionPayload,
  type McpWriteSteps,
} from "../lib/mcp/approval";

const read = (file: string) => readFileSync(file, "utf8");
const key = { keyName: "Min AI", via: undefined };
const app = { keyName: "ChatGPT", via: "oauth" as const };
const created = new Date("2026-12-09T10:00:00.000Z");

/** Steps that record what happened; nothing here can run a tool. */
function steps(waiting: { id: string; createdAt: Date; payload: unknown }[] = [], before: Record<string, unknown> | null = null) {
  const saved: McpActionPayload[] = [];
  const logged: string[] = [];
  const snapshots: Record<string, unknown>[] = [];
  const fake: McpWriteSteps = {
    pending: async () => waiting,
    snapshot: async (input) => { snapshots.push(input); return before; },
    save: async (payload) => { saved.push(payload); return { id: `p${saved.length}`, createdAt: created }; },
    log: async (detail) => { logged.push(detail); },
    origin: "https://app.example.se",
  };
  return { fake, saved, logged, snapshots };
}

test("an MCP write creates a pending ACTION proposal for the person and runs nothing", async () => {
  const { fake, saved, logged } = steps();
  const outcome = await proposeMcpWrite(key, "create_work_order", { title: "Byt lysrör i trapphuset", dueDate: "2026-12-20" }, fake);
  assert.ok("answer" in outcome);
  assert.equal(saved.length, 1, "one proposal saved");
  const payload = saved[0]!;
  assert.equal(payload.tool, "create_work_order");
  assert.deepEqual(payload.input, { title: "Byt lysrör i trapphuset", dueDate: "2026-12-20" });
  assert.equal(payload.title, "Skapa arbetsorder");
  assert.equal(payload.removes, false);
  assert.equal(payload.via, "MCP");
  assert.equal(payload.source, "MCP-nyckeln ”Min AI”");
  // The card's lines in Workflow's own words (lib/tools/field-labels.ts), as in the chat.
  assert.deepEqual(payload.lines, [{ label: "Rubrik", to: "Byt lysrör i trapphuset" }, { label: "Klart senast", to: "sön 20 dec. 2026" }]);
  assert.ok(isMcpPayload(payload));
  // The answer to the client: pending, in Swedish, with the link to where the person approves it.
  const answer = outcome.answer;
  assert.equal(answer.status, "pending_approval");
  assert.equal(answer.proposalId, "p1");
  assert.equal(answer.approveUrl, `https://app.example.se${MCP_APPROVAL_PATH}`);
  assert.equal(answer.expiresAt, new Date(created.getTime() + MCP_PROPOSAL_FRESH_MS).toISOString());
  assert.match(answer.message, /^Väntar på Godkänn i Workflow\./);
  assert.match(answer.message, /inte gjord än/);
  assert.match(answer.message, /https:\/\/app\.example\.se\/\?godkann=mcp/);
  assert.equal(answer.reused, false);
  // The history names the key and the tool, never the content.
  assert.deepEqual(logged, ["MCP-nyckeln ”Min AI” föreslog skapa arbetsorder (create_work_order). Det väntar på Godkänn."]);
  assert.doesNotMatch(logged[0]!, /lysrör/);
  // It conforms to the outputSchema the write tools have over MCP.
  for (const field of MCP_PENDING_OUTPUT_SCHEMA.required) assert.ok(field in answer, field);
});

test("a change through a connection is shown in the connection's own words, and a removal there is a removal (sluttestet 2026-12-23)", async () => {
  const { fake, saved } = steps();
  const card = { lines: [{ label: "Koppling", to: "Exempelsystemet" }, { label: "Funktion", to: "Ta bort kund" }, { label: "Kundnummer", to: "K-4711", whole: true as const }], removes: true };
  const outcome = await proposeMcpWrite(key, "run_connector_change", { function: "exempel.delete_customer", input: [{ id: "number", value: "K-4711" }] }, { ...fake, card });
  assert.ok("answer" in outcome && outcome.answer.removes);
  assert.deepEqual(saved[0]!.lines, card.lines);
  assert.equal(saved[0]!.removes, true);
  assert.match(outcome.answer.message, /Borttagningen/);
  // The dispatcher is what hands the lines over: they are not worked out and thrown away.
  assert.match(read("lib/tools/dispatch.ts"), /card = \{ lines: checked\.lines, removes: checked\.removes \}/);
});

test("a removal says so, a change shows before → after, an app is named as an app", async () => {
  const removal = steps();
  const archived = await proposeMcpWrite(app, "archive_project", { projectId: "proj-1" }, removal.fake);
  assert.ok("answer" in archived && archived.answer.removes);
  assert.equal(removal.saved[0]!.removes, true);
  assert.equal(removal.saved[0]!.source, "Den anslutna appen ”ChatGPT”");
  assert.match(archived.answer.message, /Borttagningen/);
  const change = steps([], { title: "Gammal rubrik" });
  await proposeMcpWrite(key, "update_task", { taskId: "t1", title: "Ny rubrik" }, change.fake);
  assert.deepEqual(change.snapshots, [{ taskId: "t1", title: "Ny rubrik" }]);
  assert.deepEqual(change.saved[0]!.lines, [{ label: "Rubrik", from: "Gammal rubrik", to: "Ny rubrik" }]);
});

test("invalid input, a read tool and too many waiting are refused, and nothing is saved", async () => {
  const invalid = steps();
  const empty = await proposeMcpWrite(key, "create_work_order", { title: "" }, invalid.fake);
  assert.ok("refusal" in empty && empty.refusal.status === 400);
  const completed = await proposeMcpWrite(key, "update_task", { taskId: "t1", status: "COMPLETED" }, invalid.fake);
  assert.ok("refusal" in completed, "completion is not a status the tool takes");
  assert.equal(invalid.saved.length, 0);
  const reading = await proposeMcpWrite(key, "get_task", { taskId: "t1" }, invalid.fake);
  assert.ok("refusal" in reading);
  const full = steps(Array.from({ length: MCP_PENDING_MAX }, (_, index) => ({ id: `w${index}`, createdAt: created, payload: { via: "MCP", tool: "create_customer", input: { name: `Kund ${index}` } } })));
  const tooMany = await proposeMcpWrite(key, "create_customer", { name: "Ny kund" }, full.fake);
  assert.ok("refusal" in tooMany && tooMany.refusal.status === 429);
  assert.equal(full.saved.length, 0);
});

test("the same write sent again finds the proposal that already waits", async () => {
  const waiting = { id: "w1", createdAt: created, payload: { via: "MCP", tool: "create_customer", input: { name: "Ny kund" }, title: "Skapa kund", removes: false } };
  const again = steps([waiting]);
  const outcome = await proposeMcpWrite(key, "create_customer", { name: "Ny kund" }, again.fake);
  assert.ok("answer" in outcome && outcome.answer.reused && outcome.answer.proposalId === "w1");
  assert.match(outcome.answer.message, /Samma förslag väntade redan/);
  assert.equal(again.saved.length, 0);
  assert.equal(again.logged.length, 0);
  const other = await proposeMcpWrite(key, "create_customer", { name: "En annan kund" }, again.fake);
  assert.ok("answer" in other && !other.answer.reused, "another input is another proposal");
});

test("the names: a key, an app; a proposal from the chat is not an MCP proposal", () => {
  assert.equal(mcpSourceName(key), "MCP-nyckeln ”Min AI”");
  assert.equal(mcpSourceName(app), "Den anslutna appen ”ChatGPT”");
  assert.equal(isMcpPayload({ tool: "update_task", input: {}, title: "Ändra uppgift" }), false);
  assert.equal(isMcpPayload(null), false);
  assert.equal(mcpPendingAnswer({ id: "x", createdAt: created }, { tool: "update_task", title: "Ändra uppgift", removes: false }, "https://a.se", false).approveUrl, "https://a.se/?godkann=mcp");
});

test("the server: MCP writes only proposed, API keys write directly, Godkänn runs via MCP and only by a person", () => {
  const dispatch = read("lib/tools/dispatch.ts");
  assert.match(dispatch, /principal\.kind === "MCP" && effect !== "read"\s*\?\s*await proposeMcpWriteFor\(principal, name, input\)\s*:\s*await runAsPrincipal\(principal, \(\) => runTool\(name, input\)\)/);
  // The proposal step has no tool to run: only the snapshot (a read) inside the key's principal.
  const step = dispatch.slice(dispatch.indexOf("async function proposeMcpWriteFor"));
  assert.doesNotMatch(step, /runTool\(/);
  assert.match(step, /kind: "ACTION", resourceType: MCP_PROPOSAL_RESOURCE/);
  assert.match(step, /createdById: principal\.actingUserId/);
  const proposals = read("lib/api-handlers/ai-proposals.ts");
  assert.match(proposals, /runVia\(isMcpPayload\(proposal\.payload\) \? "MCP" : "AI"/, "the record's history says via MCP");
  assert.match(proposals, /if \(currentPrincipal\(\)\) throw new ApiError\(403, "Förslag godkänns av en person i Workflow\."\)/);
  assert.match(proposals, /companyAllowsMcp\(ctx\.organizationId\)/, "the company's MCP switch is checked again on Godkänn");
  assert.match(proposals, /körde \$\{payload\.title\.toLowerCase\(\)\} \(\$\{payload\.tool\}\) efter Godkänn/);
  // The person sees them in Workflow AI among the offers, with the shared proposal card.
  const page = read("features/ai/mcp-approvals.tsx");
  assert.match(page, /<ChatProposalCards key=\{proposal\.status\} proposals=\{\[proposal\]\} \/>/);
  assert.match(page, /publishChatOffer\(offerOf\(proposal\)\)/);
  assert.match(page, /fetch\("\/api\/mcp\/proposals"/);
  assert.match(read("features/ai/assistant-panel.tsx"), /useMcpApprovalOffers\(true\)/);
  const list = read("lib/api-handlers/mcp-proposals.ts");
  assert.match(list, /createdById: ctx\.user\.id, resourceType: MCP_PROPOSAL_RESOURCE/, "only the person's own");
});

test("the proposal remembers the key or app that made it, so a revoked one can no longer be approved (#62)", async () => {
  const { mcpActionPayload } = await import("../lib/mcp/approval");
  assert.deepEqual([mcpActionPayload({ ...key, keyId: "k1" }, "update_task", { taskId: "t1", title: "Ny" }, null)].map((item) => [item.keyId, item.keyKind]), [["k1", "key"]]);
  assert.deepEqual([mcpActionPayload({ ...app, keyId: "g1" }, "update_task", { taskId: "t1", title: "Ny" }, null)].map((item) => [item.keyId, item.keyKind]), [["g1", "oauth"]]);
  assert.match(read("lib/api-handlers/ai-proposals.ts"), /Nyckeln eller appen som föreslog ändringen är återkallad/);
});

test("the same MCP call again finds its waiting proposal even when the database keeps the fields in another order", async () => {
  const { stableJson } = await import("../lib/mcp/approval");
  assert.equal(stableJson({ title: "A", dueDate: "2026-12-01", nested: { b: 1, a: [2, { y: 1, x: 2 }] } }), stableJson({ nested: { a: [2, { x: 2, y: 1 }], b: 1 }, dueDate: "2026-12-01", title: "A" }));
  assert.notEqual(stableJson({ title: "A" }), stableJson({ title: "B" }));
});

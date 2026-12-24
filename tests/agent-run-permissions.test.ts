// Tillåt alltid, Fråga, Blockera (agenten steg 3, 2026-12-13): the pure rules – the one list, the card's rule, the default, the
// company's ceiling and the route's place on the block list. The database's side is in tests/agent-runs-always.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ALWAYS_KINDS, ASK_ONLY_KINDS, DEFAULT_RUN_CHOICE, kindChoice, kindMayBeAlways, mayApplyAlways, noRunPermissions, proposalChanges, proposalChoice, proposalInAlwaysList,
  readRunPermissions, RUN_CHOICE_LABEL, runPermissionRows, toolAskReason, toolChoice, toolMayBeAlways, withRunChoice, type RunPermissions,
} from "../lib/agent-runs/permissions";
import { RUN_ALWAYS_CHANGES } from "../lib/agent-runs/limits";
import { AGENT_TOOLS, DENIED_TOOLS, UNDOABLE_TOOLS, WRITE_TOOLS } from "../lib/agents/tool-policy";
import { CHAT_PROPOSAL_KIND } from "../lib/ai/chat-proposals";
import { aiMay, aiSharingPolicySchema, allAiAbilities, disabledAiSharingPolicy } from "../lib/ai/sharing-policy";
import { blockedCall } from "../lib/tools/blocked";
import { TOOL_CATALOG, TOOL_NAMES } from "../lib/tools/catalog";

const everythingAlways = (): unknown => ({
  kinds: Object.fromEntries([...Object.values(CHAT_PROPOSAL_KIND), "SUMMARY", "FORM_DRAFT", "MAP_SYMBOL", "MEMORY", "NOTICE"].map((kind) => [kind, "always"])),
  tools: Object.fromEntries(TOOL_NAMES.map((tool) => [tool, "always"])),
});
const facts = (extra: Partial<Parameters<typeof mayApplyAlways>[0]>) => ({ trigger: "message", companyAllows: true, permissions: readRunPermissions(everythingAlways()), kind: "WORK_ORDER", payload: {}, changesSoFar: 0, limit: RUN_ALWAYS_CHANGES, ...extra });
const card = (...tools: string[]) => ({ title: "Kort", steps: tools.map((tool) => ({ tool, input: {} })) });

test("the list: the seven proposal kinds and the tools Ångra takes back, and nothing else", () => {
  assert.deepEqual([...ALWAYS_KINDS], ["WORK_ORDER", "WORK_ORDER_FILL", "TIME_ENTRY", "PROJECT_PLANNING", "QUOTE", "POST_DRAFT", "PLACE_NAMEPLATE"]);
  // Steg 5 (2026-12-13): a line in the memory and a notice to a colleague always ask.
  assert.deepEqual(Object.keys(ASK_ONLY_KINDS), ["RISK_HAZARDS", "AGENT_MISSION", "MEMORY", "NOTICE"]);
  // Every tool that may be Tillåt alltid is one Ångra takes back; a customer's details still always ask (F-03).
  const always = TOOL_NAMES.filter(toolMayBeAlways);
  assert.deepEqual([...always].sort(), Object.keys(UNDOABLE_TOOLS).filter((tool) => tool !== "update_customer").sort());
  assert.equal(always.length, 15);
  for (const tool of TOOL_NAMES) {
    const effect = TOOL_CATALOG[tool].effect;
    if (effect === "delete" || effect === "read" || DENIED_TOOLS[tool]) assert.equal(toolMayBeAlways(tool), false, tool);
    assert.equal(toolAskReason(tool) === null, toolMayBeAlways(tool), tool);
  }
  assert.equal(TOOL_NAMES.filter((tool) => TOOL_CATALOG[tool].effect === "delete").every((tool) => /Tar bort/.test(toolAskReason(tool) ?? "")), true);
  for (const name of ["no_such_tool", "", "propose_agent_mission", "purge_record"]) assert.equal(toolMayBeAlways(name), false, name);
  for (const kind of ["RISK_HAZARDS", "AGENT_MISSION", "ACTION", "CARD", "SUMMARY", "FORM_DRAFT", "MAP_SYMBOL", "MEMORY", "NOTICE", ""]) assert.equal(kindMayBeAlways(kind), false, kind);
});

test("the rows a person can set: Tillåt alltid is offered only for what is in the list, the rest says why", () => {
  const rows = runPermissionRows();
  assert.deepEqual(rows.filter((row) => row.type === "kind").map((row) => row.key), [...ALWAYS_KINDS, "RISK_HAZARDS", "AGENT_MISSION", "MEMORY", "NOTICE"]);
  assert.deepEqual(rows.filter((row) => row.type === "tool").map((row) => row.key), [...WRITE_TOOLS]);
  for (const row of rows) {
    assert.equal(row.always, row.type === "kind" ? kindMayBeAlways(row.key) : toolMayBeAlways(row.key), row.key);
    assert.equal(Boolean(row.reason), !row.always, `${row.key}: a row that cannot be Tillåt alltid says why`);
    assert.ok(row.label && row.label !== row.key, `${row.key} has a name in Swedish`);
    if (row.reason) assert.match(row.reason, /frågar därför alltid\.$/);
  }
  // No tool the agents are denied, and no reading tool, is a row at all.
  assert.equal(rows.some((row) => row.type === "tool" && (!(AGENT_TOOLS as readonly string[]).includes(row.key) || TOOL_CATALOG[row.key as keyof typeof TOOL_CATALOG].effect === "read")), false);
  assert.deepEqual(RUN_CHOICE_LABEL, { always: "Tillåt alltid", ask: "Fråga", block: "Blockera" });
});

test("a value that is missing is Fråga", () => {
  assert.equal(DEFAULT_RUN_CHOICE, "ask");
  for (const saved of [null, undefined, "always", 7, [], {}, { kinds: null, tools: "x" }, { kinds: [], tools: [] }]) assert.deepEqual(readRunPermissions(saved), noRunPermissions());
  const none = noRunPermissions();
  assert.equal(kindChoice(none, "WORK_ORDER"), "ask");
  assert.equal(toolChoice(none, "create_work_order"), "ask");
  assert.equal(proposalChoice(none, "WORK_ORDER", {}), "ask");
  assert.equal(proposalChoice(none, "ACTION", { tool: "create_work_order" }), "ask");
  assert.equal(proposalChoice(none, "CARD", card("create_work_order", "update_task")), "ask");
  assert.deepEqual(mayApplyAlways(facts({ permissions: none })), { ok: false, why: "choice" });
});

test("nothing outside the list can be Tillåt alltid, not even when the saved setting says so", () => {
  const read = readRunPermissions(everythingAlways());
  assert.deepEqual(Object.keys(read.kinds).sort(), [...ALWAYS_KINDS].sort(), "only the list's kinds are read as Tillåt alltid");
  assert.deepEqual(Object.keys(read.tools).sort(), TOOL_NAMES.filter(toolMayBeAlways).sort());
  // Also when the rule is handed the raw row, unread.
  const raw = everythingAlways() as RunPermissions;
  for (const kind of ["RISK_HAZARDS", "AGENT_MISSION", "SUMMARY", "FORM_DRAFT", "MAP_SYMBOL", "MEMORY", "NOTICE"]) {
    assert.equal(proposalChoice(raw, kind, {}), "ask", kind);
    assert.deepEqual(mayApplyAlways(facts({ permissions: raw, kind })), { ok: false, why: "list" }, kind);
  }
  for (const tool of TOOL_NAMES.filter((name) => !toolMayBeAlways(name))) {
    assert.equal(proposalChoice(raw, "ACTION", { tool }), "ask", tool);
    assert.deepEqual(mayApplyAlways(facts({ permissions: raw, kind: "ACTION", payload: { tool } })), { ok: false, why: "list" }, tool);
    assert.deepEqual(mayApplyAlways(facts({ permissions: raw, kind: "CARD", payload: card("create_work_order", tool) })), { ok: false, why: "list" }, `a card with ${tool}`);
  }
  for (const payload of [{}, { tool: 7 }, { tool: "" }, { tool: "no_such_tool" }, null]) assert.equal(mayApplyAlways(facts({ kind: "ACTION", payload })).ok, false);
  for (const payload of [{}, { steps: [] }, { steps: "x" }, { steps: [{}] }, { steps: [{ tool: "create_work_order" }, { tool: null }] }, null]) assert.equal(mayApplyAlways(facts({ kind: "CARD", payload })).ok, false, JSON.stringify(payload));
  // The route's own check: Tillåt alltid cannot be chosen for such a row, and an unknown row cannot be chosen at all.
  assert.equal(withRunChoice(noRunPermissions(), { type: "kind", key: "RISK_HAZARDS", choice: "always" }), null);
  assert.equal(withRunChoice(noRunPermissions(), { type: "kind", key: "AGENT_MISSION", choice: "always" }), null);
  assert.equal(withRunChoice(noRunPermissions(), { type: "tool", key: "update_customer", choice: "always" }), null);
  assert.equal(withRunChoice(noRunPermissions(), { type: "tool", key: "delete_planned_activity", choice: "always" }), null);
  assert.equal(withRunChoice(noRunPermissions(), { type: "kind", key: "CARD", choice: "block" }), null);
  assert.equal(withRunChoice(noRunPermissions(), { type: "tool", key: "search", choice: "block" }), null, "a reading tool is no row");
  assert.deepEqual(withRunChoice(noRunPermissions(), { type: "kind", key: "RISK_HAZARDS", choice: "block" }), { kinds: { RISK_HAZARDS: "block" }, tools: {} }, "what always asks can be blocked");
  const chosen = withRunChoice(noRunPermissions(), { type: "tool", key: "create_work_order", choice: "always" })!;
  assert.deepEqual(chosen, { kinds: {}, tools: { create_work_order: "always" } });
  assert.deepEqual(withRunChoice(chosen, { type: "tool", key: "create_work_order", choice: "ask" }), noRunPermissions(), "Fråga takes the value away");
});

test("a card is carried out only when EVERY step is Tillåt alltid, and blocked when any step is", () => {
  const some = readRunPermissions({ tools: { create_work_order: "always", update_task: "always", report_time: "block" } });
  assert.equal(proposalChoice(some, "CARD", card("create_work_order", "update_task")), "always");
  assert.equal(proposalChoice(some, "CARD", card("create_work_order", "update_project")), "ask", "one step on Fråga");
  assert.equal(proposalChoice(some, "CARD", card("create_work_order", "create_customer")), "ask", "one step outside the list");
  assert.equal(proposalChoice(some, "CARD", card("create_work_order", "report_time")), "block", "one blocked step");
  assert.equal(proposalChoice(some, "CARD", card()), "ask", "a card without steps");
  assert.equal(proposalInAlwaysList("CARD", card("create_work_order", "update_task")), true);
  assert.equal(proposalInAlwaysList("CARD", card("create_work_order", "delete_planned_activity")), false);
  assert.deepEqual(mayApplyAlways(facts({ permissions: some, kind: "CARD", payload: card("create_work_order", "update_task") })), { ok: true });
  assert.deepEqual(mayApplyAlways(facts({ permissions: some, kind: "CARD", payload: card("create_work_order", "update_project") })), { ok: false, why: "choice" });
  // The kind's own setting never speaks for a card or a single change: only the tools do.
  assert.deepEqual(mayApplyAlways(facts({ permissions: some, kind: "CARD", payload: { ...card("create_work_order", "update_task"), photo: { step: 1 } } })), { ok: false, why: "choice" });
  const kinds = readRunPermissions({ kinds: { WORK_ORDER: "always" } });
  assert.equal(proposalChoice(kinds, "ACTION", { tool: "create_work_order" }), "ask");
  assert.equal(proposalChoice(readRunPermissions({ kinds: { WORK_ORDER: "block" } }), "WORK_ORDER", {}), "block");
});

test("the company's ceiling, the trigger and the run's limit each stop Tillåt alltid", () => {
  assert.deepEqual(mayApplyAlways(facts({})), { ok: true });
  assert.deepEqual(mayApplyAlways(facts({ companyAllows: false })), { ok: false, why: "company" });
  for (const trigger of ["schedule", "event", "manual", "preview", "", "MESSAGE"]) assert.deepEqual(mayApplyAlways(facts({ trigger })), { ok: false, why: "trigger" }, trigger);
  assert.equal(RUN_ALWAYS_CHANGES, 20);
  assert.deepEqual(mayApplyAlways(facts({ changesSoFar: 19 })), { ok: true }, "the twentieth change");
  assert.deepEqual(mayApplyAlways(facts({ changesSoFar: 20 })), { ok: false, why: "limit" });
  assert.deepEqual(mayApplyAlways(facts({ changesSoFar: 19, kind: "CARD", payload: card("create_work_order", "update_task") })), { ok: false, why: "limit" }, "a card counts every step");
  assert.deepEqual([proposalChanges("CARD", card("a", "b", "c")), proposalChanges("PROJECT_PLANNING", { activities: [1, 2] }), proposalChanges("WORK_ORDER", {}), proposalChanges("ACTION", {})], [3, 2, 1, 1]);
  // The ability: on from the start, also for a policy saved before it existed; off only when the admin switched it off.
  assert.equal(allAiAbilities().allowAlways, true);
  assert.equal(aiMay(disabledAiSharingPolicy, "allowAlways"), true);
  assert.equal(aiMay(aiSharingPolicySchema.parse({ abilities: { chatProposals: true } }), "allowAlways"), true);
  assert.equal(aiMay({ abilities: {} }, "allowAlways"), true);
  assert.equal(aiMay(aiSharingPolicySchema.parse({ abilities: { allowAlways: false } }), "allowAlways"), false);
});

test("the setting's route is the person's own: on the block list, refused for the AI, and the old Auto's lists are gone", () => {
  assert.ok(blockedCall("GET", "/api/ai/run-permissions", null));
  assert.ok(blockedCall("POST", "/api/ai/run-permissions", { type: "kind", key: "WORK_ORDER", choice: "always" }));
  const handler = readFileSync("lib/api-handlers/ai-run-permissions.ts", "utf8");
  assert.match(handler, /if \(currentPrincipal\(\)\) throw new ApiError\(403/);
  assert.match(handler, /if \(ctx\.integration\) throw new ApiError\(403/);
  assert.match(handler, /export async function POST\(request: Request\) \{\s+try \{\s+checkOrigin\(request\);/);
  assert.match(readFileSync("lib/extensions/core-routes.ts", "utf8"), /"ai\/run-permissions": \(\) => import\("@\/lib\/api-handlers\/ai-run-permissions"\)/);
  // applyProposal's own refusal stands where it stood, and the narrow way never sets the caller aside.
  const proposals = readFileSync("lib/api-handlers/ai-proposals.ts", "utf8");
  assert.match(proposals, /export async function applyProposal\([^\n]+\n\s+\/\/[^\n]+\n\s+if \(currentPrincipal\(\)\) throw new ApiError\(403, "Förslag godkänns av en person i Workflow\."\);/);
  const narrow = readFileSync("lib/agent-runs/always.ts", "utf8");
  assert.equal(/runAsPrincipal|storage\.run|applyProposal\(/.test(narrow), false);
  for (const file of ["lib/ai/chat-proposals.ts", "lib/agents/tool-policy.ts", "lib/api-handlers/ai-chat.ts"]) assert.equal(/AUTO_KINDS|isAutoKind|autoAppliesAtOnce|CHAT_MODES/.test(readFileSync(file, "utf8").replace(/\/\/[^\n]*/g, "")), false, file);
});

// Före de första skarpa körningarna på Azure (2026-12-08): det som bara syns med en riktig modell – strikta scheman för svar och verktyg,
// gränser som rymmer modellens resonemang, AI-loggens nycklar för agenternas körningar, reservationen som räknar med instruktionerna,
// ofullständiga svar och leverantörens fel på svenska. Rena funktioner; inget anrop till någon leverantör.
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { agentSubjectAllowed } from "../lib/ai/agent-subjects";
import { aiRequestKey, aiRunMayRetry, aiRunNotCreatedReason, retryRequestKey, validAiRequestKey, AI_RETRY_ATTEMPTS } from "../lib/ai/request-key";
import { eventRunKey, manualRunKey, scheduledRunKey } from "../lib/agents/model";
import { strictToolParameters, toolArgumentsFrom } from "../lib/ai/assistant-tools";
import { TOOL_CATALOG, type ToolName } from "../lib/tools/catalog";
import { checkedAnswer, fitToSchema, providerSchema, strictTextFormat } from "../lib/ai/strict-schema";
import { providerFailureReason } from "../lib/ai/structured-provider";
import { assistantInputTokenLimit, assistantTaskLimits, estimateAssistantInputTokens } from "../lib/ai/task-router";
import { assistantInstructionTokens } from "../lib/ai/workflow-assistant";
import { getWorkflowAgent } from "../lib/ai/agent-registry";
import { AI_TASK_KINDS } from "../lib/ai/model-catalog";
import { policySwitchDefault } from "../lib/agents/system-agents";

test("an agent mission's AI step may run as the assistant; the reviewer still needs a protocol", () => {
  assert.equal(agentSubjectAllowed("workflow-assistant", "AGENT_MISSION"), null, "before 2026-12-08 every mission with an AI step failed here");
  assert.equal(agentSubjectAllowed("workflow-assistant", "WORKFLOW_ASSISTANT"), null);
  assert.match(agentSubjectAllowed("workflow-assistant", "DOCUMENT") ?? "", /verifierad konversation/);
  assert.match(agentSubjectAllowed("kfid-control-review", "AGENT_MISSION") ?? "", /verifierat protokoll/);
  assert.equal(agentSubjectAllowed("workflow-writer", "AGENT_MISSION"), null);
});

test("an agent's run keys become valid AI log keys, the same every time, also with retries", () => {
  const slot = new Date("2026-12-08T06:00:00.000Z");
  const raw = [scheduledRunKey("cmission0000000000000000001", slot), manualRunKey("cmission0000000000000000001", "nonce.with.dots"), eventRunKey("cmission0000000000000000001", `e@${"x".repeat(200)}`)];
  for (const key of raw) {
    assert.equal(validAiRequestKey(`agent:${key}`), false, `the raw key is refused as it is: ${key.slice(0, 40)}`);
    for (const prefix of ["agent", "agent-loop", "agent-preview"]) {
      const built = aiRequestKey(prefix, key);
      assert.ok(validAiRequestKey(built), built);
      assert.equal(built, aiRequestKey(prefix, key), "deterministic, so a run is reserved once");
      for (let attempt = 1; attempt <= AI_RETRY_ATTEMPTS; attempt += 1) assert.ok(validAiRequestKey(retryRequestKey(built, attempt)));
    }
  }
  assert.notEqual(aiRequestKey("agent", raw[0]), aiRequestKey("agent", raw[1]));
  assert.equal(retryRequestKey("import:abc12345", 1), "import:abc12345");
  assert.equal(retryRequestKey("import:abc12345", 3), "import:abc12345:a3");
  // A key that must still fit: a machine explanation per person.
  assert.ok(validAiRequestKey(`machine-explain:${"c".repeat(25)}:${"u".repeat(25)}`));
  assert.ok(aiRunMayRetry("FAILED") && aiRunMayRetry("CANCELED") && !aiRunMayRetry("COMPLETED") && !aiRunMayRetry("RUNNING"));
  assert.equal(aiRunNotCreatedReason("COMPLETED"), "AI-körningen är redan gjord.");
  assert.match(aiRunNotCreatedReason("FAILED"), /flera försök/);
  assert.match(aiRunNotCreatedReason("RUNNING"), /pågår/);
});

type Node = Record<string, unknown>;
function assertStrict(node: Node, where: string) {
  if (Array.isArray(node.anyOf)) { for (const [index, part] of (node.anyOf as Node[]).entries()) assertStrict(part, `${where}|${index}`); return; }
  const types = Array.isArray(node.type) ? node.type as string[] : [node.type as string];
  assert.ok(types.every((type) => typeof type === "string"), `${where}: a type`);
  if (types.includes("object")) {
    assert.equal(node.additionalProperties, false, `${where}: additionalProperties false`);
    const keys = Object.keys((node.properties ?? {}) as Node);
    assert.deepEqual([...(node.required as string[] ?? [])].sort(), [...keys].sort(), `${where}: every field required`);
    for (const key of keys) assertStrict((node.properties as Record<string, Node>)[key], `${where}.${key}`);
  }
  if (types.includes("array")) {
    assert.ok(node.items && typeof node.items === "object", `${where}: an array has items`);
    assertStrict(node.items as Node, `${where}[]`);
  }
  for (const banned of ["format", "default", "minLength", "maxLength", "pattern", "$schema"]) assert.equal(node[banned], undefined, `${where}: no ${banned}`);
}

test("every catalog tool's input is a strict function schema all the way down", () => {
  for (const name of Object.keys(TOOL_CATALOG) as ToolName[]) assertStrict(strictToolParameters(name), name);
});

test("a nested tool input keeps its rows and a number-or-null stays a number", () => {
  const rows = (strictToolParameters("add_material_rows" as ToolName).properties as Record<string, Node> | undefined)?.rows;
  if (rows) {
    const types = Array.isArray(rows.type) ? rows.type : [rows.type];
    assert.ok(types.includes("array") && rows.items, "material rows are an array of rows");
  }
  const estimated = (strictToolParameters("update_task" as ToolName).properties as Record<string, Node> | undefined)?.estimatedMinutes;
  if (estimated) assert.ok(JSON.stringify(estimated).includes("integer") || JSON.stringify(estimated).includes("number"), JSON.stringify(estimated));
});

test("a tool call's nulls are left out and its placeholders restored at every level", () => {
  const restore = (text: string) => text.replace("[Kund 1]", "Bageriet AB");
  const args = toolArgumentsFrom(JSON.stringify({ taskId: "t1", note: null, rows: [{ name: "Kabel till [Kund 1]", unit: null, qty: 2 }], place: { name: "[Kund 1]", extra: null } }), restore);
  assert.deepEqual(args, { taskId: "t1", rows: [{ name: "Kabel till Bageriet AB", qty: 2 }], place: { name: "Bageriet AB" } });
  assert.throws(() => toolArgumentsFrom("[1,2]", restore), /Indata/);
  assert.throws(() => toolArgumentsFrom("{", restore));
});

test("the provider gets the answer schema without length keywords, and a too long answer is cut before the check", () => {
  const schema = z.object({ heading: z.string().max(10), rows: z.array(z.object({ text: z.string().max(5), note: z.string().max(4).nullable() })).max(2), uncertain: z.boolean() });
  const { format, checked } = strictTextFormat(schema, "qa_answer");
  assert.equal(format.strict, true);
  assert.equal(format.type, "json_schema");
  assert.ok(!JSON.stringify(format.schema).includes("maxLength"), "no maxLength to the provider");
  assert.ok(JSON.stringify(format.schema).includes("Högst 10 tecken."), "the limit is told in the description");
  assert.ok(JSON.stringify(checked).includes("maxLength"), "the full schema is kept for the check");
  assert.equal(Object.keys(format).includes("$parseRaw"), false);
  const long = JSON.stringify({ heading: "En för lång rubrik", rows: [{ text: "abcdefgh", note: "lång not" }, { text: "ok", note: null }, { text: "tre", note: null }], uncertain: false });
  const answer = checkedAnswer({ status: "completed" }, long, schema, checked);
  assert.deepEqual(answer, { heading: "En för lån", rows: [{ text: "abcde", note: "lång" }, { text: "ok", note: null }], uncertain: false });
  assert.deepEqual(fitToSchema("x".repeat(20), { type: "string", maxLength: 3 }), "xxx");
  assert.deepEqual(providerSchema({ type: "string", maxLength: 3, description: "Namn." }), { type: "string", description: "Namn. Högst 3 tecken." });
});

test("an incomplete answer says why, in Swedish, with a code the chat can tell", () => {
  const schema = z.object({ answer: z.string() });
  const { checked } = strictTextFormat(schema, "qa_answer");
  assert.throws(() => checkedAnswer({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }, "{\"ans", schema, checked),
    (error: Error & { code?: string }) => error.code === "incomplete_max_output_tokens" && /för långt/.test(error.message));
  assert.throws(() => checkedAnswer({ status: "incomplete", incomplete_details: { reason: "content_filter" } }, "", schema, checked),
    (error: Error & { code?: string }) => error.code === "incomplete_content_filter" && /innehållsfilter/.test(error.message));
  assert.throws(() => checkedAnswer({ status: "completed" }, "inte json", schema, checked), /AI-leverantören returnerade inget verifierbart svar/);
});

test("provider errors a person can act on are told in Swedish, never the provider's text", () => {
  assert.match(providerFailureReason({ code: "incomplete_max_output_tokens" }) ?? "", /för långt/);
  assert.match(providerFailureReason({ code: "incomplete_content_filter" }) ?? "", /innehållsfilter/);
  assert.match(providerFailureReason({ status: 400, code: "content_filter", message: "raw azure text" }) ?? "", /innehållsfilter/);
  assert.match(providerFailureReason({ status: 400, error: { code: "ResponsibleAIPolicyViolation" } }) ?? "", /innehållsfilter/);
  assert.match(providerFailureReason({ status: 429 }) ?? "", /många frågor/);
  assert.match(providerFailureReason({ name: "APIConnectionTimeoutError" }) ?? "", /i tid/);
  assert.equal(providerFailureReason(new Error("Leverantörens interna text")), null);
  assert.equal(providerFailureReason(undefined), null);
});

test("the chat reserves for its own instructions as well, so a tip or a summary settles", () => {
  const instructions = assistantInstructionTokens();
  assert.ok(instructions > 1_500, `the knowledge pack and the rules are counted (${instructions})`);
  // A tip question without tools: before 2026-12-08 the limit was max(2 000, question × 2) and the real input about 3 200.
  const question = estimateAssistantInputTokens("Vad ska jag göra här?") + instructions;
  const tip = assistantInputTokenLimit({ estimatedTokens: question, minimumInputTokens: assistantTaskLimits("SIMPLE_CHAT").minimumInputTokens, maxOutputTokensPerTurn: assistantTaskLimits("SIMPLE_CHAT").maxOutputTokens, turns: 1, toolOutputTokens: 0 });
  assert.ok(tip >= instructions * 2, `${tip} holds the instructions with margin`);
  // With tools every turn sends the earlier turns' results and reasoning again.
  const tools = assistantInputTokenLimit({ estimatedTokens: question, minimumInputTokens: 3_000, maxOutputTokensPerTurn: 2_200, turns: 6, toolOutputTokens: 5 * 2_000 });
  assert.ok(tools > tip * 6 && tools <= 200_000);
  assert.equal(assistantInputTokenLimit({ estimatedTokens: 90_000, minimumInputTokens: 3_000, maxOutputTokensPerTurn: 2_200, turns: 9, toolOutputTokens: 16_000 }), 200_000);
});

test("output limits leave room for a reasoning model and stay within each agent's own limit", () => {
  for (const kind of AI_TASK_KINDS) assert.ok(assistantTaskLimits(kind).maxOutputTokens >= 2_000, `${kind}: room for reasoning`);
  const assistant = getWorkflowAgent("workflow-assistant")!;
  // The chat (up to 5 tool calls), an agent's AI step (up to 8) and form mode stay within the assistant's limit.
  assert.ok(assistantTaskLimits("WORKFLOW_SEARCH").maxOutputTokens * 9 <= assistant.limits.maxOutputTokens);
  assert.ok(assistantTaskLimits("SIMPLE_CHAT").maxOutputTokens <= assistant.limits.maxOutputTokens);
  assert.ok(assistantTaskLimits("WRITING").maxOutputTokens <= getWorkflowAgent("workflow-writer")!.limits.maxOutputTokens);
  assert.ok(assistantTaskLimits("KFID_CONTROL_REVIEW").maxOutputTokens <= getWorkflowAgent("kfid-control-review")!.limits.maxOutputTokens);
  assert.ok(assistantTaskLimits("DOCUMENT_ANALYSIS").maxOutputTokens <= getWorkflowAgent("document-import")!.limits.maxOutputTokens);
  assert.ok(getWorkflowAgent("daily-digest")!.limits.maxOutputTokens >= 1_500 && getWorkflowAgent("machine-analysis")!.limits.maxOutputTokens >= 1_500);
});

test("Återställ puts a built-in agent's switch back to its own default and never switches sharing on", () => {
  assert.equal(policySwitchDefault("riskTogether"), true);
  assert.equal(policySwitchDefault("dailyDigest"), false);
  assert.equal(policySwitchDefault("shareMachines"), false);
});

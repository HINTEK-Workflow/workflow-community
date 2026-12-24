// Sluttestet 2026-12-23: what the review found and what holds it. Pure rules; the database part is in tests/connector-assist.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkCard } from "../lib/ai/card-check";
import { AliasMap } from "../lib/ai/alias";
import { createAssistantToolRunner } from "../lib/ai/assistant-tools";
import { COOKIES } from "../lib/cookies";
import { actionLineText } from "../lib/tools/field-labels";

test("a change in another system is never a step in a card: it is proposed by itself, with its own lines", () => {
  for (const tool of ["run_connector_change", "save_connector_draft"]) {
    const checked = checkCard({ title: "Flera steg", steps: [{ tool, input: JSON.stringify({ function: "exempel.delete_customer", input: [] }) }] }, { known: () => true });
    assert.ok(!checked.ok && /föreslås för sig/.test(checked.error), tool);
  }
});

test("a customer the server found by itself gets a placeholder before the model reads its name", async () => {
  const alias = new AliasMap();
  const policy = { enabled: true, shareChatContent: true, shareWork: true, shareCustomers: true, shareDocuments: true, shareConversationHistory: true, shareMachines: true } as never;
  const runner = createAssistantToolRunner({ policy, alias, run: async () => ({}), proposer: { allowed: ["propose_action"],
    handle: async () => ({ error: "Personen nämnde kunden ”Brf Exempelgården Norra” (id kund1), men förslaget har ingen kund.", customerNames: ["Brf Exempelgården Norra"] }) } });
  const told = await runner.callTool("propose_action", JSON.stringify({ tool: "create_work_order", input: "{}" }));
  assert.doesNotMatch(told, /Exempelgården|customerNames/);
  assert.match(told, /\[Kund 1\]/);
  assert.match(told, /id kund1/, "the id is what the model needs");
  assert.match(alias.restore(told), /Brf Exempelgården Norra/, "the person reads the real name");
});

test("a long line on a card is seen to be cut, and what goes to another system is never cut", () => {
  const long = "x".repeat(400);
  assert.equal(actionLineText({ label: "Text", to: long }).length, 200);
  assert.ok(actionLineText({ label: "Text", to: long }).endsWith("…"));
  assert.equal(actionLineText({ label: "Text", to: long, whole: true }), `Text: ${long}`);
  assert.equal(actionLineText({ label: "Namn", from: "A", to: "B" }), "Namn: A → B");
});

test("every key the code keeps in the browser under Workflow's own names is in the cookie list", () => {
  const listed = COOKIES.map((item) => item.name).join(" ");
  for (const name of ["wf_screen", "wf_screen_pair", "wf_board_link", "hintek.menu-width.v1.", "workflow.labels.v1", "workflow:fold:", "workflow.home.continue", "hwf-server-updates-toast", "hwf-bell-seen", "workflow.maintenance.templates.recent"])
    assert.ok(listed.includes(name), name);
  const cache = /CACHE='([^']+)'/.exec(readFileSync("public/sw.js", "utf8"))![1]!;
  assert.ok(listed.includes(cache), `${cache} is the name the service worker uses`);
});

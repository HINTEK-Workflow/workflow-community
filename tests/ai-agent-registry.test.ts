import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertAgentToolAllowed,
  executableWorkflowAgents,
  getWorkflowAgent,
  workflowAgents,
} from "../lib/ai/agent-registry";

test("Workflow agents stay tenant-scoped and read-only", () => {
  assert.equal(workflowAgents.length, 6);
  assert.deepEqual(executableWorkflowAgents().map((agent) => agent.id), ["workflow-assistant", "kfid-control-review", "document-import", "workflow-writer", "daily-digest", "machine-analysis"]);
  // The writer and the digest (2026-10-02) get their material from the server and have no tools: they cannot read or change anything.
  assert.deepEqual(getWorkflowAgent("workflow-writer")?.tools, []);
  assert.deepEqual(getWorkflowAgent("daily-digest")?.tools, []);
  // Machine analysis (0.19.0): the rules find the observation, the agent only words it; it has no tools.
  assert.deepEqual(getWorkflowAgent("machine-analysis")?.tools, []);
  // The import analysis (2026-10-01) reads the uploaded file only and never mutates: no tools at all.
  assert.deepEqual(getWorkflowAgent("document-import")?.tools, []);
  const assistant = getWorkflowAgent("workflow-assistant");
  assert.ok(assistant);
  assert.equal(assistant.lifecycle, "ENABLED");
  assert.equal(assistant.moduleId, null);
  // Fas 1 (2026-10-02): the read tools of the shared tool layer; since 2026-10-09 (AI-beslut 1, 3 och 4) the team
  // overview and the proposal tools, which only save a proposal – never a tool that changes anything itself.
  // Since 2026-11-21 also the help search and the read tools for forms, quotes, invoicing, maintenance and alarms; since
  // 2026-11-25 propose_form, offered only in the chat's form mode (lib/ai/form-ai.ts); since 0.87.0 list_documents (the names only).
  assert.deepEqual(assistant.tools.map((tool) => tool.name), ["search", "get_task", "get_project", "get_customer", "list_my_work", "list_notifications", "list_projects", "list_planned_activities", "list_time_entries", "search_articles", "get_article_price_history", "list_team_work", "list_documents",
    "search_help", "list_task_types", "list_quotes", "get_quote", "list_company_invoice_bases", "get_invoicing_overview", "list_maintenance_parts", "get_maintenance_part", "list_maintenance_due", "list_machine_alarms",
    // #62 etapp 4 (2026-12-09): the counting tools – counts and sums over every row the person may read.
    "count_work", "count_work_period", "count_time", "count_deviations",
    // #62 etapp 5: the read tools of Underhåll, driftronderna, Min dag, kapaciteten, statistiken, ändringshistoriken, inköpen, nyheterna och tavlorna.
    "list_maintenance_places", "get_maintenance_item", "list_store_items", "list_rounds", "list_round_follow_ups", "get_my_day", "get_planning_capacity",
    "get_project_statistics", "get_project_portfolio", "get_task_statistics", "list_record_changes", "list_purchases", "list_news", "list_boards",
    // Steg 5 (2026-12-13): the customer list, the search in the person's own earlier conversations, and last among the proposals
    // the memory line and the notice to a colleague.
    "list_customers", "search_my_conversations", "propose_work_order", "propose_work_order_fill", "propose_time_entry", "propose_planning", "propose_quote", "propose_risk_hazards", "propose_place_nameplate", "propose_post_draft", "propose_agent_mission", "propose_action", "propose_card", "propose_memory", "propose_colleague_notice", "propose_form"]);
  assert.ok(assistant.tools.every((tool) => (tool.name.startsWith("propose_") ? tool.effect === "PROPOSE" : tool.effect === "READ") && tool.strict && tool.parameters.additionalProperties === false));
  assert.ok(!assistant.tools.some((tool) => tool.effect === "MUTATE"));
  // 3 per answer, 5 for a work request when the company allows it (AI-beslut 2), 8 when one card sets up several records (#71).
  assert.equal(assistant.limits.maxToolCalls, 8);
  const agent = getWorkflowAgent("kfid-control-review");
  assert.ok(agent);
  // Fas 3 (2026-10-02): the reviewer is on. The server prepares its material, so it has no tools of its own.
  assert.equal(agent.lifecycle, "ENABLED");
  assert.equal(agent.moduleId, "kfid");
  assert.equal(agent.limits.requiresPositiveCredits, true);
  assert.deepEqual(agent.tools, []);
});

test("agent tool dispatch fails closed", () => {
  const agent = getWorkflowAgent("kfid-control-review");
  assert.ok(agent);
  assert.throws(() => assertAgentToolAllowed(agent, "read_current_control"), /inte tillåtet/, "the reviewer has no tools");
  const assistant = getWorkflowAgent("workflow-assistant");
  assert.ok(assistant);
  assert.equal(assertAgentToolAllowed(assistant, "search").effect, "READ");
  assert.throws(() => assertAgentToolAllowed(assistant, "update_task"), /inte tillåtet/);
  assert.throws(
    () => assertAgentToolAllowed(agent, "unknown_tool"),
    /inte tillåtet/,
  );
  assert.equal(getWorkflowAgent("unknown-agent"), null);
});

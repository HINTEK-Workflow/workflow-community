// Sidkontext och Godkänn-kortet (#62, 2026-12-09): the open page's record goes with a question, and a proposed change is shown
// in Workflow's own words, before → after, never with internal field names or ids.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openRecordTool } from "../lib/ai/open-page";
import { actionLines, fieldLabel } from "../lib/tools/field-labels";

const all = () => true;

test("the open page's record: a quote, then a project, then a customer – only a tool Workflow AI may use", () => {
  assert.deepEqual(openRecordTool({ view: "quotes", ids: { quoteId: "q1", customerId: "c1" } }, all), { tool: "get_quote", input: { quoteId: "q1" } });
  assert.deepEqual(openRecordTool({ view: "projects", ids: { projectId: "p1", customerId: "c1" } }, all), { tool: "get_project", input: { projectId: "p1" } });
  assert.deepEqual(openRecordTool({ view: "customers", ids: { customerId: "c1" } }, all), { tool: "get_customer", input: { customerId: "c1" } });
  assert.equal(openRecordTool({ view: "customers", ids: { customerId: "c1" } }, (name) => name !== "get_customer"), null, "the company does not share customers");
  assert.equal(openRecordTool({ view: "stats" }, all), null);
  assert.equal(openRecordTool(undefined, all), null);
});

test("a proposed change in Workflow's own words, before → after, without ids", () => {
  assert.equal(fieldLabel("dueDate"), "Klart senast");
  assert.equal(fieldLabel("someNewField"), "Some new field");
  assert.deepEqual(actionLines({ taskId: "t1", dueDate: "2026-12-19", title: "Byt pump" }, { dueDate: "2026-12-12", title: "Byt pump" }), [
    { label: "Klart senast", from: "lör 12 dec. 2026", to: "lör 19 dec. 2026" },
    { label: "Rubrik", to: "Byt pump" },
  ]);
  assert.deepEqual(actionLines({ activityId: "a1" }, null), [], "a removal names its record in the heading, never by id");
  assert.deepEqual(actionLines({ rows: [{}, {}], urgent: true }, null), [{ label: "Rader", to: "2 rader" }, { label: "Urgent", to: "Ja" }]);
});

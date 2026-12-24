// Kortens ord (2026-12-23): ett förslag från HINTEGO ai visar fält och fasta värden med Workflows egna svenska ord, aldrig
// verktygets koder ("Kundtyp: COMPANY", "Status: IN_SERVICE", "Company: Ja"). Provet går igenom varje verktyg som ändrar något och
// som HINTEGO ai får föreslå, så att ett nytt fält eller ett nytt fast värde inte kan läggas till utan sitt ord.
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { agentToolAllowed } from "../lib/agents/tool-policy";
import { TOOL_CATALOG } from "../lib/tools/catalog";
import { actionLines, fieldLabel, fieldValue, hasFieldLabel } from "../lib/tools/field-labels";
import { valueLabel } from "../lib/tools/value-labels";

type Node = { enum?: unknown[]; const?: unknown; properties?: Record<string, Node>; items?: Node; anyOf?: Node[]; oneOf?: Node[] };

/** Every field and every fixed value of the tools HINTEGO ai may propose a change with, also inside rows. */
function fieldsAndValues() {
  const fields = new Map<string, string>();
  const values = new Map<string, string>();
  const walk = (node: Node | undefined, key: string, tool: string) => {
    if (!node) return;
    for (const value of [...(node.enum ?? []), ...(node.const !== undefined ? [node.const] : [])]) if (typeof value === "string" && value) values.set(`${key}=${value}`, tool);
    for (const part of [...(node.anyOf ?? []), ...(node.oneOf ?? [])]) walk(part, key, tool);
    walk(node.items, key, tool);
    for (const [name, part] of Object.entries(node.properties ?? {})) { fields.set(name, tool); walk(part, name, tool); }
  };
  for (const [name, definition] of Object.entries(TOOL_CATALOG)) {
    if (definition.effect === "read" || !agentToolAllowed(name).ok) continue;
    walk(z.toJSONSchema(definition.input, { io: "input" }) as Node, "", name);
  }
  return { fields, values };
}

test("every field of a tool that changes something has its Swedish name", () => {
  const { fields } = fieldsAndValues();
  assert.ok(fields.size > 80, "the catalog was read");
  // An id is never shown on a card (the record it names is), so it needs no name.
  const missing = [...fields].filter(([key]) => !/Ids?$/.test(key) && key !== "id" && !hasFieldLabel(key)).map(([key, tool]) => `${key} (${tool})`);
  assert.deepEqual(missing, [], "lägg fältets svenska namn i LABELS i lib/tools/field-labels.ts");
});

test("every fixed value of such a field has a Swedish word, and the card never shows the code", () => {
  const { values } = fieldsAndValues();
  assert.ok(values.size > 60, "the catalog was read");
  const missing = [...values].filter(([pair]) => { const [key, value] = pair.split("="); return !valueLabel(key!, value); }).map(([pair, tool]) => `${pair} (${tool})`);
  assert.deepEqual(missing, [], "lägg värdets svenska ord i VALUE_LABELS i lib/tools/value-labels.ts");
  for (const pair of values.keys()) {
    const [key, value] = pair.split("=");
    const shown = fieldValue(value, key);
    // A, B and C are the pages' own words for criticality; every other code is written in capitals or English.
    if (key !== "criticality") assert.notEqual(shown, value, `${pair} visas som koden`);
  }
});

test("a card's lines are in Workflow's words: the customer type, the status, the level, the day and the clock time", () => {
  const lines = actionLines({ name: "Brf Lärkan", company: "Brf Lärkan", customerType: "COMPANY", status: "IN_SERVICE", level: "SITE", intervalMode: "FIXED", category: "IMMEDIATE", isActive: true,
    dueDate: "2026-12-30", startedAt: "2026-12-23T06:00:00.000Z" }, { dueDate: "2026-12-28" });
  assert.deepEqual(lines.map((line) => `${line.label}: ${line.from ? `${line.from} → ` : ""}${line.to}`), [
    "Namn: Brf Lärkan", "Företag: Brf Lärkan", "Kundtyp: Företag", "Status: I drift", "Nivå: Anläggning", "Räkna från: Fast schema", "Kategori: Omedelbar åtgärd", "Aktiv: Ja",
    "Klart senast: mån 28 dec. 2026 → ons 30 dec. 2026", "Började: ons 23 dec. 07:00",
  ]);
  // Summer time: the same clock time is two hours from UTC.
  assert.equal(fieldValue("2026-07-01T05:00:00Z", "startedAt"), "ons 1 juli 07:00");
  assert.equal(fieldLabel("okäntFält"), "Okänt fält");
});

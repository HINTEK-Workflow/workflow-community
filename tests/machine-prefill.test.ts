import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyFormPrefill } from "../lib/workflow/form-prefill";
import { FIELD_PREFILLS, formDocumentSchema, formLeafBlocks, initialFormValues, type FormDocument, type FormFieldBlock } from "../lib/workflow/form-document";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";

/**
 * Ärende #15 (2026-12-03): the truck's daily check done at Truck 2 in Underhåll had its required Truck field empty. A field
 * that names the checked object starts from the work order's machine ("Truck 2 (T2)", as the machine choice names it), else from
 * the place as before; the person can always change it. The same in Cloud, the demo and Local; own forms can use it too.
 */
const document = formDocumentSchema.parse({ schema: 2, blocks: [{ id: "s", type: "section", title: "Truck", blocks: [
  { id: "f1", type: "field", key: "truck", label: "Truck", input: "text", prefill: "machine" },
  { id: "f2", type: "field", key: "plats", label: "Plats", input: "text", prefill: "facility" },
] }] });
const values = () => initialFormValues(document);

test("Maskinen: the machine fills an empty field; without a machine the field follows the place like Anläggningen", () => {
  assert.ok(FIELD_PREFILLS.includes("machine"), "a prefill source of its own, for own forms too");
  const filled = applyFormPrefill(document, values(), { machine: "Truck 2 (T2)", facility: "Lagret" });
  assert.equal(filled.fields.truck, "Truck 2 (T2)");
  assert.equal(filled.fields.plats, "Lagret");
  const atPlace = applyFormPrefill(document, values(), { facility: "Kund › Lagret" });
  assert.equal(atPlace.fields.truck, "Kund › Lagret", "a round at a customer's place names it, as before");
  // Choosing a place again (kinds facility) moves a Maskinen field only while the task has no machine.
  assert.equal(applyFormPrefill(document, values(), { facility: "Hall 2" }, { kinds: ["facility"] }).fields.truck, "Hall 2");
  assert.equal(applyFormPrefill(document, filled, { facility: "Hall 2", machine: "Truck 2 (T2)" }, { kinds: ["facility"], overwrite: true }).fields.truck, "Truck 2 (T2)", "a place never replaces the machine");
  assert.equal(applyFormPrefill(document, values(), { machine: "Truck 2 (T2)" }, { kinds: ["machine"] }).fields.plats, undefined, "only the machine's fields");
});

test("Maskinen: what the person wrote stays, and the field can be changed", () => {
  const typed = { ...values(), fields: { ...values().fields, truck: "Truck 9" } };
  const kept = applyFormPrefill(document, typed, { machine: "Truck 2 (T2)" }, { kinds: ["machine"] });
  assert.equal(kept, typed, "a value the protocol has is never replaced by itself");
  assert.equal(applyFormPrefill(document, { ...values(), fields: { ...values().fields, truck: "  " } }, { machine: "Truck 2 (T2)" }).fields.truck, "Truck 2 (T2)", "blank counts as empty");
});

test("the round templates' object fields start from the machine: Truck, Aggregat, Anordning, Hiss; the places stay places", () => {
  const field = (formId: string, key: string) => formLeafBlocks(ROUND_FORMS.find((form) => form.id === formId)!.document).find((block): block is FormFieldBlock => block.type === "field" && block.key === key)!;
  for (const [formId, key] of [["hintek-truck-daglig", "truck"], ["hintek-reservkraft", "aggregat"], ["hintek-ventilation", "aggregat"], ["hintek-trycksatta", "anordning"], ["hintek-hiss", "hiss"]] as const) {
    assert.equal(field(formId, key).prefill, "machine", `${formId}.${key}`);
    assert.equal(field(formId, key).required, true, `${formId}.${key} is still required`);
  }
  for (const [formId, key] of [["hintek-skyddsrond", "plats"], ["hintek-driftrond-vattenkraft", "station"], ["hintek-pumpstation", "station"], ["hintek-brandskydd", "plats"], ["hintek-lyft-fallskydd", "plats"]] as const)
    assert.equal(field(formId, key).prefill, "facility", `${formId}.${key} is a place`);
});

test("the release migration delivers the changed round templates, one transaction, nothing removed", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261203120000_builtin_round_machine_prefill/migration.sql", import.meta.url), "utf8").trim();
  assert.ok(sql.split("\n").includes("BEGIN;") && sql.endsWith("COMMIT;"));
  for (const id of ["hintek-truck-daglig", "hintek-reservkraft", "hintek-ventilation", "hintek-trycksatta", "hintek-hiss"]) assert.ok(sql.includes(`'${id}'`), id);
  assert.ok(sql.includes('"prefill":"machine"'));
  assert.doesNotMatch(sql, /DROP|DELETE|TRUNCATE/i);
});

test("the demo: a protocol in a work order at Truck 2 starts its Truck field from the machine, as Cloud", async () => {
  const { handleDemoRequest, setDemoUser, demoDatabase } = await import("../features/demo/demo-backend");
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await handleDemoRequest(method, new URL(path, "http://localhost"), body === undefined ? null : JSON.stringify(body));
    return { status: response.status, json: await response.json() as Record<string, unknown> };
  };
  setDemoUser("demo-elna");
  const db = demoDatabase();
  const riskCheck = { level: "simplified", answers: { deenergized: "yes", competence: "yes", height: "yes", others: "yes", special: "yes" }, confirmedBy: "QA", confirmedAt: "2026-10-01T08:00:00.000Z" };
  const order = await call("POST", "/api/workflow-tasks", { action: "save", task: { version: 0, kind: "WORK_ORDER", title: "Tillsyn truck 2", machinePartId: "demo-part-truck2", data: { kind: "WORK_ORDER", details: {}, riskCheck } } });
  assert.equal(order.status, 200, JSON.stringify(order.json));
  const form = db.forms.find((item) => item.id === "hintek-truck-daglig")!;
  const protocol = (fields: Record<string, string> = {}) => {
    const start = initialFormValues(form.document as FormDocument);
    return { version: 0, kind: "FORM", title: "Daglig tillsyn – truck", workOrderId: order.json.id, data: { kind: "FORM", details: { templateId: form.id, templateVersion: form.version, templateName: form.name, document: form.document, values: { ...start, fields: { ...start.fields, ...fields } } } } };
  };
  const made = await call("POST", "/api/workflow-tasks", { action: "save", task: protocol() });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const stored = db.tasks.find((task) => task.id === made.json.id)!;
  assert.equal(stored.data.kind === "FORM" ? stored.data.details.values.fields.truck : null, "Truck 2 (T2)", "the machine's name and marking");
  const typed = await call("POST", "/api/workflow-tasks", { action: "save", task: protocol({ truck: "Truck 2, gaffelvagn" }) });
  const own = db.tasks.find((task) => task.id === typed.json.id)!;
  assert.equal(own.data.kind === "FORM" ? own.data.details.values.fields.truck : null, "Truck 2, gaffelvagn", "a value written by the person stays");
  // The editor reads the machine with the protocol and with the work order offered in the choice.
  const read = await call("GET", `/api/workflow-tasks?id=${encodeURIComponent(String(made.json.id))}`);
  assert.equal(((read.json.tasks as { workOrder: { machine?: string } }[])[0]!).workOrder.machine, "Truck 2 (T2)");
  const options = await call("GET", `/api/workflow-tasks/work-order-links?include=${encodeURIComponent(String(order.json.id))}`);
  assert.equal((options.json.options as { id: string; machine?: string }[]).find((option) => option.id === order.json.id)?.machine, "Truck 2 (T2)");
});

test("Cloud and the editor follow the same rule: the server fills a new protocol, the editor shows it on an older one", () => {
  const route = readFileSync(new URL("../app/api/workflow-tasks/route.ts", import.meta.url), "utf8");
  assert.match(route, /await fillMachineField\(ctx\.organizationId, task\)/, "the save fills an empty Maskinen field, also through the API and MCP");
  assert.match(route, /previous && previous\.workOrderId === task\.workOrderId\) return/, "only a new protocol or a new work order");
  assert.match(readFileSync(new URL("../app/api/workflow-tasks/work-order-links/route.ts", import.meta.url), "utf8"), /machines\.get\(machinePartId\)\?\.fieldText/);
  const editor = readFileSync(new URL("../features/workflow/workflow-task-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /\{ machine: orderMachine \}, \{ kinds: \["machine"\] \}/, "an empty field of an open protocol is shown filled, saved with the next change");
  assert.match(readFileSync(new URL("../features/kfid/local-workspace.tsx", import.meta.url), "utf8"), /order\.cloudOrigin\?\.machine\?\.name/, "Local: a Cloud work order's machine");
});

import assert from "node:assert/strict";
import test from "node:test";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";
import { checklistAllOk, checklistAllOkChanges, withChecklistAllOk } from "../lib/workflow/form-checklist-all-ok";
import { formCompletion, formDocumentSchema, formLeafBlocks, initialFormValues, type FormDocument, type FormFieldBlock, type FormLeafBlock } from "../lib/workflow/form-document";
import { applyPreviousAnswers, formUsesPrevious, previousFormAnswers, selectPreviousProtocol } from "../lib/workflow/form-previous";
import { applyFormPrefill } from "../lib/workflow/form-prefill";

/** Snabba svar i driftronderna (2026-11-30): Allt i ordning, Förra svaret, frivilliga mätvärden och tillståndet på kompetenskortet. */
const round = (id: string) => ROUND_FORMS.find((item) => item.id === id)!;
const truck = round("hintek-truck-daglig").document;
type Checklist = Extract<FormLeafBlock, { type: "checklist" }>;
const checklist = (document: FormDocument, key: string) => formLeafBlocks(document).find((block): block is Checklist => block.type === "checklist" && block.key === key)!;
const field = (document: FormDocument, key: string) => formLeafBlocks(document).find((block): block is FormFieldBlock => block.type === "field" && block.key === key);

const minimal = (extra: Record<string, unknown> = {}, fieldExtra: Record<string, unknown> = {}) => formDocumentSchema.parse({ schema: 2, blocks: [{ id: "s1", type: "section", title: "A", blocks: [
  { id: "f1", type: "field", key: "drivning", label: "Drivning", input: "choice", options: ["El", "Gasol"], defaultValue: "El", prefill: "previous", ...fieldExtra },
  { id: "f2", type: "field", key: "kontroll", label: "Senaste kontroll", input: "date", prefill: "previous" },
  { id: "f3", type: "field", key: "timmar", label: "Timmar", input: "number" },
  { id: "l1", type: "checklist", key: "runt", label: "Runt", items: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }], ...extra },
] }] });

test("Allt i ordning: answers every point not yet judged with OK, keeps Ej OK, comments and pictures", () => {
  const block = checklist(minimal({ allOk: true }), "runt");
  const answers = { b: { state: "NOT_OK" as const, comment: "Sprucken", images: ["img1"] }, c: { state: null, comment: "Kolla", images: ["img2"] } };
  const next = checklistAllOk(block, answers);
  assert.equal(next.a!.state, "OK");
  assert.deepEqual(next.b, answers.b);
  assert.deepEqual(next.c, { state: "OK", comment: "Kolla", images: ["img2"] });
  assert.equal(checklistAllOkChanges(block, next), false);
  assert.equal(checklistAllOkChanges(block, answers), true);
});

test("Allt i ordning on tick boxes: every box ticked, and one can be unticked afterwards", () => {
  const document = minimal({ allOk: true, mode: "check" });
  const block = checklist(document, "runt");
  const values = initialFormValues(document);
  values.checklists.runt = { a: { state: "NOT_OK", comment: "" } };
  const ticked = withChecklistAllOk(block, values);
  assert.deepEqual(Object.values(ticked.checklists.runt!).map((item) => item.state), ["OK", "OK", "OK"]);
  assert.equal(checklistAllOkChanges(block, ticked.checklists.runt), false);
  // Unticking one point (as the tick box does) leaves the others ticked, and the button can tick it again.
  const unticked: typeof ticked = { ...ticked, checklists: { runt: { ...ticked.checklists.runt!, b: { state: "NOT_OK", comment: "" } } } };
  assert.equal(unticked.checklists.runt!.a!.state, "OK");
  assert.equal(checklistAllOkChanges(block, unticked.checklists.runt), true);
  // The values are otherwise untouched.
  assert.equal(ticked.fields, values.fields);
});

test("the schema: allOk and the prefill previous are accepted, and a document without them parses as before", () => {
  const plain = minimal();
  assert.equal(checklist(plain, "runt").allOk, undefined);
  assert.equal(JSON.stringify(plain).includes("allOk"), false, "a document without the option keeps its content (and hash)");
  assert.equal(checklist(minimal({ allOk: true }), "runt").allOk, true);
  assert.equal(field(plain, "drivning")!.prefill, "previous");
  assert.throws(() => minimal({}, { prefill: "yesterday" }));
  // Every built-in form still parses unchanged through the schema.
  for (const form of ROUND_FORMS) assert.deepEqual(formDocumentSchema.parse(JSON.parse(JSON.stringify(form.document))), form.document);
  // applyFormPrefill leaves a previous field alone (it has no source of its own).
  const values = initialFormValues(plain);
  assert.equal(applyFormPrefill(plain, values, { today: "2026-11-30", user: "Anna" }), values);
});

test("Förra svaret: only the marked fields, the same kind of answer and a choice that still exists", () => {
  const document = minimal();
  assert.equal(formUsesPrevious(document), true);
  const earlier = { document, values: { fields: { drivning: "Gasol", kontroll: "2026-05-04", timmar: 1200 } } };
  assert.deepEqual(previousFormAnswers(document, earlier), { drivning: "Gasol", kontroll: "2026-05-04" });
  assert.deepEqual(previousFormAnswers(document, null), {});
  // The kind changed in a newer version of the form: that field starts empty.
  const changed = formDocumentSchema.parse({ schema: 2, blocks: [{ id: "s1", type: "section", title: "A", blocks: [{ id: "f2", type: "field", key: "kontroll", label: "Senaste kontroll", input: "text" }] }] });
  assert.deepEqual(previousFormAnswers(document, { document: changed, values: { fields: { drivning: "Gasol", kontroll: "maj" } } }), {});
  // An option that is no longer offered is not carried over.
  assert.deepEqual(previousFormAnswers(document, { document, values: { fields: { drivning: "Diesel" } } }), {});
  // Values that do not parse give nothing.
  assert.deepEqual(previousFormAnswers(document, { document, values: { fields: "fel" } }), {});
});

test("Förra svaret is filled in where empty or the default, never over what the person typed; a new place replaces only its own", () => {
  const document = minimal();
  const values = initialFormValues(document);
  assert.equal(values.fields.drivning, "El");
  const filled = applyPreviousAnswers(document, values, { drivning: "Gasol", kontroll: "2026-05-04" });
  assert.equal(filled.fields.drivning, "Gasol");
  assert.equal(filled.fields.kontroll, "2026-05-04");
  assert.equal(applyPreviousAnswers(document, filled, { drivning: "Gasol", kontroll: "2026-05-04" }), filled, "nothing changes the second time");
  const typed = { ...filled, fields: { ...filled.fields, kontroll: "2026-11-01" } };
  // Another place without a previous protocol: what was filled in by itself goes back to the default, the typed date stays.
  const moved = applyPreviousAnswers(document, typed, {}, { drivning: "Gasol", kontroll: "2026-05-04" });
  assert.equal(moved.fields.drivning, "El");
  assert.equal(moved.fields.kontroll, "2026-11-01");
});

test("Förra svaret picks the latest completed protocol of the form at the same place", () => {
  const task = (id: string, extra: Record<string, unknown>) => ({ id, kind: "FORM", status: "COMPLETED", facilityId: "p1", updatedAt: "2026-11-01T08:00:00.000Z", data: { details: { templateId: "hintek-truck-daglig" } }, ...extra });
  const tasks = [
    task("old", { completedAt: "2026-11-20T08:00:00.000Z" }),
    task("new", { completedAt: "2026-11-29T08:00:00.000Z" }),
    task("open", { status: "IN_PROGRESS", completedAt: null, updatedAt: "2026-11-30T08:00:00.000Z" }),
    task("elsewhere", { facilityId: "p2", completedAt: "2026-11-30T09:00:00.000Z" }),
    task("other-form", { completedAt: "2026-11-30T10:00:00.000Z", data: { details: { templateId: "hintek-pumpstation" } } }),
  ];
  assert.equal(selectPreviousProtocol(tasks, { templateIds: ["hintek-truck-daglig"], facilityId: "p1" })?.id, "new");
  assert.equal(selectPreviousProtocol(tasks, { templateIds: ["hintek-truck-daglig"], facilityId: "p1", exclude: "new" })?.id, "old");
  assert.equal(selectPreviousProtocol(tasks, { templateIds: ["hintek-truck-daglig"], facilityId: null }), null);
  assert.equal(selectPreviousProtocol(tasks, { templateIds: ["hintek-truck-daglig"], facilityId: "p3" }), null);
});

test("the truck template: no daily permit question, optional readings, quick answers turned on", () => {
  assert.equal(field(truck, "tillstand"), undefined);
  for (const key of ["drifttimmar", "laddniva", "gasolniva", "bransleniva"]) assert.equal(field(truck, key)!.required, false, key);
  assert.equal(field(truck, "drivning")!.prefill, "previous");
  assert.equal(field(truck, "senaste_kontroll")!.prefill, "previous");
  for (const key of ["runt", "funktion", "batteri", "gasol", "motor"]) assert.equal(checklist(truck, key).allOk, true, key);
  assert.equal(round("hintek-truck-daglig").meta.description.includes("tillstånd"), false);
  // Allt i ordning on every shown checklist, Trucken är säker Ja and the signature: the protocol is complete without any reading.
  let values = initialFormValues(truck);
  values.fields.datum = "2026-11-30";
  values.fields.truck = "Truck 3";
  values.fields.forare = "Anna";
  values.fields.saker = "YES";
  for (const block of formLeafBlocks(truck)) if (block.type === "checklist") values = withChecklistAllOk(block, values);
  values.signatures.sign = { name: "Anna", confirmed: true, signedAt: "2026-11-30T06:00:00.000Z" };
  const completion = formCompletion(truck, values);
  assert.deepEqual(completion.issues.map((item) => item.message), []);
  assert.equal(completion.ready, true);
});

test("the drift rounds have Allt i ordning on their checklists; Skyddsrond keeps its own way", () => {
  for (const id of ["hintek-driftrond-vattenkraft", "hintek-reservkraft", "hintek-pumpstation", "hintek-truck-daglig"]) {
    const lists = formLeafBlocks(round(id).document).filter((block): block is Checklist => block.type === "checklist");
    assert.ok(lists.length && lists.every((block) => block.allOk === true), id);
  }
  assert.ok(formLeafBlocks(round("hintek-skyddsrond").document).every((block) => block.type !== "checklist" || block.allOk === undefined));
  assert.equal(formUsesPrevious(round("hintek-skyddsrond").document), false);
});

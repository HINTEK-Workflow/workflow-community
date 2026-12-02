import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROUND_FORMS } from "../lib/workflow/builtin-rounds";
import { proposedRiskClass } from "../lib/self-inspection/levels";
import { evaluateForm, formLeafBlocks, initialFormValues, validateFormDocument, type FormDocument, type FormFieldBlock, type FormLeafBlock } from "../lib/workflow/form-document";
import { formUsesPrevious } from "../lib/workflow/form-previous";

/**
 * Fem nya inbyggda mallar (2026-11-30, utredningens punkt 4, 5, 7, 8 och 9): vanliga formulär som går att ändra och
 * kopiera, registrerade under Ny uppgift och i nivåförslagen, och var och en släppt med en egen migrering.
 */
const NEW = [
  { id: "hintek-brandskydd", migration: "20261130200000_builtin_fire_safety", allOk: false, previous: false, safety: false },
  { id: "hintek-lyft-fallskydd", migration: "20261130210000_builtin_lifting_gear", allOk: false, previous: false, safety: false },
  { id: "hintek-ventilation", migration: "20261130220000_builtin_ventilation", allOk: true, previous: true, safety: false },
  { id: "hintek-trycksatta", migration: "20261130230000_builtin_pressure_equipment", allOk: true, previous: true, safety: true },
  { id: "hintek-hiss", migration: "20261130240000_builtin_elevator", allOk: true, previous: true, safety: true },
] as const;
const root = path.join(__dirname, "..");
const form = (id: string) => ROUND_FORMS.find((item) => item.id === id)!;
type Checklist = Extract<FormLeafBlock, { type: "checklist" }>;
const field = (document: FormDocument, key: string) => formLeafBlocks(document).find((block): block is FormFieldBlock => block.type === "field" && block.key === key);

test("the five templates are built-in forms that validate like any form a company edits", () => {
  for (const { id } of NEW) {
    const item = form(id);
    assert.ok(item, id);
    const { document, issues } = validateFormDocument(JSON.parse(JSON.stringify(item.document)));
    assert.deepEqual(issues, [], id);
    assert.deepEqual(document, item.document, `${id}: parses unchanged, so a copy in Skapa formulär is the same form`);
    assert.ok(item.meta.name.length <= 30, item.meta.name);
    assert.doesNotMatch(item.meta.name, /AFS|BFS|SRVFS|MCF|MSB|Boverket|Arbetsmiljöverket|OVK/, `${id}: no authority or regulation in the name`);
  }
});

test("registered under Ny uppgift and in the level proposals", () => {
  const picker = readFileSync(path.join(root, "features/workflow/task-type-picker.tsx"), "utf8");
  const order = /const BUILTIN_ORDER = \[([^\]]+)\]/.exec(picker)?.[1] ?? "";
  for (const { id } of NEW) assert.ok(order.includes(`"${id}"`), `${id} in BUILTIN_ORDER`);
  // Not electrical work: Workflow proposes Ingen nivå (2026-12-01).
  assert.equal(proposedRiskClass({ kind: "FORM", formId: "hintek-trycksatta" }), 0);
  for (const id of ["hintek-brandskydd", "hintek-lyft-fallskydd", "hintek-ventilation", "hintek-hiss"]) assert.equal(proposedRiskClass({ kind: "FORM", formId: id }), 0, id);
});

test("each template has its own release migration, one transaction, with the form's id", () => {
  const migrations = readdirSync(path.join(root, "prisma/migrations"));
  for (const { id, migration } of NEW) {
    assert.ok(migrations.includes(migration), migration);
    const sql = readFileSync(path.join(root, "prisma/migrations", migration, "migration.sql"), "utf8").trim();
    assert.ok(sql.split("\n").includes("BEGIN;") && sql.endsWith("COMMIT;"), migration);
    assert.ok(sql.includes(`'${id}'`), `${migration} releases ${id}`);
    assert.doesNotMatch(sql, /DROP|DELETE|TRUNCATE/i, migration);
  }
});

test("quick answers where the same object is checked again and again; point by point elsewhere", () => {
  for (const { id, allOk, previous } of NEW) {
    const lists = formLeafBlocks(form(id).document).filter((block): block is Checklist => block.type === "checklist");
    if (allOk) assert.ok(lists.length && lists.every((block) => block.allOk === true), id);
    else assert.ok(lists.every((block) => block.allOk === undefined), id);
    assert.equal(formUsesPrevious(form(id).document), previous, id);
  }
});

test("a deviation table with Observera / Åtgärdas / Akut, a summary and the performer's signature", () => {
  for (const { id } of NEW) {
    const leaves = formLeafBlocks(form(id).document);
    assert.ok(leaves.some((block) => block.type === "summary"), id);
    assert.ok(leaves.some((block) => block.type === "signature" && block.role === "performer"), id);
    const tables = leaves.filter((block) => block.type === "table" && block.workOrders);
    assert.ok(tables.length, `${id}: a deviation can become a work order`);
    const deviations = leaves.find((block) => block.type === "table" && block.key === "avvikelser");
    if (deviations && deviations.type === "table") assert.deepEqual(deviations.columns.find((column) => column.key === "allvarlighet")?.options, ["Observera", "Åtgärdas", "Akut"]);
    // A folded reference by designation only, and no limit values of our own.
    assert.ok(leaves.some((block) => block.type === "note" && block.title === "Hänvisning" && block.style === "folded"), id);
    for (const limit of form(id).document.limits) assert.deepEqual([limit.low, limit.high, limit.warnLow, limit.warnHigh], [null, null, null, null], `${id}: ${limit.key}`);
  }
});

test("the safety question stops the use: Nej is a deviation and shows the stop notice", () => {
  for (const { id, safety } of NEW) {
    const document = form(id).document;
    const question = field(document, "saker");
    if (!safety) { assert.equal(question, undefined, id); continue; }
    assert.equal(question?.deviationOn, "NO");
    assert.equal(question?.allowNotApplicable, false);
    const values = initialFormValues(document);
    values.fields.saker = "NO";
    assert.ok(evaluateForm(document, values).deviations.some((item) => item.key === "saker"), id);
  }
});

test("lifting gear and fall protection: one card per item, Kasseras is a deviation", () => {
  const document = form("hintek-lyft-fallskydd").document;
  const gear = formLeafBlocks(document).find((block) => block.type === "table" && block.key === "redskap");
  assert.ok(gear && gear.type === "table");
  assert.deepEqual(gear.columns.find((column) => column.key === "bedomning")?.deviationOptions, ["Kasseras"]);
  assert.ok(gear.columns.some((column) => column.key === "nasta" && column.input === "date"));
  const values = initialFormValues(document);
  values.tables.redskap = [{ id: "r1", label: "", cells: { mark: "S-12", typ: "Sele", bedomning: "Kasseras" } }];
  const evaluation = evaluateForm(document, values);
  assert.equal(evaluation.computed.kasseras, 1);
  assert.ok(evaluation.deviations.length > 0);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formSignatureBasis, formWithoutStaleWords, initialFormValues, type FormValues } from "../lib/workflow/form-document";
import { isolationMeasurementForm } from "../lib/workflow/form-examples";
import { resetWorkflowTaskApproval, signatureFate, stampCustomerAndJudgements, stampWorkflowTaskApproval, workflowTaskCompletion, workflowTaskInputSchema } from "../lib/workflow/task-model";
import { taskRemovalRefusal } from "../lib/workflow/work-order-link";
import { frozenKeepUntil, FROZEN_REPORT_YEARS, sha256Hex } from "../lib/workflow/frozen-report";

/**
 * #83 B1–B6 (2026-12-19): the evidence around a protocol – when and by whom it was signed, that a signature lasts only as long
 * as what it was given on, that a completed or signed protocol is kept, and the frozen PDF's time and hash.
 */
const T1 = "2026-12-19T08:00:00.000Z";
const T2 = "2026-12-19T09:30:00.000Z";
const T3 = "2026-12-20T07:15:00.000Z";
const anna = { id: "user-anna", name: "Anna Andersson" };
const bo = { id: "user-bo", name: "Bo Berg" };

function filled() {
  const task = workflowTaskInputSchema.parse({
    kind: "FORM", title: "Isolationsmätning garage", status: "IN_PROGRESS",
    data: { kind: "FORM", details: { templateId: "form-1", templateVersion: 1, templateName: "Isolationsmätning", document: isolationMeasurementForm, values: initialFormValues(isolationMeasurementForm) } },
  });
  if (task.data.kind !== "FORM") throw new Error("kind");
  const values = task.data.details.values;
  Object.assign(values.fields, { instrument: "IT-200", provspanning: "500 V", provdatum: "2026-12-19" });
  values.tables.matning.forEach((row) => { row.cells = { uppmatt: "250", grans: "1,0" }; });
  values.signatures.utford = { name: "Elon Relässon", confirmed: true, signedAt: null };
  return task;
}
const valuesOf = (data: unknown) => (data as { details: { values: FormValues } }).details.values;
/** One save as the server makes it: words first (before the completion check), then the stamps. */
const save = (data: ReturnType<typeof filled>["data"], stored: unknown, actor: { id: string; name: string }, now: string) =>
  stampWorkflowTaskApproval(stampCustomerAndJudgements(data, stored, actor.name, now), now, stored, actor);

test("B1: signedAt is set when the box is first ticked and kept by every later save", () => {
  const first = save(filled().data, null, anna, T1);
  assert.equal(valuesOf(first).signatures.utford.signedAt, T1);
  // The client sends the signature back as it holds it (here without the server's time, as right after ticking).
  const again = save(filled().data, first, bo, T2);
  assert.equal(valuesOf(again).signatures.utford.signedAt, T1, "a second save does not move the time");
  assert.deepEqual(valuesOf(again).signatures.utford.signedBy, { userId: anna.id, name: anna.name }, "nor the account");
  const third = save(structuredClone(first), again, bo, T3);
  assert.equal(valuesOf(third).signatures.utford.signedAt, T1);
});

test("B1: a work order's signature and a risk assessment's approval keep their first time too", () => {
  const order = (name: string, confirmed: boolean) => workflowTaskInputSchema.parse({ kind: "WORK_ORDER", title: "Byte", status: "IN_PROGRESS",
    data: { kind: "WORK_ORDER", details: { executionNotes: "Klart", deviations: "", materials: [], signature: { name, confirmed, signedAt: null }, closeNotes: "" } } }).data;
  const signedAt = (data: ReturnType<typeof order>) => data.kind === "WORK_ORDER" ? data.details.signature.signedAt : undefined;
  const first = stampWorkflowTaskApproval(order("Anna", true), T1, null, anna);
  assert.equal(signedAt(stampWorkflowTaskApproval(order("Anna", true), T2, first, anna)), T1);
  assert.equal(signedAt(stampWorkflowTaskApproval(order("Bo", true), T2, first, bo)), T2, "another name is another signature");
  assert.equal(signedAt(stampWorkflowTaskApproval(order("Anna", false), T2, first, anna)), null);
  const risk = (confirmed: boolean) => workflowTaskInputSchema.parse({ kind: "RISK_ASSESSMENT", title: "Risk", status: "IN_PROGRESS",
    data: { kind: "RISK_ASSESSMENT", details: { approval: { name: "Anna", confirmed, approvedAt: null } } } }).data;
  const approvedAt = (data: ReturnType<typeof risk>) => data.kind === "RISK_ASSESSMENT" ? data.details.approval.approvedAt : undefined;
  const approved = stampWorkflowTaskApproval(risk(true), T1, null, anna);
  assert.equal(approvedAt(stampWorkflowTaskApproval(risk(true), T3, approved, anna)), T1);
});

test("B2: a changed measurement after signing gives an unsigned protocol, before the completion check", () => {
  const signed = save(filled().data, null, anna, T1);
  const changed = structuredClone(signed);
  valuesOf(changed).tables.matning[0].cells = { uppmatt: "0,3", grans: "1,0" };
  // The client still holds the stored signature with its time: an old signature on other values.
  const words = stampCustomerAndJudgements(changed, signed, bo.name, T2);
  assert.deepEqual(valuesOf(words).signatures.utford, { name: "Elon Relässon", confirmed: false, signedAt: null });
  assert.equal(workflowTaskCompletion({ title: "x", status: "COMPLETED", data: words }).ready, false, "the completion check no longer counts it");
  const stamped = stampWorkflowTaskApproval(words, T2, signed, bo);
  assert.equal(valuesOf(stamped).signatures.utford.confirmed, false);
  // Ticked again after the change (the editor gives it a new time of its own): signed now, by the one saving.
  const resigned = structuredClone(stamped);
  valuesOf(resigned).signatures.utford = { name: "Elon Relässon", confirmed: true, signedAt: T3 };
  const after = save(resigned, stamped, bo, T3);
  assert.equal(valuesOf(after).signatures.utford.signedAt, T3);
  assert.deepEqual(valuesOf(after).signatures.utford.signedBy, { userId: bo.id, name: bo.name });
});

test("B2: the account is the server's – a signedBy or time sent by a client is never kept", () => {
  const forged = filled().data;
  valuesOf(forged).signatures.utford = { name: "Elon Relässon", confirmed: true, signedAt: "2020-01-01T00:00:00.000Z", signedBy: { userId: "someone-else", name: "Någon annan" } };
  const stamped = save(forged, null, anna, T1);
  assert.equal(valuesOf(stamped).signatures.utford.signedAt, T1);
  assert.deepEqual(valuesOf(stamped).signatures.utford.signedBy, { userId: anna.id, name: anna.name });
  const reopened = resetWorkflowTaskApproval(stamped);
  assert.deepEqual(valuesOf(reopened).signatures.utford, { name: "Elon Relässon", confirmed: false, signedAt: null }, "a reopened protocol keeps no account either");
});

test("B2: what a signature is given on – the values and the verdict, not other signatures or pictures", () => {
  const values = valuesOf(filled().data);
  const basis = formSignatureBasis(values);
  assert.equal(formSignatureBasis({ ...values, signatures: {} } as FormValues), basis);
  assert.equal(formSignatureBasis({ ...values, images: { a: ["x"] } } as FormValues), basis);
  assert.notEqual(formSignatureBasis({ ...values, finalVerdict: { choice: "APPROVED", by: "", at: null } }), basis, "the verdict is part of it");
  assert.notEqual(formSignatureBasis({ ...values, limits: { iso: { low: 1, high: null, warnLow: null, warnHigh: null, source: "", origin: "company" } } }), basis, "and the limits");
  // The editor unticks the signatures itself when a value changes, and keeps them when only a picture is added.
  const next = structuredClone(values);
  next.fields.instrument = "IT-300";
  assert.equal(formWithoutStaleWords(values, next).signatures.utford.confirmed, false);
  assert.equal(formWithoutStaleWords(values, { ...values, images: { a: ["x"] } }).signatures.utford.confirmed, true);
  assert.equal(signatureFate({ name: "A", confirmed: false, signedAt: null }, undefined, true), "none");
  assert.equal(signatureFate({ name: "A", confirmed: true, signedAt: null }, { name: "A", confirmed: true, signedAt: T1 }, true), "keep");
  assert.equal(signatureFate({ name: "A", confirmed: true, signedAt: T1 }, { name: "A", confirmed: true, signedAt: T1 }, false), "stale");
  assert.equal(signatureFate({ name: "A", confirmed: true, signedAt: T2 }, { name: "A", confirmed: true, signedAt: T1 }, false), "new");
});

test("B3: a completed or signed protocol cannot be removed on its own; a work order follows its own rule", () => {
  assert.match(taskRemovalRefusal({ kind: "FORM", status: "COMPLETED" }) ?? "", /färdigställt protokoll kan inte tas bort/);
  assert.match(taskRemovalRefusal({ kind: "FORM", status: "IN_PROGRESS", signed: true }) ?? "", /Utgår/);
  assert.match(taskRemovalRefusal({ kind: "RISK_ASSESSMENT", status: "PAUSED", signed: true }) ?? "", /Utgår/);
  assert.equal(taskRemovalRefusal({ kind: "FORM", status: "PLANNED", signed: false }), null);
  assert.equal(taskRemovalRefusal({ kind: "WORK_ORDER", status: "COMPLETED" }), null);
  const route = readFileSync("app/api/workflow-tasks/route.ts", "utf8");
  const remove = route.slice(route.indexOf("export async function DELETE"));
  assert.ok(remove.indexOf("taskRemovalRefusal(") > 0 && remove.indexOf("taskRemovalRefusal(") < remove.indexOf("prisma.$transaction"), "refused before anything is removed");
});

test("B5 and B6 are wired into the save: limits before the words, the frozen PDF after the completing save", () => {
  const route = readFileSync("app/api/workflow-tasks/route.ts", "utf8");
  assert.ok(route.indexOf("await serverFormLimits(") > 0 && route.indexOf("await serverFormLimits(") < route.indexOf("= stampCustomerAndJudgements("), "the server's limits are in place before anything is judged");
  assert.ok(route.indexOf("await freezeAfterCompletion(") > route.indexOf("tx.workflowTask.updateMany"), "frozen after the save is written");
});

test("B6: the frozen PDF is kept ten years from completion and named by its SHA-256", () => {
  assert.equal(FROZEN_REPORT_YEARS, 10);
  assert.equal(frozenKeepUntil(new Date("2026-12-19T10:00:00.000Z")).toISOString(), "2036-12-19T10:00:00.000Z");
  assert.equal(sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const migration = readFileSync("prisma/migrations/20261219100000_protocol_evidence/migration.sql", "utf8");
  assert.doesNotMatch(migration, /\bDROP\b/i, "additive only");
  assert.match(migration, /BEFORE UPDATE OR DELETE ON "FrozenProtocolReport"/);
  assert.match(migration, /AFTER INSERT OR UPDATE ON "FormLimitProfile"/);
});

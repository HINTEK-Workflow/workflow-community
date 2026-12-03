import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTIN_FORM_USED_AS, formUsedAs, INSPECTION_RUNNING_REASON, inspectionRunningReason, workOrderForm, workOrderFormParts } from "../lib/workflow/work-order-form";
import { machinePlace } from "../lib/workflow/work-order-where";
import { createLocalWorkspace, parseLocalWorkspace, saveLocalRoundWithHolder } from "../features/kfid/local-workspace-store";
import { formDocumentSchema } from "../lib/workflow/form-document";
import { riskBasisChanges, riskReviewHint, roundRiskBasis, sameRiskBasis, shortHash } from "../lib/workflow/round-risk-basis";
import { riskStepState, stampRiskStep, type RiskCheck } from "../lib/workflow/risk-step";
import { emptyRoundSafety, roundSafetyReportFacts, roundSafetyState, roundSafetyWorkGate, stampRoundSafety } from "../lib/workflow/round-safety";
import { ROUND_PERIOD_MAX_YEARS, roundHolderInputSchema, roundPeriodError, roundValidityPeriod } from "../lib/workflow/round-work-orders";
import { machineChoiceLabel, machineChoices, machineOf, whereKind, withMachine, withPlace } from "../lib/workflow/work-order-where";

/**
 * 0.98 (2026-12-02): the work order's fixed forms, one Var field, Ny driftrond in one step, the round's risk assessment
 * valid until something changes, and no question before an occurrence when the form has Ingen riskbedömning.
 */

test("work order form: chosen by itself from the work order and its tasks, never by hand", () => {
  assert.equal(workOrderForm({}), "job", "a plain work order is a Jobb");
  assert.equal(workOrderForm({ roundScheduleId: "r1" }), "round", "a work order that holds a round is a Driftrond");
  assert.equal(workOrderForm({ machinePartId: "m1" }), "maintenance", "a machine makes it Underhåll");
  assert.equal(workOrderForm({ maintenancePlanId: "p1" }), "maintenance");
  assert.equal(workOrderForm({ roundScheduleId: "r1", machinePartId: "m1" }), "round", "a round wins over the machine it is done at");
  assert.equal(workOrderForm({}, [{ kind: "FORM", usedAs: "inspection" }, { kind: "FORM", usedAs: "job" }]), "inspection");
  assert.equal(workOrderForm({}, [{ kind: "FORM", usedAs: "inspection" }, { kind: "FORM", usedAs: "round" }]), "round");
  assert.equal(workOrderForm({}, [{ kind: "FORM", status: "CANCELLED", usedAs: "round" }]), "job", "a task that has utgått does not count");
  assert.equal(workOrderForm({}, [{ kind: "RISK_ASSESSMENT", usedAs: "round" }]), "job", "only protocols count");
  assert.deepEqual(workOrderFormParts("round"), { round: true, machineFirst: false, inspection: false });
  assert.equal(workOrderFormParts("job").round, false, "the round's period and occurrences only on a Driftrond");
});

test("Används som: the form's own choice, Workflow's preset for a built-in form, else Jobb", () => {
  assert.equal(formUsedAs(null), "job");
  assert.equal(formUsedAs({ task: {} }, "hintek-truck-daglig"), "round", "the truck's daily check is a round");
  assert.equal(formUsedAs({ task: {} }, "hintek-termografering"), "inspection");
  assert.equal(formUsedAs({ task: { usedAs: "maintenance" } }, "hintek-truck-daglig"), "maintenance", "the form's own choice wins");
  assert.equal(formUsedAs({ task: { usedAs: "nonsense" } }, null), "job", "an unknown value is not trusted");
  for (const value of Object.values(BUILTIN_FORM_USED_AS)) assert.ok(["job", "round", "maintenance", "inspection"].includes(value));
  // The document keeps the choice; a form without it parses exactly as before (no default is added).
  const plain = formDocumentSchema.parse({ blocks: [] });
  assert.equal("usedAs" in plain.task, false);
  assert.equal(formDocumentSchema.parse({ blocks: [], task: { usedAs: "round" } }).task.usedAs, "round");
  assert.equal(formDocumentSchema.safeParse({ blocks: [], task: { usedAs: "x" } }).success, false);
});

test("Var: a customer's place or a machine, one at a time; the machine shows where it stands", () => {
  const empty = { customerId: null, facilityId: null, machinePartId: null };
  assert.equal(whereKind(empty), "place");
  const machine = withMachine({ customerId: "c1", facilityId: "f1", machinePartId: null }, { id: "m1", customerId: null });
  assert.deepEqual(machine, { customerId: null, facilityId: null, machinePartId: "m1" }, "a machine lets the customer's place go");
  assert.equal(whereKind(machine), "machine");
  assert.deepEqual(withPlace("c2", "f2"), { customerId: "c2", facilityId: "f2", machinePartId: null }, "a place lets the machine go");
  assert.deepEqual(withMachine(machine, null), { ...machine, machinePartId: null });
  const places = [{ id: "p1", parentId: null, name: "Lagret" }, { id: "p2", parentId: "p1", name: "Hall 2" }];
  const parts = [
    { id: "t3", parentId: null, placeId: "p2", name: "Truck 3", marking: "T3" },
    { id: "lift", parentId: "t3", placeId: null, name: "Lyftaggregat" },
    { id: "old", parentId: null, placeId: null, name: "Gammal truck", isActive: false },
  ];
  assert.equal(machineChoiceLabel(parts, places, "t3"), "Truck 3 (T3) · Lagret › Hall 2");
  assert.equal(machineChoiceLabel(parts, places, "lift"), "Truck 3 › Lyftaggregat · Lagret › Hall 2", "a part stands where its machine stands");
  assert.equal(machineOf(parts, "lift")?.id, "t3");
  assert.deepEqual(machineChoices(parts, places).map((item) => [item.id, item.depth]), [["t3", 0], ["lift", 1]], "an avvecklad machine is not offered");
  assert.ok(machineChoices(parts, places, "old").some((item) => item.id === "old"), "unless it is the chosen one");
});

test("Ny driftrond: Gäller Tills vidare is the longest period a work order may have, or the round's own end", () => {
  const open = roundValidityPeriod("2026-12-03", { mode: "open" });
  assert.deepEqual(open, { from: "2026-12-03", to: "2031-12-02" });
  assert.equal(roundPeriodError(open), null, `Tills vidare stays within ${ROUND_PERIOD_MAX_YEARS} years, so every rule on the period holds`);
  assert.deepEqual(roundValidityPeriod("2026-12-03", { mode: "open" }, "2027-06-30"), { from: "2026-12-03", to: "2027-06-30" }, "the round's end comes first");
  assert.deepEqual(roundValidityPeriod("2026-12-03", { mode: "date", to: "2027-01-31" }), { from: "2026-12-03", to: "2027-01-31" });
  assert.match(roundPeriodError(roundValidityPeriod("2026-12-03", { mode: "date", to: "" })) ?? "", /startdatum och slutdatum/);
  assert.equal(roundHolderInputSchema.parse({ from: "2026-12-03", to: "2027-01-31" }).machinePartId, null);
  assert.equal(roundHolderInputSchema.safeParse({ from: "i dag", to: "2027-01-31" }).success, false);
});

test("the risk assessment's grund: the round's form and version, the place or machine and the description", () => {
  const base = { templateId: "f", formVersion: 3, customerId: "c", facilityId: "p", description: "Daglig tillsyn" };
  const basis = roundRiskBasis(base);
  assert.deepEqual(basis, { form: "f@3", place: "facility:p", work: shortHash("Daglig tillsyn") });
  assert.equal(roundRiskBasis({ ...base, machinePartId: "m" }).place, "machine:m", "a machine is the place");
  assert.match(roundRiskBasis({ templateId: "f", formVersion: 1, data: { tempPlace: { address: "Storgatan 1", postalCode: "", city: "", latitude: null, longitude: null } } }).place, /^temp:/);
  assert.deepEqual(riskBasisChanges(basis, basis), []);
  assert.deepEqual(riskBasisChanges(undefined, basis), [], "an assessment from before 0.98 has no grund: it still holds");
  assert.deepEqual(riskBasisChanges(basis, roundRiskBasis({ ...base, formVersion: 4 })), ["rondens formulär har en ny version eller har bytts"]);
  assert.deepEqual(riskBasisChanges(basis, roundRiskBasis({ ...base, facilityId: "q", description: "Nytt arbete" })), ["platsen har ändrats", "arbetsorderns beskrivning har ändrats"]);
  assert.deepEqual(riskBasisChanges(basis, roundRiskBasis({ ...base, description: "  Daglig tillsyn " })), [], "spaces around the description change nothing");
  assert.match(riskReviewHint(["platsen har ändrats", "arbetsorderns beskrivning har ändrats"]), /^Riskbedömningen behöver ses över: platsen har ändrats och arbetsorderns beskrivning har ändrats sedan den bekräftades\./);
  assert.ok(sameRiskBasis(basis, { ...basis }));
  assert.ok(!sameRiskBasis(basis, null));
});

test("the round's risk assessment holds until something changes: Behöver ses över, Bekräfta igen", () => {
  const order = (check: Partial<RiskCheck> | null) => ({ kind: "WORK_ORDER", status: "PLANNED", data: { kind: "WORK_ORDER", riskStep: true, ...(check ? { riskCheck: { level: "simplified", answers: { q1: "yes" }, questions: [{ id: "q1", text: "Är platsen säker?" }], confirmedBy: "Elon", confirmedAt: "2026-12-01T08:00:00.000Z", ...check } } : {}) } });
  const done = riskStepState(order({}), { extended: null, workOrder: null });
  assert.equal(done.done, true);
  const review = riskStepState(order({}), { extended: null, workOrder: null, review: ["platsen har ändrats"] });
  assert.equal(review.done, false, "a change blocks the next occurrence until the assessment is looked over");
  assert.deepEqual(review.review, ["platsen har ändrats"]);
  assert.match(review.hint, /behöver ses över: platsen har ändrats/);
  assert.equal(riskStepState({ ...order({}), status: "COMPLETED" }, { extended: null, workOrder: null, review: ["platsen har ändrats"] }).done, true, "a completed work order is never locked again");
  // The boundary: the grund is stored with a confirmation, kept while unchanged, set anew by Bekräfta igen after a change.
  const actor = { id: "u1", name: "Elon" };
  const a = { form: "f@1", place: "facility:p", work: "00000000" };
  const b = { ...a, place: "machine:m" };
  type Stamped = { riskCheck: RiskCheck };
  const sent = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: "WORK_ORDER", riskCheck: { level: "simplified", answers: { q1: "yes" }, questions: [{ id: "q1", text: "Är platsen säker?" }], confirmedBy: "", confirmedAt: "2026-12-02T10:00:00.000Z", ...extra } });
  const first = stampRiskStep(sent({ basis: { form: "forged", place: "", work: "" } }), { created: false, stored: { riskStep: true }, exempt: false, actor, now: "2026-12-02T10:00:01.000Z", basis: a }) as unknown as Stamped;
  assert.deepEqual(first.riskCheck.basis, a, "the grund is the server's, never the client's");
  const kept = stampRiskStep(sent(), { created: false, stored: first, exempt: false, actor: { id: "u2", name: "B" }, now: "later", basis: b }) as unknown as Stamped;
  assert.equal(kept.riskCheck.confirmedAt, first.riskCheck.confirmedAt, "an ordinary save after a change does not confirm by itself");
  assert.deepEqual(kept.riskCheck.basis, a, "so the change is still seen");
  const again = stampRiskStep(sent({ reconfirm: true }), { created: false, stored: first, exempt: false, actor: { id: "u2", name: "B" }, now: "2026-12-03T07:00:00.000Z", basis: b }) as unknown as Stamped;
  assert.deepEqual([again.riskCheck.confirmedAt, again.riskCheck.confirmedBy, again.riskCheck.basis], ["2026-12-03T07:00:00.000Z", "B", b], "Bekräfta igen stamps the new grund");
  assert.equal("reconfirm" in again.riskCheck, false, "the request is never stored");
  const idle = stampRiskStep(sent({ reconfirm: true }), { created: false, stored: again, exempt: false, actor, now: "2026-12-04T07:00:00.000Z", basis: b }) as unknown as Stamped;
  assert.equal(idle.riskCheck.confirmedAt, again.riskCheck.confirmedAt, "Bekräfta igen sent again without a change keeps the confirmation");
  // A confirmation from before 0.98 takes the grund the work order had before this save, so a change made now is still seen.
  const legacy = { riskStep: true, riskCheck: { level: "simplified", answers: { q1: "yes" }, questions: [{ id: "q1", text: "Är platsen säker?" }], confirmedBy: "Elon", confirmedAt: "2026-11-01T08:00:00.000Z" } };
  const adopted = stampRiskStep(sent(), { created: false, stored: legacy, exempt: false, actor, now: "x", basis: b, priorBasis: a }) as unknown as Stamped;
  assert.deepEqual([adopted.riskCheck.confirmedAt, adopted.riskCheck.basis], ["2026-11-01T08:00:00.000Z", a]);
  assert.deepEqual(riskBasisChanges(adopted.riskCheck.basis, b), ["platsen har ändrats"]);
});

test("before each occurrence: one tap, Inget har ändrats; Något har ändrats brings the three questions", () => {
  const task = (roundSafety?: unknown, status = "PLANNED") => ({ kind: "FORM", status, data: { kind: "FORM", roundSafetyStep: true, ...(roundSafety ? { roundSafety } : {}) } });
  const risk = { workOrderId: "wo", title: "Daglig tillsyn", updatedAt: "2026-12-01T08:00:00.000Z" };
  const open = roundSafetyState(task(), risk);
  assert.equal(open.done, false);
  assert.match(open.hint, /Inget har ändrats eller Något har ändrats/);
  const tapped = { ...emptyRoundSafety(), unchanged: true, confirmedAt: "2026-12-02T07:00:00.000Z", confirmedBy: "Elon" };
  const state = roundSafetyState(task(tapped), risk);
  assert.deepEqual([state.done, state.unanswered, state.changed], [true, [], false], "one tap is enough");
  assert.equal(roundSafetyState(task({ ...emptyRoundSafety(), unchanged: false }), risk).hint, "Svara på frågorna i säkerhetsavstämningen.");
  assert.deepEqual(roundSafetyReportFacts({ roundSafety: tapped })?.rows, [{ label: "Inget har ändrats", value: "Ja", changed: false }]);
  // The tap is stamped like the questions: who and when are the server's, kept while unchanged.
  const stamped = stampRoundSafety({ kind: "FORM", roundSafety: { ...tapped, confirmedBy: "Någon annan" } } as Record<string, unknown>, { created: false, stored: { roundSafetyStep: true }, inRoundOrder: true, actor: { id: "u1", name: "Elon" }, now: "2026-12-02T07:00:05.000Z", risk: null });
  assert.deepEqual([(stamped.roundSafety as { confirmedBy: string }).confirmedBy, (stamped.roundSafety as { unchanged: boolean }).unchanged], ["Elon", true]);
  // Behöver ses över: even one tap waits until the work order's risk assessment has been looked over.
  const review = roundSafetyState(task(tapped), { ...risk, review: ["platsen har ändrats"] });
  assert.equal(review.done, false);
  assert.match(review.hint, /behöver ses över: platsen har ändrats.*Uppdatera den i arbetsordern ”Daglig tillsyn”/);
  assert.equal(roundSafetyState(task(tapped, "COMPLETED"), { ...risk, review: ["platsen har ändrats"] }).done, true, "a completed occurrence is never locked again");
});

test("Ingen riskbedömning on the form: no question at all before an occurrence (fixed 2026-12-02)", () => {
  const task = { kind: "FORM", status: "PLANNED", data: { kind: "FORM", roundSafetyStep: true } };
  const off = roundSafetyState(task, null, true);
  assert.deepEqual([off.applies, off.done], [false, true]);
  assert.deepEqual(roundSafetyWorkGate({ kind: "FORM", data: {} }, null, { chosen: "PLANNED", documented: true, stored: null }), { status: "IN_PROGRESS", refusal: null }, "the work is let through as on any protocol");
  // A new protocol of such a form is never flagged: the server passes inRoundOrder false.
  assert.equal(stampRoundSafety({ kind: "FORM" } as Record<string, unknown>, { created: true, stored: null, inRoundOrder: false, actor: { id: "u", name: "A" }, now: "x", risk: null }).roundSafetyStep, undefined);
});

test("a machine as the place: its way, where it stands and its pin, for the lists, the map and the reports", () => {
  const places = [{ id: "p1", parentId: null, name: "Lagret", latitude: 59.3, longitude: 18.1 }, { id: "p2", parentId: "p1", name: "Hall 2" }];
  const parts = [
    { id: "t3", parentId: null, placeId: "p2", name: "Truck 3", marking: "T3" },
    { id: "lift", parentId: "t3", placeId: null, name: "Lyftaggregat", marking: "" },
    { id: "own", parentId: null, placeId: "p2", name: "Pump", latitude: 60, longitude: 17 },
    { id: "loose", parentId: null, placeId: null, name: "Lös maskin" },
  ];
  assert.deepEqual(machinePlace(parts, places, "t3"), { partId: "t3", machineName: "Truck 3", placePath: "Lagret › Hall 2", label: "Truck 3 · Lagret › Hall 2", fieldText: "Truck 3 (T3)", position: { latitude: 59.3, longitude: 18.1 } }, "the nearest place above with a pin");
  assert.equal(machinePlace(parts, places, "lift")?.label, "Truck 3 › Lyftaggregat · Lagret › Hall 2", "a part stands where its machine stands");
  assert.equal(machinePlace(parts, places, "lift")?.fieldText, "Truck 3 › Lyftaggregat", "a part without a marking: its way only");
  assert.deepEqual(machinePlace(parts, places, "own")?.position, { latitude: 60, longitude: 17 }, "the machine's own pin first");
  assert.deepEqual(machinePlace(parts, places, "loose"), { partId: "loose", machineName: "Lös maskin", placePath: "", label: "Lös maskin", fieldText: "Lös maskin", position: null });
  assert.equal(machinePlace(parts, places, "gone"), null);
  assert.equal(machinePlace(parts, places, null), null);
});

test("Kontroll: the work order is signed and färdigställd only once its inspection protocols are done", () => {
  const open = [{ kind: "FORM", status: "IN_PROGRESS", usedAs: "inspection" as const }];
  assert.equal(workOrderFormParts("inspection").inspection, true);
  assert.equal(workOrderFormParts("inspection").round, false, "no round period on a Kontroll");
  assert.equal(inspectionRunningReason({}, open), INSPECTION_RUNNING_REASON);
  assert.equal(inspectionRunningReason({}, [{ ...open[0], status: "COMPLETED" }]), null, "done: it may be signed");
  assert.equal(inspectionRunningReason({}, [{ ...open[0], status: "CANCELLED" }, { kind: "FORM", status: "PLANNED", usedAs: "job" }]), null, "a cancelled one does not count; a Jobb is not a Kontroll");
  assert.equal(inspectionRunningReason({ roundScheduleId: "r" }, open), null, "a Driftrond has its own rule (Ronden pågår)");
  assert.equal(inspectionRunningReason({ machinePartId: "m" }, open), null, "Underhåll is not a Kontroll");
  assert.equal(inspectionRunningReason({}, [...open, { kind: "FORM", status: "PLANNED", usedAs: "job" }]), INSPECTION_RUNNING_REASON, "an inspection decides over a job");
});

test("the extended risk assessment also holds until something changes, and its grund is kept by the work order's saves", () => {
  const extended = { level: "extended", answers: {}, confirmedBy: "", confirmedAt: null, extendedTaskId: "ra-1" };
  const order = { kind: "WORK_ORDER", status: "PLANNED", data: { kind: "WORK_ORDER", riskStep: true, riskCheck: extended } };
  const linked = { id: "ra-1", title: "Riskbedömning truck", status: "COMPLETED" };
  assert.equal(riskStepState(order, { extended: linked, workOrder: null }).done, true);
  const review = riskStepState(order, { extended: linked, workOrder: null, review: ["platsen har ändrats"] });
  assert.deepEqual([review.done, review.review], [false, ["platsen har ändrats"]]);
  assert.match(review.hint, /sedan den utökade riskbedömningen färdigställdes\. Gå igenom den och bekräfta igen\./);
  const a = { form: "f@1", place: "facility:p", work: "00000000" };
  const b = { ...a, place: "machine:m" };
  const stored = { riskStep: true, riskCheck: { ...extended, basis: a } };
  type Stamped = { riskCheck: RiskCheck };
  const actor = { id: "u1", name: "Elon" };
  const kept = stampRiskStep({ kind: "WORK_ORDER", riskCheck: extended } as Record<string, unknown>, { created: false, stored, exempt: false, actor, now: "x", basis: b }) as unknown as Stamped;
  assert.deepEqual(kept.riskCheck.basis, a, "the server's grund stays while the same assessment is linked");
  const other = stampRiskStep({ kind: "WORK_ORDER", riskCheck: { ...extended, extendedTaskId: "ra-2" } } as Record<string, unknown>, { created: false, stored, exempt: false, actor, now: "x", basis: b }) as unknown as Stamped;
  assert.equal(other.riskCheck.basis, undefined, "another assessment linked: its grund comes when it is färdigställd");
  const again = stampRiskStep({ kind: "WORK_ORDER", riskCheck: { ...extended, confirmedAt: "2026-12-03T07:00:00.000Z", reconfirm: true } } as Record<string, unknown>, { created: false, stored, exempt: false, actor, now: "2026-12-03T07:00:01.000Z", basis: b }) as unknown as Stamped;
  assert.deepEqual([again.riskCheck.level, again.riskCheck.confirmedAt, again.riskCheck.basis], ["extended", "2026-12-03T07:00:01.000Z", b], "Bekräfta igen keeps it extended and stamps the new grund");
});

test("Local: Ny driftrond in one step puts the round and its work order in the file; no machine (Underhåll is Cloud's)", () => {
  const workspace = createLocalWorkspace({ id: "org-local", name: "Lokala AB" });
  const round = { title: "Daglig tillsyn", templateId: "form-1", assignedToUserId: null, assignedToName: "", active: true, rule: { frequency: "DAILY" as const, interval: 1, weekdays: [], startDate: "2026-12-03", endDate: "" }, reminders: { bell: true, email: false } };
  const open = roundValidityPeriod("2026-12-03", { mode: "open" });
  const made = saveLocalRoundWithHolder(workspace, round, "Tillsyn", { ...open, customerId: null, facilityId: null, machinePartId: null });
  const order = made.workspace.workflowTasks.find((task) => task.id === made.workOrderId)!;
  assert.deepEqual([order.kind, order.roundScheduleId, order.plannedStartDate, order.dueDate], ["WORK_ORDER", made.id, "2026-12-03", "2031-12-02"]);
  assert.equal((order.data as { riskStep?: boolean }).riskStep, true, "the work order has the risk step");
  assert.equal(parseLocalWorkspace(JSON.parse(JSON.stringify(made.workspace)), "org-local").workflowTasks.length, 1, "it is kept in the file");
  assert.throws(() => saveLocalRoundWithHolder(workspace, round, "Tillsyn", { ...open, customerId: null, facilityId: null, machinePartId: "m-1" }), /bara med serverlagring/);
  assert.throws(() => saveLocalRoundWithHolder(workspace, round, "Tillsyn", { from: "2026-12-03", to: "2026-12-01", customerId: null, facilityId: null, machinePartId: null }), /Slutdatum/);
});

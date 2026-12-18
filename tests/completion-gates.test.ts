import assert from "node:assert/strict";
import { test } from "node:test";
import { completionGates, isCompletionGate, RISK_GATE_ID, SAFETY_GATE_ID, withCompletionGates } from "../lib/workflow/completion-gates";
import { riskStepState } from "../lib/workflow/risk-step";
import { roundSafetyState } from "../lib/workflow/round-safety";
import type { FormRequirement } from "../lib/workflow/form-document";

const filled: { requirements: FormRequirement[]; issues: FormRequirement[]; ready: boolean; percent: number } = { requirements: Array.from({ length: 6 }, (_, index) => ({ blockId: `b${index}`, message: `Krav ${index}`, met: true })), issues: [], ready: true, percent: 95 };

test("#24: a protocol whose work order has no risk assessment says 6 av 7, not 6 av 6", () => {
  // A round protocol in a work order whose risk step is not done: the state the page reads.
  const risk = riskStepState({ kind: "FORM", status: "IN_PROGRESS", data: {} }, { extended: null, workOrder: { id: "wo", title: "Rond pumpar", status: "PLANNED", done: false } });
  assert.equal(risk.done, false);
  const card = withCompletionGates(filled, completionGates({ completed: false, risk }));
  assert.equal(card.requirements.length, 7);
  assert.equal(card.requirements.length - card.issues.length, 6, "6 av 7 krav uppfyllda");
  assert.equal(card.ready, false, "not ready while the risk assessment is missing");
  assert.equal(card.issues[0].blockId, RISK_GATE_ID, "the risk row comes first among what is left");
  assert.match(card.issues[0].message, /Gör riskbedömningen på arbetsordern ”Rond pumpar”/);
  assert.equal(card.percent, 95, "the percentage is the header's own");
});

test("#24: a done risk step is a met row, and the card is ready", () => {
  const risk = riskStepState({ kind: "FORM", status: "IN_PROGRESS", data: {} }, { extended: null, workOrder: { id: "wo", title: "Rond", status: "PLANNED", done: true } });
  const card = withCompletionGates(filled, completionGates({ completed: false, risk }));
  assert.deepEqual([card.requirements.length, card.issues.length, card.ready], [7, 0, true]);
  assert.equal(card.requirements[0].message, "Riskbedömningen är gjord.");
});

test("#24: the round's säkerhetsavstämning is a row too, before the risk step", () => {
  const safety = roundSafetyState({ kind: "FORM", status: "PLANNED", data: { roundSafetyStep: true } }, null);
  assert.equal(safety.done, false);
  const gates = completionGates({ completed: false, safety, risk: { applies: true, done: false, hint: "" } });
  assert.deepEqual(gates.map((gate) => gate.blockId), [SAFETY_GATE_ID, RISK_GATE_ID]);
  assert.match(gates[0].message, /^Säkerhetsavstämning: Välj Inget har ändrats eller Något har ändrats\.$/);
  assert.equal(gates[1].message, "Gör riskbedömningen.");
  const confirm = completionGates({ completed: false, safety: { applies: true, done: false, hint: "Bekräfta säkerhetsavstämningen." } });
  assert.equal(confirm[0].message, "Bekräfta säkerhetsavstämningen.", "a hint that names the check is not prefixed");
});

test("#24: no gates when nothing applies or the task is completed", () => {
  assert.deepEqual(completionGates({ completed: false, risk: { applies: false, done: true, hint: "" }, safety: null }), []);
  assert.deepEqual(completionGates({ completed: true, risk: { applies: true, done: false, hint: "x" } }), []);
  assert.equal(withCompletionGates(filled, []), filled);
  assert.ok(isCompletionGate(RISK_GATE_ID) && isCompletionGate(SAFETY_GATE_ID) && !isCompletionGate("b1"));
});

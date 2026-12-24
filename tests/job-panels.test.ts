import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { Panel } from "../features/kfid/ui";
import { TaskPageFold, TaskPanelSteps } from "../features/workflow/use-detail-level";
import { WORK_ORDER_STEP_PANEL, workOrderPanelSteps, type PanelSteps } from "../lib/workflow/job-panels";
import { jobStepRows } from "../lib/workflow/native-mode";
import { stepRemaining, workOrderFlow } from "../lib/workflow/task-flow";

const order = { saved: true, title: "Byt armatur", status: "IN_PROGRESS", assigned: false, dueDate: "", timerRunning: false, totalDurationSec: 0, executionNotes: "", signatureName: "", signatureConfirmed: false };
type Order = Parameters<typeof workOrderFlow>[0];
const issuesOf = (task: Order) => [
  ...(task.executionNotes ? [] : [{ field: "task-execution", message: "Beskriv det utförda arbetet." }]),
  ...(task.signatureName ? [] : [{ field: "task-signature-name", message: "Ange namn." }]),
  ...(task.signatureConfirmed ? [] : [{ field: "task-signature-confirmed", message: "Bekräfta." }]),
];
const steps = (change: Partial<Order>, { materials = 0, unsaved = false } = {}) => {
  const task = { ...order, ...change };
  const flow = workOrderFlow(task);
  return workOrderPanelSteps({ flow, rows: jobStepRows({ kind: "WORK_ORDER", flow, materials, riskLevel: task.riskStep?.met ? "simplified" : null }).rows, remaining: stepRemaining(flow, issuesOf(task)), unsaved });
};
const words = (value: PanelSteps | null) => value && Object.entries(value.states).map(([panel, state]) => `${panel}${state.current ? "*" : ""}: ${state.text}`);

test("Arbetsordern på dator: the current step's card is open and the others say their state as on the phone (2026-12-21)", () => {
  const risk = { met: false, hint: "Svara på frågorna." };
  assert.deepEqual(words(steps({ riskStep: risk })), ["Grunduppgifter: Klart", "Utförande: Inte påbörjad · 1 kvar"]);
  assert.deepEqual(words(steps({ riskStep: { ...risk, met: true } }, { materials: 3 })), ["Grunduppgifter: Klart", "Utförande*: Du är här · 1 kvar · 3 rader material"]);
  assert.deepEqual(words(steps({ executionNotes: "Bytt", signatureName: "Elin" })), ["Grunduppgifter: Klart", "Utförande: Ifyllt"]);
  // Färdigställ is a button in Utförande, so that card is open on the last step.
  assert.deepEqual(words(steps({ executionNotes: "Bytt", signatureName: "Elin", signatureConfirmed: true })), ["Grunduppgifter: Klart", "Utförande*: Ifyllt"]);
});

test("a new order and one from a quote stand on Grunduppgifter; a finished order folds only Grunduppgifter", () => {
  assert.deepEqual(words(steps({ saved: false, title: "" }))![0], "Grunduppgifter*: 1 kvar");
  assert.deepEqual(words(steps({ fromQuote: true }))![0], "Grunduppgifter*: 1 kvar");
  // A finished order folds only Grunduppgifter (resan, #81); what was done stays open.
  assert.deepEqual(words(steps({ status: "COMPLETED", executionNotes: "Bytt", signatureName: "Elin", signatureConfirmed: true })), ["Grunduppgifter: Klart"]);
  assert.deepEqual(new Set(Object.keys(WORK_ORDER_STEP_PANEL)), new Set(["order", "plan", "risk", "work", "sign", "complete"]));
});

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as never;
const card = (title: string, value: PanelSteps | null, props: Record<string, unknown> = {}) => renderToStaticMarkup(h(AppRouterContext.Provider, { value: router },
  h(TaskPageFold.Provider, { value: true }, h(TaskPanelSteps.Provider, { value }, h(Panel, { title, ...props, children: h("input", { id: "field" }) } as never)))));

test("the card: a step that is not the current one starts folded with its state, its content kept in the page", () => {
  const value = steps({ executionNotes: "Bytt" });
  const folded = card("Utförande", value);
  assert.match(folded, /aria-expanded="false"/);
  assert.match(folded, /data-testid="panel-step-state"[^>]*>Ifyllt</);
  // Kept in the page (hidden), so nothing written there is lost.
  assert.match(folded, /hidden=""[^>]*><input id="field"/);
  // The arrow tells a screen reader the state too.
  const id = /aria-describedby="([^"]+)"/.exec(folded)?.[1];
  assert.ok(id && folded.includes(`id="${id}"`));
  // The current step is open from the first drawing.
  assert.match(card("Utförande", steps({})), /aria-expanded="true"/);
  // Risk and signing are always open, without an arrow (2026-11-02).
  for (const title of ["Riskbedömning", "Signering och avslut"]) assert.doesNotMatch(card(title, steps({ riskStep: { met: false, hint: "Svara." } }), { keepOpen: true }), /aria-expanded/);
  // Not a step: as before, open and without an arrow. A finished order: nothing folds.
  assert.doesNotMatch(card("Kommentarer", value), /aria-expanded/);
  assert.doesNotMatch(card("Utförande", null), /aria-expanded/);
});

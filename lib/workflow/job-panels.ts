import type { JobStepRow } from "./native-mode";
import type { Flow, StepRemaining } from "./task-flow";

/**
 * Arbetsordern på dator (2026-12-21): the current step's card is open and the other steps' cards are folded with
 * their state in the header, as the phone's job menu shows them. No rules of its own: the state is the phone's row
 * (jobStepRows) and what is left is the step line's own words (stepRemaining). Only Grunduppgifter and Utförande fold: what one
 * must see to work safely – Riskbedömning and Signering och avslut – stays open (2026-11-02, docs/design-standard.md), and
 * every other card on the page (Uppgifter, Bilder och dokument, Kommentarer, Färdigställ …) is as before.
 */
export type PanelStep = { text: string; tone: "success" | "info" | "neutral"; current: boolean };
export type PanelSteps = {
  /** By the card's heading. */
  states: Readonly<Record<string, PanelStep>>;
  /** Something on the page is not saved yet: a folded card the person has changed says so. */
  unsaved: boolean;
};

/** The card each step of a work order is done in. Färdigställ is a button in Utförande (2026-10-30, punkt 4). */
export const WORK_ORDER_STEP_PANEL: Readonly<Record<string, string>> = { order: "Grunduppgifter", plan: "Grunduppgifter", risk: "Riskbedömning", work: "Utförande", sign: "Signering och avslut", complete: "Utförande" };

/**
 * The steps' cards that fold on a work order. A finished one folds only Grunduppgifter (resan, #81): what was done, the risk assessment
 * and the signing are what one opens it to read.
 */
export function workOrderPanelSteps({ flow, rows, remaining, unsaved = false }: { flow: Flow; rows: readonly JobStepRow[]; remaining: Record<string, StepRemaining>; unsaved?: boolean }): PanelSteps | null {
  if (flow.done) return { states: { [WORK_ORDER_STEP_PANEL.order]: { text: "Klart", tone: "success", current: false } }, unsaved };
  if (!flow.current) return null;
  const openPanel = WORK_ORDER_STEP_PANEL[flow.current.key];
  const row = (screen: JobStepRow["screen"]) => rows.find((item) => item.screen === screen);
  const left = (key: string) => remaining[key]?.missing.length ? remaining[key].text : "";
  const state = (panel: string, done: boolean, parts: (string | undefined)[]): [string, PanelStep] => {
    const current = panel === openPanel;
    return [panel, { text: parts.filter(Boolean).join(" · "), tone: done ? "success" : current ? "info" : "neutral", current }];
  };
  const states: [string, PanelStep][] = [];
  const planned = flow.steps.filter((step) => step.key === "order" || step.key === "plan");
  const missing = planned.map((step) => left(step.key)).filter(Boolean);
  states.push(state(WORK_ORDER_STEP_PANEL.order, !missing.length, missing.length ? [missing[0]] : ["Klart"]));
  const work = row("utforande");
  const material = row("material");
  if (work) states.push(state(WORK_ORDER_STEP_PANEL.work, work.tone === "done", [work.state, left("work"), material?.tone === "done" ? `${material.state} material` : undefined]));
  return { states: Object.fromEntries(states), unsaved };
}

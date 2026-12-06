import type { FormRequirement } from "./form-document";

/**
 * Hindren i Färdigställs kravlista (#24, 2026-12-04): what stops Färdigställ besides the protocol's own requirements –
 * the round's säkerhetsavstämning and the risk assessment the task follows – is a row of its own in the list, so a protocol
 * whose work order has no risk assessment says "6 av 7 krav uppfyllda", never "6 av 6" with the blocker shown only after the
 * click. The rows come first, in the order Färdigställ asks for them (the check, then the risk step), as both are done before
 * the work. A completed task has no gates.
 */

export const SAFETY_GATE_ID = "task-round-safety";
export const RISK_GATE_ID = "task-risk-step";

type GateState = { applies: boolean; done: boolean; hint: string } | null | undefined;

/** The check's hint says what to do; one that does not name the check gets its name first. */
const safetyMessage = (hint: string) => !hint ? "Gör säkerhetsavstämningen." : /säkerhetsavstämning/i.test(hint) ? hint : `Säkerhetsavstämning: ${hint}`;

export function completionGates(input: { completed: boolean; safety?: GateState; risk?: GateState }): FormRequirement[] {
  if (input.completed) return [];
  const rows: FormRequirement[] = [];
  if (input.safety?.applies) rows.push({ blockId: SAFETY_GATE_ID, met: input.safety.done,
    message: input.safety.done ? "Säkerhetsavstämningen är gjord." : safetyMessage(input.safety.hint.trim()) });
  if (input.risk?.applies) rows.push({ blockId: RISK_GATE_ID, met: input.risk.done,
    message: input.risk.done ? "Riskbedömningen är gjord." : input.risk.hint.trim() || "Gör riskbedömningen." });
  return rows;
}

/** The card's summary with the gates added: counted in "N av M", listed first among what is left, and not ready while one is open. */
export function withCompletionGates<T extends { requirements: FormRequirement[]; issues: FormRequirement[]; ready: boolean }>(summary: T, gates: readonly FormRequirement[]): T {
  if (!gates.length) return summary;
  const open = gates.filter((gate) => !gate.met);
  return { ...summary, requirements: [...gates, ...summary.requirements], issues: [...open, ...summary.issues], ready: summary.ready && open.length === 0 };
}

export const isCompletionGate = (blockId: string) => blockId === SAFETY_GATE_ID || blockId === RISK_GATE_ID;

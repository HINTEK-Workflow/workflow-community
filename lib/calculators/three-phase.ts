import { parseDecimal } from "./number";

/**
 * Effekt och ström, the compact calculator in the top bar (2026-10-08; made like the public website's effektkalkylator 2026-12-18:
 * "man beräknar väl aldrig spänningen"). The voltage is never calculated: it follows the kind of load – a symmetrical three-phase
 * load at 400 V, P = √3 × U × I × cos φ, or a single-phase load at 230 V, P = U × I × cos φ – and can be changed. The person
 * chooses what is calculated, the active power P from U and I or the current I from U and P; cos φ is an assumption with the
 * quick choices 1,00 (heat, resistive), 0,95 (mixed) and 0,85 (motor). Pure functions, no React, so they can be tested against
 * worked examples. The values stay on this device only (localStorage), never on the server.
 */
export type LoadKind = "three" | "single";
export type PowerTarget = "p" | "i";
export type ThreePhaseQuantity = "p" | "u" | "i";
export type ThreePhaseField = ThreePhaseQuantity | "pf";
export type PowerUnit = "W" | "kW";
export type ThreePhaseState = {
  kind: LoadKind;
  /** What is calculated: P from U and I, or I from U and P. Never U. */
  target: PowerTarget;
  /** What the person typed, as typed (a decimal comma is fine). The calculated field's text is never stored here. */
  texts: Record<ThreePhaseField, string>;
  unit: PowerUnit;
};
export type ThreePhaseOutcome = {
  /** The calculated quantity (the chosen target). */
  result: PowerTarget;
  /** The calculated value in the field's own unit (P in the chosen unit), when it can be calculated. */
  value: number | null;
  /** The value with its unit for the result line, e.g. "11,09 kW". */
  text: string | null;
  /** A short note when something stops the calculation (an invalid value, cos φ = 0 …). */
  note: string | null;
  /** Fields whose text cannot be used, with the reason. */
  invalid: Partial<Record<ThreePhaseField, string>>;
};

export const SQRT3 = Math.sqrt(3);
export const THREE_PHASE_STORAGE_KEY = "workflow.calculator.three-phase";
const NBSP = " ";
export const THREE_PHASE_LABEL: Record<ThreePhaseQuantity, string> = { p: "P", u: "U", i: "I" };
/** The voltage a kind of load starts with. */
export const LOAD_VOLTAGE: Record<LoadKind, number> = { three: 400, single: 230 };
export const LOAD_LABEL: Record<LoadKind, string> = { three: "3-fas 400 V", single: "1-fas 230 V" };
/** The formula of a kind of load, as shown above the fields. */
export const LOAD_FORMULA: Record<LoadKind, string> = { three: "P = √3 × U × I × cos φ", single: "P = U × I × cos φ" };
/** The quick choices for cos φ, as the public website has them. */
export const PF_CHOICES: { value: string; label: string }[] = [
  { value: "1", label: "1,00 värme" }, { value: "0,95", label: "0,95 blandad" }, { value: "0,85", label: "0,85 motor" },
];

/** √3 for a three-phase load, 1 for a single-phase one. */
export const loadFactor = (kind: LoadKind) => (kind === "three" ? SQRT3 : 1);

export const initialThreePhase = (): ThreePhaseState => ({ kind: "three", target: "p", texts: { p: "", u: "400", i: "", pf: "1" }, unit: "kW" });

/** The person typed in a field. The calculated field takes no typing. */
export function enterThreePhase(state: ThreePhaseState, field: ThreePhaseField, text: string): ThreePhaseState {
  if (field === state.target) return state;
  return { ...state, texts: { ...state.texts, [field]: text } };
}

/** Another kind of load: the voltage becomes that kind's (400 V or 230 V); the rest is kept. */
export function setLoadKind(state: ThreePhaseState, kind: LoadKind): ThreePhaseState {
  if (kind === state.kind) return state;
  return { ...state, kind, texts: { ...state.texts, u: String(LOAD_VOLTAGE[kind]) } };
}

/**
 * Calculate the other one. The value shown in the field that was calculated is kept as typed text, so the turn does not empty
 * what the person saw (P = 11,09 kW calculated, then Ström chosen: P stays 11,09 and I is calculated from it).
 */
export function setPowerTarget(state: ThreePhaseState, target: PowerTarget): ThreePhaseState {
  if (target === state.target) return state;
  const shown = solveThreePhase(state).value;
  const texts = { ...state.texts, [state.target]: shown === null ? "" : inputText(Number(formatValue(state.target, shown, state.unit).toFixed(6))), [target]: "" };
  return { ...state, target, texts };
}

/** W ↔ kW. A typed P is converted so the number keeps its meaning; a calculated P is simply shown anew. */
export function setPowerUnit(state: ThreePhaseState, unit: PowerUnit): ThreePhaseState {
  if (unit === state.unit) return state;
  const typed = state.target !== "p" ? parseDecimal(state.texts.p) : null;
  const p = typed && typed.state === "ok" ? inputText(unit === "kW" ? typed.value / 1000 : typed.value * 1000) : state.texts.p;
  return { ...state, unit, texts: { ...state.texts, p } };
}

export const resetThreePhase = (): ThreePhaseState => initialThreePhase();

/** A number for an input field: decimal comma, no grouping, no float noise. */
export const inputText = (value: number) => String(Number(value.toPrecision(12))).replace(".", ",");

export const PF_ZERO_NOTE = "Med cos φ = 0 kan strömmen inte beräknas (division med noll).";
export const PF_RANGE_NOTE = "cos φ ska vara mellan 0 och 1.";

/** The calculation: the chosen target's value from the other fields, or why there is none. */
export function solveThreePhase(state: ThreePhaseState): ThreePhaseOutcome {
  const result = state.target;
  const invalid: Partial<Record<ThreePhaseField, string>> = {};
  const values: Partial<Record<ThreePhaseField, number>> = {};
  const inputs: ThreePhaseField[] = result === "p" ? ["u", "i", "pf"] : ["p", "u", "pf"];
  for (const field of inputs) {
    const parsed = parseDecimal(state.texts[field]);
    if (parsed.state === "invalid") { invalid[field] = "Ange ett tal, till exempel 0,8."; continue; }
    if (parsed.state === "empty") continue;
    const value = parsed.value;
    // U always divides or multiplies to a result that needs it above zero; cos φ divides when I is calculated; P and I may be 0.
    const divides = field === "u" || (field === "pf" && result === "i");
    if (value < 0) invalid[field] = field === "pf" ? PF_RANGE_NOTE : "Ange ett tal som inte är negativt.";
    else if (field === "pf" && value > 1) invalid[field] = PF_RANGE_NOTE;
    else if (divides && value === 0) invalid[field] = field === "pf" ? PF_ZERO_NOTE : "Ange ett tal större än noll.";
    else values[field] = value;
  }
  const none = (note: string | null): ThreePhaseOutcome => ({ result, value: null, text: null, note, invalid });
  const issues = Object.values(invalid);
  if (issues.length) return none(invalid.pf ?? issues[0]);
  const pf = values.pf;
  if (pf === undefined) return none("Ange cos φ (förvalt 1).");
  if (inputs.some((key) => values[key] === undefined)) return none(null);
  const toWatts = state.unit === "kW" ? 1000 : 1;
  const k = loadFactor(state.kind);
  const value = result === "p" ? (k * values.u! * values.i! * pf) / toWatts : (values.p! * toWatts) / (k * values.u! * pf);
  if (!Number.isFinite(value)) return none("Värdena ger inget resultat.");
  return { result, value, text: formatThreePhase(result, value, state.unit), note: null, invalid };
}

const decimalsOf = (quantity: ThreePhaseQuantity, value: number, unit: PowerUnit) =>
  quantity === "p" ? (unit === "kW" ? (Math.abs(value) < 1 ? 3 : 2) : 0) : quantity === "i" ? (Math.abs(value) < 10 ? 2 : 1) : (Math.abs(value) < 100 ? 1 : 0);
/** The value rounded as it is shown. */
const formatValue = (quantity: ThreePhaseQuantity, value: number, unit: PowerUnit) => Number(value.toFixed(decimalsOf(quantity, value, unit)));

/** A value with a sensible number of decimals and its unit: 11,09 kW · 11 085 W · 16,0 A · 400 V. */
export function formatThreePhase(quantity: ThreePhaseQuantity, value: number, unit: PowerUnit): string {
  return `${formatFixed(value, decimalsOf(quantity, value, unit))}${NBSP}${quantity === "p" ? unit : quantity === "i" ? "A" : "V"}`;
}

/** A fixed number of decimals, decimal comma, a no-break space between the thousands. */
export function formatFixed(value: number, decimals: number): string {
  const [whole, fraction] = Math.abs(value).toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const text = fraction ? `${grouped},${fraction}` : grouped;
  return value < 0 && /[1-9]/.test(`${whole}${fraction ?? ""}`) ? `-${text}` : text;
}

/**
 * What was saved on this device, when it is sound; otherwise the start. A value saved before 2026-12-18 (two of P, U and I in
 * the order they were typed) keeps its typed values; a calculated U, which no longer exists, gives way to 400 V and P.
 */
export function restoreThreePhase(raw: unknown): ThreePhaseState {
  const start = initialThreePhase();
  if (!raw || typeof raw !== "object") return start;
  const saved = raw as Partial<ThreePhaseState> & { order?: unknown };
  const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 32) : "");
  const unit: PowerUnit = saved.unit === "W" ? "W" : "kW";
  const kind: LoadKind = saved.kind === "single" ? "single" : "three";
  const texts = { p: text(saved.texts?.p), u: text(saved.texts?.u), i: text(saved.texts?.i), pf: saved.texts && typeof saved.texts.pf === "string" ? text(saved.texts.pf) : "1" };
  const target: PowerTarget = saved.target === "i" || saved.target === "p" ? saved.target
    : texts.p.trim() && !texts.i.trim() ? "i" : "p";
  if (!texts.u.trim()) texts.u = String(LOAD_VOLTAGE[kind]);
  // The calculated field never keeps a typed text.
  texts[target] = "";
  return { kind, target, texts, unit };
}

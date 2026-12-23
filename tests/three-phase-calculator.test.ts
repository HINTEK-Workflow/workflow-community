import assert from "node:assert/strict";
import test from "node:test";
import {
  enterThreePhase, formatFixed, formatThreePhase, initialThreePhase, PF_CHOICES, PF_RANGE_NOTE, PF_ZERO_NOTE, resetThreePhase, restoreThreePhase,
  setLoadKind, setPowerTarget, setPowerUnit, solveThreePhase, SQRT3, type ThreePhaseField, type ThreePhaseState,
} from "../lib/calculators/three-phase";

/**
 * Effekt och ström, the compact calculator in the top bar (2026-10-08; like the public website's effektkalkylator since 2026-12-18:
 * "man beräknar väl aldrig spänningen"). The kind of load sets the voltage (3-fas 400 V, 1-fas 230 V), P or I is calculated,
 * never U; W and kW, Swedish decimals, invalid values and cos φ = 0. Reference: 400 V, 16 A and cos φ = 1 give about 11,09 kW.
 */
const flat = (text: string | null) => (text ?? "").replace(/ /g, " ");
const near = (actual: number | null, expected: number, tolerance = 1e-9) => assert.ok(actual !== null && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const typed = (entries: [ThreePhaseField, string][], start: ThreePhaseState = initialThreePhase()) => entries.reduce((state, [field, text]) => enterThreePhase(state, field, text), start);
const forCurrent = () => setPowerTarget(initialThreePhase(), "i");

test("the start: 3-fas at 400 V, P calculated, kW and cos φ 1; 16 A gives about 11,09 kW", () => {
  assert.deepEqual(initialThreePhase(), { kind: "three", target: "p", texts: { p: "", u: "400", i: "", pf: "1" }, unit: "kW" });
  const outcome = solveThreePhase(typed([["i", "16"]]));
  assert.equal(outcome.result, "p");
  near(outcome.value, SQRT3 * 400 * 16 / 1000);
  assert.equal(flat(outcome.text), "11,09 kW");
  assert.equal(outcome.note, null);
  assert.deepEqual(outcome.invalid, {});
});

test("the voltage is never calculated: only P or I is a result, and the calculated field takes no typing", () => {
  const state = typed([["i", "16"]]);
  assert.equal(enterThreePhase(state, "p", "5"), state, "P is calculated, so it cannot be typed");
  const current = typed([["p", "11,09"]], forCurrent());
  assert.equal(solveThreePhase(current).result, "i");
  near(solveThreePhase(current).value, 11090 / (SQRT3 * 400));
  assert.equal(flat(solveThreePhase(current).text), "16,0 A");
  assert.equal(enterThreePhase(current, "i", "20"), current, "I is calculated, so it cannot be typed");
});

test("1-fas 230 V: P = U × I × cos φ, and switching the kind of load sets the voltage", () => {
  let state = setLoadKind(typed([["i", "10"]]), "single");
  assert.equal(state.texts.u, "230");
  assert.equal(flat(solveThreePhase(state).text), "2,30 kW");
  state = setPowerTarget(setLoadKind(state, "single"), "i");
  assert.equal(state.texts.p, "2,3", "the shown P is kept when I is chosen instead");
  assert.equal(flat(solveThreePhase(state).text), "10,0 A");
  state = setLoadKind(state, "three");
  assert.equal(state.texts.u, "400");
  near(solveThreePhase(state).value, 2300 / (SQRT3 * 400));
  // A changed voltage is used as typed.
  near(solveThreePhase(enterThreePhase(state, "u", "690")).value, 2300 / (SQRT3 * 690));
});

test("cos φ scales the result both ways; the quick choices are those of hintek.se", () => {
  near(solveThreePhase(typed([["i", "10"], ["pf", "0,8"]])).value, SQRT3 * 400 * 10 * 0.8 / 1000);
  near(solveThreePhase(typed([["p", "5,5"], ["pf", "0,85"]], forCurrent())).value, 5500 / (SQRT3 * 400 * 0.85));
  assert.deepEqual(PF_CHOICES.map((choice) => choice.value), ["1", "0,95", "0,85"]);
});

test("W and kW: a typed P is read in the chosen unit, a result is shown in it, and switching converts a typed P", () => {
  const inWatts = setPowerUnit(typed([["i", "16"]]), "W");
  assert.equal(flat(solveThreePhase(inWatts).text), "11 085 W");
  assert.equal(inWatts.texts.p, "", "a calculated P is never stored as a text");
  const typedWatts = setPowerUnit(typed([["p", "11090"]], { ...forCurrent(), unit: "W" }), "kW");
  assert.equal(typedWatts.texts.p, "11,09", "11090 W becomes 11,09 kW when the unit changes");
  assert.equal(flat(solveThreePhase(typedWatts).text), "16,0 A");
  assert.equal(setPowerUnit(typedWatts, "W").texts.p, "11090");
});

test("Swedish decimals: a comma in, a comma and a no-break space out", () => {
  const outcome = solveThreePhase(typed([["u", "230,5"], ["i", "2,5"], ["pf", "0,95"]]));
  near(outcome.value, SQRT3 * 230.5 * 2.5 * 0.95 / 1000);
  assert.equal(outcome.text, "0,948 kW");
  assert.equal(formatFixed(11085.1, 0), "11 085");
  assert.equal(formatFixed(-1234.5, 1), "-1 234,5");
  assert.equal(formatFixed(-0.001, 1), "0,0", "a rounded zero has no sign");
  assert.equal(flat(formatThreePhase("i", 2.345, "kW")), "2,35 A");
  assert.equal(flat(formatThreePhase("p", 0.5, "kW")), "0,500 kW");
});

test("empty and invalid values: nothing is calculated before the fields are filled, text that is not a number is marked", () => {
  const none = solveThreePhase(initialThreePhase());
  assert.equal(none.value, null);
  assert.equal(none.note, null);
  const bad = solveThreePhase(typed([["i", "sexton"]]));
  assert.equal(bad.value, null);
  assert.match(bad.invalid.i ?? "", /Ange ett tal/);
  assert.equal(bad.note, bad.invalid.i);
  assert.match(solveThreePhase(typed([["u", "-400"], ["i", "16"]])).invalid.u ?? "", /inte är negativt/);
  const zeroPower = solveThreePhase(typed([["p", "0"]], forCurrent()));
  assert.equal(zeroPower.value, 0, "P = 0 is allowed and gives I = 0");
  assert.equal(flat(zeroPower.text), "0,00 A");
});

test("division by zero: U at zero is refused, as is cos φ = 0 when I is calculated", () => {
  const zeroVoltage = solveThreePhase(typed([["p", "11,09"], ["u", "0"]], forCurrent()));
  assert.equal(zeroVoltage.value, null);
  assert.match(zeroVoltage.invalid.u ?? "", /större än noll/);
  assert.equal(solveThreePhase(typed([["i", "16"], ["pf", "0"]])).value, 0, "cos φ = 0 may still give P = 0");
  const pfZeroForI = solveThreePhase(typed([["p", "11,09"], ["pf", "0"]], forCurrent()));
  assert.equal(pfZeroForI.value, null);
  assert.equal(pfZeroForI.note, PF_ZERO_NOTE);
});

test("cos φ outside 0–1 is rejected with a note, an emptied cos φ asks for one", () => {
  assert.equal(solveThreePhase(typed([["i", "16"], ["pf", "1,2"]])).note, PF_RANGE_NOTE);
  assert.equal(solveThreePhase(typed([["i", "16"], ["pf", "-0,5"]])).note, PF_RANGE_NOTE);
  assert.match(solveThreePhase(typed([["i", "16"], ["pf", ""]])).note ?? "", /Ange cos φ/);
});

test("Återställ gives the start, and what the device remembers is restored only when it is sound", () => {
  const start = initialThreePhase();
  assert.deepEqual(resetThreePhase(), start);
  assert.deepEqual(restoreThreePhase(null), start);
  assert.deepEqual(restoreThreePhase("nonsense"), start);
  assert.deepEqual(restoreThreePhase({ kind: "single", target: "i", texts: { p: "2,3", u: "230", i: "stale", pf: "0,95" }, unit: "W" }),
    { kind: "single", target: "i", texts: { p: "2,3", u: "230", i: "", pf: "0,95" }, unit: "W" });
  // A save from before 2026-12-18 (two of P, U and I typed): the typed values stay, P or I is the result, never U.
  assert.deepEqual(restoreThreePhase({ texts: { p: "11,09", u: "400", i: "", pf: "0,9" }, unit: "kW", order: ["p", "u"] }),
    { kind: "three", target: "i", texts: { p: "11,09", u: "400", i: "", pf: "0,9" }, unit: "kW" });
  assert.deepEqual(restoreThreePhase({ texts: { p: "11,09", u: "", i: "16", pf: "1" }, order: ["p", "i"] }).texts, { p: "", u: "400", i: "16", pf: "1" });
  assert.equal(restoreThreePhase({ texts: { u: "400" } }).texts.pf, "1");
});

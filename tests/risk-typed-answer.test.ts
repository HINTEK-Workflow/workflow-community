import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { answerText, draftMatches, typedAnswer } from "@/lib/workflow/risk-typed-answer";
import type { RiskQuestion } from "@/lib/workflow/risk-questions";

// Spara-regeln (2026-12-02): in the app a typed risk answer is kept as a draft while it is written, and never goes on to the next
// question by itself (a keyboard that closes must not jump).
const number = { id: "temp", type: "number", text: "Temperatur?", unit: "°C" } as unknown as RiskQuestion;
const text = { id: "note", type: "text", text: "Vem är ansvarig?" } as unknown as RiskQuestion;

test("a typed number is stored as a number; one that cannot be read is not stored", () => {
  assert.deepEqual(typedAnswer(number, "12,5"), { value: 12.5, invalid: false });
  assert.deepEqual(typedAnswer(number, " 1 200 "), { value: 1200, invalid: false });
  assert.deepEqual(typedAnswer(number, ""), { value: null, invalid: false });
  assert.deepEqual(typedAnswer(number, "12,5,"), { value: null, invalid: true });
  assert.deepEqual(typedAnswer(text, "  Anna  "), { value: "Anna", invalid: false });
  assert.equal(typedAnswer(text, "x".repeat(400)).value, "x".repeat(300));
});

test("the field keeps what is written when its own answer comes back", () => {
  assert.equal(answerText(number, 12), "12");
  assert.ok(draftMatches(number, "12,", answerText(number, 12)), "12, stays while 12 is stored");
  assert.ok(draftMatches(text, "Anna ", answerText(text, "Anna")), "a space at the end stays");
  assert.ok(!draftMatches(number, "12", answerText(number, 13)), "an answer from elsewhere replaces the field");
});

test("in the app the field never goes on when it loses focus", () => {
  const source = readFileSync("features/workflow/risk-step-panel.tsx", "utf8");
  assert.match(source, /onBlur=\{onDraft \? undefined : commit\}/, "no commit on blur where the draft is kept (the app)");
  assert.match(source, /large onCommit=\{choose\} onDraft=/, "the paged questions keep the draft");
});

// Workflow AI för företaget (2026-12-08): superadmin stänger av och slår på Workflow AI per kundföretag. Regeln: när Workflow har
// stängt av läses företagets AI som avslagen – samma väg som när kunden själv stänger av – och adminens eget val ligger kvar till dess
// Workflow slår på igen. Rena funktioner; databasen och API:t provas i tests/ai-operator-pause.integration.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aiAvailable } from "../lib/ai/availability";
import { effectiveAiPolicy, operatorPausedText, parseAiSharingPolicy, parseStoredAiSharingPolicy } from "../lib/ai/sharing-policy";
import { aiChoiceOf } from "../lib/setup-guide";
import { AI_NAME } from "../lib/ai/assistant-name";

const on = { enabled: true, shareChatContent: true, shareWork: true, dailyDigest: true, shareMachines: true, profile: "eu", profileChosen: true };

test("paused by Workflow: AI reads as off, the admin's own choice stays saved", () => {
  const stored = parseStoredAiSharingPolicy({ ...on, pausedByOperator: true });
  assert.equal(stored.enabled, true, "the admin's own choice is kept");
  assert.equal(stored.pausedByOperator, true);
  const applied = parseAiSharingPolicy({ ...on, pausedByOperator: true });
  assert.equal(applied.enabled, false, "every AI call reads AI as off");
  assert.equal(applied.pausedByOperator, true, "and knows why");
  assert.equal(applied.dailyDigest, true, "the other choices are untouched");
  assert.equal(aiChoiceOf(applied), "off");
  // The chat's availability follows the same switch the company's own Av uses.
  assert.equal(aiAvailable({ provider: { ready: true }, sharingPolicy: { ready: applied.enabled && applied.shareChatContent }, creditLedger: { healthy: true }, availableCredits: { available: true } }, false), false);
});

test("switched on again: the company's own choices apply as before", () => {
  const applied = parseAiSharingPolicy({ ...on });
  assert.equal(applied.enabled, true);
  assert.equal(applied.pausedByOperator, undefined);
  assert.deepEqual(effectiveAiPolicy(applied), applied);
  // An admin who had AI off keeps it off when Workflow switches it on again.
  assert.equal(parseAiSharingPolicy({ ...on, enabled: false }).enabled, false);
});

test("a policy saved before the switch existed, or with a broken value, is never paused by mistake", () => {
  assert.equal(parseAiSharingPolicy({ ...on, pausedByOperator: "ja" }).enabled, true, "a value that is not true/false is dropped");
  assert.equal(parseAiSharingPolicy({ ...on }).pausedByOperator, undefined);
  assert.equal(parseAiSharingPolicy(null).enabled, false, "no policy: AI off as before");
});

test("the company is told that the operator switched AI off and that the admin cannot switch it on", () => {
  // The operator's own name (Workflow in Cloud, the installation's in Community), so the Community export's renaming of Workflow in
  // the test's words never changes what is checked (core-without-ee, 2026-12-09).
  const text = operatorPausedText("Driftbolaget");
  assert.match(text, new RegExp(String.raw`^Driftbolaget har stängt av ${AI_NAME} för företaget\.`));
  assert.match(text, /admin kan inte slå på det själv/);
  assert.match(text, /Kontakta Driftbolaget om ni vill/);
});

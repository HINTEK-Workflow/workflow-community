// Betatestare (2026-12-02): the rules without the database – the beta testers list, the documents a beta company accepts,
// the acceptance a sign-up must carry, and the trial after the beta.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BETA_NEEDS_BETA_TERMS, BETA_NOT_LISTED, betaAcceptanceRefusal, isBetaCompany, trialAnchor } from "../lib/beta";
import { isLegalDocumentRequired, legalTypeShown, requiredLegalTypes } from "../lib/kfid/legal-policy";
import { isBetaTester, parseBetaList, readLoginRule, ruleAllows } from "../lib/auth/login-rule";

const now = new Date("2026-12-02T10:00:00Z");

test("the beta testers list takes whole addresses only, never a domain", () => {
  const parsed = parseBetaList("Ola@Exempel.se\n@exempel.se\nexempel.se\n\nola@exempel.se\ninte en adress");
  assert.deepEqual(parsed.entries, ["ola@exempel.se"]);
  assert.ok(parsed.invalid.includes("@exempel.se") && parsed.invalid.includes("inte en adress"), parsed.invalid.join());
  // A domain stored by hand is never read as a beta tester.
  const rule = readLoginRule({ mode: "ONLY", allow: [], block: [], beta: ["ola@exempel.se", "@exempel.se"] });
  assert.deepEqual(rule.beta, ["ola@exempel.se"]);
});

test("a beta tester may sign in whatever the rule, and nobody else is let in by the list", () => {
  const only = readLoginRule({ mode: "ONLY", allow: ["chef@foretag.se"], block: [], beta: ["ola@exempel.se"] });
  assert.ok(ruleAllows(only, "Ola@Exempel.se"));
  assert.ok(isBetaTester(only, "ola@exempel.se"));
  assert.ok(!ruleAllows(only, "annan@exempel.se"));
  const block = readLoginRule({ mode: "BLOCK", allow: [], block: ["@exempel.se"], beta: ["ola@exempel.se"] });
  assert.ok(ruleAllows(block, "ola@exempel.se"));
  assert.ok(!ruleAllows(block, "annan@exempel.se"));
  // An old saved value without the list keeps working as before.
  assert.ok(!isBetaTester(readLoginRule({ mode: "ONLY", allow: [], block: [] }), "ola@exempel.se"));
});

test("a sign-up carries the beta terms exactly when the address is a beta tester", () => {
  assert.equal(betaAcceptanceRefusal({ listed: true, acceptedBeta: true }), null);
  assert.equal(betaAcceptanceRefusal({ listed: false, acceptedBeta: false }), null);
  assert.equal(betaAcceptanceRefusal({ listed: true, acceptedBeta: false }), BETA_NEEDS_BETA_TERMS);
  assert.equal(betaAcceptanceRefusal({ listed: false, acceptedBeta: true }), BETA_NOT_LISTED);
});

test("a beta company accepts the beta terms instead of the terms; the terms come back when the beta ends", () => {
  assert.deepEqual(requiredLegalTypes("HINTEK_CLOUD", true), ["BETA", "PRIVACY", "DPA"]);
  assert.deepEqual(requiredLegalTypes("HINTEK_CLOUD", false), ["TERMS", "PRIVACY", "DPA"]);
  assert.deepEqual(requiredLegalTypes("LOCAL", true), ["BETA", "PRIVACY"]);
  assert.equal(isLegalDocumentRequired("BETA", "HINTEK_CLOUD", true), true);
  assert.equal(isLegalDocumentRequired("TERMS", "HINTEK_CLOUD", true), false);
  assert.equal(isLegalDocumentRequired("BETA", "HINTEK_CLOUD"), false);
  assert.equal(legalTypeShown("BETA", false), false);
  assert.equal(legalTypeShown("TERMS", true), false);
  assert.equal(legalTypeShown("PRIVACY", true), true);
  assert.equal(legalTypeShown("CREDIT_TERMS", true), true);
});

test("no trial while the beta lasts; after it the trial counts from the end of the beta", () => {
  const createdAt = new Date("2026-11-01T00:00:00Z");
  assert.equal(trialAnchor({ createdAt, betaSince: now }), null);
  assert.equal(trialAnchor({ createdAt, betaSince: null, betaEndedAt: now }), now);
  assert.equal(trialAnchor({ createdAt }), createdAt);
  assert.ok(isBetaCompany({ betaSince: now }));
  assert.ok(!isBetaCompany({ betaSince: null }));
});

test("the word betalänk is never shown", () => {
  for (const file of ["lib/beta.ts", "lib/beta-server.ts", "lib/auth/registration.ts", "app/api/register/route.ts", "app/api/superadmin/login-settings/route.ts", "features/workflow/login-settings.tsx",
    "app/(public)/register/page.tsx", "features/auth/components/register-form.tsx", "features/kfid/customer-companies.tsx", "lib/release-notes.ts"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /betalänk/i, file);
});

test("a betaid is BETA- and six characters without look-alikes", async () => {
  const { BETA_ID_ALPHABET, isBetaId, newBetaId } = await import("../lib/beta");
  assert.doesNotMatch(BETA_ID_ALPHABET, /[01OIL]/);
  let n = 0;
  const id = newBetaId((size) => (n++ * 7) % size);
  assert.ok(isBetaId(id), id);
  assert.ok(!isBetaId("BETA-0O1IL2"));
  assert.ok(!isBetaId("beta-ABCDEF"));
  const seen = new Set(Array.from({ length: 2000 }, () => newBetaId((size) => Math.floor(Math.random() * size))));
  assert.ok(seen.size > 1990, "practically never the same twice");
});

test("the organisation number is asked for before a real purchase", async () => {
  const { hasOrganizationNumber } = await import("../lib/beta");
  assert.equal(hasOrganizationNumber({ organizationNumber: "556036-0793" }), true);
  assert.equal(hasOrganizationNumber({ organizationNumber: "" }), false);
  assert.equal(hasOrganizationNumber(null), false);
});

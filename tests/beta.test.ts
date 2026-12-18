// Betatestare (2026-12-02): the rules without the database – the documents a beta company accepts, the acceptance a sign-up
// must carry, and the trial after the beta. Since 0.98.0 the invitations (Cloud only, ee/invites, tested in ee/tests) replace
// the beta testers list; the core only holds the invited addresses it is handed, and reads no list of its own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BETA_NEEDS_BETA_TERMS, BETA_NOT_INVITED, betaAcceptanceRefusal, betaEndInstant, betaEndWarning, betaLastDayText, betaModulePlan, inviteNote, isBetaCompany, trialAnchor } from "../lib/beta";
import { isLegalDocumentRequired, legalTypeShown, requiredLegalTypes } from "../lib/kfid/legal-policy";
import { readLoginRule, ruleAllows } from "../lib/auth/login-rule";
import { isCompanyInvitee, setCompanyInvitees } from "../lib/auth/registration-gate";

const now = new Date("2026-12-02T10:00:00Z");

test("early modules: on where the rule wants them and the company has them off, off again only where the rule turned them on", () => {
  // A new or existing beta company with Webb och inlägg and Planering off; the rule wants both.
  const first = betaModulePlan({ disabled: ["planning", "web_posts"], applied: [], early: ["web_posts", "planning"] });
  assert.deepEqual(first.disabled, []);
  assert.deepEqual(first.applied, ["planning", "web_posts"]);
  assert.deepEqual(first.turnedOn, ["planning", "web_posts"]);
  // A module the company already had on is the company's own: never remembered, never turned off by the rule.
  const own = betaModulePlan({ disabled: [], applied: [], early: ["news"] });
  assert.deepEqual(own.applied, []);
  assert.deepEqual(betaModulePlan({ disabled: own.disabled, applied: own.applied, early: [] }).disabled, []);
  // The rule drops Planering: only that goes off again; Webb och inlägg stays the rule's.
  const dropped = betaModulePlan({ disabled: first.disabled, applied: first.applied, early: ["web_posts"] });
  assert.deepEqual(dropped.disabled, ["planning"]);
  assert.deepEqual(dropped.applied, ["web_posts"]);
  assert.deepEqual(dropped.turnedOff, ["planning"]);
  // The company turned Webb och inlägg off itself (it stays marked): the rule never turns it on again, and it stays off after the beta.
  const declined = betaModulePlan({ disabled: ["web_posts"], applied: ["web_posts"], early: ["web_posts"] });
  assert.deepEqual(declined.disabled, ["web_posts"]);
  assert.deepEqual(declined.turnedOn, []);
  const ended = betaModulePlan({ disabled: ["web_posts"], applied: ["web_posts"], early: [] });
  assert.deepEqual(ended.disabled, ["web_posts"]);
  assert.deepEqual(ended.applied, []);
  // When the beta ends what the rule turned on goes off.
  assert.deepEqual(betaModulePlan({ disabled: [], applied: ["web_posts"], early: [] }).disabled, ["web_posts"]);
});

test("early modules bring what they need, and a needed module stays on while the company keeps a module on that needs it", () => {
  const quotes = betaModulePlan({ disabled: ["customers", "quotes"], applied: [], early: ["quotes"] });
  assert.deepEqual(quotes.disabled, []);
  assert.deepEqual(quotes.applied, ["customers", "quotes"], "Kunder comes with Offerter");
  // The rule drops Offerter while the company itself turned Fakturaunderlag on (it needs Kunder): Kunder stays on.
  const kept = betaModulePlan({ disabled: [], applied: ["customers", "quotes"], early: [] });
  assert.deepEqual(kept.disabled, ["quotes"]);
  assert.deepEqual(kept.turnedOff, ["quotes"]);
  assert.deepEqual(kept.applied, [], "Kunder is the company's own from now");
  assert.deepEqual(betaModulePlan({ disabled: [], applied: [], early: ["okänd"] }).applied, [], "an unknown key is ignored");
});

test("the end of the beta: the last day in words, and the warnings a week before and the day before", () => {
  const endsAt = betaEndInstant("2027-01-15");
  assert.equal(betaLastDayText(endsAt), "15 januari 2027");
  const at = (iso: string) => betaEndWarning(endsAt, new Date(iso));
  assert.equal(at("2027-01-07T12:00:00Z"), null, "more than a week left");
  assert.equal(at("2027-01-09T12:00:00Z"), 7);
  assert.equal(at("2027-01-15T12:00:00Z"), 1, "the last day");
  assert.equal(at("2027-01-16T12:00:00Z"), null, "after the end");
  assert.equal(betaEndWarning(null, now), null);
});

test("the old beta testers list is no longer read: it lets nobody in through the login rule", () => {
  const only = readLoginRule({ mode: "ONLY", allow: ["chef@foretag.se"], block: [], beta: ["ola@exempel.se"] });
  assert.deepEqual(Object.keys(only).sort(), ["allow", "block", "mode"]);
  assert.ok(!ruleAllows(only, "ola@exempel.se"), "an address on the old list is not let in by the rule");
  assert.ok(ruleAllows(only, "chef@foretag.se"));
  const block = readLoginRule({ mode: "BLOCK", allow: [], block: ["@exempel.se"], beta: ["ola@exempel.se"] });
  assert.ok(!ruleAllows(block, "ola@exempel.se"));
  for (const file of ["lib/auth/login-rule.ts", "lib/auth/registration.ts", "app/api/superadmin/login-settings/route.ts", "features/workflow/login-settings.tsx", "app/(public)/register/page.tsx"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /parseBetaList|isBetaTester|betaTesterListed|saveBetaTesters|betaTesters/, file);
});

test("the invited addresses the core is handed are matched whole and without regard to case", () => {
  setCompanyInvitees(["Ola@Exempel.se "]);
  assert.ok(isCompanyInvitee("ola@exempel.se"));
  assert.ok(isCompanyInvitee(" OLA@exempel.se"));
  assert.ok(!isCompanyInvitee("annan@exempel.se"));
  assert.ok(!isCompanyInvitee("exempel.se"));
  setCompanyInvitees([]);
  assert.ok(!isCompanyInvitee("ola@exempel.se"));
});

test("an invited address passes the login rule and the refusal of a new account, whatever the rule", () => {
  const access = readFileSync("lib/auth/access.ts", "utf8");
  assert.match(access, /if \(isCompanyInvitee\(normalized\) && registrationAllowsEmail\(normalized\)\) return true;/);
  assert.match(access, /return isTestEmail\(normalized\) \|\| isCompanyInvitee\(normalized\) \|\| ruleAllows\(loginRule\(\), normalized\);/);
  // The core asks the invitations only through the extension, never ee/ itself.
  for (const file of ["lib/beta-server.ts", "lib/auth/registration.ts", "lib/legal.ts", "app/api/register/route.ts", "app/(public)/register/page.tsx"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /from "@\/ee\/|from "\.\.\/ee\/|ee\/invites/, file);
});

test("a sign-up carries the beta terms exactly when an invited beta tester has them", () => {
  assert.equal(betaAcceptanceRefusal({ betaTerms: true, acceptedBeta: true }), null);
  assert.equal(betaAcceptanceRefusal({ betaTerms: false, acceptedBeta: false }), null);
  assert.equal(betaAcceptanceRefusal({ betaTerms: true, acceptedBeta: false }), BETA_NEEDS_BETA_TERMS);
  assert.equal(betaAcceptanceRefusal({ betaTerms: false, acceptedBeta: true }), BETA_NOT_INVITED);
});

test("Skapa konto tells an invited address only the beta rules that are on", () => {
  assert.equal(inviteNote({ beta: false, free: true, betaTerms: true, orgNumberOptional: true }), "Du är inbjuden att skapa ett konto.");
  const all = inviteNote({ beta: true, free: true, betaTerms: true, orgNumberOptional: true });
  assert.match(all, /^Du är inbjuden som betatestare\. Betan är gratis/);
  assert.match(all, /betavillkoren i stället för tjänstevillkoren/);
  assert.match(all, /Organisationsnummer och företagsnamn kan du lämna tomma/);
  const none = inviteNote({ beta: true, free: false, betaTerms: false, orgNumberOptional: false });
  assert.equal(none, "Du är inbjuden som betatestare.");
  assert.doesNotMatch(none, /gratis|betavillkoren|Organisationsnummer/);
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

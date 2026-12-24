import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { securityNotice, sendSecurityNotice } from "../lib/security/security-notice";
import { SECURITY_EVENT_TYPES, type SecurityEventType } from "../lib/security/security-log-core";

// Mejl när inloggningen ändras (2026-12-24).
const at = new Date("2026-12-24T07:12:00Z");
const event = (type: SecurityEventType, change = {}) => ({ type, userId: "u1", actorId: "u1", client: "Chrome på Windows", at, ...change });

test("exactly the changes of the person's own ways to sign in give a mail", () => {
  const told = (Object.keys(SECURITY_EVENT_TYPES) as SecurityEventType[]).filter((type) => securityNotice(event(type), "Anna"));
  assert.deepEqual(told.sort(), ["backup_code_used", "backup_codes_renewed", "google_linked", "google_unlinked", "microsoft_linked", "microsoft_unlinked",
    "passkey_added", "passkey_removed", "password_changed", "two_factor_off", "two_factor_on"]);
  assert.equal(securityNotice(event("password_changed", { userId: null }), "Anna"), null, "nobody to tell");
});

test("the mail says what, when in Swedish time and from where, and what to do", () => {
  const words = securityNotice(event("password_changed"), "Anna")!;
  assert.match(words.subject, /^Ditt lösenord är ändrat/);
  assert.match(words.intro, /^Hej Anna, lösenordet till ditt konto ändrades\. Tid: 24 december 2026.*08:12\. Det gjordes från Chrome på Windows\.$/);
  assert.match(words.outro, /välja ett nytt lösenord direkt/);
  const byAdmin = securityNotice(event("two_factor_off", { actorId: "admin" }), "Anna")!;
  assert.match(byAdmin.intro, /En administratör i ditt företag gjorde ändringen\.$/);
  assert.doesNotMatch(byAdmin.intro, /Chrome/, "the administrator's browser is not told");
});

test("an event without a mail never reaches the database or the mail server", async () => {
  assert.equal(await sendSecurityNotice(event("login_ok"), async () => { throw new Error("never"); }), false);
});

test("every written event passes the mail, and Google is logged like Microsoft", () => {
  assert.match(readFileSync("lib/security/security-log.ts", "utf8"), /void sendSecurityNotice\(/, "the sign-in never waits for the mail server");
  assert.match(readFileSync("lib/auth/config.ts", "utf8"), /type: "google_linked"/);
  assert.match(readFileSync("app/api/profile/route.ts", "utf8"), /"microsoft_unlinked" : "google_unlinked"/);
});

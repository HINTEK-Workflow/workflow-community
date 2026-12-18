import assert from "node:assert/strict";
import test from "node:test";
import { readLoginRule, setLoginRule, STAY_SIGNED_IN_MAX, staySignedInList, staysSignedIn } from "../lib/auth/login-rule";
import { idleLimitSeconds, SESSION_ABSOLUTE_SECONDS, sessionTooOld, STAY_SIGNED_IN_SECONDS, SUPERADMIN_SESSION_ABSOLUTE_SECONDS, tokenUnusedTooLong } from "../lib/auth/session-rules";

// Hålls inloggade (2026-12-05, "Bara testagenterna"): the test agents' accounts stay signed in thirty days; everyone else as before.

test("the list holds whole addresses only, unique and at most ten; empty is absent", () => {
  assert.deepEqual(staySignedInList([" Beta@Firma.se ", "beta@firma.se", "@firma.se", "firma.se", "inte", 7]), ["beta@firma.se"]);
  assert.equal(staySignedInList(Array.from({ length: 15 }, (_, index) => `a${index}@b.se`)).length, STAY_SIGNED_IN_MAX);
  assert.deepEqual(readLoginRule({ mode: "ALL", allow: [], block: [], stay: ["agent@b.se"] }), { mode: "ALL", allow: [], block: [], stay: ["agent@b.se"] });
  assert.deepEqual(readLoginRule({ mode: "ALL", allow: [], block: [], stay: [] }), { mode: "ALL", allow: [], block: [] }, "no list, no key");
  try {
    setLoginRule(readLoginRule({ mode: "ALL", stay: ["agent@b.se"] }));
    assert.equal(staysSignedIn("Agent@B.se"), true);
    assert.equal(staysSignedIn("annan@b.se"), false);
    assert.equal(staysSignedIn(null), false);
  } finally { setLoginRule({ mode: null, allow: [], block: [] }); }
});

test("an address on the list has thirty days without use and at most; a superadmin never", () => {
  const hours = 8;
  assert.equal(idleLimitSeconds(hours, false, "USER"), hours * 3600, "everyone else keeps the installation's hours");
  assert.equal(idleLimitSeconds(hours, true, "USER"), STAY_SIGNED_IN_SECONDS);
  assert.equal(idleLimitSeconds(hours, true, "SUPERADMIN"), hours * 3600, "a superadmin on the list gets nothing");
  const now = Date.UTC(2026, 11, 5, 12);
  const daysAgo = (days: number) => Math.floor((now - days * 86_400_000) / 1000);
  assert.equal(sessionTooOld(daysAgo(10), "USER", now), true, "the ordinary seven days");
  assert.equal(sessionTooOld(daysAgo(10), "USER", now, true), false);
  assert.equal(sessionTooOld(daysAgo(31), "USER", now, true), true, "thirty days is the end on the list too");
  assert.equal(sessionTooOld(Math.floor((now - (SUPERADMIN_SESSION_ABSOLUTE_SECONDS + 60) * 1000) / 1000), "SUPERADMIN", now, true), true);
  assert.ok(STAY_SIGNED_IN_SECONDS > SESSION_ABSOLUTE_SECONDS);
});

test("with the longer cookie, a token not on the list still ends after the ordinary hours without use", () => {
  const now = Date.UTC(2026, 11, 5, 12);
  const hoursAgo = (hours: number) => Math.floor((now - hours * 3_600_000) / 1000);
  assert.equal(tokenUnusedTooLong(hoursAgo(7), idleLimitSeconds(8, false, "USER"), now), false);
  assert.equal(tokenUnusedTooLong(hoursAgo(9), idleLimitSeconds(8, false, "USER"), now), true);
  assert.equal(tokenUnusedTooLong(hoursAgo(9 * 24), idleLimitSeconds(8, true, "USER"), now), false, "nine days unused on the list");
  assert.equal(tokenUnusedTooLong(undefined, 60, now), false, "no iat: the other rules decide");
});

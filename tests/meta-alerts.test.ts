import assert from "node:assert/strict";
import test from "node:test";
import { metaAlertAction, metaAlertState, metaAlertText } from "../lib/meta/alerts";

// Larm för Facebook och Instagram (2026-11-10): a week before the token or Meta's data access runs out, and when it has
// stopped working; one mark per company, state and token.
const day = 86_400_000;
const now = new Date("2026-11-10T06:45:00Z");
const at = (days: number) => new Date(now.getTime() + days * day);

test("the state: nothing far ahead, expiring within a week, invalid when Meta says so or a date has passed", () => {
  assert.equal(metaAlertState({ status: "ok", userTokenExpiresAt: at(40), dataAccessExpiresAt: at(80) }, now), null);
  assert.equal(metaAlertState({ status: "ok", userTokenExpiresAt: at(6), dataAccessExpiresAt: at(80) }, now), "expiring");
  assert.equal(metaAlertState({ status: "action", userTokenExpiresAt: at(40), dataAccessExpiresAt: at(7) }, now), "expiring", "the data access counts too");
  assert.equal(metaAlertState({ status: "invalid", userTokenExpiresAt: at(40), dataAccessExpiresAt: at(80) }, now), "invalid");
  assert.equal(metaAlertState({ status: "ok", userTokenExpiresAt: at(-1), dataAccessExpiresAt: null }, now), "invalid");
  assert.equal(metaAlertState({ status: "ok", userTokenExpiresAt: null, dataAccessExpiresAt: null }, now), null);
});

test("one mark per company, state and token; short plain texts", () => {
  assert.equal(metaAlertAction("org1", "expiring", "v3.key.iv.tag.abcdefghijklmnopqrstuvwxyz"), "meta_alert:org1:expiring:klmnopqrstuvwxyz");
  assert.notEqual(metaAlertAction("org1", "expiring", "token-one-xxxxxxxxxxxxxxxx"), metaAlertAction("org1", "expiring", "token-two-yyyyyyyyyyyyyyyy"));
  const soon = metaAlertText("expiring", { status: "ok", userTokenExpiresAt: at(5), dataAccessExpiresAt: at(3), pageName: "Elfirma AB" });
  assert.equal(soon.subject, "Facebook och Instagram: token går ut snart");
  assert.equal(soon.line, "Token för Facebook och Instagram (Elfirma AB) går ut 2026-11-13.");
  assert.match(metaAlertText("invalid", { status: "invalid", userTokenExpiresAt: null, dataAccessExpiresAt: null, pageName: null }).line, /fungerar inte längre/);
});

// Sidans token (2026-12-02): publishing uses only the page's token, which does not expire, so a chosen page is not warned about the
// user token's 60 days; Meta's data access counts only while Instagram is connected, and then only Instagram stops.
test("with a chosen page the user token's 60 days are never told; the data access only with Instagram", () => {
  const facebookOnly = { status: "ok", userTokenExpiresAt: at(-3), dataAccessExpiresAt: at(-1), pageChosen: true, instagram: false };
  assert.equal(metaAlertState(facebookOnly, now), null, "Facebook alone: neither date matters");
  assert.equal(metaAlertState({ ...facebookOnly, userTokenExpiresAt: at(2), dataAccessExpiresAt: at(80), instagram: true }, now), null, "the user token soon out is not told");
  assert.equal(metaAlertState({ ...facebookOnly, dataAccessExpiresAt: at(5), instagram: true }, now), "expiring");
  assert.equal(metaAlertState({ ...facebookOnly, dataAccessExpiresAt: at(-1), instagram: true }, now), "instagram", "Instagram stopped, Facebook works");
  assert.equal(metaAlertState({ ...facebookOnly, status: "invalid" }, now), "invalid", "Meta's own answer still counts");
  const soon = metaAlertText("expiring", { ...facebookOnly, dataAccessExpiresAt: at(5), instagram: true, pageName: "Elfirma AB" });
  assert.equal(soon.subject, "Instagram: dataåtkomsten går ut snart");
  assert.equal(soon.line, "Metas dataåtkomst för Instagram (Elfirma AB) går ut 2026-11-15. Facebook påverkas inte.");
  assert.match(metaAlertText("instagram", { ...facebookOnly, instagram: true, pageName: null }).line, /Facebook fungerar, men inget kan publiceras på Instagram/);
  assert.notEqual(metaAlertAction("org1", "instagram", "token-one-xxxxxxxxxxxxxxxx"), metaAlertAction("org1", "invalid", "token-one-xxxxxxxxxxxxxxxx"));
});

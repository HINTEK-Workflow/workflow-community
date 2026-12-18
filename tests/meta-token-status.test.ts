import assert from "node:assert/strict";
import test from "node:test";
import { REQUIRED_SCOPES, type TokenInfo } from "../lib/meta/graph";
import { statusFromToken } from "../lib/meta/token-status";

// Kortets status (2026-12-02): "Behöver åtgärd" follows the page's token, which is the one publishing uses and which does not expire.
// Without a chosen page the user token's own dates count as before.
const day = 86_400_000;
const now = Date.parse("2026-12-02T08:00:00Z");
const at = (days: number) => new Date(now + days * day);
const token = (values: Partial<TokenInfo> = {}): TokenInfo => ({ valid: true, appId: "1", userId: "2", type: "PAGE", expiresAt: null, dataAccessExpiresAt: at(80), scopes: [...REQUIRED_SCOPES], ...values });

test("a chosen page: a page token without expiry is ok, also when the user token would soon be out", () => {
  assert.deepEqual(statusFromToken(token(), now, { instagram: true }), { status: "ok", message: null });
  assert.deepEqual(statusFromToken(token({ dataAccessExpiresAt: at(-10) }), now, { instagram: false }), { status: "ok", message: null }, "Facebook alone: the pages_* permissions keep working");
});

test("a chosen page with Instagram: the data access soon out or gone needs action, and says Facebook still works", () => {
  const soon = statusFromToken(token({ dataAccessExpiresAt: at(3) }), now, { instagram: true });
  assert.equal(soon.status, "action");
  assert.match(soon.message!, /dataåtkomst för Instagram går ut inom en vecka\. Facebook påverkas inte/);
  const gone = statusFromToken(token({ dataAccessExpiresAt: at(-1) }), now, { instagram: true });
  assert.equal(gone.status, "action");
  assert.match(gone.message!, /Facebook fungerar, men inte Instagram/);
});

test("a chosen page: an invalid token, missing permissions and a page token with its own date still count", () => {
  assert.equal(statusFromToken(token({ valid: false }), now, { instagram: true }).status, "invalid");
  assert.equal(statusFromToken(token({ scopes: ["pages_show_list"] }), now, { instagram: false }).status, "action");
  assert.equal(statusFromToken(token({ expiresAt: at(-1) }), now, { instagram: false }).status, "invalid");
  assert.match(statusFromToken(token({ expiresAt: at(2) }), now, { instagram: false }).message!, /Sidans token går ut inom en vecka/);
});

test("no page chosen: the user token's 60 days and the data access count as before", () => {
  assert.equal(statusFromToken(token({ type: "USER", expiresAt: at(40) }), now).status, "ok");
  assert.match(statusFromToken(token({ type: "USER", expiresAt: at(5) }), now).message!, /^Token går ut inom en vecka/);
  assert.match(statusFromToken(token({ type: "USER", expiresAt: at(40), dataAccessExpiresAt: at(2) }), now).message!, /^Metas dataåtkomst går ut inom en vecka/);
  assert.equal(statusFromToken(token({ type: "USER", expiresAt: at(-1) }), now).status, "invalid");
});

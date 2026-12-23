// Rollen Elinstallatör (2026-12-19): the pure rules of lib/self-inspection/incidents.ts for the Elinstallatör för
// regelefterlevnad – reads and handles every Elinstallation entry, and with an egenkontrollprogram only the electrician and an
// admin close one; the other types and a company without a programme keep the older rules. Plus the wiring in the servers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deviationReadWhere, electricalCloseRefusal, ELECTRICAL_CLOSE_REFUSAL, isElectricalEntry, mayHandleDeviation, mayReadDeviation } from "../lib/self-inspection/incidents";

const entry = (type: string | null, extra: Partial<{ reportedById: string; responsibleId: string | null }> = {}) => ({ type, reportedById: "reporter", responsibleId: null, ...extra });
const montor = { id: "m", admin: false };
const ere = { id: "e", admin: false, ere: true };
const admin = { id: "a", admin: true };

test("an older entry without a type is an Elinstallation entry", () => {
  assert.equal(isElectricalEntry(null), true);
  assert.equal(isElectricalEntry("SELF_INSPECTION"), true);
  assert.equal(isElectricalEntry("NEAR_MISS"), false);
  assert.equal(isElectricalEntry("OWN:Fordon"), false);
});

test("the electrician reads and handles every Elinstallation entry, and no other type because of the role", () => {
  assert.equal(mayReadDeviation(ere, entry("SELF_INSPECTION")), true);
  assert.equal(mayHandleDeviation(ere, entry("SELF_INSPECTION")), true);
  assert.equal(mayReadDeviation(ere, entry("ACCIDENT")), false, "incidents follow Teamet, not the role");
  assert.equal(mayReadDeviation(ere, entry("QUALITY")), false);
  assert.equal(mayReadDeviation(montor, entry("SELF_INSPECTION")), false);
  const where = JSON.stringify(deviationReadWhere(ere));
  assert.match(where, /"type":"SELF_INSPECTION"/);
  assert.doesNotMatch(JSON.stringify(deviationReadWhere(montor)), /"type":"SELF_INSPECTION"/);
});

test("with a programme only the electrician and an admin close an Elinstallation entry", () => {
  assert.equal(electricalCloseRefusal("SELF_INSPECTION", montor, true), ELECTRICAL_CLOSE_REFUSAL);
  assert.equal(electricalCloseRefusal(null, montor, true), ELECTRICAL_CLOSE_REFUSAL);
  assert.equal(electricalCloseRefusal("SELF_INSPECTION", ere, true), null);
  assert.equal(electricalCloseRefusal("SELF_INSPECTION", admin, true), null);
  // The responsible montör still handles the entry, but the close waits for the electrician.
  assert.equal(mayHandleDeviation(montor, entry("SELF_INSPECTION", { responsibleId: "m" })), true);
  assert.equal(electricalCloseRefusal("QUALITY", montor, true), null, "other types keep their rules");
  assert.equal(electricalCloseRefusal("SELF_INSPECTION", montor, false), null, "no programme, the older rules");
});

test("the servers apply the lock everywhere an entry can be closed, and the EKP and Kontroll före idrifttagning follow the role", () => {
  const server = readFileSync("lib/self-inspection/server.ts", "utf8");
  assert.match(server, /electricalCloseRefusal\(current\.type, viewer, await hasCompanyProgram\(tx, organizationId\)\)/, "Markera klar in Cloud");
  assert.match(server, /isComplianceElectrician\(prisma, ctx\.organizationId, ctx\.user\.id\)/, "the programme's admin actions");
  assert.match(server, /admin: keeper/, "the page lets the electrician keep the programme");
  const local = readFileSync("lib/self-inspection/document.ts", "utf8");
  assert.match(local, /electricalCloseRefusal\(current\.type, \{ admin: actor\.admin, ere \}, Boolean\(doc\.program\)\)/, "Markera klar in Local and the demo");
  const link = readFileSync("lib/self-inspection/deviation-link-server.ts", "utf8");
  assert.match(link, /if \(!\(await mayCloseElectrical\(tx, organizationId, input\.by\.id, entry\.type, hasProgram\)\)\) continue;/, "a finished work order");
  assert.match(link, /draft\.fixedOnSite && await mayCloseElectrical/, "Åtgärdad direkt in a protocol");
  const forms = readFileSync("app/api/forms/admin/route.ts", "utf8");
  assert.match(forms, /await requireKfiKeeper\(ctx, template\.permissionArea, template\.organizationId\);/);
  assert.match(forms, /await requireKfiKeeper\(ctx, original\?\.permissionArea, scope\.organizationId\);/);
});

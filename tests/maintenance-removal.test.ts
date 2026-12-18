import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import {
  locationRemoval, PART_CHILDREN_REFUSAL, partFilesList, partHistoryList, partRemoval, partRemovalStep, pauseRemovalStep, PLAN_ORDERS_REFUSAL, storeItemRemoval, STORE_ITEM_LOG_REFUSAL,
} from "../lib/maintenance/removal";
import { partIsActive, partStatusOf } from "../lib/maintenance/model";

const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Underhåll (2026-12-01): Ta bort says it before, Pausad and Avvecklad are one, the machine form is a page, shared checkboxes.

test("part removal: parts under it block, history offers Avveckla with what it has, nothing gives the red question", () => {
  assert.deepEqual(partRemoval({ children: 2, items: 3, moves: 0, orders: 0 }), { kind: "blocked", text: PART_CHILDREN_REFUSAL });
  assert.equal(partRemoval({ children: 0, items: 0, moves: 0, orders: 0 }), null);
  assert.deepEqual(partRemoval({ children: 0, items: 0, moves: 0, orders: 1 }), { kind: "history", text: "Delen har historik (1 arbetsorder). Avveckla den i stället." });
  assert.equal(partHistoryList({ items: 2, moves: 1, orders: 3 }), "2 underhållsposter, 1 uttag ur förrådet och 3 arbetsordrar");
  assert.equal(partHistoryList({ items: 1, moves: 0, orders: 2 }), "1 underhållspost och 2 arbetsordrar");
  assert.equal(partHistoryList({ items: 0, moves: 2, orders: 0 }), "2 uttag ur förrådet");
  assert.doesNotMatch(partRemoval({ children: 0, items: 1, moves: 0, orders: 0 })!.text, /Pausa/, "one word: Avveckla");
});

test("part removal step: grey reason, Avveckla instead of Ta bort, or the ordinary question", () => {
  const kabel = { name: "Kabel", status: "IN_SERVICE" as const };
  assert.deepEqual(partRemovalStep(kabel, { kind: "blocked", text: PART_CHILDREN_REFUSAL }), { act: "blocked", reason: PART_CHILDREN_REFUSAL });
  const keep = partRemovalStep(kabel, partRemoval({ children: 0, items: 2, moves: 0, orders: 1 }));
  assert.equal(keep.act, "keep");
  if (keep.act === "keep") {
    assert.equal(keep.title, "Kabel kan inte tas bort");
    assert.equal(keep.confirmLabel, "Avveckla");
    assert.match(keep.message, /^Kabel har historik \(2 underhållsposter och 1 arbetsorder\)\./);
    assert.match(keep.message, /syns som Avvecklad/);
  }
  const already = partRemovalStep({ name: "Kabel", status: "DECOMMISSIONED" }, partRemoval({ children: 0, items: 1, moves: 0, orders: 0 }));
  assert.equal(already.act, "blocked", "an Avvecklad part with history is not offered Avveckla again");
  assert.equal(partRemovalStep(kabel, null).act, "delete");
});

test("the ordinary question names the pictures and documents that go with the part (0.98.0: nothing is removed without a question)", () => {
  const kabel = { name: "Kabel", status: "IN_SERVICE" as const };
  const message = (files: Parameters<typeof partRemovalStep>[2]) => { const step = partRemovalStep(kabel, null, files); return step.act === "delete" ? step.message : ""; };
  assert.equal(message({ images: 3, documents: 2 }), "Den tas bort tillsammans med 3 bilder och 2 dokument. Det går inte att ångra.");
  assert.equal(message({ images: 1, documents: 0 }), "Den tas bort tillsammans med 1 bild. Det går inte att ångra.");
  assert.equal(message({ images: 0, documents: 1 }), "Den tas bort tillsammans med 1 dokument. Det går inte att ångra.");
  assert.equal(message({ images: 0, documents: 0 }), "Den tas bort. Det går inte att ångra.");
  assert.equal(message(null), "Den tas bort med sina bilder och dokument. Det går inte att ångra.", "an older answer names both kinds");
  assert.equal(partFilesList({ images: 2, documents: 0 }), "2 bilder");
  const server = text("lib/maintenance/server.ts");
  assert.match(server, /partRemovalCheck[\s\S]*?prisma\.machinePartImage\.count\(\{ where: \{ organizationId: caller\.organizationId, partId: id \} \}\)[\s\S]*?prisma\.machineDocument\.count\(\{ where: \{ organizationId: caller\.organizationId, machinePartId: id \} \}\)/);
  const page = text("features/maintenance/maintenance-page.tsx");
  assert.match(page, /partRemovalStep\(row, answer\.removal, answer\.files\)/);
});

test("plan and store place: history offers Pausa, a balance or places under it block, an article with a log blocks", () => {
  const plan = pauseRemovalStep({ name: "Byt lager", isActive: true }, { kind: "history", text: PLAN_ORDERS_REFUSAL }, "Planen tas bort.");
  assert.equal(plan.act, "keep");
  if (plan.act === "keep") { assert.equal(plan.confirmLabel, "Pausa"); assert.doesNotMatch(plan.message, /Pausa den i stället/); }
  assert.equal(pauseRemovalStep({ name: "Byt lager", isActive: false }, { kind: "history", text: PLAN_ORDERS_REFUSAL }, "").act, "blocked");
  assert.equal(pauseRemovalStep({ name: "Byt lager", isActive: true }, null, "Planen tas bort.").act, "delete");
  assert.equal(locationRemoval({ children: 1, homeItems: 0, log: 0, balances: 0 })?.kind, "blocked");
  assert.equal(locationRemoval({ children: 0, homeItems: 0, log: 4, balances: 0 })?.kind, "history");
  assert.equal(locationRemoval({ children: 0, homeItems: 0, log: 0, balances: 2 })?.kind, "blocked");
  assert.equal(locationRemoval({ children: 0, homeItems: 0, log: 0, balances: 0 }), null);
  assert.deepEqual(storeItemRemoval(1), { kind: "blocked", text: STORE_ITEM_LOG_REFUSAL });
  assert.equal(storeItemRemoval(0), null);
});

test("Pausad and Avvecklad are one: isActive follows the status, an older paused part reads as Avvecklad", () => {
  assert.equal(partIsActive("DECOMMISSIONED"), false);
  assert.equal(partIsActive("OUT_OF_SERVICE"), true);
  assert.equal(partStatusOf("IN_SERVICE", false), "DECOMMISSIONED");
  assert.equal(partStatusOf("SERVICE_SOON"), "SERVICE_SOON");
  const server = text("lib/maintenance/server.ts");
  assert.match(server, /isActive: partIsActive\(parsed\.status\)/, "a save sets isActive from the status");
  assert.doesNotMatch(server, /Pausa den i stället/);
  const page = text("features/maintenance/maintenance-page.tsx");
  assert.doesNotMatch(page, />Pausad</, "no Pausad box or badge on a machine");
});

test("the server's delete and the question before it use the same rule", () => {
  assert.match(text("lib/maintenance/server.ts"), /partRemovalCheck[\s\S]*readPart\(prisma, caller\.organizationId, id\)/, "only the company's own part (404 otherwise)");
  assert.match(text("lib/maintenance/plan-server.ts"), /const \{ rows, items, removal \} = await planRemovalOf\(tx/);
  assert.match(text("lib/maintenance/store-server.ts"), /const removal = await locationRemovalOf\(tx/);
  const route = text("app/api/maintenance/route.ts");
  assert.match(route, /case "removal"/);
  for (const file of ["features/maintenance/maintenance-page.tsx", "features/maintenance/maintenance-plans.tsx", "features/maintenance/maintenance-store.tsx", "features/maintenance/store-cards.tsx"]) {
    // A part asks with partRemovalOf (0.98.0: also how many pictures and documents go with it).
    assert.match(text(file), /[rR]emovalOf\(("|row\.id)/, `${file} asks before the question`);
  }
});

test("Ny maskin and Redigera are a page of their own, the map beside the fields; the card's tabs are the shared InPageTabs", () => {
  const page = text("features/maintenance/maintenance-page.tsx");
  assert.match(page, /<FormPage title=\{formTitle\}/);
  assert.match(page, /setQuery\(\{ machine: mode, tab: null \}, true\)/, "the form has its own address (&machine=)");
  assert.doesNotMatch(page, /function PartDialog/);
  // The standard form page (2026-12-07): Mall, Uppgifter and Position as cards, the map pin in a card of its own.
  assert.match(page, /<FormPanel title="Mall"/);
  assert.match(page, /<FormPanel title="Uppgifter"/);
  assert.match(page, /<FormPanel title="Position"[\s\S]*?<MachinePositionFields /, "the map pin in a card of its own");
  assert.match(page, /<InPageTabs label="Delens flikar"/);
  assert.match(page, /"Dokument"/);
  assert.match(page, /<DocumentsSection [^>]*customerId=\{machine\.customerId\}/, "documents are the customer's, stored once");
  // Two siblings with one key left a map button behind on every choice (2026-12-01): key={choice} at most once.
  assert.ok((page.match(/key=\{choice\}/g) ?? []).length <= 1);
});

test("no raw checkbox in Underhåll: the shared Checkbox or CheckField", () => {
  const dir = new URL("../features/maintenance/", import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
    assert.doesNotMatch(readFileSync(new URL(file, dir), "utf8"), /type="checkbox"/, `${file} has a raw checkbox`);
  }
});

test("the line over Avbryt/Spara follows the scroll in a form popup", () => {
  const css = text("app/globals.css");
  assert.match(css, /@supports \(animation-timeline: scroll\(\)\)[\s\S]*data-modal-size="form"[\s\S]*border-top-color: transparent[\s\S]*animation-timeline: scroll\(nearest block\)/);
});

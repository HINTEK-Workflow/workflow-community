import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  elementText, imageMapInputSchema, imageMapTargetProblem, legacyMap, mapAbove, movedElement, ownerChain, ownerExists, ownerKey, roundTargets, sampleMap, sampleSiteMap, subtreePartIds, subtreeTargets,
  symbolOf, targetKey, targetMissing, targetName, type ImageMap, type MapElement, type MapOwner, type MapTree,
} from "../lib/maintenance/image-map";
import { RELEASE_NOTES } from "../lib/release-notes";
const UPCOMING_RELEASE_NOTE = RELEASE_NOTES.find((note) => note.version === "0.99.2")!;

// Bildkarta (2026-12-05): the rules without a database – the subtree rule, Gå till, the map above a node without its own, the
// server's check of the targets, the geometry and the schema. The database half: tests/image-map.integration.ts.

/**
 * Alla platser
 * ├─ Fabriken (place)
 * │  ├─ Linje 2 (place)
 * │  │  └─ Press 4 (machine) › Hydraulpump (part) › Tätning (part)
 * │  └─ Band (machine)
 * ├─ Kontoret (place)
 * │  └─ Fläkt (machine)
 * └─ Äldre (machine, Utan plats)
 */
const tree: MapTree = {
  places: [
    { id: "fab", parentId: null, name: "Fabriken" }, { id: "lin", parentId: "fab", name: "Linje 2" }, { id: "kon", parentId: null, name: "Kontoret" },
  ],
  parts: [
    { id: "press", parentId: null, placeId: "lin", name: "Press 4" }, { id: "pump", parentId: "press", placeId: null, name: "Hydraulpump" },
    { id: "seal", parentId: "pump", placeId: null, name: "Tätning" }, { id: "band", parentId: null, placeId: "fab", name: "Band" },
    { id: "fan", parentId: null, placeId: "kon", name: "Fläkt" }, { id: "old", parentId: null, placeId: null, name: "Äldre" },
  ],
};
const place = (id: string): MapOwner => ({ kind: "place", id });
const part = (id: string): MapOwner => ({ kind: "part", id });
const keys = (owner: MapOwner) => subtreeTargets(owner, tree).map((item) => `${item.kind}:${item.id}`);

test("a map may point only at its own node's subtree; the main map at everything", () => {
  assert.deepEqual(keys({ kind: "all" }).sort(), ["part:band", "part:fan", "part:old", "part:press", "part:pump", "part:seal", "place:fab", "place:kon", "place:lin"]);
  assert.deepEqual(keys(place("fab")).sort(), ["part:band", "part:press", "part:pump", "part:seal", "place:lin"], "a place: what is under it, never a sibling or itself");
  assert.deepEqual(keys(part("press")).sort(), ["part:pump", "part:seal"], "a machine: its own parts");
  assert.deepEqual(keys(part("seal")), [], "a leaf has nothing under it");
  // Places first, then the way down from the owner.
  const fab = subtreeTargets(place("fab"), tree);
  assert.equal(fab[0].kind, "place");
  assert.equal(fab.find((item) => item.id === "seal")?.path, "Linje 2 › Press 4 › Hydraulpump");
  assert.deepEqual(subtreePartIds(part("press"), tree).sort(), ["press", "pump", "seal"], "a machine's driftronder are done on it and its parts");
  assert.deepEqual(subtreePartIds(place("kon"), tree), ["fan"]);
  assert.ok(ownerExists({ kind: "all" }, tree) && ownerExists(place("lin"), tree) && !ownerExists(part("annan"), tree));
});

test("the way down (brödsmulor): Huvudkarta › the places › the machine › the parts, a machine without a place under Huvudkarta", () => {
  assert.deepEqual(ownerChain(part("seal"), tree).map((step) => step.name), ["Huvudkarta", "Fabriken", "Linje 2", "Press 4", "Hydraulpump", "Tätning"]);
  assert.deepEqual(ownerChain(part("old"), tree).map((step) => step.name), ["Huvudkarta", "Äldre"]);
  assert.deepEqual(ownerChain({ kind: "all" }, tree).map((step) => step.name), ["Huvudkarta"]);
  assert.deepEqual([ownerKey({ kind: "all" }), ownerKey(place("fab")), ownerKey(part("seal"))], ["all", "place.fab", "part.seal"]);
});

test("a target that left the subtree is flagged; Förråd, the main map and the driftronder have their own names", () => {
  const targets = [...subtreeTargets(part("press"), tree), ...roundTargets([{ id: "r1", title: "Veckorond", status: "checked", day: "2026-12-01" }])];
  assert.equal(targetName({ kind: "part", id: "pump" }, targets), "Hydraulpump");
  assert.equal(targetName({ kind: "round", id: "r1" }, targets), "Veckorond");
  assert.equal(targetName({ kind: "store" }, targets), "Förråd");
  assert.ok(targetMissing({ kind: "part", id: "band" }, targets), "Band is not under Press 4");
  assert.ok(targetMissing({ kind: "round", id: "r2" }, targets), "a driftrond not done here");
  assert.ok(!targetMissing(null, targets));
  const button: MapElement = { id: "b", type: "button", label: "", x: 1, y: 1, target: { kind: "part", id: "pump" } };
  assert.equal(elementText(button, targets), "Hydraulpump");
  assert.equal(elementText({ ...button, type: "goto" } as MapElement, subtreeTargets({ kind: "all" }, tree)), "Gå till Hydraulpump");
  assert.equal(elementText({ id: "s", type: "symbol", label: "", x: 1, y: 1, symbol: "pump", target: null }, targets), "Pump");
});

test("Gå till: the one exception – any node of the company's tree, never Förråd or a driftrond", () => {
  const everything = new Set(subtreeTargets({ kind: "all" }, tree).map((item) => `${item.kind}:${item.id}`));
  const targets = new Set(keys(part("press")));
  const check = (elements: MapElement[], before = new Map<string, string>(), stillOurs = everything) =>
    imageMapTargetProblem(elements, { targets, everything, rounds: new Set(["round:r1"]), stillOurs, before });
  const goto = (target: { kind: string; id?: string }) => ({ id: "g", type: "goto", label: "", x: 5, y: 5, target } as MapElement);
  assert.equal(check([goto({ kind: "place", id: "kon" })]), null, "anywhere in the tree");
  assert.equal(check([goto({ kind: "all" })]), null, "the main map");
  assert.match(check([goto({ kind: "part", id: "annat-foretag" })]) ?? "", /inte finns i företagets träd/, "another company's part does not exist here");
  assert.match(check([goto({ kind: "store" })]) ?? "", /bara till en plats/);
  assert.match(check([goto({ kind: "round", id: "r1" })]) ?? "", /bara till en plats/);
});

test("the server's subtree rule: inside, Förråd and the driftronder done there pass; outside and other companies are refused", () => {
  const everything = new Set(subtreeTargets({ kind: "all" }, tree).map((item) => `${item.kind}:${item.id}`));
  const targets = new Set(keys(part("press")));
  const allowed = (before = new Map<string, string>()) => ({ targets, everything, rounds: new Set(["round:r1"]), stillOurs: new Set([...everything, "round:r1", "round:r-old"]), before });
  const at = (target: { kind: string; id?: string } | null, type: "button" | "area" | "symbol" = "button"): MapElement =>
    type === "area" ? { id: "e", type, label: "", x: 1, y: 1, w: 5, h: 5, target } as MapElement : type === "symbol" ? { id: "e", type, label: "", x: 1, y: 1, symbol: "pump", target } as MapElement : { id: "e", type, label: "", x: 1, y: 1, target } as MapElement;
  assert.equal(imageMapTargetProblem([at({ kind: "part", id: "seal" })], allowed()), null);
  assert.equal(imageMapTargetProblem([at({ kind: "store" }, "area")], allowed()), null);
  assert.equal(imageMapTargetProblem([at({ kind: "round", id: "r1" }, "symbol")], allowed()), null);
  assert.equal(imageMapTargetProblem([at(null), { id: "l", type: "line", label: "", x1: 0, y1: 0, x2: 1, y2: 1, style: "pipe" }], allowed()), null);
  assert.match(imageMapTargetProblem([at({ kind: "part", id: "band" })], allowed()) ?? "", /bara peka på det som ligger under/, "a sibling machine");
  assert.match(imageMapTargetProblem([at({ kind: "part", id: "press" })], allowed()) ?? "", /bara peka på det som ligger under/, "the owner itself");
  assert.match(imageMapTargetProblem([at({ kind: "part", id: "x-other-company" })], allowed()) ?? "", /bara peka på det som ligger under/);
  assert.match(imageMapTargetProblem([at({ kind: "round", id: "r9" }, "symbol")], allowed()) ?? "", /Driftronden görs inte/);
  assert.match(imageMapTargetProblem([at({ kind: "all" })], allowed()) ?? "", /Bara Gå till/);
  // A target the saved map already had on the same element is kept after a move in the tree (shown as gone), while it is still ours.
  assert.equal(imageMapTargetProblem([at({ kind: "part", id: "band" })], allowed(new Map([["e", "part:band"]]))), null, "kept as it was");
  assert.equal(imageMapTargetProblem([at({ kind: "round", id: "r-old" }, "symbol")], allowed(new Map([["e", "round:r-old"]]))), null);
  assert.match(imageMapTargetProblem([{ ...at({ kind: "part", id: "band" }), id: "new" }], allowed(new Map([["e", "part:band"]]))) ?? "", /bara peka/, "only on the same element");
  assert.match(imageMapTargetProblem([at({ kind: "part", id: "gone" })], allowed(new Map([["e", "part:gone"]]))) ?? "", /bara peka/, "never one that is no longer the company's");
  assert.equal(targetKey({ kind: "store" }), "store");
});

test("reservkartan: a node without its own map shows the nearest map above that draws it, else one that draws a node on the way", () => {
  const drawn = (id: string, target: { kind: "part" | "place"; id: string }): ImageMap => ({ background: { kind: "sample" }, aspect: 1.6, elements: [
    { id: `goto-${id}`, type: "goto", label: "", x: 1, y: 1, target },
    { id, type: "area", label: "", x: 10, y: 10, w: 10, h: 10, target },
  ] });
  const maps = new Map<string, ImageMap>([["all", drawn("all-fab", { kind: "place", id: "fab" })], ["place.lin", drawn("lin-press", { kind: "part", id: "press" })]]);
  const load = (owner: MapOwner) => maps.get(ownerKey(owner)) ?? null;
  // Press 4 is drawn on Linje 2's map: that one, the element marked.
  assert.deepEqual(mapAbove(part("press"), tree, load) && { owner: mapAbove(part("press"), tree, load)!.owner, element: mapAbove(part("press"), tree, load)!.elementId, via: mapAbove(part("press"), tree, load)!.via },
    { owner: place("lin"), element: "lin-press", via: null });
  // Tätning is drawn nowhere: the nearest map that draws a node on the way down – Press 4 on Linje 2's map.
  const seal = mapAbove(part("seal"), tree, load)!;
  assert.deepEqual([ownerKey(seal.owner), seal.elementId, seal.via], ["place.lin", "lin-press", "Press 4"]);
  // Band is under Fabriken, which the main map draws.
  const band = mapAbove(part("band"), tree, load)!;
  assert.deepEqual([ownerKey(band.owner), band.elementId, band.via], ["all", "all-fab", "Fabriken"]);
  // Kontoret's Fläkt: nothing above draws it or a node on the way – the empty view. A Gå till is no place on the map.
  assert.equal(mapAbove(part("fan"), tree, load), null);
  assert.equal(mapAbove({ kind: "all" }, tree, load), null, "nothing is above the main map");
});

test("the geometry stays inside the picture", () => {
  const area: MapElement = { id: "a", type: "area", label: "", x: 90, y: 90, w: 8, h: 8, target: null };
  assert.deepEqual(movedElement(area, "move", 20, 20), { ...area, x: 92, y: 92 });
  assert.deepEqual(movedElement(area, "resize", -20, 50), { ...area, w: 3, h: 10 });
  const line: MapElement = { id: "l", type: "line", label: "", x1: 0, y1: 50, x2: 50, y2: 50, style: "pipe" };
  assert.deepEqual(movedElement(line, "move", -10, 0), line, "a line never leaves the picture");
  assert.deepEqual(movedElement(line, "end2", 70, 0), { ...line, x2: 100 });
});

test("the schema: unknown symbols become Givare, bounds hold, ids are unique, and a background is never an address", () => {
  assert.equal(symbolOf("rocket"), "sensor");
  const ok = imageMapInputSchema.safeParse({ background: { kind: "sample" }, aspect: 1.6, elements: [{ id: "s", type: "symbol", x: 5, y: 5, symbol: "rocket" }] });
  assert.ok(ok.success);
  assert.equal(ok.success && ok.data.elements[0].type === "symbol" ? ok.data.elements[0].symbol : null, "sensor");
  assert.equal(ok.success ? ok.data.elements[0].label : null, "", "the label defaults to empty");
  assert.ok(!imageMapInputSchema.safeParse({ background: { kind: "sample" }, aspect: 1.6, elements: [{ id: "b", type: "button", x: 101, y: 5 }] }).success, "outside the picture");
  assert.ok(!imageMapInputSchema.safeParse({ background: { kind: "url", url: "https://example.com/a.png" }, aspect: 1.6, elements: [] }).success, "never a free address");
  assert.ok(!imageMapInputSchema.safeParse({ background: { kind: "sample" }, aspect: 1.6, elements: [{ id: "b", type: "button", x: 1, y: 1 }, { id: "b", type: "button", x: 2, y: 2 }] }).success, "two with one id");
  assert.ok(!imageMapInputSchema.safeParse({ background: { kind: "sample" }, aspect: 1.6, elements: Array.from({ length: 301 }, (_, index) => ({ id: `b${index}`, type: "button", x: 1, y: 1 })) }).success, "at most 300");
  assert.ok(!imageMapInputSchema.safeParse({ background: { kind: "sample" }, aspect: 1.6, elements: [{ id: "b", type: "button", x: 1, y: 1, label: "x".repeat(61) }] }).success, "a short label");
});

test("Prova med exempel uses what the node really has and no made-up driftrond points; the prototype's maps can be taken over", () => {
  const rounds = [{ id: "r1", title: "Veckorond", status: "fault" as const, day: "2026-12-02" }];
  const room = sampleMap(subtreeTargets(part("press"), tree)[0], rounds);
  assert.deepEqual(room.elements.find((element) => element.type === "button")?.target, { kind: "part", id: "pump" });
  const roundTargetsUsed = room.elements.flatMap((element) => element.type !== "line" && element.target?.kind === "round" ? [element.target.id] : []);
  assert.deepEqual(roundTargetsUsed, ["r1"], "only real driftronder");
  assert.ok(imageMapInputSchema.safeParse(room).success);
  const site = sampleSiteMap(subtreeTargets({ kind: "all" }, tree));
  assert.deepEqual(site.elements.filter((element) => element.type === "area").slice(0, 3).map((element) => element.type === "area" ? element.target?.kind : null), ["place", "place", "place"], "the buildings lead to the places first");
  assert.ok(sampleSiteMap([]).elements.every((element) => element.type === "line" || !element.target || element.target.kind === "store"), "nothing made up without targets");
  // The prototype's localStorage map: kept, its made-up points without a target, a file from the computer as the room plan.
  const old = legacyMap({ version: 1, background: { kind: "file", name: "ritning.png" }, aspect: 1.5, elements: [
    { id: "a", type: "symbol", label: "", x: 5, y: 5, symbol: "pump", target: { kind: "round", id: "mock-pump" } },
    { id: "b", type: "button", label: "", x: 6, y: 6, target: { kind: "part", id: "pump" } },
  ] });
  assert.deepEqual(old?.background, { kind: "sample" });
  assert.equal(old?.elements[0].type === "symbol" ? old.elements[0].target : "x", null);
  assert.deepEqual(old?.elements[1].type === "button" ? old.elements[1].target : null, { kind: "part", id: "pump" });
  assert.equal(legacyMap({ version: 2, elements: [] }), null);
  assert.equal(legacyMap(null), null);
});

test("the next version's lines about Bildkarta and the folding tree follow the writing rules", () => {
  assert.match(UPCOMING_RELEASE_NOTE.summary, /Bildkarta/);
  assert.ok(UPCOMING_RELEASE_NOTE.summary.length <= 170);
  assert.ok(UPCOMING_RELEASE_NOTE.items.some((item) => /fällas ihop åt sidan/.test(item)));
  for (const item of UPCOMING_RELEASE_NOTE.items) {
    assert.ok(item.length <= 330, item);
    assert.doesNotMatch(item, /\b(?:API|databas\w*|migrering\w*|JSON|localStorage|Material Symbols)\b/i, item);
  }
});

test("the tab is real: no dev flag, no Förslag badge, no made-up points, and the API checks what every Underhåll call checks", () => {
  const page = readFileSync("features/maintenance/maintenance-page.tsx", "utf8");
  assert.doesNotMatch(page, /SHOW_IMAGE_MAP|NODE_ENV/);
  assert.doesNotMatch(page, /Förslag|förslag\)/);
  assert.match(page, /tab === "Bildkarta" \? <ImageMapTab/);
  for (const file of ["image-map-tab.tsx", "image-map-canvas.tsx", "image-map-panel.tsx"]) {
    const source = readFileSync(`features/maintenance/image-map/${file}`, "utf8");
    assert.doesNotMatch(source, /MOCK_|mockRoundStatus|localStorage\.setItem|påhittad/i, file);
  }
  const route = readFileSync("app/api/maintenance/route.ts", "utf8");
  assert.match(route, /export async function POST[\s\S]*checkOrigin\(request\)[\s\S]*requireCloudWriteAccess\(ctx\)[\s\S]*requireModule\(ctx, "upkeep"\)[\s\S]*case "save_image_map"/);
  const upload = readFileSync("app/api/maintenance/map-images/route.ts", "utf8");
  for (const check of ["checkOrigin(request)", "requireCloudStorage(ctx)", "requireCloudWriteAccess(ctx)", "requireModule(ctx, \"upkeep\")", "requireMapImageUpload(caller)", "prepareAttachmentFile(file)", "readLimitedFormData"]) assert.ok(upload.includes(check), check);
  const server = readFileSync("lib/maintenance/image-map-server.ts", "utf8");
  assert.match(server, /export async function imageMapOf[\s\S]*?requireMaintenance\(caller, "read"\)/);
  assert.match(server, /export async function saveImageMap[\s\S]*?requireMaintenance\(caller, "edit"\)/);
  assert.match(server, /export async function deleteImageMap[\s\S]*?requireMaintenance\(caller, "edit"\)/);
  // Every query of the maps and their pictures is bound to the caller's company.
  for (const match of server.matchAll(/\.(maintenanceImageMap|maintenanceMapImage|machinePartImage)\.(findFirst|findMany|count|updateMany|deleteMany)\(\{ where: ([^\n]*)/g))
    assert.match(match[3], /organizationId|ownerWhere\(/, `${match[1]}.${match[2]} is bound to the company`);
});

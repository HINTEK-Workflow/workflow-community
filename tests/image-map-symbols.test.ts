import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanySymbolsProvider, GotoIcon, PathBadge, SYMBOL_ICON, SymbolBadge, SymbolGlyph } from "../features/maintenance/image-map/symbols";
import { SYMBOL, SYMBOLS } from "../lib/maintenance/image-map";
import { sanitizeSymbolPath, SYMBOL_AI_EXAMPLE, SYMBOL_VIEWBOX, symbolAiPackageFiles, type CompanySymbol } from "../lib/maintenance/map-symbols";

// Bildkartans symboler (2026-12-11: no icons from Google): Lucide's line icons and Workflow's own drawings in the same grid and
// style, one table (SYMBOL_ICON), the keys a saved map holds unchanged. Nothing of the earlier downloaded set is left in the repository.

const html = (element: ReactElement) => renderToStaticMarkup(element);
/** What is drawn inside an icon's <svg>. */
const inner = (markup: string) => markup.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
/** An icon's own <svg> attributes without its class (the class carries the icon's name). */
const frame = (markup: string) => (markup.match(/^<svg[^>]*>/)?.[0] ?? "").replace(/ class="[^"]*"/, "");

test("every symbol a map can hold resolves to a drawing, a line icon in Lucide's grid and style, and no two share a picture", () => {
  assert.deepEqual(Object.keys(SYMBOL_ICON).sort(), [...SYMBOLS].sort(), "one picture per key, no key left over");
  const lucide = frame(html(createElement(GotoIcon)));
  assert.match(lucide, /viewBox="0 0 24 24"/);
  assert.match(lucide, /fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/);
  const pictures = new Set<string>();
  for (const kind of SYMBOLS) {
    assert.ok(SYMBOL[kind].label, `${kind} has its name`);
    const icon = html(createElement(SYMBOL_ICON[kind]));
    // Own drawings and Lucide's are one family: exactly the same frame.
    assert.equal(frame(icon), lucide, `${kind}: Lucide's grid, stroke and round ends`);
    assert.match(inner(icon), /<(path|circle|rect|line)\b/, `${kind} draws something`);
    assert.doesNotMatch(inner(icon), /fill=|<text|<image|href|style=/, `${kind}: strokes only, in the current colour`);
    pictures.add(inner(icon));
    // The chooser's tile: the same drawing, sized by its class.
    const tile = html(createElement(SymbolGlyph, { kind, className: "size-7" }));
    assert.equal(inner(tile), inner(icon), `${kind}: the tile shows the table's drawing`);
    assert.match(tile, /class="[^"]*size-7"/);
    assert.match(tile, /aria-hidden="true"/);
  }
  assert.equal(pictures.size, SYMBOLS.length, "no two symbols share a picture");
});

test("the keys are the saved maps' own: every key from before 2026-12-11 is still there with its name", () => {
  // What maps were saved with (the earlier sets had these keys and names); a key may get a new picture, never a new meaning.
  const saved: Record<string, string> = {
    sensor: "Givare", temperature: "Temperaturgivare", pressure: "Tryckgivare", level: "Nivågivare", flow: "Flödesmätare", valve: "Ventil", pump: "Pump", fan: "Fläkt", motor: "Motor",
    panel: "Elcentral", generator: "Generator", filter: "Filter", extinguisher: "Brandsläckare", alarm: "Larm", store: "Förråd", machine: "Maskin", estop: "Nödstopp", door: "Dörr", gate: "Port",
    outlet: "Eluttag", light: "Belysning", heating: "Värme", cooling: "Kyla", water: "Vatten och avlopp", hoist: "Kran och lyft", conveyor: "Transportband", compressor: "Tryckluft",
    smoke: "Brandlarm", charger: "Laddplats", substation: "Nätstation", transformer: "Transformator",
  };
  assert.deepEqual([...SYMBOLS].sort(), Object.keys(saved).sort());
  for (const [kind, label] of Object.entries(saved)) assert.equal(SYMBOL[kind as keyof typeof SYMBOL].label, label, kind);
});

test("on the map: the round badge in the app's own colours, the line icon inside it; a missing target in red", () => {
  for (const kind of SYMBOLS) {
    const badge = html(createElement(SymbolBadge, { kind, className: "size-full" }));
    assert.match(badge, /^<svg viewBox="0 0 40 40" class="size-full" aria-hidden="true"/, kind);
    assert.match(badge, /style="color:var\(--primary-foreground\)"/, `${kind}: the symbol in the primary text colour`);
    assert.match(badge, /<circle cx="20" cy="20" r="19.5" fill="var\(--card\)"><\/circle><circle cx="20" cy="20" r="18" fill="var\(--primary\)"><\/circle>/, `${kind}: the disc and its ring`);
    // The icon keeps Lucide's stroke of 2 in its 24 grid, drawn in a 26 × 26 box: a little over 2 px on the 40 px badge.
    assert.match(badge, /<svg[^>]*width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"[^>]*x="7" y="7"/, `${kind}: the line icon in the middle`);
    assert.ok(badge.includes(inner(html(createElement(SYMBOL_ICON[kind])))), `${kind}: the table's drawing`);
    assert.doesNotMatch(badge, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, `${kind}: only the app's CSS variables`);
  }
  const missing = html(createElement(SymbolBadge, { kind: "pump", missing: true }));
  assert.match(missing, /style="color:var\(--danger-text\)"/);
  assert.match(missing, /stroke="var\(--destructive\)" stroke-width="2" stroke-dasharray="4 3"/);
  assert.doesNotMatch(missing, /fill="var\(--primary\)"/);
});

test("a saved map keeps working: an unknown key is a Givare, a company's own symbol and its replacement of a built-in are drawn from their path", () => {
  const sensor = html(createElement(SymbolBadge, { kind: "sensor" }));
  assert.equal(html(createElement(SymbolBadge, { kind: "rocket" })), sensor, "a key this version does not know");
  assert.equal(html(createElement(SymbolBadge, { kind: "custom:gone-1" })), sensor, "a company symbol that was removed");
  const own: CompanySymbol[] = [
    { id: "abc-1", name: "Pumpstation", path: "M200 -760 H760 V-200 H200 Z", replaces: null },
    { id: "abc-2", name: "Vår pump", path: "M100 -100 L480 -800 L860 -100 Z", replaces: "pump" },
  ];
  const within = (element: ReactElement) => html(CompanySymbolsProvider({ symbols: own, children: element }));
  // A company's drawing is one filled shape in the company symbols' grid, in the same box of the same badge.
  const custom = within(createElement(SymbolBadge, { kind: "custom:abc-1", className: "size-full" }));
  assert.ok(custom.includes(`<svg viewBox="${SYMBOL_VIEWBOX}" fill="currentColor" aria-hidden="true" focusable="false" x="7" y="7" width="26" height="26"><path d="M200 -760 H760 V-200 H200 Z"></path></svg>`), custom);
  assert.match(within(createElement(SymbolBadge, { kind: "pump" })), /<path d="M100 -100 L480 -800 L860 -100 Z">/, "the company's picture for Pump");
  assert.equal(within(createElement(SymbolBadge, { kind: "fan" })), html(createElement(SymbolBadge, { kind: "fan" })), "the other built-in symbols are untouched");
  assert.match(within(createElement(SymbolGlyph, { kind: "custom:abc-1", className: "size-7" })), new RegExp(`^<svg viewBox="${SYMBOL_VIEWBOX}" fill="currentColor" class="size-7"`));
  // Since 2026-12-14 a company's drawing is a line icon like the built-in ones.
  assert.match(html(createElement(PathBadge, { path: "M2 2 H22", line: true })), /viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"[^>]*x="7" y="7"/);
  // Egna symboler shows a drawing that is not yet the company's on the very same badge.
  assert.equal(html(createElement(PathBadge, { path: own[0].path, className: "size-full" })), custom);
});

test("Gå till's icon is a Lucide line icon, not an arrow", () => {
  const icon = html(createElement(GotoIcon, { className: "size-3.5 shrink-0" }));
  assert.match(icon, /class="lucide lucide-layers[^"]* size-3\.5 shrink-0"/);
  assert.match(icon, /fill="none" stroke="currentColor"/);
  assert.doesNotMatch(icon, /lucide-(arrow|chevron|move|navigation|corner)/);
  const source = readFileSync("features/maintenance/image-map/symbols.tsx", "utf8");
  assert.match(source, /export const GotoIcon: LucideIcon = Layers;/);
});

test("the AI symbol package and the company AI's task name no icon set and send only Workflow's own example", () => {
  assert.deepEqual(sanitizeSymbolPath(SYMBOL_AI_EXAMPLE.path), { path: "M4 12 A6 6 0 1 1 16 12 A6 6 0 1 1 4 12 Z M10 6 H21 M21 4 V8 M10 12 H10.01 M7 17.2 L5.5 21 M13 17.2 L14.5 21 M3 21 H17" }, "the example is plain path data");
  for (const file of symbolAiPackageFiles(SYMBOL_AI_EXAMPLE)) assert.doesNotMatch(file.content, /material symbols|google|lucide|apache/i, `${file.name}: no one else's icons are named`);
  const route = readFileSync("app/api/maintenance/symbol-ai-package/route.ts", "utf8");
  assert.match(route, /symbolAiPackageFiles\(SYMBOL_AI_EXAMPLE\)/);
  assert.doesNotMatch(route, /readFileSync|\.svg/, "the package is built from the texts in the code, never from a file");
});

// ---------- Nothing of Google's is left ----------

const GONE = [
  "features/maintenance/image-map/material-symbols", "features/maintenance/image-map/material-symbol-paths.ts", "features/maintenance/image-map/symbol-choice.json",
  "scripts/maintenance/image-map-symbols.mjs", "public/licenses/material-symbols-Apache-2.0.txt", "public/landing/ikoner/LICENSE-material-symbols-Apache-2.0.txt",
];
/** The set's names as code, files and notices spelled them. */
const NAMED = /material[-_ ]?symbols?|MaterialIcon/i;
const ROOTS = ["app", "components", "features", "lib", "ee", "public", "scripts", "community"];
const EXTENSIONS = new Set([".ts", ".tsx", ".mjs", ".cjs", ".js", ".json", ".css", ".svg", ".txt", ".html"]);
function* files(folder: string): Generator<string> {
  for (const name of readdirSync(folder)) {
    if (name === "node_modules" || name === ".next" || name === "tests") continue;
    const file = path.join(folder, name);
    if (statSync(file).isDirectory()) yield* files(file);
    else if (EXTENSIONS.has(path.extname(name))) yield file;
  }
}

test("no Material Symbols file, path table, generator or licence text is left, and no code, style or notice names the set", () => {
  for (const file of GONE) assert.ok(!existsSync(file), `${file} is removed`);
  const named: string[] = [];
  // Texts for people (*.md) may tell the history; what the app runs, serves and ships may not carry the set.
  for (const root of ROOTS.filter((folder) => existsSync(folder))) for (const file of files(root)) {
    if (/material[-_]symbol/i.test(file)) named.push(file);
    else if (statSync(file).size < 4_000_000 && NAMED.test(readFileSync(file, "utf8"))) named.push(file);
  }
  assert.deepEqual(named, []);
  // The symbols are drawn from the app's own icon package and own drawings: no address at all in their files.
  for (const file of ["features/maintenance/image-map/symbols.tsx", "features/maintenance/image-map/drawn-symbols.ts"]) assert.doesNotMatch(readFileSync(file, "utf8"), /https?:\/\//, file);
  assert.match(readFileSync("features/maintenance/image-map/symbols.tsx", "utf8"), /from "lucide-react"/);
});

test("the licence notices name Lucide for the map's symbols and no longer a section or a licence text of Google's", () => {
  const notices = readFileSync("public/third-party-licenses.txt", "utf8");
  assert.doesNotMatch(notices, /^== Symboler i bildkartan ==$/m);
  assert.doesNotMatch(notices, /© Google/);
  assert.match(notices, /^lucide-react@\S+ – ISC$/m, "the icon package is in the package list");
  assert.match(notices, /^Ikonerna i appen och symbolerna i Underhållets bildkarta är Lucide \(lucide-react, ISC, i paketlistan ovan\) och egna ritningar\.$/m);
});

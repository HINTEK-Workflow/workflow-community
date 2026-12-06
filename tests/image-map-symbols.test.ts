import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { MATERIAL_SYMBOL_FILE, MATERIAL_SYMBOL_PATH, MATERIAL_SYMBOL_VIEWBOX } from "../features/maintenance/image-map/material-symbol-paths";
import { SYMBOLS } from "../lib/maintenance/image-map";

// Bildkartans symboler (2026-12-05): Material Symbols from Google, downloaded into the repository and never fetched from Google in
// the browser, one style for all, with the licence named where the Community export keeps it.
const DIR = "features/maintenance/image-map/material-symbols";

test("every symbol a map can hold has its downloaded Material Symbols file, and the drawn path is that file's", () => {
  for (const kind of SYMBOLS) {
    const file = `${DIR}/${MATERIAL_SYMBOL_FILE[kind]}.svg`;
    assert.ok(existsSync(file), file);
    const svg = readFileSync(file, "utf8");
    assert.match(svg, new RegExp(`viewBox="${MATERIAL_SYMBOL_VIEWBOX}"`), `${file}: Material's grid`);
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(paths, [MATERIAL_SYMBOL_PATH[kind]], `${kind}: the path is the file's, unchanged`);
  }
  // Fifteen different pictures, and no file lying there unused.
  assert.equal(new Set(Object.values(MATERIAL_SYMBOL_FILE)).size, SYMBOLS.length, "no two symbols share a picture");
  assert.deepEqual(readdirSync(DIR).filter((name) => name.endsWith(".svg")).sort(), Object.values(MATERIAL_SYMBOL_FILE).map((name) => `${name}.svg`).sort());
});

test("the symbols are named in the licence notices, in a section the Community export keeps", () => {
  const notices = readFileSync("public/third-party-licenses.txt", "utf8");
  assert.match(notices, /^== Symboler i bildkartan ==$/m);
  assert.match(notices, /^Material Symbols Rounded \(.*@material-symbols\/svg-400 0\.49\.0\) – Apache-2\.0 – © Google – licenstext: \/licenses\/material-symbols-Apache-2\.0\.txt$/m);
  assert.match(readFileSync("public/licenses/material-symbols-Apache-2.0.txt", "utf8"), /Apache License\s+Version 2\.0, January 2004/);
  // The export drops only the footer icons' section ("== Ikoner =="), never this one.
  // The Community export itself has no community/ folder (the core-without-ee gate runs this file on it).
  if (!existsSync("community/export.mjs")) return;
  assert.match(readFileSync("community/export.mjs", "utf8"), /withoutSection\([^\n]*"== Ikoner =="\)/);
  assert.doesNotMatch(readFileSync("community/export.mjs", "utf8"), /Symboler i bildkartan/);
});

test("the symbols are drawn from the repository, never loaded from Google", () => {
  const source = readFileSync("features/maintenance/image-map/symbols.tsx", "utf8");
  assert.match(source, /MATERIAL_SYMBOL_PATH/);
  assert.doesNotMatch(source, /fonts\.googleapis|fonts\.gstatic|https?:\/\//);
});

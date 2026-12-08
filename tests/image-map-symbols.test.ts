import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { GOTO_ICON_NAME, GOTO_SYMBOL_PATH, MATERIAL_SYMBOL_FILE, MATERIAL_SYMBOL_PATH, MATERIAL_SYMBOL_VIEWBOX } from "../features/maintenance/image-map/material-symbol-paths";
import { SYMBOLS } from "../lib/maintenance/image-map";

// Bildkartans symboler (2026-12-05): Material Symbols from Google, downloaded into the repository and never fetched from Google in
// the browser, one style for all, with the licence named where the Community export keeps it.
const DIR = "features/maintenance/image-map/material-symbols";

test("every symbol a map can hold has its downloaded Material Symbols file (or an own drawing), and the drawn path is that file's", () => {
  for (const kind of SYMBOLS) {
    const file = `${DIR}/${MATERIAL_SYMBOL_FILE[kind]}.svg`;
    assert.ok(existsSync(file), file);
    const svg = readFileSync(file, "utf8");
    assert.match(svg, new RegExp(`viewBox="${MATERIAL_SYMBOL_VIEWBOX}"`), `${file}: Material's grid`);
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(paths, [MATERIAL_SYMBOL_PATH[kind]], `${kind}: the path is the file's, unchanged`);
  }
  assert.equal(new Set(Object.values(MATERIAL_SYMBOL_FILE)).size, SYMBOLS.length, "no two symbols share a picture");
});

test("one table chooses the pictures (symbol-choice.json), the generated paths follow it, and no file lies there that is not a candidate", () => {
  const choice = JSON.parse(readFileSync("features/maintenance/image-map/symbol-choice.json", "utf8")) as { candidates: Record<string, Record<string, string>>; choice: Record<string, string>; labels: Record<string, string> };
  for (const kind of SYMBOLS) {
    assert.ok(choice.candidates[kind], `${kind} has candidates`);
    assert.equal(MATERIAL_SYMBOL_FILE[kind], choice.candidates[kind][choice.choice[kind]], `${kind}: run scripts/maintenance/image-map-symbols.mjs after a change of choice`);
    assert.ok(choice.labels[kind], `${kind} has a name on the choice page`);
  }
  const goto = choice.candidates.goto[choice.choice.goto];
  if (goto.startsWith("lucide:")) {
    assert.equal(`lucide:${GOTO_ICON_NAME}`, goto, "Gå till's icon follows the table");
    assert.match(readFileSync("features/maintenance/image-map/symbols.tsx", "utf8"), new RegExp(`"?${GOTO_ICON_NAME}"?: `), "the chosen Lucide icon is imported");
  } else {
    // A filled drawing: its path is the file's, unchanged.
    const svg = readFileSync(`${DIR}/${goto}.svg`, "utf8");
    assert.deepEqual([...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]), [GOTO_SYMBOL_PATH], "Gå till's drawing follows the table");
    assert.equal(GOTO_ICON_NAME, "");
  }
  const candidates = new Set(Object.values(choice.candidates).flatMap((byLetter) => Object.values(byLetter)).filter((file) => !file.startsWith("lucide:")).map((file) => `${file}.svg`));
  for (const file of readdirSync(DIR).filter((name) => name.endsWith(".svg"))) assert.ok(candidates.has(file), `${file} is a candidate`);
  // Own drawings carry no one else's name: only the ones named own_*.
  for (const file of candidates) assert.ok(existsSync(`${DIR}/${file}`), file);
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

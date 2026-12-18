import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/** A loader written in the call is new in every render: every answer would ask the server again, without end (2026-12-15). */
test("useLoadEffect får aldrig en funktion som skrivs i anropet", () => {
  const found: string[] = [];
  for (const root of ["app", "components", "features", "lib", "ee"]) {
    let files: string[] = [];
    try { files = readdirSync(root, { recursive: true, encoding: "utf8" }); } catch { continue; }
    for (const file of files) {
      if (!/\.tsx?$/.test(file)) continue;
      const source = readFileSync(path.join(root, file), "utf8");
      if (/useLoadEffect\(\s*(async\b|function\b|\(|[\w$]+\s*=>)/.test(source.replace("export function useLoadEffect(load: () => unknown", ""))) found.push(path.join(root, file));
    }
  }
  assert.deepEqual(found, []);
});

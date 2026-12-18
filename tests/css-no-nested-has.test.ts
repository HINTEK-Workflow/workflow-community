import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// A :has() inside another :has() is not allowed: the browser drops that part of the selector without a word, so the rule
// silently never applies (Kunder's search row stayed a card of its own under the list's, 2026-12-15: "Inte integrerat").
// Write `:has(+ * > x)` instead of `:has(+ :has(> x))`. The core without ee/ has no ee folder, so a missing folder is skipped.
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? (entry.name === "node_modules" || entry.name.startsWith(".") ? [] : files(join(dir, entry.name))) : entry.name.endsWith(".css") ? [join(dir, entry.name)] : []);

test("no CSS selector puts a :has() inside another :has()", () => {
  const found: string[] = [];
  for (const file of ["app", "components", "features", "ee"].filter((dir) => existsSync(dir)).flatMap(files)) {
    const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (let at = css.indexOf(":has("); at >= 0; at = css.indexOf(":has(", at + 1)) {
      let depth = 0, end = at + 4;
      for (; end < css.length; end++) { if (css[end] === "(") depth++; else if (css[end] === ")" && --depth === 0) break; }
      if (css.slice(at + 5, end).includes(":has(")) found.push(`${file}: ${css.slice(at, Math.min(end + 1, at + 120))}`);
    }
  }
  assert.deepEqual(found, []);
});

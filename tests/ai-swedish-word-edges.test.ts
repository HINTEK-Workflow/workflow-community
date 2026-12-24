// Ordgränser på svenska (2026-12-23: "Vilka offerter är öppna?" gav "Inget hittades"). JavaScripts \b ser inte å, ä och ö som
// bokstäver, så ett mönster som /\b(väntar|öppna)\b/ träffar aldrig "öppna", och /utgå\b/ aldrig "utgå". Provet läser reglernas källkod
// och stoppar varje \b som står intill ett ord som börjar eller slutar på å, ä eller ö: gränsen skrivs då ut, till exempel
// (?<![a-zåäö]) före och (?![a-zåäö]) efter, eller (?:^|\s) och (?=\s|$).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(__dirname, "..");
const files = [...readdirSync(path.join(root, "lib/ai")).filter((name) => name.endsWith(".ts")).map((name) => `lib/ai/${name}`), "lib/agents/tool-policy.ts", "lib/agents/model.ts"];

/** The alternatives of the group that starts at `open` (the index of its "("), split at the top level; null when it never closes. */
function alternatives(source: string, open: number): string[] | null {
  let depth = 0;
  let from = open + 1;
  const parts: string[] = [];
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") { index += 1; continue; }
    if (char === "(") depth += 1;
    else if (char === ")") { depth -= 1; if (depth === 0) { parts.push(source.slice(from, index)); return parts; } }
    else if (char === "|" && depth === 1) { parts.push(source.slice(from, index)); from = index + 1; }
    else if (char === "\n") return null;
  }
  return null;
}
const clean = (part: string) => part.replace(/^\?[:=!]|^\?<[=!]/, "");
const startsSwedish = (part: string) => /^[åäöÅÄÖ]/.test(clean(part));
const endsSwedish = (part: string) => /[åäöÅÄÖ]$/.test(part);

function problemsIn(file: string): string[] {
  const found: string[] = [];
  readFileSync(path.join(root, file), "utf8").split(/\r?\n/).forEach((line, number) => {
    const at = (what: string) => found.push(`${file}:${number + 1} ${what}`);
    if (/\\b[åäöÅÄÖ]/.test(line)) at("\\b direkt före å, ä eller ö");
    if (/[åäöÅÄÖ]\\b/.test(line)) at("\\b direkt efter å, ä eller ö");
    for (const match of line.matchAll(/\\b\(/g)) {
      const parts = alternatives(line, match.index! + 2);
      const hit = parts?.find(startsSwedish);
      if (hit) at(`\\b före en grupp där ”${clean(hit).slice(0, 20)}” börjar på å, ä eller ö`);
    }
    for (const match of line.matchAll(/\)\\b/g)) {
      // The group that ends here: found by walking back to its opening bracket.
      let depth = 0;
      let open = -1;
      for (let index = match.index!; index >= 0; index -= 1) {
        if (index > 0 && line[index - 1] === "\\") continue;
        if (line[index] === ")") depth += 1;
        else if (line[index] === "(") { depth -= 1; if (depth === 0) { open = index; break; } }
      }
      const hit = open >= 0 ? alternatives(line, open)?.find(endsSwedish) : undefined;
      if (hit) at(`\\b efter en grupp där ”${hit.slice(-20)}” slutar på å, ä eller ö`);
    }
  });
  return found;
}

test("no rule relies on \\b beside a word that starts or ends with å, ä or ö", () => {
  assert.ok(files.length > 40, "the rule files were found");
  assert.deepEqual(files.flatMap(problemsIn), []);
});

test("the check itself sees the three ways the edge goes wrong", () => {
  assert.deepEqual(alternatives("x\\b(väntar|öppna|går ut)\\b", 3), ["väntar", "öppna", "går ut"]);
  assert.equal(startsSwedish("öppna"), true);
  assert.equal(startsSwedish("?:åtgärd"), true);
  assert.equal(endsSwedish("utgå"), true);
  assert.equal(startsSwedish("väntar"), false);
});

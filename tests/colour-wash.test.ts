import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyPreferencesPatch, defaultPreferences, mergePreferences, preferencesSchema } from "../lib/kfid/preferences";
import { contrastRatio } from "../lib/theme";
import { pageToneColor, panelAreaColor } from "../lib/workflow/panel-area";

// Färgtoning (2026-12-14, components/colour-wash.css): Workflow blue glides into the area's icon colour in the top bar and
// Översikt's hero (only these two since 2026-12-15); a switch under Mina inställningar › Utseende.
const wash = readFileSync("components/colour-wash.css", "utf8");
const rules = wash.replace(/\/\*[\s\S]*?\*\//g, "");
const css = readFileSync("app/globals.css", "utf8");

test("it is on from the start, saved per person, and an unknown value reads as on", () => {
  assert.equal(defaultPreferences.colourWash, true);
  assert.equal(mergePreferences({ theme: "dark" }, { colourWash: false }).colourWash, false);
  assert.equal(mergePreferences({ colourWash: false }, { textScale: "110" }).colourWash, false, "another choice leaves it");
  assert.equal(applyPreferencesPatch(defaultPreferences, { colourWash: false }).theme, defaultPreferences.theme);
  assert.equal(preferencesSchema.parse({ colourWash: "maybe" }).colourWash, true);
});

test("off is the plain look: every rule stands under the attribute, on a screen with the person's own colours allowed", () => {
  assert.match(rules, /^\s*@media screen and \(forced-colors: none\) and \(not \(prefers-contrast: more\)\) \{\s*html\[data-colour-wash="on"\] \{/);
  assert.equal(rules.match(/^ {2}html/gm)?.length, 1, "one block");
  assert.match(rules.trimEnd(), /\n {2}\}\n\}$/);
  // The page's top row reads a variable only this file sets; without it the row is the card's own colour, as before.
  for (const [file, count] of [["app/globals.css", 2], ["components/list-split.css", 1]] as const)
    assert.equal(readFileSync(file, "utf8").split("var(--row-face, linear-gradient(var(--card), var(--card)))").length - 1, count, file);
  // The server writes the choice into <html>, so nothing is drawn twice.
  assert.match(readFileSync("app/layout.tsx", "utf8"), /"data-colour-wash": colourWash/);
});

test("it takes no room and moves nothing: only backgrounds, text colours and variables", () => {
  const properties = [...rules.matchAll(/(?:^|[;{])\s*(--[\w-]+|[a-z-]+)\s*:(?=\s)/g)].map((match) => match[1]!).filter((name) => !name.startsWith("--"));
  assert.ok(properties.length >= 8);
  for (const name of properties) assert.ok(["background", "background-image", "color"].includes(name), name);
  assert.doesNotMatch(rules, /url\(|animation|transition|filter/);
  assert.doesNotMatch(rules, /data-table|native-row|form-select|input|textarea/, "never a table, a row or a field");
});

const hex = (value: string) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
const mix = (first: string, share: number, second: string) => "#" + hex(first).map((channel, index) => Math.round(channel * share + hex(second)[index]! * (1 - share)).toString(16).padStart(2, "0")).join("");
const token = (block: string, name: string) => { const start = css.indexOf(`${block} {`); const found = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css.slice(start, css.indexOf("\n}", start))); assert.ok(found, `${name} in ${block}`); return found[1]!; };
const AREAS = ["work-order", "control", "risk", "round", "time", "customer", "project", "quote", "purchase", "instrument", "tools", "calendar", "maintenance"] as const;
const brand = (name: string) => new RegExp(`${name}: (#[0-9a-f]{6});`).exec(css)![1]!;
const DARK = 'html[data-theme="dark"]';

test("every text on it reads at least 4.5:1 where the colour is strongest, for every area in Ljust and Mörkt", () => {
  const navy = brand("--hintek-navy"), action = brand("--hintek-action");
  const low: string[] = [];
  const check = (what: string, text: string, surface: string) => { const ratio = contrastRatio(text, surface); if (ratio < 4.5) low.push(`${what} ${ratio.toFixed(2)}`); };
  for (const [theme, at] of [["Ljust", 0], ["Mörkt", 1]] as const) {
    // Light's --type-* tokens stand in the first :root block.
    const tones = [...AREAS.map((area) => [area, token(at ? DARK : ":root", `--type-${area}`)] as const), ["admin", action] as const];
    for (const [area, tone] of tones) {
      // The top bar (förslag I, 2026-12-15): navy into the area's colour, white text, in both themes; Sök and the calculator lie
      // a see-through navy over it (2026-12-15), their white text reads on it too.
      const bar = mix(tone, .86, navy);
      check(`${theme} ${area} top bar`, "#ffffff", bar);
      check(`${theme} ${area} top bar search`, "#ffffff", mix(navy, .45, bar));
      const hero = mix(tone, .82, navy);
      check(`${theme} ${area} hero title`, "#ffffff", hero);
      if (["project", "calendar", "quote", "customer"].includes(area)) check(`${theme} ${area} hero text`, mix("#ffffff", .9, hero), hero);
    }
  }
  assert.deepEqual(low, []);
});

test("Inställningar's band is Workflow Blue in both themes; every other page has its icon's own colour", () => {
  assert.equal(pageToneColor("admin"), "var(--hintek-action)");
  for (const area of AREAS) assert.equal(pageToneColor(area), panelAreaColor(area));
});

test("the cards' title rows (förslag L): a faint wash that fades out, the title and its grey text still read 4.5:1 at the icon", () => {
  assert.match(rules, /\.card-head \{\s*background: linear-gradient\(90deg, color-mix\(in srgb, var\(--wash-tone[^;]*\) 16%, var\(--card\)\), var\(--card-head\) 65%\);/);
  assert.match(rules, /\[data-theme="dark"\][^{]*\.card-head \{\s*background: linear-gradient\(90deg, color-mix\(in srgb, var\(--wash-tone[^;]*\) 28%, var\(--card\)\), var\(--card-head\) 65%\);/);
  const light = ':root:not([data-theme="dark"])';
  const pick = (blocks: string[], name: string) => { for (const block of blocks) { try { return token(block, name); } catch { /* the next block */ } } assert.fail(name); };
  const low: string[] = [];
  for (const [theme, blocks, share] of [["Ljust", [light, ":root"], .16], ["Mörkt", [DARK], .28]] as const) {
    const card = pick([...blocks], "--card"), text = pick([...blocks], "--foreground"), muted = pick([...blocks], "--muted-foreground");
    for (const area of AREAS) {
      const surface = mix(token(theme === "Mörkt" ? DARK : ":root", `--type-${area}`), share, card);
      for (const [what, colour] of [["title", text], ["grey text", muted]] as const) {
        const ratio = contrastRatio(colour, surface);
        if (ratio < 4.5) low.push(`${theme} ${area} ${what} ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(low, []);
});

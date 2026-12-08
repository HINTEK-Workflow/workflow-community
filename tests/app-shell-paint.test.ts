import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// Ärende #49 (2026-12-08, the demo in a phone's width): the page stood empty under its top bar although it was there and could be
// pressed, the tab bar let the rows show through, and the sheets' × was not seen. These are the rules in the source; the pictures
// are checked in tests/mobile-app-feel.browser.cjs (with the browser's animation clock stopped).
const css = readFileSync(path.join(__dirname, "..", "app", "globals.css"), "utf8");
const SCREENS = ":is(.native-page, .native-screen, .workspace-main > .page-header)";
const rulesFor = (pattern: RegExp) => css.split("\n").filter((line) => pattern.test(line));

test("a screen comes in only while the screen-change mark stands, and lists no transition without it", () => {
  // Every rule that gives a screen a transition or a starting style is bound to the mark on <html>.
  const moving = rulesFor(new RegExp(`${SCREENS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^{]*\\{[^}]*(transition|opacity: 0)`));
  assert.ok(moving.length >= 3, "the screen change is still there");
  for (const line of moving) assert.match(line, /data-screen-change/, `bound to the mark: ${line.trim()}`);
  // Without the mark the screens list no transition at all, so a fade the browser never ran is ended when the mark goes.
  assert.match(css, /html\[data-native="1"\]:not\(\[data-screen-change\]\) :is\(\.native-page, \.native-screen, \.workspace-main > \.page-header\) \{ transition-property: none; \}/);
});

test("the tab bar is solid, never glass", () => {
  for (const line of rulesFor(/native-tab-bar[^{]*\{/)) {
    assert.doesNotMatch(line, /backdrop-filter:\s*(saturate|blur)/, `no glass: ${line.trim().slice(0, 120)}`);
    assert.doesNotMatch(line, /background:\s*color-mix\(in srgb, var\(--card\) \d+%, transparent\)/, `no see-through background: ${line.trim().slice(0, 120)}`);
  }
});

test("the sheets' × is drawn in the text colour", () => {
  const rule = css.slice(css.indexOf(".native-sheet-close {"), css.indexOf("}", css.indexOf(".native-sheet-close {")));
  assert.match(rule, /color:\s*var\(--foreground\)/);
  const icon = css.slice(css.indexOf(".native-sheet-close svg {"), css.indexOf("}", css.indexOf(".native-sheet-close svg {")));
  assert.match(icon, /stroke:\s*currentColor/);
  assert.match(icon, /width:\s*1\.25rem/);
});

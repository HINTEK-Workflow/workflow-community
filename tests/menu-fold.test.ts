import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("The main menu folds in sideways to its icons on a computer; its rows and groups are the ones it has today (beslut 2026-12-11)", () => {
  const shell = read("components/app-shell.tsx");
  const fold = read("components/menu-fold.tsx");
  const css = read("app/globals.css");
  // The button stands in the menu's top row, and only for a signed-in person.
  assert.match(shell, /<WorkflowBrand branding=\{branding\} \/>\s+\{\/\*[^*]*\*\/\}\s+\{user \? <span className="workspace-menu-fold-slot ml-auto shrink-0"><FoldOwnerProvider ownerId=\{user\.id\}><MenuFold \/><\/FoldOwnerProvider><\/span> : null\}/);
  // The shared fold button and fold memory (this device, this person): no storage of its own, no request, no server setting.
  assert.match(fold, /const fold = useSideTreeFold\("menu"\);/);
  assert.match(fold, /labels=\{\{ fold: "Fäll in menyn", unfold: "Visa menyn" \}\} testId="menu-fold"/);
  assert.doesNotMatch(fold, /localStorage|sessionStorage|fetch\(|api\(/);
  // The state is said on <html>, and the stylesheet folds the one menu there is: nothing is drawn twice or left out.
  assert.match(fold, /if \(fold\.collapsed\) html\.dataset\.menu = "rail";\s+else delete html\.dataset\.menu;/);
  assert.doesNotMatch(shell, /data-menu=|menuFolded|collapsedMenu/, "the menu's rows are not drawn another way when folded");
  const rule = css.slice(css.indexOf(".workspace-menu-fold-slot { display: none; }"), css.indexOf("/* Popups scroll with a thin, quiet scrollbar too"));
  assert.match(rule, /@media \(min-width: 1024px\) \{/, "only on a computer: the drawer has no fold");
  assert.match(rule, /html\[data-menu="rail"\] \.workspace-aside \{ width: 3\.5rem; \}/);
  assert.match(rule, /html\[data-menu="rail"\] \.workspace-shell-pad \{ padding-left: 3\.5rem; \}/);
  assert.match(rule, /html\[data-menu="rail"\] \.workspace-aside \.workspace-menu-item > :not\(:first-child\) \{ display: none; \}/, "the icon alone");
  assert.doesNotMatch(rule, /\.workspace-menu-item \{[^}]*height/, "the rows keep their height, so their rhythm is the menu's own");
  assert.match(rule, /:is\(nav > p:first-child, \.workspace-menu-label\) \{ visibility: hidden;/, "the groups keep their room");
  assert.equal((css.match(/\[data-menu="rail"\]/g) ?? []).length, (rule.match(/\[data-menu="rail"\]/g) ?? []).length, "nothing about the fold outside the computer rule");
  // Every row is named for the eye when only its icon is drawn.
  assert.match(shell, /title=\{options\.title \?\? options\.label \?\? item\.label\}/);
  assert.match(shell, /data-testid="menu-logout" title=\{demo \? "Avsluta demon" : "Logga ut"\}/);
  // What stands against the menu follows its width.
  assert.match(css, /\.floating-nav\[data-placement="right"\]:has\(button\)::before \{ content: ""; position: fixed; z-index: -1; left: var\(--menu-w, 16rem\);/);
  assert.match(shell, /<div className="workspace-shell-pad lg:pl-64">/);
});

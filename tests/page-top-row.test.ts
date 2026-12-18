import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

/**
 * Sidans topprad på alla sidor (beslut 2026-12-11, "Alla sidor"; docs/ui-system.md "Sidans topprad"): the shared PageHeader is
 * one row under the top bar on a computer – as high as the row with the name at the top of the menu, its line across the page,
 * the heading never larger than that name. It is done once, in the shared stylesheet, for the shared header.
 */
test("every page's heading is one row under the top bar: the menu's row height, a line across, a heading no larger than the brand", () => {
  const css = read("app/globals.css");
  const start = css.indexOf("Sidans topprad på alla sidor");
  assert.ok(start > 0, "the rule is in the shared stylesheet");
  const block = css.slice(start, css.indexOf("The buttons alone (IconActionBar", start));
  assert.match(block, /@media \(min-width: 1024px\) \{/, "only where the menu stands beside the page");
  assert.equal((block.match(/html:not\(\[data-native\]\)/g) ?? []).length >= 4, true, "never in the app's look on a phone");
  // The heading: 18 px on every page of the shell, the brand is 20 px.
  assert.match(block, /html:not\(\[data-native\]\) \.workspace-main \.page-title \{ font-size: 1\.125rem; line-height: 1\.5rem; \}/);
  assert.match(css, /\.workflow-brand-text \{[^}]*font-size: 1\.25rem;/, "the name at the top of the menu is 20 px");
  // The row: as high as the top bar and the menu's top row, the heading and the buttons in it, the rest under it.
  assert.match(block, /& \.page-title \{ grid-column: 1; grid-row: 1; height: var\(--workspace-header-h\);/);
  assert.match(block, /& > \.page-actions, & > \.editor-header-row > \.editor-actions \{ grid-column: 2; grid-row: 1; flex-wrap: wrap; justify-content: flex-end;/, "buttons that do not fit wrap at the right");
  assert.match(block, /grid-template-columns: minmax\(min\(12rem, 50%, var\(--page-title-w, 12rem\)\), 1fr\) auto;/, "the heading keeps its room, never more than its name needs (2026-12-16)");
  assert.match(block, /& > \.page-header-title > :not\(\.page-title\), & > \.editor-header-row > \.editor-header-title > :not\(\.page-title\) \{ grid-column: 1 \/ -1; \}/, "the sentence and the facts under the row");
  // The band and its line across the whole page, directly under the top bar; the page's own room above is given to the row.
  assert.match(block, /\.workspace-shell-pad:has\(/);
  assert.match(block, /background-position: 0 calc\(2 \* var\(--workspace-header-h\) - 1px\), 0 var\(--workspace-header-h\);/);
  assert.match(block, /\.workspace-main:has\([\s\S]*?\) \{ padding-top: 0; \}/);
  // Only a heading that is the first thing on the page (Fasta platser): the chain starts after the breadcrumbs the shell draws first.
  assert.match(block, /\.workspace-main > \.workspace-breadcrumbs \+ \.page-header,/);
  assert.match(block, /\.workspace-breadcrumbs \+ \* > :first-child > :is\(\.page-header, \.editor-header\):first-child/);
  const shell = read("components/app-shell.tsx");
  assert.match(shell, /<ShellBreadcrumbs className="workspace-breadcrumbs -mt-2 mb-4 lg:hidden" reserve \/>/, "the breadcrumbs are the first thing in main");
  assert.match(shell, /workspace-sidebar-brand flex h-16 /, "the menu's top row is 4 rem, as --workspace-header-h");
  // The page skeleton's heading has the same classes, so nothing moves when the page arrives.
  assert.match(read("components/page-shell.tsx"), /<div className="page-header mb-5" aria-hidden="true"><div className="page-header-title"><div className="page-title">/);
});

/** Redigeringssidorna (beslut 2026-12-11): the editors, a form opened over another page and Skapa formulär have the same row, from the same rule. */
test("the editors and the pages opened over another page have the same top row", () => {
  const css = read("app/globals.css");
  const start = css.indexOf("Sidans topprad på alla sidor");
  const block = css.slice(start, css.indexOf("The buttons alone (IconActionBar", start));
  assert.match(block, /&\.page-header, & > \.editor-header-row \{ display: grid;/, "one rule draws both");
  // All three places (the page's room above, the band and the row itself) know a page opened over another one.
  assert.equal(block.match(/> \[data-page-takeover-root\]:not\(\[data-page-covered\]\) > \.page-header:first-child/g)?.length, 3);
  assert.equal(block.match(/> \[data-page-takeover-root\]:not\(\[data-page-covered\]\) > :first-child > \.editor-header:first-child/g)?.length, 3);
  assert.match(read("features/workflow/editor-header.tsx"), /<div className="editor-header-row flex /);
  assert.match(read("features/kfid/dialog-page.tsx"), /data-page-takeover-root=""/);
  // Skapa formulär uses the shared heading, and nothing is drawn before it.
  const builder = read("features/workflow/form-builder/index.tsx");
  assert.match(builder, /<PageHeader title=/);
  assert.doesNotMatch(builder, /<h1/);
  assert.ok(builder.indexOf("import-points-input") > builder.indexOf("<PageHeader"), "the hidden file fields stand last");
});

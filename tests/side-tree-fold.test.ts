import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListTree } from "lucide-react";
import { SideTreeFoldButton, SideTreeRail, useSideTreeFold } from "../components/side-tree-fold";

// Fäll ihop trädet i sidled (2026-12-05: "Jag vill även kunna minimera trädet i sidled"): the tree column beside Underhåll's
// content folds to a narrow rail and opens again; remembered per person and device (the fold memory, tests/fold-memory.test.ts).

function Probe({ foldKey }: { foldKey: string }) {
  const fold = useSideTreeFold(foldKey);
  return h("div", { "data-collapsed": String(fold.collapsed), "data-controls": fold.controls, "data-grid": fold.gridClass ?? "", "data-focus": String(fold.focus) });
}

test("the fold starts open, with an id for aria-controls and no column change, and never takes the focus on the first draw", () => {
  const html = renderToStaticMarkup(h(Probe, { foldKey: "maintenance.tree" }));
  assert.match(html, /data-collapsed="false"/, "nothing remembered: open");
  assert.match(html, /data-controls="side-tree-maintenance-tree"/, "a plain id from the key");
  assert.match(html, /data-grid=""/, "the explorer keeps its own columns");
  assert.match(html, /data-focus="false"/);
});

test("the button says what it does, points at the tree and is only drawn where there are two columns", () => {
  const open = renderToStaticMarkup(h(SideTreeFoldButton, { collapsed: false, controls: "side-tree-x", onToggle: () => undefined }));
  assert.match(open, /aria-label="Fäll ihop trädet åt sidan"/);
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /aria-controls="side-tree-x"/);
  assert.match(open, /hidden @\[44rem\]:inline-flex/, "one column has no side to fold to");
  const shut = renderToStaticMarkup(h(SideTreeFoldButton, { collapsed: true, controls: "side-tree-x", onToggle: () => undefined }));
  assert.match(shut, /aria-label="Fäll ut trädet"/);
  assert.match(shut, /aria-expanded="false"/);
});

test("the rail keeps the title and icon in two columns, and shows the whole tree as usual in one", () => {
  const html = renderToStaticMarkup(h(SideTreeRail, { title: "Platser och maskiner", icon: ListTree, controls: "side-tree-x", onToggle: () => undefined, children: h("nav", { id: "tree" }, "trädet") }));
  assert.match(html, /data-testid="side-tree-rail"/);
  assert.match(html, /hidden @\[44rem\]:flex/, "the rail only in two columns");
  assert.match(html, /Platser och maskiner/);
  assert.match(html, /\[writing-mode:vertical-rl\]/, "the title on its side");
  assert.match(html, /aria-label="Fäll ut trädet"/, "the same button opens it again");
  assert.match(html, /<div class="@\[44rem\]:hidden"><nav id="tree">trädet<\/nav><\/div>/, "one column: the tree as usual");
});

test("Underhåll uses the fold through the shared sub-menu (beslut 2026-12-11): the same fold memory, the button in the sub-menu's top row, the rail when folded", () => {
  const page = readFileSync("features/maintenance/maintenance-page.tsx", "utf8");
  assert.match(page, /<SubMenu title="Underhåll" name="trädet" label="Platser och maskiner" foldKey="maintenance\.tree"/, "the tree's own fold key, so a remembered fold is kept");
  assert.match(page, /fold: "side-tree-fold", unfold: "side-tree-unfold"[^}]*rail: "side-tree-rail"/, "the test ids the tree had");
  assert.doesNotMatch(page, /place-explorer|SideTreeRail|treeFold/, "no explorer grid of its own any more");
  const menu = readFileSync("components/sub-menu.tsx", "utf8");
  assert.match(menu, /const fold = useSideTreeFold\(foldKey\)/);
  assert.match(menu, /<SideTreeFoldButton collapsed=\{false\} controls=\{fold\.controls\}/);
  // The folded grid sits in the same container query as the explorer's two columns (app/globals.css).
  assert.match(readFileSync("app/globals.css", "utf8"), /@container \(min-width: 44rem\) \{\s*\/\*[^*]*\*\/\s*\.place-explorer \{ grid-template-columns/);
  assert.match(readFileSync("components/side-tree-fold.tsx", "utf8"), /gridClass: collapsed \? "@\[44rem\]:grid-cols-\[3\.25rem_minmax\(0,1fr\)\]!" : undefined/);
});

test("folded, the rail keeps the tree's icons (2026-12-07): each row an icon button named after it, draggable onto a map", async () => {
  const html = renderToStaticMarkup(h(SideTreeRail, { title: "Platser och maskiner", icon: ListTree, controls: "side-tree-x", onToggle: () => undefined, rail: h("ul", { id: "icons" }, "ikoner"), children: h("nav", { id: "tree" }, "trädet") }));
  assert.match(html, /data-testid="side-tree-rail-icons"[^>]*><ul id="icons">ikoner<\/ul>/, "the icons under the button");
  assert.doesNotMatch(html, /writing-mode:vertical-rl/, "no turned title when the icons are there");
  const { PlaceTreeView } = await import("../features/workflow/place-tree");
  const row = { id: "p1", parentId: null, name: "Hall 2", customerId: "", address: "", postalCode: "", city: "", description: "", isActive: true };
  const rail = renderToStaticMarkup(h(PlaceTreeView, { places: [row], open: new Set<string>(), onToggle: () => undefined, onOpen: () => undefined, selected: "p1", rail: true,
    drag: { canDrag: () => true, start: () => undefined, end: () => undefined, active: () => false, verdict: () => "ok" as const, drop: () => undefined } }));
  assert.match(rail, /class="place-tree place-tree-rail"/);
  assert.match(rail, /aria-label="Hall 2"[^>]*title="Hall 2"[^>]*data-selected=""[^>]*draggable="true"/);
  assert.doesNotMatch(rail, /place-name/, "no text, only the icon");
  const page = readFileSync("features/maintenance/maintenance-page.tsx", "utf8");
  assert.match(page, /data-testid="side-tree-rail-icons">\{railTree\}<\/div>/, "the same rows as icons in the folded sub-menu");
  assert.match(page, /railMark/, "with the status dot of what is wrong on the row or under it");
  const marked = renderToStaticMarkup(h(PlaceTreeView, { places: [row], open: new Set<string>(), onToggle: () => undefined, onOpen: () => undefined, rail: true, railMark: () => "danger" as const }));
  assert.match(marked, /class="place-rail-mark" data-tone="danger" data-testid="place-rail-mark" aria-hidden="true"/);
  assert.match(page, /\[MAP_NODE_MIME\.part\]: JSON\.stringify/, "a machine dragged from the tree carries itself for the map");
});

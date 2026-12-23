/* eslint-disable react/no-children-prop -- the list takes its rows as a function of the grip. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SortableItem, SortableRows } from "@/components/sortable-list";

/** Rader att dra i en ram (2026-12-21: "Själva tidtyperna har suddiga linjer"): components/sortable-list.tsx, SortableRows. */
test("the frame holds the rows only: dnd-kit's texts for screen readers stand outside it", () => {
  const html = renderToStaticMarkup(createElement(SortableRows, { id: "rows", testId: "rows", items: ["a", "b"], name: (key: string) => key, onMove: () => {},
    children: ["a", "b"].map((id) => createElement(SortableItem, { key: id, id, children: () => id })) }));
  const list = /<ul class="sortable-rows" data-testid="rows">(.*?)<\/ul>/.exec(html)?.[1] ?? "";
  assert.equal(list.match(/<li/g)?.length, 2);
  assert.doesNotMatch(list, /<div/, "an element after the last row would give it a line of its own beside the frame's");
});

test("no list to drag draws its own frame with divide-y", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : path.endsWith(".tsx") ? [path] : []; });
  // The Community export has no ee/.
  const roots = ["components", "features", "ee"].filter((root) => { try { return statSync(root).isDirectory(); } catch { return false; } });
  const own = roots.flatMap(files).filter((path) => /<[uo]l className="[^"]*divide-y[^"]*"[^>]*>\s*<SortableList\b/.test(readFileSync(path, "utf8")));
  assert.deepEqual(own, [], "use SortableRows");
});

test("every row has a line over and under it, one pixel over its neighbour's, and the frame cuts the corners", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.sortable-rows \{ overflow: clip; border: 1px solid var\(--border\);/);
  assert.match(css, /\.sortable-rows > li \{ margin-block-start: -1px; border-block: 1px solid var\(--border\); \}/);
  assert.match(css, /\.sortable-rows > li\[data-dragging\] \{ opacity: 1;/);
});

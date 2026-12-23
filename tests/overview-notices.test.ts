import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OverviewNotices } from "../features/overview/overview-notices";

// Översikt, arbetet först (2026-12-21): one slim row for the guide and the update, with everything inside it.
const noop = () => undefined;
const draw = (setup: boolean, version: string | null) => renderToStaticMarkup(createElement(OverviewNotices, {
  setup: setup ? { onLater: noop } : null, release: version ? { version, onSeen: noop } : null,
}));
const summaryText = (html: string) => (/<summary[^>]*>(.*?)<\/summary>/.exec(html)?.[1] ?? "").replace(/<[^>]+>/g, "");

test("the guide and the update share one folded row that names both", () => {
  const html = draw(true, "9.9.9");
  assert.equal(html.match(/<details/g)?.length, 1);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.equal(summaryText(html), "Ställ in Workflow · Nytt i version 9.9.9");
});

test("everything the two boxes offered is in the opened row", () => {
  const html = draw(true, "9.9.9");
  for (const part of ['href="/?view=setup"', "Starta guiden", "Inte nu", 'href="/?view=help#nytt"', "Se vad som är nytt", 'aria-label="Stäng"', "Bara avtalet måste godkännas"]) assert.ok(html.includes(part), part);
});

test("one of them alone names only itself, and without either there is no row", () => {
  assert.equal(summaryText(draw(true, null)), "Ställ in Workflow");
  assert.equal(summaryText(draw(false, "9.9.9")), "Nytt i version 9.9.9");
  assert.doesNotMatch(draw(false, "9.9.9"), /setup-banner/);
  assert.equal(draw(false, null), "");
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ImageMap } from "../lib/maintenance/image-map";
import {
  handoverSteps, HANDOVER_STEPS, hrefWithoutWindow, isWindowToken, MAP_WINDOW_PARAM, newWindowToken, readWindowMessage, stepsAfterReturn, windowChannelName, windowHref,
} from "../lib/maintenance/map-window";

// Ritytan i ett eget fönster (2026-12-10): the address of the window, what the page and the window say to each other, and
// what happens to Ångra when the drawing comes back. No database and no browser.

const map = (label = ""): ImageMap => ({ background: { kind: "plan" }, aspect: 1.6, elements: label ? [{ id: "b", type: "button", label, x: 50, y: 50, target: null }] : [], plan: null });

test("the window's address is the page's own with a token; without it the page is the ordinary one", () => {
  let turn = 0;
  const token = newWindowToken(() => [0.1, 0.5, 0.99][turn++ % 3]);
  assert.equal(token.length, 20);
  assert.ok(isWindowToken(token));
  assert.notEqual(newWindowToken(), newWindowToken(), "a new one every time");
  const href = windowHref("/sv/app", "?view=maintenance&part=p1", token, { flik: "bildkarta" });
  assert.equal(href, `/sv/app?view=maintenance&part=p1&flik=bildkarta&${MAP_WINDOW_PARAM}=${token}`);
  assert.equal(windowHref("/sv/app", "?view=maintenance&flik=bildkarta", token, { flik: "bildkarta" }), `/sv/app?view=maintenance&flik=bildkarta&${MAP_WINDOW_PARAM}=${token}`, "the tab is not said twice");
  assert.equal(hrefWithoutWindow("/sv/app", `?view=maintenance&part=p1&${MAP_WINDOW_PARAM}=${token}`), "/sv/app?view=maintenance&part=p1");
  assert.equal(hrefWithoutWindow("/sv/app", `?${MAP_WINDOW_PARAM}=${token}`), "/sv/app");
  assert.equal(windowChannelName(token), `workflow-bildkarta-${token}`);
});

test("a token is only letters and digits: nothing else names a channel", () => {
  for (const wrong of [null, undefined, "", "short", "has space in it 123", "../../etc/passwd", "a".repeat(41), 12345678, "ABCDEFGHIJ"]) assert.equal(isWindowToken(wrong), false, String(wrong));
  assert.ok(isWindowToken("abc123def456"));
});

test("only the protocol's own messages are read, and a drawing must be shaped as one", () => {
  assert.deepEqual(readWindowMessage({ type: "hello" }), { type: "hello" });
  assert.deepEqual(readWindowMessage({ type: "return", extra: 1 }), { type: "return" });
  assert.deepEqual(readWindowMessage({ type: "gone" }), { type: "gone" });
  assert.deepEqual(readWindowMessage({ type: "start", map: map(), floor: "plan-1", past: [null, map("a")], future: [] }), { type: "start", map: map(), floor: "plan-1", past: [null, map("a")], future: [] });
  assert.deepEqual(readWindowMessage({ type: "draft", map: map("x"), floor: "f-2" }), { type: "draft", map: map("x"), floor: "f-2" });
  assert.deepEqual(readWindowMessage({ type: "saved", map: map() }), { type: "saved", map: map() });
  for (const wrong of [null, "hello", 7, [], {}, { type: "other" }, { type: "start", map: map(), floor: "plan-1" }, { type: "start", map: { elements: [] }, floor: "plan-1", past: [], future: [] },
    { type: "draft", map: map() }, { type: "draft", map: { ...map(), elements: "none" }, floor: "plan-1" }, { type: "draft", map: { ...map(), aspect: Number.NaN }, floor: "plan-1" },
    { type: "saved" }, { type: "bye" }, { type: "bye", reason: "because" }, { type: "start", map: map(), floor: "plan-1", past: ["x"], future: [] }]) assert.equal(readWindowMessage(wrong), null, JSON.stringify(wrong));
});

test("bye: with the drawing and its steps, or without (the page then uses the latest step it was sent)", () => {
  assert.deepEqual(readWindowMessage({ type: "bye", reason: "return", map: map("x"), floor: "plan-1", past: [map()], future: [] }), { type: "bye", reason: "return", map: map("x"), floor: "plan-1", past: [map()], future: [] });
  assert.deepEqual(readWindowMessage({ type: "bye", reason: "closed", map: null, floor: null, past: null, future: null }), { type: "bye", reason: "closed", map: null, floor: null, past: null, future: null });
  assert.deepEqual(readWindowMessage({ type: "bye", reason: "ended" }), { type: "bye", reason: "ended", map: null, floor: null, past: null, future: null });
  // Steps without a drawing, or steps that are not drawings, are left out.
  assert.deepEqual(readWindowMessage({ type: "bye", reason: "closed", map: "broken", past: [map()], future: [] }), { type: "bye", reason: "closed", map: null, floor: null, past: null, future: null });
  assert.deepEqual(readWindowMessage({ type: "bye", reason: "return", map: map(), floor: 3, past: "none", future: [map()] }), { type: "bye", reason: "return", map: map(), floor: null, past: null, future: [map()] });
});

test("Ångra follows the drawing: the latest steps go to the window, and come back – or one step leads back to how it was", () => {
  const many = Array.from({ length: HANDOVER_STEPS + 12 }, (_, index) => map(String(index)));
  assert.equal(handoverSteps(many).length, HANDOVER_STEPS);
  assert.deepEqual(handoverSteps(many).at(-1), map(String(HANDOVER_STEPS + 11)), "past: the latest are last");
  assert.deepEqual(handoverSteps(many, false)[0], map("0"), "future: the nearest are first");
  const before = { map: map("left"), past: [map("older")] };
  // The window sent its steps: they are the steps.
  assert.deepEqual(stepsAfterReturn(before, { past: [map("older"), map("left")], future: [map("redo")] }, map("new")), { past: [map("older"), map("left")], future: [map("redo")] });
  // The window closed without a word and the drawing had changed: one Ångra leads back to how it was when it left.
  assert.deepEqual(stepsAfterReturn(before, { past: null, future: null }, map("new")), { past: [map("older"), map("left")], future: [] });
  // Nothing had changed: the steps are as they were.
  assert.deepEqual(stepsAfterReturn(before, { past: null, future: null }, map("left")), { past: [map("older")], future: [] });
});

test("the window is the same page and the same API: no route and no server call of its own", () => {
  const hook = readFileSync("features/maintenance/image-map/use-surface-window.ts", "utf8");
  assert.doesNotMatch(hook, /fetch\(|\/api\//, "the two windows only talk to each other");
  assert.match(hook, /window\.open\(windowHref\(window\.location\.pathname, window\.location\.search, token, also\)/, "the page's own address");
  assert.match(hook, /readWindowMessage\(event\.data\)/, "nothing from the channel is taken on trust");
  const tab = readFileSync("features/maintenance/image-map/image-map-tab.tsx", "utf8");
  assert.match(tab, /await imageMapSave\(owner, saved\?\.version \?\? null, draft\.map\)/, "Spara in the window is the page's Spara");
  assert.match(tab, /useUnsavedGuard\(dirty && !away && \(!inWindow \|\| windowState === "alone"\), confirm\)/, "a window on its own asks before what is not saved is lost");
});

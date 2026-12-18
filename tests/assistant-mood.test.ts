import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { ASSISTANT_OUTCOME_MS, assistantMood } from "../lib/ai/assistant-mood";

const read = (path: string) => readFileSync(path, "utf8");

// The figure in the chat's header (2026-12-11): it follows the chat – waits, thinks, answers, and shows for a moment how
// the question ended.
test("the figure's mood follows the chat: a question on its way comes first, then how it ended, else it waits", () => {
  assert.equal(assistantMood({ sending: false, streaming: false, outcome: null }), "idle");
  assert.equal(assistantMood({ sending: true, streaming: false, outcome: null }), "thinking");
  assert.equal(assistantMood({ sending: true, streaming: true, outcome: null }), "answering");
  assert.equal(assistantMood({ sending: false, streaming: false, outcome: "answered" }), "done");
  assert.equal(assistantMood({ sending: false, streaming: false, outcome: "failed" }), "failed");
  // A new question while the last one's moment is still shown: the new question wins.
  assert.equal(assistantMood({ sending: true, streaming: false, outcome: "failed" }), "thinking");
  assert.equal(assistantMood({ sending: true, streaming: true, outcome: "answered" }), "answering");
  // A stream that has ended without a question on its way (the thread still holds the last written text) is no answer in progress.
  assert.equal(assistantMood({ sending: false, streaming: true, outcome: null }), "idle");
  assert.ok(ASSISTANT_OUTCOME_MS.failed > ASSISTANT_OUTCOME_MS.answered, "a failure is shown longer than an answer");
  assert.ok(ASSISTANT_OUTCOME_MS.answered >= 1500 && ASSISTANT_OUTCOME_MS.failed <= 6000, "a moment, not a state");
});

test("the chat panel draws the operator's figure in the header and keeps the neutral mark without one", () => {
  const panel = read("features/ai/assistant-panel.tsx");
  assert.match(panel, /const Figure = clientExtensions\.AssistantFigure \?\? null;/, "the figure is a client extension");
  assert.match(panel, /assistantMood\(\{ sending, streaming: messages\.some\(\(message\) => message\.streaming\), outcome \}\)/, "the mood is read from the chat's own state");
  assert.match(panel, /if \(!stopped\) setOutcome\("failed"\);/, "a stopped answer is no failure");
  assert.match(panel, /setOutcome\("answered"\);/);
  assert.match(panel, /Figure \? <Figure mood=\{mood\} \/> : <Sparkles className="size-4" aria-hidden="true" \/>/, "without a figure the header keeps the neutral mark");
  // The empty conversation has no mark of its own any more (the figure stands in the header).
  const welcome = panel.slice(panel.indexOf("function Welcome("), panel.indexOf("function MessageBubble("));
  assert.ok(welcome.length > 100, "Welcome is found");
  assert.doesNotMatch(welcome, /<Sparkles/, "no icon in the middle of the empty conversation");
  // The core never names the operator's figure in what the person reads; the name comes with the extension.
  assert.doesNotMatch(panel.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /HINTEGO/, "the name is the extension's");
  assert.match(read("lib/extensions/types.ts"), /AssistantFigure\?: ComponentType<\{ mood: AssistantMood; size\?: number; className\?: string \}> \| null;/);
  assert.match(read("lib/extensions/types.ts"), /assistantName\?: string \| null;/);
});

test("the figure itself is the operator's own: drawn in ee/, still under reduced motion", { skip: !existsSync("ee/ui/hintego.tsx") }, () => {
  const figure = read("ee/ui/hintego.tsx");
  assert.match(figure, /data-testid="assistant-figure"/);
  assert.match(figure, /data-mood=\{mood\}/);
  assert.match(figure, /aria-hidden="true"/, "decoration: the header's text names the assistant");
  for (const mood of ["idle", "thinking", "answering", "done", "failed"]) assert.match(figure, new RegExp(`\\b${mood}: \\{ ears: \\[`), `a pose for ${mood}`);
  assert.match(read("ee/client.tsx"), /AssistantFigure: Hintego,/);
  const css = read("app/globals.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.assistant-figure, \.assistant-figure \* \{ animation: none !important; transition: none !important; \} \}/, "nothing moves under reduced motion");
  // Waiting, only the eyes blink: no movement that repeats for nothing in a view used all day.
  const idle = css.split("\n").filter((line) => line.includes(".assistant-figure") && line.includes("animation:") && !/data-mood=|prefers-reduced-motion|@keyframes/.test(line));
  assert.deepEqual(idle.map((line) => line.trim().split(" {")[0]), [".assistant-figure-eye"], "only the blink runs while it waits");
});

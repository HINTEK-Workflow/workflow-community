import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import voice from "../features/demo/tour-voice.json";
import { tourVoiceFor, wordAt } from "../features/demo/tour-voice";

// Läs upp i demons Rundtur (2026-11-30): one sound per step, with a time for every word of the step's own text.

test("every tour step has its sound, and the sound says the step's text word for word", () => {
  const app = readFileSync("features/demo/demo-app.tsx", "utf8");
  const texts = [...app.slice(app.indexOf("export const DEMO_TOUR")).matchAll(/text: "([^"]+)"/g)].slice(0, 7).map((match) => match[1]);
  assert.equal(texts.length, 7);
  assert.equal(voice.steps.length, texts.length, "one sound per step");
  voice.steps.forEach((step, index) => {
    assert.equal(step.text, texts[index], `step ${index + 1}: a changed text needs its sound made again (Filmer\\rundtur-rost-2026-11-30)`);
    assert.equal(step.words.length, step.text.split(/\s+/).length, `step ${index + 1}: one time per word`);
    step.words.forEach((word, at) => {
      assert.equal(word.w, step.text.split(/\s+/)[at]);
      assert.ok(word.start <= word.end && word.end <= step.duration + 0.01, `step ${index + 1}, word ${at + 1} within the sound`);
      if (at) assert.ok(word.start >= step.words[at - 1].start, `step ${index + 1}: the times rise`);
    });
    assert.match(step.src, /^\/landing\/demo-tour\/steg-\d\.mp3$/, "served from our own server among the landing files");
    // public/landing is Cloud's own (left out of the Community edition, community/export.mjs): there Läs upp turns itself off when
    // the sound cannot be played (tour-voice.ts).
    if (existsSync("public/landing")) assert.ok(existsSync(`public${step.src}`), `${step.src} exists`);
    assert.ok(tourVoiceFor(index, texts[index]), `step ${index + 1} is read`);
  });
});

test("a step whose text differs from its sound is not read, and the marked word is the last one started", () => {
  assert.equal(tourVoiceFor(0, "En annan text."), null);
  assert.equal(tourVoiceFor(null, null), null);
  assert.equal(tourVoiceFor(99, "x"), null);
  const words = [{ start: 0.1, end: 0.5 }, { start: 0.6, end: 1 }, { start: 1.4, end: 2 }];
  assert.equal(wordAt(words, 0), -1);
  assert.equal(wordAt(words, 0.3), 0);
  assert.equal(wordAt(words, 1.2), 1, "a pause keeps the word before it marked");
  assert.equal(wordAt(words, 5), 2);
});

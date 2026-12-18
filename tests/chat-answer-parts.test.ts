// Etapp 3d (#62, 2026-12-09): the answer's "Förslag:" line becomes chips, never text, and Kopiera copies the answer without it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { splitFollowUps } from "../lib/ai/follow-ups";
import { toolStepText } from "../lib/ai/assistant-tools";

test("the last line Förslag: becomes up to three follow-up questions; the answer keeps the rest", () => {
  assert.deepEqual(splitFollowUps("Tre arbetsordrar är försenade.\n\nFörslag: Vilka är försenade? | Visa per kund | Boka in dem"), { body: "Tre arbetsordrar är försenade.", followUps: ["Vilka är försenade?", "Visa per kund", "Boka in dem"] });
  assert.deepEqual(splitFollowUps("**Förslag:** Visa per kund | x | En till | En fjärde").followUps, ["Visa per kund", "En till", "En fjärde"], "too short ones are left out, at most three");
  assert.deepEqual(splitFollowUps("Förslag på åtgärd: byt pumpen.\nKlart."), { body: "Förslag på åtgärd: byt pumpen.\nKlart.", followUps: [] }, "only the last line, and only the Förslag: form");
});

test("the thinking line says what Workflow AI is doing, in words, never an id", () => {
  assert.equal(toolStepText("search"), "Söker i Workflow");
  assert.equal(toolStepText("get_project"), "Hämtar projekt");
  assert.equal(toolStepText("propose_action"), "Tar fram ett förslag");
  assert.equal(toolStepText("nope"), "Hämtar uppgifter");
});

test("a file dropped on the chat: a photo is taken as with Bild; another file, a too large one or images off get a plain reason", async () => {
  const { droppedImageRefusal, DROP_NOT_IMAGE, IMAGE_TOO_LARGE } = await import("../lib/ai/chat-media");
  const on = { ready: true, reason: null };
  assert.equal(droppedImageRefusal({ type: "image/png", size: 200_000 }, on), null);
  assert.equal(droppedImageRefusal({ type: "application/pdf", size: 200_000 }, on), DROP_NOT_IMAGE);
  assert.equal(droppedImageRefusal({ type: "image/jpeg", size: 20_000_000 }, on), IMAGE_TOO_LARGE);
  assert.equal(droppedImageRefusal({ type: "image/png", size: 1 }, { ready: false, reason: "Bilder i chatten fungerar inte ännu med företagets egen AI-nyckel." }), "Bilder i chatten fungerar inte ännu med företagets egen AI-nyckel.");
});

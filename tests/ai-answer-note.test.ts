import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AI_ANSWER_NOTE } from "../lib/ai/assistant-name";

// Produktansvar 2027, #83 A2 (2026-12-17): every AI chat says before the first question that AI can answer wrongly.
test("the app's AI chat shows the shared note in its empty window", () => {
  assert.match(AI_ANSWER_NOTE, /^AI kan svara fel\./);
  assert.match(AI_ANSWER_NOTE, /behörig person\.$/);
  const panel = readFileSync(join(process.cwd(), "features/ai/assistant-panel.tsx"), "utf8");
  assert.match(panel, /data-testid="assistant-answer-note">\{AI_ANSWER_NOTE\}/, "the panel draws the shared text, not a copy");
});

// The start page is in ee/: not in the core or Community.
test("the visitors' chat on the start page says it in its greeting", { skip: !existsSync("ee/landing/ui/visitor-chat.tsx") }, () => {
  const visitor = readFileSync(join(process.cwd(), "ee/landing/ui/visitor-chat.tsx"), "utf8");
  assert.match(visitor, /en AI som kan svara fel/);
});

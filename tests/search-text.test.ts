import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Ärende #49.4: a list whose search was emptied kept the rows of the old search until Mina / Alla was changed. The lists read the
// searched text through one hook (components/use-search-text.ts), in which an emptied field counts at once.

const LISTS = [
  "features/workflow/task-work-list.tsx", "features/kfid/workflow-projects.tsx", "features/workflow/place-register.tsx",
  "features/workflow/report-archive.tsx", "features/documents/documents-page.tsx", "features/news/news-page.tsx",
];

test("the lists' searches go through useSearchText, not a timer of their own", () => {
  for (const file of LISTS) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /useSearchText\(/, file);
    assert.doesNotMatch(source, /setTimeout\(\(\) => set\w*\(\w+\.trim\(\)\)/, file);
  }
});

test("an emptied search counts at once; a typed one waits for the pause", () => {
  const source = readFileSync("components/use-search-text.ts", "utf8");
  assert.match(source, /text \? delayMs : 0/);
  assert.match(source, /return text \? search : ""/);
});

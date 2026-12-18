import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HELP_ARCHIVE_KEY, helpAnchor, helpHref } from "../lib/help/help-address";
import { searchReleaseNotes } from "../lib/help/release-archive";
import { helpCorpus } from "../lib/help/search-help";
import { HELP_GROUPS } from "../features/workflow/native-help";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("every row of the table of contents has its chapter on the help page", () => {
  const source = read("features/kfid/workspace.tsx") + read("features/workflow/workflow-guide.tsx") + read("lib/help/guide-steps.ts");
  for (const { key } of HELP_GROUPS.flatMap((group) => group.rows)) {
    const drawn = source.includes(`chapter="${key}"`) || source.includes(`key: "${key}"`) || (key === "egen-ai" && source.includes("chapter={OWN_AI_GUIDE_KEY}")) || (key === HELP_ARCHIVE_KEY && source.includes("chapter={HELP_ARCHIVE_KEY}"));
    assert.ok(drawn, key);
  }
  assert.equal(helpAnchor("nytt"), "nytt", "the notice after an update links to #nytt");
  assert.equal(helpAnchor("ai"), "hjalp-ai", "Arbetssätt links to #hjalp-ai");
  assert.equal(helpHref("tid"), "/?view=help&step=tid");
});

test("the help search leads to the running version's news, and for older ones to Tidigare versioner", () => {
  const releases = helpCorpus().filter((doc) => doc.source === "release");
  const newest = releases[0].title;
  for (const doc of releases) assert.equal(doc.href, helpHref(doc.title === newest ? "nytt" : HELP_ARCHIVE_KEY), doc.title);
});

test("Tidigare versioner is searched by number, day and words", () => {
  const notes = [{ version: "0.9.2", date: "2026-03-02", summary: "Kalendern", items: ["Du kan flytta en aktivitet."] }, { version: "0.9.1", date: "2026-02-01", summary: "Tid", items: ["Rast räknas av."] }];
  const day = (note: { date: string }) => (note.date === "2026-03-02" ? "2 mars 2026" : "1 februari 2026");
  const found = (query: string) => searchReleaseNotes(notes, query, day).map((note) => note.version);
  assert.deepEqual(found(" "), ["0.9.2", "0.9.1"]);
  assert.deepEqual(found("0.9.1"), ["0.9.1"]);
  assert.deepEqual(found("MARS flytta"), ["0.9.2"]);
  assert.deepEqual(found("finns inte"), []);
});

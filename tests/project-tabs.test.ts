import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PROJECT_TABS, PROJECT_TARGET_TAB, projectTabHref, projectTabOf, projectTabsFor } from "../lib/workflow/project-tabs";
import { projectFlow } from "../lib/workflow/task-flow";

const all = { time: true, materials: true, quotes: true, invoicing: true };
const none = { time: false, materials: false, quotes: false, invoicing: false };

test("an open project offers only the parts the person may read and that have something to show", () => {
  assert.deepEqual(projectTabsFor(all), [...PROJECT_TABS]);
  assert.deepEqual(projectTabsFor(none), ["oversikt", "jobb", "planering", "logg"]);
  assert.deepEqual(projectTabsFor({ ...none, materials: true }), ["oversikt", "jobb", "planering", "tid", "logg"]);
  assert.deepEqual(projectTabsFor({ ...none, invoicing: true }), ["oversikt", "jobb", "planering", "ekonomi", "logg"]);
});

test("each part has its address; Översikt is the project's plain one; the phone's screens land on the part that holds them", () => {
  assert.equal(projectTabHref("p 1"), "/?view=project&projectId=p%201");
  assert.equal(projectTabHref("p1", "logg"), "/?view=project&projectId=p1&tab=logg");
  const offered = projectTabsFor(all);
  assert.equal(projectTabOf({}, offered), "oversikt");
  for (const tab of PROJECT_TABS) assert.equal(projectTabOf({ tab }, offered), tab);
  assert.equal(projectTabOf({ tab: "annat" }, offered), "oversikt");
  assert.equal(projectTabOf({ tab: "ekonomi" }, projectTabsFor(none)), "oversikt", "a part the person is not offered");
  assert.equal(projectTabOf({ step: "kommentarer" }, offered), "logg");
  assert.equal(projectTabOf({ step: "tidplan" }, offered), "planering");
  assert.equal(projectTabOf({ step: "constructor" }, offered), "oversikt");
  assert.equal(projectTabOf({ tab: "jobb", step: "historik" }, offered), "jobb");
});

test("every place the project's flow leads to stands in a known part", () => {
  const flows = [projectFlow({ closed: false, archived: false, taskCount: 0, startedCount: 0, completedCount: 0 }), projectFlow({ closed: false, archived: false, taskCount: 1, startedCount: 1, completedCount: 1 })];
  for (const step of flows.flatMap((flow) => flow.steps)) if (step.target) assert.ok(PROJECT_TARGET_TAB[step.target], step.target);
});

test("the project page is drawn in parts with the shared tab row, and the phone's app view without it", () => {
  const parts = readFileSync("features/workflow/project-parts.tsx", "utf8");
  assert.match(parts, /if \(native\) return <>\{PROJECT_TABS\.map/);
  assert.match(parts, /<InPageTabs label="Projektets delar"/);
  const hook = readFileSync("lib/workflow/use-page-parts.ts", "utf8");
  assert.match(hook, /await confirmLeave\(\)/, "unsaved changes are asked about before another part opens");
  assert.match(hook, /router\.push\(hrefOf\(next\), \{ scroll: false \}\)/);
  const page = readFileSync("features/kfid/workflow-projects.tsx", "utf8");
  for (const tab of PROJECT_TABS) assert.match(page, new RegExp(`\\n        ${tab}: <>`), tab);
});

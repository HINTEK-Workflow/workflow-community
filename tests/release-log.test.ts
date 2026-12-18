import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Driftloggen (produktansvar 2027, #83 A3, 2026-12-17): the release script writes one line per release.
// The release scripts are Workflow's own: a copy without them (the Community export) or without git skips these.
const present = existsSync("scripts/ops/release-log.cjs") && existsSync("scripts/ops/release-local.sh");
const inGit = spawnSync("git", ["rev-parse", "--git-dir"], { encoding: "utf8" }).status === 0;
const require = createRequire(import.meta.url);
const log = (present ? require("../scripts/ops/release-log.cjs") : {}) as {
  HEADER: string;
  releaseLine: (entry: { version: string; commit: string; at: string | number; result: string }) => string;
  appendLines: (file: string, lines: string[]) => void;
  loggedVersions: (file: string) => Set<string>;
  releaseTags: (cwd?: string) => { version: string; commit: string; at: string }[];
  backfill: (file: string, cwd?: string) => number;
};
const commit = "a".repeat(40);

test("a release line: version, full commit, UTC time and the result", { skip: !present }, () => {
  assert.equal(log.releaseLine({ version: "v0.99.21", commit, at: "2026-12-17T20:00:00+01:00", result: "ok" }), `v0.99.21;${commit};2026-12-17T19:00:00.000Z;ok`);
  assert.throws(() => log.releaseLine({ version: "0.99.21", commit, at: 0, result: "ok" }), /release tag/);
  assert.throws(() => log.releaseLine({ version: "v0.99.21", commit: "abc", at: 0, result: "ok" }), /full commit/);
  assert.throws(() => log.releaseLine({ version: "v0.99.21", commit, at: 0, result: "kanske" }), /result/);
});

test("the log gets its header once and keeps every line", { skip: !present }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "release-log-"));
  try {
    const file = path.join(dir, "drift", "versionslogg.csv");
    log.appendLines(file, [log.releaseLine({ version: "v0.99.20", commit, at: 0, result: "ok" })]);
    log.appendLines(file, [log.releaseLine({ version: "v0.99.21", commit, at: 0, result: "stoppad" })]);
    const lines = readFileSync(file, "utf8").trim().split("\n");
    assert.equal(lines[0], log.HEADER);
    assert.equal(lines.filter((line) => line === log.HEADER).length, 1, "one header");
    assert.deepEqual([...log.loggedVersions(file)], ["v0.99.20", "v0.99.21"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("backfill writes one line per release tag, once", { skip: !present || !inGit }, () => {
  const tags = log.releaseTags();
  assert.ok(tags.length > 0, "the repository has release tags");
  assert.ok(tags.every((tag) => /^[0-9a-f]{40}$/.test(tag.commit)), "every tag names its full commit");
  const dir = mkdtempSync(path.join(tmpdir(), "release-log-"));
  try {
    const file = path.join(dir, "versionslogg.csv");
    assert.equal(log.backfill(file), tags.length);
    assert.equal(log.backfill(file), 0, "a second backfill adds nothing");
    assert.equal(log.loggedVersions(file).size, new Set(tags.map((tag) => tag.version)).size);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("release-local.sh writes the line after the push: ok after the deploy, stoppad on any other end", { skip: !present }, () => {
  const script = readFileSync(path.join(process.cwd(), "scripts/ops/release-local.sh"), "utf8");
  const push = script.indexOf('git push "$REMOTE" main');
  assert.ok(push > 0 && script.indexOf("trap 'log_release stoppad' EXIT") > push, "the stop line is armed after the push");
  assert.ok(script.indexOf("log_release ok") > script.indexOf('ssh "$HOST" "deploy $TAG"'), "ok only after the deploy");
  assert.match(script, /release-log\.cjs --dry-run "\$TAG" ok/, "the dry run shows the line");
});

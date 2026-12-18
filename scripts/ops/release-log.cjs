#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, run by release-local.sh. */
// Driftloggen (produktansvar 2027, #83 A3, 2026-12-17): one line per release – version, commit, time (UTC) and result –
// kept for ten years as evidence of which version was in production when. The file lies outside the repository (the tree stays
// clean for the release, and it follows Documents\HINTEK-drift, which is backed up): RELEASE_LOG, by default
// %USERPROFILE%\Documents\HINTEK-drift\versionslogg.csv.
//
//   node scripts/ops/release-log.cjs v0.99.21 ok            one line: the tag, HEAD, now, the result (ok | stoppad)
//   node scripts/ops/release-log.cjs --dry-run v0.99.21 ok  prints the line, writes nothing
//   node scripts/ops/release-log.cjs --backfill             once: every v* tag not in the log, with the tag's own time
const { execFileSync } = require("node:child_process");
const { appendFileSync, existsSync, mkdirSync, readFileSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");

const HEADER = "version;commit;tid_utc;resultat";
const RESULTS = new Set(["ok", "stoppad", "tidigare"]);

function logPath(env = process.env) {
  return env.RELEASE_LOG || path.join(homedir(), "Documents", "HINTEK-drift", "versionslogg.csv");
}

function releaseLine({ version, commit, at, result }) {
  if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version)) throw new Error(`Not a release tag: ${version}`);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Not a full commit: ${commit}`);
  if (!RESULTS.has(result)) throw new Error(`The result is one of ${[...RESULTS].join(", ")}: ${result}`);
  return `${version};${commit};${new Date(at).toISOString()};${result}`;
}

function loggedVersions(file) {
  if (!existsSync(file)) return new Set();
  return new Set(readFileSync(file, "utf8").split(/\r?\n/).slice(1).filter(Boolean).map((line) => line.split(";")[0]));
}

function appendLines(file, lines) {
  if (!lines.length) return;
  mkdirSync(path.dirname(file), { recursive: true });
  const head = existsSync(file) && readFileSync(file, "utf8").startsWith(HEADER) ? "" : `${HEADER}\n`;
  appendFileSync(file, head + lines.map((line) => `${line}\n`).join(""));
}

/** Every v* tag with its commit and the tag's own time, oldest first (git for-each-ref). */
function releaseTags(cwd = process.cwd()) {
  const out = execFileSync("git", ["for-each-ref", "--sort=creatordate", "--format=%(refname:short);%(*objectname)%(objectname);%(*objecttype);%(creatordate:iso-strict)", "refs/tags/v*"], { cwd, encoding: "utf8" });
  return out.split(/\r?\n/).filter(Boolean).map((row) => {
    const [version, ids, , at] = row.split(";");
    // An annotated tag gives the commit (*objectname) followed by the tag object's id; a light tag only the commit.
    return { version, commit: ids.slice(0, 40), at };
  }).filter((tag) => /^v\d+\.\d+\.\d+/.test(tag.version));
}

function backfill(file, cwd = process.cwd()) {
  const have = loggedVersions(file);
  const lines = releaseTags(cwd).filter((tag) => !have.has(tag.version)).map((tag) => releaseLine({ ...tag, result: "tidigare" }));
  appendLines(file, lines);
  return lines.length;
}

function main(argv) {
  const file = logPath();
  if (argv[0] === "--backfill") {
    const count = backfill(file);
    console.log(`Driftloggen: ${count} tidigare släpp tillagda i ${file}.`);
    return;
  }
  const dryRun = argv[0] === "--dry-run";
  const [version, result] = dryRun ? argv.slice(1) : argv;
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const line = releaseLine({ version, commit, at: Date.now(), result });
  if (dryRun) { console.log(`Driftloggen skulle få raden: ${line}  (${file})`); return; }
  appendLines(file, [line]);
  console.log(`Driftloggen: ${line}  (${file})`);
}

module.exports = { HEADER, logPath, releaseLine, loggedVersions, appendLines, releaseTags, backfill };

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(`release-log: ${error.message}`); process.exit(1); }
}

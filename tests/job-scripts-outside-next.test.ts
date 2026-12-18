import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { importGraph, importSpecifiers, serverOnlyFiles } from "../lib/jobs/import-graph";
import { jobChildArguments, OUTSIDE_NEXT } from "../scripts/ops/job-child";

// agents:run kraschade (2026-12-05): scripts/agents/run-agents.ts imports lib/agents/server.ts, which starts with
// `import "server-only"` – a Next.js marker that does not exist under tsx – so the job stopped with MODULE_NOT_FOUND. Every job
// run-job.sh can start goes through scripts/ops/job.ts, which now starts the script with scripts/ops/outside-next.cjs first. Here:
// every job's script, every module marked "server-only" that a job reaches (also through a dynamic import later in the run), loaded
// under tsx the way job.ts starts it – and the same module without the shim fails, so the check is real.

const root = process.cwd();
const tsx = createRequire(path.join(root, "package.json")).resolve("tsx/cli");
const loader = path.join(root, "tests/helpers/load-modules.cjs");

function runJobs() {
  const shell = readFileSync("scripts/ops/run-job.sh", "utf8");
  const listed = /case "\$JOB" in\s*\n\s*([^)]+)\)/.exec(shell);
  assert.ok(listed, "run-job.sh lists its jobs");
  return listed[1].trim().split("|");
}
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
// A job may give its script fixed arguments (credits:check --check --alert).
const scriptOf = (job: string) => /^tsx scripts\/ops\/job\.ts (\S+) (\S+)(?: --[a-z-]+)*$/.exec(scripts[job] ?? "");
// Without ee/ (Community, the core-without-ee gate) the jobs of ee/ have neither a script nor a package.json line; run-job.sh
// still lists them.
const WITH_EE = existsSync("ee");
const jobsHere = () => runJobs().filter((job) => WITH_EE || (Boolean(scripts[job]) && !/ ee\//.test(scripts[job])));

test("every job run-job.sh can start runs through scripts/ops/job.ts with its own script", () => {
  const jobs = jobsHere();
  assert.ok(jobs.includes("agents:run"));
  for (const job of jobs) {
    const match = scriptOf(job);
    assert.ok(match, `${job}: package.json runs it through scripts/ops/job.ts`);
    assert.equal(match[1], job, `${job}: the same name`);
    assert.match(match[2], /^(ee\/)?scripts\/[a-z0-9/-]+\.ts$/, `${job}: a script job.ts accepts`);
    assert.ok(existsSync(match[2]), `${job}: ${match[2]} exists`);
  }
});

test("job.ts starts every script with the shim before it, and the shim maps only server-only", () => {
  assert.deepEqual(jobChildArguments(["--import", "tsx"], "scripts/agents/run-agents.ts", ["--dry-run"]), ["--import", "tsx", "--require", OUTSIDE_NEXT, "scripts/agents/run-agents.ts", "--dry-run"]);
  assert.match(readFileSync("scripts/ops/job.ts", "utf8"), /spawn\(process\.execPath, jobChildArguments\(process\.execArgv, script, args\)/);
  assert.ok(existsSync(OUTSIDE_NEXT));
  const shim = readFileSync(OUTSIDE_NEXT, "utf8");
  assert.match(shim, /request === "server-only" \? STUB :/);
  // Built from parts, so the repository's own import scan (tests/qa-select-graph.test.ts) does not read the sample as imports of this file.
  const word = ["im", "port"].join("");
  assert.deepEqual(importSpecifiers(`${word} "server-only";\n${word} { a } from "./a";\nexport * from "@/b";\nconst c = await ${word}("@/lib/c");\n${word} type { D } from "./d";`), ["server-only", "./a", "@/b", "@/lib/c", "./d"]);
});

// The job scripts themselves are not run here (they would do their work); what they reach is loaded instead. The real command, as
// a dry run, is tests/agents-run-job.integration.ts.
test("every server-only module a job's script reaches loads under tsx as job.ts starts it", () => {
  const entries = jobsHere().map((job) => scriptOf(job)![2]);
  const marked = new Set<string>();
  for (const entry of entries) for (const file of serverOnlyFiles(importGraph(root, entry).files)) marked.add(file);
  assert.ok([...marked].some((file) => file.endsWith(path.join("lib", "agents", "server.ts"))), "agents:run reaches lib/agents/server.ts");
  const load = (files: string[], shim: boolean) => {
    const result = spawnSync(process.execPath, [tsx, ...(shim ? ["--require", OUTSIDE_NEXT] : []), loader, ...files], { cwd: root, encoding: "utf8", timeout: 240_000, env: { ...process.env, NODE_ENV: "test" } });
    const line = result.stdout.trim().split("\n").at(-1) ?? "";
    assert.ok(line.startsWith("{"), `the loader answered: ${result.stderr.slice(0, 500)}`);
    return (JSON.parse(line) as { failed: { file: string; error: string }[] }).failed;
  };
  const failed = load([...marked], true);
  assert.deepEqual(failed.filter((item) => /server-only/.test(item.error)), [], "no server-only error with the shim");
  assert.deepEqual(failed, [], "every marked module loads");
  // Without the shim the same module stops, as agents:run did.
  const without = load([path.join(root, "lib/agents/server.ts")], false);
  assert.equal(without.length, 1);
  assert.match(without[0].error, /server-only/);
});

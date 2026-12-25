import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The scheduled jobs take turns (2026-12-24): cron started up to ten in the same second, and the public site answered in up to four
// seconds instead of 0.2 every five minutes. The order, the longest wait and the exit codes were tried in a Linux container.
const runJob = readFileSync("scripts/ops/run-job.sh", "utf8").replace(/\r\n/g, "\n");
const at = (text: string) => { const index = runJob.indexOf(text); assert.ok(index > 0, text); return index; };

test("a job waits for its turn after its own lock, and starts anyway when the wait is over", () => {
  assert.ok(at("exec 9>") < at("exec 8>\"$STATE_DIR/job-queue.lock\""), "the job's own lock first");
  assert.match(runJob, /flock -w "\$QUEUE_WAIT" 8 \|\| printf/, "a limited wait, then a line in the log");
  const wait = Number(/JOB_QUEUE_WAIT:-(\d+)\}/.exec(runJob)?.[1]);
  assert.ok(wait > 0 && wait < 300, "shorter than the five minutes between two runs, and than the deploy's wait for a publication");
});

test("a long job gives the turn on, and the job itself never holds the queue's lock", () => {
  assert.match(runJob, /exec -T --user "\$JOB_USER" "\$APP_SERVICE" nice -n 10 npm run --silent "\$JOB" 8>&- <\/dev\/null &/);
  assert.ok(at("turn_ends=") < at("  exec 8>&-\n  wait \"$job_pid\""), "the lock is let go before the wait for the job's end");
  assert.match(runJob, /wait "\$job_pid"\n\} >> "\$LOG_DIR\/\$NAME\.log" 2>&1\nstatus=\$\?/, "the job's own exit code decides the marker");
});

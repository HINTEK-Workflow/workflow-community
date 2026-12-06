/* eslint-disable @typescript-eslint/no-require-imports -- Preloaded with node --require before any module system of the job. */
// Jobben utanför Next (2026-12-05, agents:run kraschade): a module marked `import "server-only"` – a Next.js marker that keeps
// server code out of the browser's bundle – cannot be found when a scheduled job runs it under tsx, outside Next, and the job stopped
// with MODULE_NOT_FOUND (lib/agents/server.ts, and every job that reaches it, also through a dynamic import later in the run).
// scripts/ops/job.ts starts every job with this file first (node --require): "server-only" then resolves to an empty module. Nothing
// else changes; the marker still does its work in the app's own build. Checked by tests/job-scripts-outside-next.test.ts.
const Module = require("node:module");
const path = require("node:path");

const STUB = path.join(__dirname, "server-only-stub.cjs");
const resolve = Module._resolveFilename;
Module._resolveFilename = function resolveOutsideNext(request, ...rest) {
  return request === "server-only" ? STUB : resolve.call(this, request, ...rest);
};

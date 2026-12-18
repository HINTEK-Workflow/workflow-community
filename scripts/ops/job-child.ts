import path from "node:path";

/**
 * How scripts/ops/job.ts starts a job's script (2026-12-05): with the same loader as itself (tsx's flags in execArgv), so the script
 * runs as "tsx <script>" did, and with scripts/ops/outside-next.cjs first, so a module marked `import "server-only"` can be loaded
 * outside Next (agents:run stopped with MODULE_NOT_FOUND on lib/agents/server.ts). Pure, so the test reads the same arguments.
 */
export const OUTSIDE_NEXT = path.join(__dirname, "outside-next.cjs");

export function jobChildArguments(execArgv: readonly string[], script: string, args: readonly string[]): string[] {
  return [...execArgv, "--require", OUTSIDE_NEXT, script, ...args];
}

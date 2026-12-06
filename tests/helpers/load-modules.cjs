/* eslint-disable @typescript-eslint/no-require-imports -- Loads modules by path for tests/job-scripts-outside-next.test.ts. */
// Requires each file given on the command line (run under tsx, as a scheduled job's script is) and prints one JSON line: the files
// that could not be loaded, with the start of the error. Nothing is called; a module's own top level runs, as it does in a job.
const failed = [];
for (const file of process.argv.slice(2)) {
  try { require(file); }
  catch (error) { failed.push({ file, error: String(error && error.message ? error.message : error).split("\n")[0].slice(0, 300) }); }
}
process.stdout.write(`${JSON.stringify({ failed })}\n`);
process.exit(0);

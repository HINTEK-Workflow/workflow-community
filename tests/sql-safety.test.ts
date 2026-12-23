import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { escapeLike, likeContains, sqlColumn, sqlIdentifier } from "../lib/security/sql";

// SQL-injektion (ärende #78, 2026-12-18): värden går bara som parametrar, och namn på tabeller och kolumner bara
// genom lib/security/sql.ts. Testet stoppar ny rå SQL-text ($queryRawUnsafe, $executeRawUnsafe, Prisma.raw, pg-klientens
// query) och egna LIKE-escapar utanför listan nedan. Ett nytt ställe kräver en granskning och en rad med motivering här.

const ROOTS = ["app", "components", "features", "lib", "ee", "community"];
const FILES = ["proxy.ts", "instrumentation.ts", "instrumentation-node.ts", "instrumentation-client.ts"];
const SKIP_DIRS = new Set(["node_modules", "tests", "fixtures", ".next", "scripts"]);
const EXTENSIONS = /\.(tsx?|mjs|cjs|js)$/;
const SKIP_FILES = /\.(test|integration)\.tsx?$/;

/** SQL text built in code rather than bound as values. */
const RAW_SQL: [string, RegExp][] = [
  ["$queryRawUnsafe/$executeRawUnsafe", /\$(?:queryRaw|executeRaw)Unsafe\s*[<(]/g],
  ["Prisma.raw", /\bPrisma\.raw\s*\(/g],
  ["new Prisma.Sql", /\bnew\s+Prisma\.Sql\s*\(/g],
  ["Prisma.sql called as a function", /\bPrisma\.sql\s*\(/g],
  ["$queryRaw/$executeRaw with a built string", /\$(?:queryRaw|executeRaw)\s*\(\s*`/g],
  ["pg client query", /\b(?:client|pool|pg)\.query\s*\(/g],
];

/** Where SQL text may still be built, how many times, and why it is safe. Files relative, forward slashes. */
const ALLOWED: { file: string; count: number; why: string }[] = [
  { file: "lib/security/sql.ts", count: 1, why: "sqlIdentifier: the one place a name becomes SQL text, only after the identifier check" },
  { file: "lib/auth/erasure.ts", count: 5, why: "fixed SET LOCAL and SAVEPOINT text; the DELETE's table names come from Prisma's own model list and the company id is bound as $1" },
  { file: "lib/customer-invoice/retention-server.ts", count: 1, why: "fixed SET LOCAL text, no input" },
  { file: "lib/staff-register/server.ts", count: 1, why: "fixed SET LOCAL text, no input" },
  { file: "lib/integrity/system-integrity.ts", count: 1, why: "runs the module's own fixed check statements, no input" },
  { file: "lib/catalogue/register-rows.ts", count: 1, why: "a fixed column list" },
  { file: "lib/kfid/records.ts", count: 1, why: "ORDER BY from a fixed map keyed by the zod-checked sort and direction" },
  { file: "lib/search/sql.ts", count: 2, why: "customerTitleSql() with fixed aliases" },
  { file: "lib/search/trgm-sql.ts", count: 2, why: "the pg_trgm schema read from pg_extension, quoted only after quotedSchema()'s identifier check" },
  { file: "lib/workflow/live-bus.ts", count: 2, why: "LISTEN on a fixed channel; pg_notify with bound $1 and $2" },
];

/** A hand-made LIKE escape: use escapeLike()/likeContains() from lib/security/sql.ts instead. */
const OWN_LIKE_ESCAPE = /\.replace\(\s*\/\[[^\]\n]*%[^\]\n]*\]\/g/;

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(full);
      } else if (EXTENSIONS.test(name) && !SKIP_FILES.test(name)) out.push(full);
    }
  };
  // The core without ee/ (Community, the N3 gate core-without-ee) has no ee folder.
  for (const root of ROOTS) if (existsSync(root)) walk(root);
  return [...out, ...FILES.filter((file) => { try { return statSync(file).isFile(); } catch { return false; } })];
}

const relative = (file: string) => path.relative(process.cwd(), file).split(path.sep).join("/");

test("SQL text is only built where it has been reviewed", () => {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles()) {
    const text = readFileSync(file, "utf8");
    const hits = RAW_SQL.flatMap(([name, pattern]) => (text.match(pattern) ?? []).map(() => name));
    if (hits.length) found.set(relative(file), hits);
  }
  const problems: string[] = [];
  for (const [file, hits] of found) {
    const allowed = ALLOWED.find((entry) => entry.file === file);
    if (!allowed) problems.push(`${file}: ${hits.join(", ")} – bind values with Prisma.sql/$queryRaw and names with sqlIdentifier() (lib/security/sql.ts)`);
    else if (hits.length !== allowed.count) problems.push(`${file}: ${hits.length} ställen, listan säger ${allowed.count} (${hits.join(", ")}) – granska och rätta listan`);
  }
  for (const entry of ALLOWED) if (!found.has(entry.file)) problems.push(`${entry.file}: står i listan men bygger ingen SQL-text längre – ta bort raden`);
  assert.deepEqual(problems, []);
});

test("LIKE patterns are escaped by the shared helper only", () => {
  const own = sourceFiles().filter((file) => relative(file) !== "lib/security/sql.ts" && OWN_LIKE_ESCAPE.test(readFileSync(file, "utf8")));
  assert.deepEqual(own.map(relative), []);
});

test("escapeLike and likeContains match the typed text literally", () => {
  assert.equal(escapeLike("50%_rabatt\\x"), "50\\%\\_rabatt\\\\x");
  assert.equal(likeContains("a%b"), "%a\\%b%");
  assert.equal(likeContains(""), "%%");
});

test("sqlIdentifier quotes plain names and refuses everything else", () => {
  assert.equal(sqlIdentifier("WorkflowTask").sql, '"WorkflowTask"');
  assert.equal(sqlColumn("t", "organizationId").sql, '"t"."organizationId"');
  const bound = Prisma.sql`select ${sqlColumn("r", "taskId")} = ${"x"}`;
  assert.equal(bound.text, 'select "r"."taskId" = $1');
  assert.deepEqual(bound.values, ["x"]);
  for (const bad of ['a"; drop table "User', "a b", "1abc", "", "t.id", "x--", "ä", "a".repeat(64)]) {
    assert.throws(() => sqlIdentifier(bad), /Ogiltigt namn i SQL/, bad);
  }
});

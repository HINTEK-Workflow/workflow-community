import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Jobbens importkedja (2026-12-05): the files a script reaches through its imports, read from the source without running anything
 * – static imports and exports, `import "x"`, and dynamic `import("x")` and `require("x")` with a written name – with the project's
 * own paths (`@/…`, `@ee/…`) and relative ones resolved to files. Packages are not followed; the names asked for are kept. Used by
 * tests/job-scripts-outside-next.test.ts to show which scheduled jobs reach a module marked `import "server-only"` (a Next.js
 * marker that does not exist outside Next, so such a job needs scripts/ops/outside-next.cjs, which scripts/ops/job.ts gives every
 * job). Over-reads rather than under-reads: a type-only import counts too.
 */

const SPECIFIER = /(?:^|[^\w$.])(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"'\n]+)["']|(?:^|[^\w$.])(?:import|require)\(\s*["']([^"'\n]+)["']\s*\)/g;
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".cjs", ".mjs", "/index.ts", "/index.tsx", "/index.js"];

/** The written module names in one source text (comments are not removed: a name in a comment over-reads, which is safe). */
export function importSpecifiers(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(SPECIFIER)) found.push(match[1] ?? match[2]!);
  return found;
}

function resolveFile(root: string, from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/") ? path.join(root, specifier.slice(2))
    : specifier.startsWith("@ee/") ? path.join(root, "ee", specifier.slice(4))
    : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (!base) return null;
  for (const extension of EXTENSIONS) {
    const file = base + extension;
    if (existsSync(file) && !file.endsWith(path.sep) && /\.(ts|tsx|js|cjs|mjs)$/.test(file)) return file;
  }
  return null;
}

/** Every project file the entry reaches, and the packages asked for along the way (by name, with the first file that asked). */
export function importGraph(root: string, entry: string) {
  const files = new Set<string>();
  const packages = new Map<string, string>();
  const queue = [path.resolve(root, entry)];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of importSpecifiers(readFileSync(file, "utf8"))) {
      const next = resolveFile(root, file, specifier);
      if (next) { if (!files.has(next)) queue.push(next); }
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/") && !specifier.startsWith("@ee/") && !packages.has(specifier)) packages.set(specifier, file);
    }
  }
  return { files: [...files], packages };
}

/** The files in the graph that mark themselves `import "server-only"`. */
export const serverOnlyFiles = (files: readonly string[]) => files.filter((file) => /^\s*import\s+["']server-only["'];?\s*$/m.test(readFileSync(file, "utf8")));

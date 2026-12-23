// Laddtid på mobil (U1/T2, 2026-10-23): the app's first page carries only the phone's app view (Hem, Jobb, Tid, Mer) and
// what every page shares; the heavy pages are loaded with next/dynamic when they open. The task list reads only its
// list fields from the server, never a task's whole `data`.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { test } from "node:test";

const text = (file: string) => readFileSync(file, "utf8");
// @ee/ resolves to ee/ and, in the core without ee/ (the community edition), to lib/extensions/none.
const HAS_EE = existsSync("ee/client.tsx");
const ALIASES: Record<string, string> = HAS_EE
  ? { "@ee/client": "ee/client.tsx", "@ee/server": "ee/server.ts", "@ee/present": "ee/present.ts" }
  : { "@ee/client": "lib/extensions/none/client.tsx", "@ee/server": "lib/extensions/none/server.ts", "@ee/present": "lib/extensions/none/present.ts" };

/** A repo file's static, non-type imports (an `import()` inside a function is not one: webpack makes a chunk of it). */
function staticImports(file: string) {
  const source = text(file);
  const found: string[] = [];
  const statement = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^;]*?)\s*from\s*["']([^"']+)["']/g;
  for (let match = statement.exec(source); match; match = statement.exec(source)) {
    if (match[1] || /^\{\s*type\s[^,}]*\}$/.test(match[2].trim())) continue;
    found.push(match[3]);
  }
  const bare = /(?:^|\n)\s*import\s+["']([^"']+)["']/g;
  for (let match = bare.exec(source); match; match = bare.exec(source)) found.push(match[1]);
  return found;
}
function resolveRepo(from: string, specifier: string) {
  if (ALIASES[specifier]) return ALIASES[specifier];
  const base = specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? path.posix.join(path.posix.dirname(from), specifier) : null;
  if (base === null) return null;
  for (const ending of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) if (existsSync(base + ending) && statSync(base + ending).isFile()) return base + ending;
  return null;
}
/** Every repo file and package the first page reaches through static imports, from the workspace and the shell. */
function firstPageGraph(entries = ["features/kfid/workspace.tsx", "components/app-shell.tsx", "components/workspace-actions.tsx"]) {
  const files = new Set<string>(); const packages = new Set<string>();
  const queue = [...entries];
  for (const file of queue) files.add(file);
  while (queue.length) {
    const file = queue.shift()!;
    for (const specifier of staticImports(file)) {
      const resolved = resolveRepo(file, specifier);
      if (resolved) { if (!files.has(resolved)) { files.add(resolved); queue.push(resolved); } }
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) packages.add(specifier);
    }
  }
  return { files, packages };
}

// The heavy pages (2026-10-23 measurement: together most of the first page's 1,25 MB packed JavaScript).
const HEAVY = [
  "features/workflow/workflow-task-editor.tsx", "features/kfid/workflow-projects.tsx", "features/workflow/project-planning.tsx",
  "features/workflow/project-summary.tsx", "features/quotes/quote-editor.tsx", "features/quotes/quotes-list.tsx",
  "features/purchases/purchase-editor.tsx", "features/purchases/purchases-list.tsx", "features/purchases/articles-page.tsx",
  "features/kfid/administration.tsx", "features/kfid/administration-users.tsx", "features/kfid/customer-companies.tsx", "features/kfid/setup-guide.tsx",
  "features/kfid/local-workspace.tsx", "features/kfid/analytics.tsx", "features/kfid/record-archive.tsx", "features/kfid/customer-card.tsx",
  "features/self-inspection/self-inspection-page.tsx", "features/self-inspection/instruments.tsx", "features/calculators/calculators-page.tsx",
  "features/workflow/task-type-picker.tsx", "features/workflow/form-rounds.tsx", "features/workflow/place-page.tsx",
  "features/workflow/behavior-analytics.tsx", "features/workflow/mailings.tsx", "features/workflow/form-builder/index.tsx",
  "ee/landing/ui/landing-editor.tsx", "ee/ui/pricing-administration.tsx", "ee/ui/billing-read.tsx",
  "features/import/import-page.tsx", "features/ai/assistant-panel.tsx", "features/integrations/integration-keys.tsx",
  "features/ai/provider-administration.tsx", "features/ai/usage-administration.tsx", "components/native/home-edit.tsx",
  // Tid (2026-12-16: "Tid laddas först när den öppnas"; the first page was 757 kB packed, the budget 750).
  "features/workflow/time-report.tsx", "features/workflow/time-list-views.tsx", "features/workflow/time-period-panel.tsx", "features/payroll/time-payroll-tab.tsx", "features/payroll/payroll-panel.tsx",
  // Säkerhet under Inställningar and the superadmin's Azure card (2026-12-23; the first page was 755 kB packed).
  "features/security/security-settings.tsx", "features/ai/azure-provider-panel.tsx",
];

test("the first page reaches no heavy page through a static import – they load when they open", () => {
  const { files, packages } = firstPageGraph();
  for (const heavy of HEAVY) assert.ok(!files.has(heavy), `${heavy} is in the first page's bundle again (load it in features/kfid/workspace-views.tsx)`);
  // Charts and drag and drop belong to pages that are opened (Översikt on a computer, the form builder, Hem's edit mode).
  for (const name of packages) assert.ok(!/^(recharts|@dnd-kit\/|leaflet|exceljs|pdf-lib)/.test(name), `${name} is in the first page's bundle`);
});

// 2026-12-13: these three came with the first page although it needed one small function from each (853 kB packed, budget 750).
const HEAVY_DATA = ["lib/release-notes.ts", "lib/tools/catalog.ts", ...(HAS_EE ? ["ee/landing/landing-content.ts"] : [])];

test("the first page brings neither every version's texts, the tool catalogue nor the landing page's texts", () => {
  const entries = ["features/kfid/workspace.tsx", "components/app-shell.tsx", "components/workspace-actions.tsx", ...(HAS_EE ? ["ee/client.tsx", "ee/landing/ui/personal-film-player.tsx"] : [])];
  const { files } = firstPageGraph(entries);
  for (const heavy of HEAVY_DATA) assert.ok(!files.has(heavy), `${heavy} is in the first page's bundle again`);
});

test("the public start page sends a visitor neither the app nor the check library", () => {
  // 2026-12-13: "/" carried the whole app to a visitor's phone, and one constant in a file with zod schemas brought all of zod.
  const server = ["app/layout.tsx", "app/(public)/startsida/page.tsx", ...(HAS_EE ? ["ee/landing/ui/landing-page.tsx"] : [])];
  const clients = [...firstPageGraph(server).files].filter((file) => /^\s*["']use client["']/.test(text(file)));
  // The start page reaches the landing page through the server's extensions; only what its own markup draws counts here.
  const drawn = HAS_EE ? clients : clients.filter((file) => !file.startsWith("lib/extensions/"));
  assert.ok(drawn.includes("components/cookie-notice.tsx"), "the cookie box is on every page");
  for (const client of drawn) {
    const { files, packages } = firstPageGraph([client]);
    assert.ok(!packages.has("zod"), `${client} brings zod to the public start page`);
    for (const heavy of ["features/kfid/workspace.tsx", "components/app-shell.tsx", "ee/landing/ui/landing-editor.tsx"]) assert.ok(!files.has(heavy), `${client} brings ${heavy}`);
  }
});

test("the public landing pages' client parts get a few words, never all the texts, and the carousel's pictures load lazily", { skip: !HAS_EE }, () => {
  // Page speed (2026-12-19): a server page's props to a client part are written into the HTML; the whole texts given to
  // RepoStateProvider, Läs mer and the map were a third of the start page (460 kB unpacked).
  const editable = text("ee/landing/ui/editable.tsx");
  assert.match(editable, /export function RepoStateProvider\(\{ community, children \}/);
  assert.match(editable, /export function ReadMore\(\{ page, home = "", className, testId \}/);
  assert.match(text("ee/landing/ui/landing-map.tsx"), /export function MapSection\(\{ map, links \}/);
  for (const file of ["landing-page", "landing-chrome", "landing-header", "landing-subpage", "landing-news", "landing-films-page", "landing-templates", "personal-film-page", "landing-map"]) {
    const source = text(`ee/landing/ui/${file}.tsx`);
    assert.doesNotMatch(source, /<(RepoStateProvider|ReadMore|MapSection) copy=/, `${file} gives a client part all the texts`);
  }
  // The carousel starts below the first screen: no picture of it is preloaded ahead of the top picture.
  assert.doesNotMatch(text("ee/landing/ui/landing-page.tsx"), /first \? "eager"/);
});

test("the phone's app view stays in the first bundle: Hem, Jobb and Mer; Tid comes when it opens", () => {
  const { files } = firstPageGraph();
  for (const file of ["features/workflow/native-home.tsx", "features/kfid/tasks-page.tsx", "features/workflow/task-work-list.tsx", "features/kfid/native-settings.tsx"])
    assert.ok(files.has(file), `${file} should come with the first page`);
  // Tid (2026-12-16): a next/dynamic page, and its code is fetched at once when the address is Tid's.
  const views = text("features/kfid/workspace-views.tsx");
  assert.match(views, /export const TimeReport = dynamic\(/);
  assert.match(views, /export const TimePayrollTab = dynamic\(/);
  assert.match(views, /time: \[load\.time, load\.payroll\]/);
  const workspace = text("features/kfid/workspace.tsx");
  assert.match(workspace, /view === "tasks" && overview\)\s*content = <TasksPage/, "Jobb draws the list without Projekt's code");
});

test("every page in workspace-views is a next/dynamic page with a grey loading shape, and the address's page is fetched at once", () => {
  const views = text("features/kfid/workspace-views.tsx");
  const exported = [...views.matchAll(/^export const (\w+) = (\w+)\(/gm)];
  assert.ok(exported.length >= 40, "the heavy pages are listed");
  for (const [, name, call] of exported) assert.equal(call, "dynamic", `${name} is loaded with next/dynamic`);
  for (const line of views.split("\n").filter((row) => row.startsWith("export const ") && row.includes("dynamic(")))
    assert.ok(!line.includes("loading:") || /loading: (ViewLoading|PartLoading)/.test(line), line);
  assert.doesNotMatch(views, /^import (?!type|dynamic|\{ PartLoading)/m, "workspace-views imports no page statically");
  // No spinner: the loading shape is the shared skeleton (the page template's PageSkeleton – ListSkeleton at level 1 –
  // and DelayedSkeleton's grey rows), not a second one of its own.
  const loading = text("features/kfid/view-loading.tsx");
  assert.match(loading, /<PageSkeleton /);
  assert.match(loading, /<DelayedSkeleton /);
  assert.match(loading, /RowsSkeleton/);
  assert.doesNotMatch(loading, /animate-spin|Loader2/);
  const workspace = text("features/kfid/workspace.tsx");
  assert.match(workspace, /useEffect\(\(\) => \{ preloadView\(view, \{ native \}\); \}, \[view, native\]\);/);
});

test("#49.9: the page a link leads to has its code fetched when the pointer rests on it, presses it or it gets the focus", async () => {
  const { viewOfHref, HOVER_INTENT_MS } = await import("../features/kfid/workspace-views");
  const origin = "https://app.example.test";
  assert.equal(viewOfHref("/?view=quotes", origin), "quotes");
  assert.equal(viewOfHref("/?view=customers&customerId=c1", origin), "customers");
  assert.equal(viewOfHref(`${origin}/?view=maintenance&part=p`, origin), "maintenance");
  assert.equal(viewOfHref("https://elsewhere.example/?view=quotes", origin), null, "another site");
  assert.equal(viewOfHref("/login?returnTo=%2F%3Fview%3Dquotes", origin), null, "not the workspace");
  assert.equal(viewOfHref("#main-content", origin), null);
  assert.equal(viewOfHref(null, origin), null);
  assert.ok(HOVER_INTENT_MS >= 80 && HOVER_INTENT_MS <= 250, "a pass over the menu fetches nothing");
  const workspace = text("features/kfid/workspace.tsx");
  assert.match(workspace, /preloadViewsOnIntent\(native\)/);
  assert.match(text("features/kfid/workspace-views.tsx"), /addEventListener\("pointerdown", now, true\)/);
});

test("the extensions hand on their whole pages through next/dynamic; the small buttons stay", () => {
  if (HAS_EE) {
    const ee = text("ee/client.tsx");
    for (const name of ["BillingRead", "PricingAdministration", "LandingEditor"]) assert.match(ee, new RegExp(`const ${name} = dynamic<`));
  }
  const core = text("lib/extensions/core-client.tsx");
  for (const name of ["AssistantPanel", "AiSharingPolicyPanel", "ProviderAdministration", "AiUsageAdministration", "IntegrationKeys", "ServerKeysAdministration", "MyAppConnections", "ImportPage"])
    assert.match(core, new RegExp(`const ${name} = dynamic<`));
  for (const name of ["SummaryAssist", "PlanningProposal", "ProtocolReview", "DailyDigestCard"]) assert.match(core, new RegExp(`import \\{[^}]*\\b${name}\\b`));
});

test("the first page's packed JavaScript stays under its budget (when a fresh build is present)", (t) => {
  const manifestFile = ".next/server/app/page_client-reference-manifest.js";
  if (!existsSync(".next/build-manifest.json") || !existsSync(manifestFile)) return t.skip("no build in .next");
  if (statSync(manifestFile).mtimeMs < statSync("features/kfid/workspace.tsx").mtimeMs) return t.skip("the build is older than the workspace");
  const scope: { __RSC_MANIFEST?: Record<string, { clientModules: Record<string, { chunks?: string[] }> }> } = {};
  new Function("globalThis", text(manifestFile))(scope);
  const manifest = scope.__RSC_MANIFEST?.["/page"];
  if (!manifest) return t.skip("no client manifest for / (not a webpack build)");
  const own = new Set(["app/layout", "app/page"]);
  const files = new Set<string>((JSON.parse(text(".next/build-manifest.json")) as { rootMainFiles: string[] }).rootMainFiles);
  for (const entry of Object.values(manifest.clientModules)) {
    const chunks = (entry.chunks ?? []).filter((chunk) => chunk.endsWith(".js"));
    const app = chunks.filter((chunk) => chunk.includes("static/chunks/app/")).map((chunk) => chunk.replace(/^.*static\/chunks\//, "").replace(/-[0-9a-f]+\.js$/, ""));
    if (app.length && app.every((name) => own.has(name))) for (const chunk of chunks) files.add(chunk.replace(/^\/?_next\//, ""));
  }
  let packed = 0;
  for (const file of files) packed += gzipSync(readFileSync(path.join(".next", file)), { level: 9 }).length;
  // 2026-10-23: 1 249 kB before, about 560 kB after. The budget leaves room for growth but not for a heavy page.
  assert.ok(packed < 750 * 1024, `the first page is ${Math.round(packed / 1024)} kB packed JavaScript`);
});

test("the task list reads only its list fields – never a task's whole data", () => {
  const route = text("app/api/work-items/route.ts");
  // Every read of the task's JSON is one path into it (priority, waiting on, the temporary place), never the whole column.
  for (const match of route.matchAll(/\bt\.data\b(.{0,2})/g)) assert.equal(match[1], "->", "t.data is only read by a path");
  assert.doesNotMatch(route, /\bdata:\s/, "no data field in the answer");
  assert.match(route, /type Row = \{[^}]*\}/);
  assert.doesNotMatch(route.match(/type Row = \{[^}]*\}/)![0], /\bdata\b/);
  // The temporary place is turned into the place's name; the object itself is not sent.
  assert.match(route, /placeName: listPlaceLabel\(/);
  assert.doesNotMatch(route.slice(route.indexOf("const shared")).replaceAll("tempPlaceOf({ tempPlace: row.tempPlace })", ""), /tempPlace:/);
  // The workspace's overview carries no task list at all (2026-09-26).
  assert.doesNotMatch(text("app/api/workspace/route.ts"), /prisma\.workflowTask\./);
  // Hem and Jobb read the list, and one task only when it is opened.
  assert.match(text("features/workflow/task-work-list.tsx"), /\/api\/work-items\?/);
});

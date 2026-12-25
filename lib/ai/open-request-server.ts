// HINTEGO öppnar sidor (#71, 2026-12-14): the server's side of "öppna …". The record is looked up with the same read tools as the chat,
// in the person's own session, so only what the person may read is found; the address is built from the id that was read.
import "server-only";
import type { RuleCitation } from "@/lib/ai/assistant-rules";
import { choosePage, chooseRecord, RECORD_LABEL, recordHref, type FoundRecord, type OpenRequest, type OpenTarget, type RecordKind } from "@/lib/ai/open-request";
import { helpAccessFor } from "@/lib/help/help-access";
import type { Context } from "@/lib/kfid/server";
import { ToolError } from "@/lib/tools/call-route";
import { runTool } from "@/lib/tools/registry";
import type { ToolName } from "@/lib/tools/catalog";
import { moduleOffText, moduleOfView, organizationModuleOn } from "@/lib/workflow/modules";

type Row = Record<string, unknown>;
export type OpenAnswer = { answer: string; citations: RuleCitation[]; /** What the app opens; left out when the person has to choose. */ open?: OpenTarget };

const rows = (value: unknown) => (Array.isArray(value) ? value as Row[] : []);
/** A tool's answer, or nothing when the person may not read it (the rest of the search goes on). */
async function read(tool: ToolName, input: Row): Promise<Row> {
  try { return await runTool(tool, input) as Row; } catch (error) { if (error instanceof ToolError) return {}; throw error; }
}

async function findRecords(query: string, only: RecordKind | null): Promise<FoundRecord[]> {
  const wants = (kind: RecordKind) => only === null || only === kind;
  const [shared, places, parts] = await Promise.all([
    wants("project") || wants("customer") || wants("task") ? read("search", { query }) : {},
    wants("place") ? read("list_maintenance_places", { query, limit: 25 }) : {},
    wants("machine") ? read("list_maintenance_parts", { query, limit: 25 }) : {},
  ] as const) as Row[];
  return [
    ...rows(places!.places).map((row): FoundRecord => ({ kind: "place", id: String(row.id), name: String(row.name), about: String(row.path ?? "") })),
    ...rows(parts!.parts).map((row): FoundRecord => ({ kind: "machine", id: String(row.id), name: String(row.name), about: String(row.path ?? row.ownerName ?? "") })),
    ...rows(shared!.projects).map((row): FoundRecord => ({ kind: "project", id: String(row.id), name: String(row.name) })),
    ...rows(shared!.customers).map((row): FoundRecord => ({ kind: "customer", id: String(row.id), name: String(row.name), about: String(row.company ?? row.city ?? "") })),
    ...rows(shared!.tasks).map((row): FoundRecord => ({ kind: "task", id: String(row.id), name: String(row.title), taskKind: String(row.kind ?? "") })),
  ].filter((record) => wants(record.kind));
}

const citation = (record: FoundRecord): RuleCitation => ({
  resourceType: { place: "MAINTENANCE_PLACE", machine: "MACHINE", project: "PROJECT", customer: "CUSTOMER", task: "TASK" }[record.kind], resourceId: record.id, title: record.name, description: "", href: recordHref(record),
  citationLabel: `${record.name} (${[RECORD_LABEL[record.kind].toLowerCase(), record.about && record.about !== record.name ? record.about : ""].filter(Boolean).join(", ")})`.slice(0, 80),
});

/** The answer to a request to open something, or null when nothing fits – the question then goes the ordinary way. */
export async function answerOpenRequest(ctx: Context, request: OpenRequest): Promise<OpenAnswer | null> {
  if (request.kind === "view") {
    const needs = moduleOfView(request.view);
    if (needs && !organizationModuleOn(ctx.organization as { disabledModules?: string[] }, needs)) return { answer: moduleOffText(needs), citations: [] };
    return { answer: `Jag öppnade ${request.target.label}.`, citations: [{ resourceType: "VIEW", resourceId: request.view, title: request.target.label, description: "", href: request.target.href, citationLabel: `Öppna ${request.target.label}` }], open: request.target };
  }
  const chosen = chooseRecord(request.query, await findRecords(request.query, request.only));
  if (!chosen) {
    // No record has the name: a page of Workflow, by the names and words Sök knows, among the pages this person is offered.
    const page = request.only ? null : choosePage(request.query, helpAccessFor(ctx));
    if (!page) return null;
    const cite = (target: OpenTarget): RuleCitation => ({ resourceType: "VIEW", resourceId: new URLSearchParams(target.href.slice(2)).get("view") ?? "", title: target.label, description: "", href: target.href, citationLabel: `Öppna ${target.label}` });
    return "one" in page ? { answer: `Jag öppnade ${page.one.label}.`, citations: [cite(page.one)], open: page.one } : { answer: `Flera sidor passar på ”${request.query}”. Välj den du menar:`, citations: page.several.map(cite) };
  }
  if ("several" in chosen) return { answer: `Flera passar på ”${request.query}”. Välj den du menar:`, citations: chosen.several.map(citation) };
  return { answer: `Jag öppnade ${chosen.one.name}.`, citations: [citation(chosen.one)], open: { href: recordHref(chosen.one), label: chosen.one.name } };
}

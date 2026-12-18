/**
 * Indata till ett förslag (ärende #71, 2026-12-14). The model writes a change as a catalog tool with its input as JSON. Before,
 * it was never told which fields a tool has, and a refusal named one problem without saying which field: the model then asked the
 * person for "en obligatorisk uppgift". Here the server
 * - gives the model the fields of the tools that create something (from the catalog's own schemas, never a copy),
 * - reads the input as it was meant: empty values left out, "12" as 12, "år" as 12 months, the interval the person named, today as the
 *   first day of a plan that says none,
 * - and, when something still is wrong, names every problem at once with its field, so the model corrects it in the same answer.
 *
 * Only what can be derived is filled in. Nothing is invented: a name, an amount or an end date that is missing is told as missing.
 * Pure: no database, no provider. The tool's own schema always has the last word, and the route checks again on Godkänn.
 */
import { z } from "zod";
import { intervalsInText, isPlanTool } from "@/lib/ai/chat-card";
import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { fieldLabel } from "@/lib/tools/field-labels";
import { swedishDayKey } from "@/lib/swedish-time";

type Row = Record<string, unknown>;
type JsonSchema = { type?: string | string[]; enum?: unknown[]; const?: unknown; properties?: Record<string, JsonSchema>; required?: string[]; items?: JsonSchema; anyOf?: JsonSchema[]; oneOf?: JsonSchema[]; format?: string; pattern?: string };

const schemas = new Map<string, JsonSchema>();
const definitionOf = (tool: string) => (TOOL_CATALOG as Record<string, { input: z.ZodType; effect: string } | undefined>)[tool];
function schemaOf(tool: string): JsonSchema | null {
  const known = schemas.get(tool);
  if (known) return known;
  const definition = definitionOf(tool);
  if (!definition) return null;
  const schema = z.toJSONSchema(definition.input, { io: "input" }) as JsonSchema;
  schemas.set(tool, schema);
  return schema;
}

const typesOf = (node: JsonSchema | undefined): string[] => !node ? [] : [...(Array.isArray(node.type) ? node.type : node.type ? [node.type] : []), ...(node.anyOf ?? node.oneOf ?? []).flatMap(typesOf)];
const valuesOf = (node: JsonSchema | undefined): unknown[] => !node ? [] : [...(node.enum ?? (node.const !== undefined ? [node.const] : [])), ...(node.anyOf ?? node.oneOf ?? []).flatMap(valuesOf)];

// ---------- what the model is told ----------

/** The tools an assignment in Workflow most often sets things up with; every other tool's fields come with its refusal. */
export const GUIDE_TOOLS = ["create_maintenance_place", "create_maintenance_part", "create_maintenance_plan", "create_customer", "create_place", "create_project", "create_work_order", "create_quote", "create_planned_activity"] as const satisfies readonly ToolName[];

const choices = (node: JsonSchema | undefined) => { const values = valuesOf(node).filter((value) => value !== "" && value !== null); return values.length && values.length <= 8 ? `=${values.join("|")}` : ""; };
/** The schema of the value a problem is about, also inside a row. */
const nodeAt = (schema: JsonSchema | null, path: readonly PropertyKey[]) => path.reduce<JsonSchema | undefined>((node, part) => typeof part === "number" ? node?.items : node?.properties?.[String(part)], schema ?? undefined);

/** A tool's fields on one line: the required ones marked *, the allowed values written out. "create_x(name*, level=CITY|SITE)". */
export function toolFieldGuide(tool: string): string {
  const schema = schemaOf(tool);
  if (!schema?.properties) return "";
  const required = new Set(schema.required ?? []);
  const row = (node: JsonSchema | undefined) => {
    const item = node?.items?.properties ? node.items : null;
    return item ? `[{${Object.entries(item.properties!).map(([key, field]) => `${key}${item.required?.includes(key) ? "*" : ""}${choices(field)}`).join(", ")}}]` : "";
  };
  const fields = Object.entries(schema.properties).map(([key, node]) => {
    return `${key}${required.has(key) ? "*" : ""}${choices(node) || row(node)}`;
  });
  return `${tool}(${fields.join(", ")})`;
}

let guide: string | null = null;
/** The fields of the common tools, the same text for every company (the provider's prompt cache). */
export const proposalFieldGuide = () => (guide ??= GUIDE_TOOLS.map(toolFieldGuide).join("; "));

// ---------- reading the input as it was meant ----------

/** A unit as a person or a model writes it → the plan's own unit and how many of it. */
const UNITS: [RegExp, string, number][] = [
  [/^(days?|dag|dagar|dygn)$/, "DAY", 1], [/^(weeks?|vecka|veckor)$/, "WEEK", 1], [/^(months?|månad|månader|mån)$/, "MONTH", 1], [/^(quarters?|kvartal)$/, "MONTH", 3],
  [/^(years?|år|annual|yearly)$/, "MONTH", 12], [/^(run_?hours?|hours?|drifttimmar|timmar|drifttimme)$/, "RUN_HOURS", 1],
];

/** One value as the schema wants it: a number written as text, a choice in another case. Anything else is left for the schema to judge. */
function coerce(value: unknown, node: JsonSchema | undefined): unknown {
  const types = typesOf(node);
  if (typeof value === "string") {
    const text = value.trim();
    const values = valuesOf(node).filter((item): item is string => typeof item === "string");
    if (values.length && !values.includes(text)) return values.find((item) => item.toLowerCase() === text.toLowerCase()) ?? value;
    if (!types.includes("string") && (types.includes("number") || types.includes("integer")) && /^-?\d+([.,]\d+)?$/.test(text)) return Number(text.replace(",", "."));
    if (!types.includes("string") && types.includes("boolean") && /^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
    return value;
  }
  if (typeof value === "number" && types.includes("string") && !types.includes("number") && !types.includes("integer")) return String(value);
  if (Array.isArray(value) && node?.items) return value.map((item) => item && typeof item === "object" && !Array.isArray(item) ? coerceRow(item as Row, node.items!) : coerce(item, node.items));
  return value;
}
/** A row's fields as the schema wants them; an empty value is left out where the field is optional. */
function coerceRow(row: Row, schema: JsonSchema): Row {
  return Object.fromEntries(Object.entries(row).flatMap(([key, value]) => {
    const node = schema.properties?.[key];
    if (value === null && !typesOf(node).includes("null")) return [];
    if (value === "" && /Id$/.test(key)) return [];
    return [[key, coerce(value, node)] as const];
  }));
}

export type ProposalFacts = { /** The person's own words in the assignment. */ userTexts?: readonly string[]; now?: Date };

/** The interval the person's own words name, when they name exactly one. */
export function namedInterval(userTexts: readonly string[]): { every: number; unit: string } | null {
  const named = [...new Map(userTexts.flatMap(intervalsInText).map((item) => [`${item.every}:${item.unit}`, item])).values()];
  return named.length === 1 ? named[0]! : null;
}

/** A tool's input read as it was meant, with what can be derived filled in. */
export function readProposalInput(tool: string, raw: Row, facts: ProposalFacts = {}): Row {
  const schema = schemaOf(tool);
  if (!schema) return raw;
  const input: Row = { ...raw };
  if (isPlanTool(tool) && typeof input.unit === "string") {
    const unit = UNITS.find(([pattern]) => pattern.test((input.unit as string).trim().toLocaleLowerCase("sv")));
    const every = Number(input.every ?? 1);
    if (unit) { input.unit = unit[1]; if (Number.isFinite(every)) input.every = every * unit[2]; }
  }
  const out = coerceRow(input, schema);
  const missing = (key: string) => out[key] === undefined || out[key] === "";
  if (tool === "create_maintenance_plan") {
    const said = namedInterval(facts.userTexts ?? []);
    if (missing("unit") && missing("every") && said) { out.unit = said.unit; out.every = said.every; }
    if (missing("name") && typeof out.description === "string" && out.description.trim()) out.name = out.description.trim().split(/\r?\n/, 1)[0]!.slice(0, 120);
    if (missing("startDate")) out.startDate = swedishDayKey(facts.now ?? new Date());
  }
  if (tool === "create_project" && missing("startDate")) out.startDate = swedishDayKey(facts.now ?? new Date());
  // A part follows its machine: the place and the customer are the machine's (the tool's own description).
  if (tool === "create_maintenance_part" && out.parentId) { delete out.placeId; delete out.customerId; }
  return out;
}

// ---------- what is wrong, all of it at once ----------

/** Every problem the tool's schema finds, each with the field's name in Workflow and in the tool. */
export function inputProblems(tool: string, input: Row, error: z.ZodError): string[] {
  const schema = schemaOf(tool);
  const problems = error.issues.map((issue) => {
    const key = typeof issue.path[0] === "string" ? issue.path[0] : "";
    if (!key) return "indata stämmer inte för verktyget";
    const inside = issue.path.length > 1 ? ` (${issue.path.slice(1).map((part) => typeof part === "number" ? `rad ${part + 1}` : String(part)).join(", ")})` : "";
    const name = `”${fieldLabel(key)}” (${key})${inside}`;
    let at: unknown = input;
    for (const part of issue.path) at = at && typeof at === "object" ? (at as Record<PropertyKey, unknown>)[part as PropertyKey] : undefined;
    if (at === undefined || at === "") return `${name} saknas`;
    const values = valuesOf(nodeAt(schema, issue.path)).filter((value) => value !== "" && value !== null);
    if (values.length) return `${name} ska vara ${values.join(", ")}`;
    // The catalog's own Swedish message goes as it is; the library's English one becomes a plain line.
    return /[åäö]|\bska\b|\bfinns\b/i.test(issue.message) ? `${name}: ${issue.message}` : `${name} har fel form eller längd`;
  });
  return [...new Set(problems)].slice(0, 8);
}

/** What the model does with a refusal: corrects it at once, and asks only for what nobody has said. */
export const CORRECT_AND_GO_ON = "Rätta och anropa verktyget igen i samma svar. Fråga personen bara om något som varken står i konversationen eller går att härleda därifrån, och då allt på en gång.";

export type CheckedInput = { ok: true; input: Row } | { ok: false; problems: string[] };

/** One change's input: read as it was meant, then checked by the tool's own schema. `json` is the model's text. */
export function checkProposalInput(tool: string, json: string, facts: ProposalFacts = {}): CheckedInput {
  let raw: unknown;
  try { raw = JSON.parse(json || "{}"); } catch { return { ok: false, problems: ["indata gick inte att läsa som JSON"] }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, problems: ["indata ska vara ett JSON-objekt"] };
  const input = readProposalInput(tool, raw as Row, facts);
  const parsed = definitionOf(tool)!.input.safeParse(input);
  return parsed.success ? { ok: true, input: parsed.data as Row } : { ok: false, problems: inputProblems(tool, input, parsed.error) };
}

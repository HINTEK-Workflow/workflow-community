/**
 * Empty fields in a tool call (2026-12-21). In strict mode the model has to write every field of a tool, also those it has nothing
 * to say about. It is told to write null there, but models also write an empty text – and an empty text is not a date, an id or a
 * choice, so the tool refused a call that was right in everything else. Here an empty text (or a null) in a field that may be left
 * out, and that the tool's own schema does not accept, is read as left out.
 *
 * A field where an empty text is a real value (a description, say) keeps it, and a required field keeps it too, so that the check
 * still tells that it is missing. Pure: no database, no provider.
 */
import { z } from "zod";

/** Told with every tool that changes something in a mission: for an update an empty text means that the field is emptied. */
export const EMPTY_FIELDS_NOTE = "Fält som inte ska ändras, eller som du inte har någon uppgift om: null. Tom text tömmer fältet.";

type Row = Record<string, unknown>;
export type JsonSchema = { type?: string | string[]; enum?: unknown[]; const?: unknown; properties?: Record<string, JsonSchema>; required?: string[]; items?: JsonSchema; anyOf?: JsonSchema[]; oneOf?: JsonSchema[]; format?: string; pattern?: string; minLength?: number };

const read = new WeakMap<z.ZodType, JsonSchema>();
function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const known = read.get(schema);
  if (known) return known;
  const made = z.toJSONSchema(schema, { io: "input" }) as JsonSchema;
  read.set(schema, made);
  return made;
}

const partsOf = (node: JsonSchema): JsonSchema[] => node.anyOf ?? node.oneOf ?? [node];
const typesOf = (node: JsonSchema) => Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
/** Whether the schema takes the empty value as it stands. A node without a type takes anything. */
function takesEmpty(node: JsonSchema, value: "" | null): boolean {
  return partsOf(node).some((part) => {
    const values = part.enum ?? (part.const !== undefined ? [part.const] : null);
    if (values) return values.includes(value);
    const types = typesOf(part);
    if (!types.length) return true;
    if (value === null) return types.includes("null");
    return types.includes("string") && !part.minLength && !part.format && (!part.pattern || new RegExp(part.pattern).test(""));
  });
}

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function readPart(value: unknown, node: JsonSchema | undefined): unknown {
  if (!node) return value;
  if (Array.isArray(value)) { const items = partsOf(node).find((part) => part.items)?.items; return items ? value.map((item) => readPart(item, items)) : value; }
  if (!isRow(value)) return value;
  const shape = partsOf(node).find((part) => part.properties);
  if (!shape) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const field = shape.properties![key];
    const empty = item === null ? null : typeof item === "string" && !item.trim() ? "" : undefined;
    if (!field || empty === undefined || takesEmpty(field, empty)) return [[key, readPart(item, field)] as const];
    if (!shape.required?.includes(key)) return [];
    return [[key, empty === "" && takesEmpty(field, null) ? null : item] as const];
  }));
}

/** A tool call's input with the fields that are only empty left out, at every level. */
export function withoutEmptyFields(schema: z.ZodType, input: Row): Row {
  const node = jsonSchemaOf(schema);
  const out = readPart(input, node) as Row;
  // A rule written in code (a time of day, a version number) is not in the JSON schema: the field itself is asked.
  const shape = schema instanceof z.ZodObject ? schema.shape as Record<string, z.ZodType> : {};
  return Object.fromEntries(Object.entries(out).filter(([key, value]) => value !== "" || !shape[key] || node.required?.includes(key) || shape[key].safeParse(value).success));
}

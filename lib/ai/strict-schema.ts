/**
 * The answer schemas as the provider gets them in strict mode (2026-12-08, before the first real runs on Azure). Workflow's zod schemas
 * say how long a text may be (maxLength/minLength). The provider's strict structured output does not support those keywords – depending
 * on the API version the whole call is refused, or the limit is ignored and a slightly long text then failed the schema check after the
 * answer was paid for. So the provider gets the schema without them (the limit is told in the field's description instead), and the
 * answer is fitted to the limits before it is checked: a too long text is cut, a too long list is shortened. Pure, so it is tested
 * without a provider.
 */
import type { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";

type Schema = Record<string, unknown>;
const DROPPED = ["minLength", "maxLength"] as const;

function resolve(node: Schema, root: Schema): Schema {
  const ref = node.$ref;
  if (typeof ref !== "string" || !ref.startsWith("#/")) return node;
  let target: unknown = root;
  for (const part of ref.slice(2).split("/")) target = target && typeof target === "object" ? (target as Schema)[part] : undefined;
  return target && typeof target === "object" ? target as Schema : node;
}

/** The schema without the string-length keywords; a dropped maximum is told in the description ("Högst 200 tecken."). */
export function providerSchema<T>(schema: T): T {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== "object") return value;
    const node = value as Schema;
    const out: Schema = {};
    for (const [key, item] of Object.entries(node)) if (!(DROPPED as readonly string[]).includes(key)) out[key] = walk(item);
    if (typeof node.maxLength === "number") {
      const hint = `Högst ${node.maxLength} tecken.`;
      out.description = typeof node.description === "string" && node.description ? `${node.description} ${hint}` : hint;
    }
    return out;
  };
  return walk(schema) as T;
}

/** The answer fitted to the schema's own limits: texts cut at maxLength and lists at maxItems, all the way down. */
export function fitToSchema(value: unknown, schema: Schema, root: Schema = schema): unknown {
  const node = resolve(schema, root);
  const choices = (node.anyOf ?? node.oneOf) as Schema[] | undefined;
  if (choices?.length) {
    // The first part whose type matches the value (a text or null, an object or null).
    const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value;
    const match = choices.map((choice) => resolve(choice, root)).find((choice) => {
      const types = Array.isArray(choice.type) ? choice.type : [choice.type];
      return types.includes(kind) || (kind === "number" && types.includes("integer"));
    });
    return match ? fitToSchema(value, match, root) : value;
  }
  if (typeof value === "string" && typeof node.maxLength === "number" && value.length > node.maxLength) return value.slice(0, node.maxLength);
  if (Array.isArray(value)) {
    const items = node.items && typeof node.items === "object" && !Array.isArray(node.items) ? node.items as Schema : null;
    const list = typeof node.maxItems === "number" ? value.slice(0, node.maxItems) : value;
    return items ? list.map((item) => fitToSchema(item, items, root)) : list;
  }
  if (value && typeof value === "object") {
    const properties = (node.properties ?? {}) as Record<string, Schema>;
    return Object.fromEntries(Object.entries(value as Schema).map(([key, item]) => [key, properties[key] ? fitToSchema(item, properties[key], root) : item]));
  }
  return value;
}

/**
 * Why a response ended without a whole answer, in Swedish: the provider's `incomplete_details.reason`. The output limit holds the
 * model's reasoning as well, so "max_output_tokens" is the usual one with a reasoning model.
 */
export function incompleteMessage(reason: string | null | undefined) {
  if (reason === "content_filter") return "AI-leverantörens innehållsfilter stoppade svaret.";
  if (reason === "max_output_tokens") return "Svaret blev för långt för AI-modellens gräns och avbröts.";
  return "AI-leverantören avslutade svaret innan det var klart.";
}

/**
 * The answer's text format: the zod schema as strict JSON Schema, without the string-length keywords (above). A plain object, so the
 * request never carries the SDK's own parser; `checked` is the full schema the answer is fitted to.
 */
export function strictTextFormat(schema: z.ZodType<unknown>, name: string) {
  const format = zodTextFormat(schema, name);
  const full = format.schema as Schema;
  return { format: { type: "json_schema" as const, name: format.name, strict: true, schema: providerSchema(full) }, checked: full };
}

/**
 * The finished answer, checked (2026-12-08). An incomplete response – the output limit, which also holds the model's reasoning, or the
 * content filter – says so in Swedish (code incomplete_<reason>) instead of failing as unreadable JSON; the answer is fitted to the
 * schema's own limits and then checked against the schema, as with every adapter.
 */
export function checkedAnswer<T>(response: { status?: string | null; incomplete_details?: { reason?: string | null } | null }, text: string, schema: z.ZodType<T>, checked: Schema): T {
  if (response.status === "incomplete") {
    const reason = response.incomplete_details?.reason ?? "unknown";
    throw Object.assign(new Error(incompleteMessage(reason)), { code: `incomplete_${reason}` });
  }
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("AI-leverantören returnerade inget verifierbart svar."); }
  return schema.parse(fitToSchema(parsed, checked));
}

import {
  ADMIN_PERMISSION, LIMITS, RECORD_LABEL, REGISTER_SCHEMA_VERSION, type ConnectorDefinition, type ConnectorInput, type ConnectorOperation, type ConnectorReturns,
  type OperationEffect, type RecordKind, type ValueType,
} from "./definition";
import { applyTransform, type Transform } from "./mapping";

/**
 * Kunskapsregistret (2026-12-19): what a published connection can do, read out of its own definition in the same shape as
 * Workflow's tool catalogue (lib/tools/catalog.ts: a name, a description, the effect, the right and the input). One list for the
 * chat, MCP and the search; nothing here knows any one connection, and no connection has AI code of its own
 * (tests/connector-register.test.ts refuses code that names one).
 *
 * Pure: no database, no network, no model. The server side – which connections a company has switched on, the two permissions and
 * the call itself – is in ./register-server.ts.
 *
 * - An entry exists only for a call that describes itself (schemaVersion 2 and later). A version 1 definition gives none.
 * - The input is checked against the call's own types before anything is sent, and only the call's own inputs are taken.
 * - The answer is cut down to the fields the definition names (`returns`): a closed projection with a type per field, a length
 *   limit per text and a row limit per list. What the other system sends beyond that is never shown, stored or passed on, and
 *   what is passed on is data – never instructions.
 */
export type RegisterEntry = {
  /** `<connection>.<call>`: the connection's short name and the call's id. */
  name: string;
  connector: string;
  connectorName: string;
  function: string;
  title: string;
  description: string;
  effect: OperationEffect;
  /** A grant in Workflow (customers:read …) or admin. */
  permission: string;
  record: RecordKind;
  recordLabel: string;
  /** JSON Schema of the input, as the catalogue's tools have. */
  input: { type: "object"; properties: Record<string, { type: string; format?: string; description: string }>; required: string[]; additionalProperties: false };
  returns: ConnectorReturns;
};

export const REGISTER_LIMITS = {
  /** Rows of a list answer that are shown and passed on. */
  rows: 50,
  /** Characters of one text value. */
  text: 500,
  /** Entries listed at once (a company's switched-on connections, all their calls). */
  entries: 200,
} as const;

const JSON_TYPE: Record<ValueType, { type: string; format?: string }> = { text: { type: "string" }, number: { type: "number" }, date: { type: "string", format: "date" }, boolean: { type: "boolean" } };
const TYPE_WORD: Record<ValueType, string> = { text: "text", number: "tal", date: "datum (ÅÅÅÅ-MM-DD)", boolean: "ja eller nej" };

/** Whether a call describes itself, and so has a place in the register. */
export const describesItself = (op: ConnectorOperation): op is ConnectorOperation & { description: string; effect: OperationEffect; record: RecordKind; permission: string; returns: ConnectorReturns } =>
  Boolean(op.description && op.effect && op.record && op.permission && op.returns);

function inputSchema(inputs: readonly ConnectorInput[]): RegisterEntry["input"] {
  return {
    type: "object",
    properties: Object.fromEntries(inputs.map((item) => [item.id, { ...JSON_TYPE[item.type ?? "text"], description: item.description ? `${item.label}: ${item.description}` : item.label }])),
    required: inputs.filter((item) => item.required).map((item) => item.id),
    additionalProperties: false,
  };
}

/** The register's entries of one connection. Empty for a definition whose calls do not describe themselves (version 1). */
export function registerEntries(template: { key: string; name: string }, definition: ConnectorDefinition): RegisterEntry[] {
  if (definition.schemaVersion < REGISTER_SCHEMA_VERSION) return [];
  return definition.operations.filter(describesItself).map((op) => ({
    name: `${template.key}.${op.id}`,
    connector: template.key,
    connectorName: template.name,
    function: op.id,
    title: op.name,
    description: op.description,
    effect: op.effect,
    permission: op.permission,
    record: op.record,
    recordLabel: RECORD_LABEL[op.record],
    input: inputSchema(op.inputs ?? []),
    returns: op.returns,
  }));
}

/** Whether the person holds the right a call names. `can` is the person's own check (ctx.can); admin is the company's admin. */
export function holdsPermission(permission: string, person: { admin: boolean; can: (subject: string, action: string) => boolean }): boolean {
  if (person.admin) return true;
  if (permission === ADMIN_PERMISSION) return false;
  const [subject, action] = permission.split(":");
  return Boolean(subject && action && person.can(subject, action));
}

const CONTROL = /[\u0000-\u001f\u007f]/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A call's input, checked against its own types: only the call's inputs, each of its type, every required one present. The values
 * come back as the short lines the engine fills into the request. Never throws.
 */
export function parseFunctionInput(op: ConnectorOperation, raw: unknown): { ok: true; input: Record<string, string> } | { ok: false; problem: string } {
  const given = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const known = new Map((op.inputs ?? []).map((item) => [item.id, item]));
  const unknown = Object.keys(given).find((key) => !known.has(key));
  if (unknown) return { ok: false, problem: `Indata ${unknown.slice(0, 32)} finns inte i anropet.` };
  const input: Record<string, string> = {};
  for (const item of known.values()) {
    const value = given[item.id];
    if (value === undefined || value === null || value === "") {
      if (item.required) return { ok: false, problem: `${item.label} saknas.` };
      continue;
    }
    const type = item.type ?? "text";
    const wrong = { ok: false as const, problem: `${item.label}: ska vara ${TYPE_WORD[type]}.` };
    if (type === "number") {
      const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim().replace(",", ".")) : NaN;
      if (!Number.isFinite(number)) return wrong;
      input[item.id] = String(number);
    } else if (type === "boolean") {
      if (value !== true && value !== false && value !== "true" && value !== "false") return wrong;
      input[item.id] = String(value);
    } else {
      if (typeof value !== "string" && typeof value !== "number") return wrong;
      const line = String(value).trim();
      if (type === "date" && (!DAY.test(line) || Number.isNaN(Date.parse(`${line}T00:00:00Z`)))) return wrong;
      if (line.length > LIMITS.valueLength || CONTROL.test(line)) return { ok: false, problem: `${item.label}: för lång eller med otillåtna tecken.` };
      if (line) input[item.id] = line;
      else if (item.required) return { ok: false, problem: `${item.label} saknas.` };
    }
  }
  return { ok: true, input };
}

const at = (value: unknown, path: string): unknown => {
  let current = value;
  for (const name of path.split(".")) {
    if (!current || typeof current !== "object" || Array.isArray(current) || !Object.prototype.hasOwnProperty.call(current, name)) return undefined;
    current = (current as Record<string, unknown>)[name];
  }
  return current;
};

/**
 * One value of the answer as its declared type, or undefined when it is something else (then it is left out). A field with a fixed
 * conversion (fältmappning, ./mapping.ts) goes through it first.
 */
function typed(raw: unknown, type: ValueType, transform?: Transform): string | number | boolean | undefined {
  const value = transform ? applyTransform(raw, transform) : raw;
  if (value === null || value === undefined) return undefined;
  if (type === "number") return typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : undefined;
  if (type === "boolean") return typeof value === "boolean" ? value : undefined;
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  // Text from another system: one line of limited length, without control characters.
  const line = String(value).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, REGISTER_LIMITS.text);
  if (type === "date") return /^\d{4}-\d{2}-\d{2}/.test(line) ? line.slice(0, 25) : undefined;
  return line;
}

export type ProjectedAnswer = {
  kind: ConnectorReturns["kind"];
  /** The declared fields, in the definition's order: what each column is called and its type. */
  columns: { path: string; label: string; type: ValueType }[];
  /** The rows, each keyed by the field's path; one row for a record, none for `none`. */
  rows: Record<string, string | number | boolean>[];
  /** Rows the other system sent beyond the limit. */
  more: number;
};

/**
 * The answer cut down to the fields the definition names. Everything else the other system sent is dropped here, so a field nobody
 * declared can never be shown, kept or reach a model.
 */
export function projectAnswer(returns: ConnectorReturns, json: unknown, limit: number = REGISTER_LIMITS.rows): ProjectedAnswer {
  const columns = returns.fields.map((item) => ({ path: item.path, label: item.label, type: item.type }));
  if (returns.kind === "none") return { kind: "none", columns: [], rows: [], more: 0 };
  const row = (source: unknown) => {
    const out: Record<string, string | number | boolean> = {};
    for (const field of returns.fields) { const value = typed(at(source, field.path), field.type, field.transform); if (value !== undefined) out[field.path] = value; }
    return out;
  };
  if (returns.kind === "record") {
    // Some systems answer a question about one record with a list of one: its first row is the record.
    const record = Array.isArray(json) ? json[0] : json;
    return { kind: "record", columns, rows: record && typeof record === "object" && !Array.isArray(record) ? [row(record)] : [], more: 0 };
  }
  const list = returns.rows ? at(json, returns.rows) : json;
  const items = Array.isArray(list) ? list : [];
  return { kind: "list", columns, rows: items.slice(0, limit).map(row), more: Math.max(0, items.length - limit) };
}

/** A value of the answer by its path, for the engine's own list reader (the next cursor). Never an expression: names with dots. */
export const answerValue = (json: unknown, path: string): unknown => at(json, path);
/** How many rows a list answer had before any limit, for the list reader's own count. */
export function answerRowCount(returns: ConnectorReturns, json: unknown): number {
  const list = returns.rows ? at(json, returns.rows) : json;
  return Array.isArray(list) ? list.length : 0;
}

export type MappedRow = Record<string, string | number | boolean>;
/**
 * Fältmappning: the rows of a projected answer keyed by Workflow's own field names (`to`) in place of the other system's paths.
 * Only the fields the definition maps are there; a field without `to` is shown to a person but is no part of the common model.
 */
export function mappedRows(returns: ConnectorReturns, answer: ProjectedAnswer): MappedRow[] {
  const targets = returns.fields.flatMap((field) => (field.to ? [[field.path, field.to] as const] : []));
  return answer.rows.map((row) => { const out: MappedRow = {}; for (const [path, to] of targets) if (row[path] !== undefined) out[to] = row[path]; return out; });
}

/**
 * What a model is told about an answer whose content may NOT be sent to the AI provider (the company's second permission is off):
 * that the answer was shown to the person, and how many rows it had. Never a value, a label of a value or a field of the answer.
 */
export function withheldAnswer(answer: ProjectedAnswer): { shownToPerson: true; rows: number; more: number; note: string } {
  return { shownToPerson: true, rows: answer.rows.length, more: answer.more, note: "Svaret visades för personen i Workflow. Innehållet får inte skickas till AI-leverantören, så det finns inte här." };
}

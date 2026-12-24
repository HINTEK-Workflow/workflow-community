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
import { withoutEmptyFields, type JsonSchema } from "@/lib/ai/empty-fields";
import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { fieldLabel } from "@/lib/tools/field-labels";
import { SWEDISH_WEEKDAYS, swedishDayKey, swedishInstant, swedishParts, swedishWeekdayDates } from "@/lib/swedish-time";
import { VALUE_LABELS, valueLabel } from "@/lib/tools/value-labels";

type Row = Record<string, unknown>;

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

/** A field that holds an instant (z.iso.datetime in the tool's schema), also when it may be left out. */
const isInstantField = (node: JsonSchema | undefined): boolean => Boolean(node) && (node!.format === "date-time" || (node!.anyOf ?? node!.oneOf ?? []).some(isInstantField));

/** One value as the schema wants it: a number written as text, a choice in another case. Anything else is left for the schema to judge. */
function coerce(value: unknown, node: JsonSchema | undefined): unknown {
  const types = typesOf(node);
  if (typeof value === "string") {
    const text = value.trim();
    const values = valuesOf(node).filter((item): item is string => typeof item === "string");
    if (values.length && !values.includes(text)) return values.find((item) => item.toLowerCase() === text.toLowerCase()) ?? value;
    if (!types.includes("string") && (types.includes("number") || types.includes("integer")) && /^-?\d+([.,]\d+)?$/.test(text)) return Number(text.replace(",", "."));
    if (!types.includes("string") && types.includes("boolean") && /^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
    // A clock time is written in Swedish time and saved as the instant (2026-12-23): "2026-12-23T07:00" is seven in Sweden, summer and winter.
    if (isInstantField(node)) return swedishInstant(text)?.toISOString() ?? value;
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
    // The model reads fixed values in Workflow's own words ("I drift"); written back that way, they are the code again.
    if (typeof value === "string" && VALUE_LABELS[key]) {
      const codes = valuesOf(node).filter((item): item is string => typeof item === "string");
      const word = value.trim().toLocaleLowerCase("sv");
      if (!codes.includes(value.trim())) value = codes.find((code) => valueLabel(key, code)?.toLocaleLowerCase("sv") === word) ?? value;
    }
    return [[key, coerce(value, node)] as const];
  }));
}

/** Words by which a text calls something the AI's own proposal. */
const OWN_PROPOSAL = /\b(mitt|mina|vårt) (eget )?förslag\b|\bförslag från (mig|ai|hintego)|\b(ai|hintego)\S*( ai)?:?s (eget )?förslag/i;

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
  const out = withoutEmptyFields(definitionOf(tool)!.input, coerceRow(input, schema));
  const missing = (key: string) => out[key] === undefined || out[key] === "";
  if (tool === "create_maintenance_plan") {
    const said = namedInterval(facts.userTexts ?? []);
    if (missing("unit") && missing("every") && said) { out.unit = said.unit; out.every = said.every; }
    if (missing("name") && typeof out.description === "string" && out.description.trim()) out.name = out.description.trim().split(/\r?\n/, 1)[0]!.slice(0, 120);
    if (missing("startDate")) out.startDate = swedishDayKey(facts.now ?? new Date());
  }
  // Vems intervallet är avgör servern (2026-12-23: a plan's text said "Intervall 6 månader är mitt förslag" about the person's own
  // interval). When the person named the interval, a sentence of the plan's text that calls it the AI's proposal is left out.
  if (isPlanTool(tool) && out.every !== undefined && out.unit !== undefined && (facts.userTexts ?? []).flatMap(intervalsInText).some((said) => said.every === out.every && said.unit === out.unit)) {
    for (const key of ["name", "description"]) if (typeof out[key] === "string" && OWN_PROPOSAL.test(out[key] as string)) {
      const kept = (out[key] as string).split(/(?<=[.!?])\s+|\n+/).filter((sentence) => !OWN_PROPOSAL.test(sentence)).join(" ").trim();
      if (kept || key === "description") out[key] = kept;
    }
  }
  if (tool === "create_project" && missing("startDate")) out.startDate = swedishDayKey(facts.now ?? new Date());
  // A part follows its machine: the place and the customer are the machine's (the tool's own description).
  if (tool === "create_maintenance_part" && out.parentId) { delete out.placeId; delete out.customerId; }
  // Typ is the company's own word; a code the model made up is said in Swedish, or left out when it says nothing (2026-12-23: "Typ: MACHINE").
  if (/_maintenance_part$/.test(tool) && typeof out.partType === "string" && out.partType.trim() in PART_TYPE_CODES) {
    const word = PART_TYPE_CODES[out.partType.trim()];
    if (word) out.partType = word; else delete out.partType;
  }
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
    if (isInstantField(nodeAt(schema, issue.path))) return `${name} ska vara ett klockslag i svensk tid, skrivet ÅÅÅÅ-MM-DDTHH:MM (till exempel 2026-10-09T07:00), och ett som finns`;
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
  if (!parsed.success) return { ok: false, problems: inputProblems(tool, input, parsed.error) };
  // What only the person decides, and the day a weekday in the person's words means: the server's own reading, not the model's.
  const own = [personChoiceProblem(tool, parsed.data as Row, facts.userTexts ?? []), weekdayProblem(facts.userTexts ?? [], parsed.data as Row, { now: facts.now, past: PAST_TIME_TOOLS.has(tool) })].filter((problem): problem is string => Boolean(problem));
  return own.length ? { ok: false, problems: own } : { ok: true, input: parsed.data as Row };
}

// ---------- what only the person decides ----------

/**
 * Val som bara personen gör (2026-12-23: HINTEGO ai valde själv "omedelbar åtgärd" på en avvikelse). The value counts only when
 * the person's own words name it; otherwise the model is told to ask, with the choices in Workflow's own words. One row per such field.
 */
const PERSON_CHOICES: Readonly<Record<string, { field: string; values: Readonly<Record<string, RegExp>>; reply?: Readonly<Record<string, RegExp>> }>> = {
  create_deviation: { field: "category", values: { IMMEDIATE: /omedelbar|omgående|akut|genast|brådskande|på en gång/i, ROUTINE: /rutin|översyn|inte bråttom|kan vänta|ingen brådska/i }, reply: { IMMEDIATE: /direkt|nu/i, ROUTINE: /senare|vanlig/i } },
};

/** What is wrong with a choice the model made for the person, or null. `userTexts`: the person's own words in the assignment. */
export function personChoiceProblem(tool: string, input: Row, userTexts: readonly string[]): string | null {
  const choice = PERSON_CHOICES[tool];
  if (!choice || input[choice.field] === undefined) return null;
  // A short reply to the question may be one plain word ("direkt"); in a longer text only the words that cannot mean anything else count.
  const short = (text: string) => text.trim().split(/\s+/).length <= 4;
  const said = Object.entries(choice.values).filter(([value, words]) => userTexts.some((text) => words.test(text) || (short(text) && choice.reply?.[value]?.test(text)))).map(([value]) => value);
  if (said.length === 1 && said[0] === input[choice.field]) return null;
  const name = `”${fieldLabel(choice.field)}” (${choice.field})`;
  const options = Object.keys(choice.values).map((value) => `${valueLabel(choice.field, value) ?? value} (${value})`).join(" eller ");
  if (said.length === 1) return `${name}: personen har valt ${valueLabel(choice.field, said[0]) ?? said[0]} (${said[0]})`;
  return `${name} väljer personen själv och har inte sagt vilket. Lägg inget förslag nu: fråga personen om det ska vara ${options}, med de svenska orden, och välj aldrig åt personen`;
}

// ---------- the day a weekday means ----------

/** Tools whose time has already been: "på onsdag" then means the latest Wednesday (today counts), never the coming one. */
const PAST_TIME_TOOLS = new Set(["report_time", "correct_time_entry", "propose_time_entry"]);
const WEEKDAY_WORD = new RegExp(`(?<![a-zåäö])(i\\s+|förra\\s+)?(${SWEDISH_WEEKDAYS.join("|")})(s|en|ens)?(?![a-zåäö])`, "gi");
const HAS_WEEKDAY = new RegExp(WEEKDAY_WORD.source, "i");
/** Words that make a weekday something else than one day counted from today: a recurrence, or another way of saying which day. */
const OTHER_DAY_WORDS = new RegExp(`(?<![a-zåäö])(varje|varannan|var|alla|nästa|om)\\s+(\\S+\\s+)?(${SWEDISH_WEEKDAYS.join("|")}|vecka|veckor|veckan|månad)|\\d{1,2}\\s*[/.]\\s*\\d{1,2}|\\d{4}-\\d{2}-\\d{2}|(?<![a-zåäö])(i ?morgon|i ?övermorgon|i ?går|i ?dag|idag|imorgon|igår|vecka \\d|v\\.? ?\\d|den \\d|januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december)`, "i");

/** The one day the person's words name by its weekday, counted from today in Swedish time; null when they name none, several or say the day another way. */
export function weekdayNamed(text: string, options: { now?: Date; past?: boolean } = {}): { weekday: string; day: string } | null {
  if (OTHER_DAY_WORDS.test(text)) return null;
  const found = [...text.matchAll(WEEKDAY_WORD)].map((match) => ({ weekday: match[2]!.toLowerCase(), earlier: /förra/i.test(match[1] ?? "") || (/^i\s/i.test(match[1] ?? "") && match[3] === "s") }));
  if (new Set(found.map((item) => item.weekday)).size !== 1) return null;
  const { weekday, earlier } = found[0]!;
  const now = options.now ?? new Date();
  const dates = swedishWeekdayDates(now);
  const today = swedishDayKey(now);
  const todayIsIt = SWEDISH_WEEKDAYS[swedishParts(now).weekday] === weekday;
  return { weekday, day: earlier ? dates.past[weekday]! : options.past ? (todayIsIt ? today : dates.past[weekday]!) : dates.coming[weekday]! };
}

/** Every day a proposal's input holds (a day, or an instant as its Swedish day), all the way down. */
function daysIn(value: unknown, into = new Set<string>(), depth = 0): Set<string> {
  if (depth > 5) return into;
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) into.add(value);
    else if (/^\d{4}-\d{2}-\d{2}T/.test(value)) { const instant = swedishInstant(value); if (instant) into.add(swedishDayKey(instant)); }
  } else if (Array.isArray(value)) for (const item of value.slice(0, 50)) daysIn(item, into, depth + 1);
  else if (value && typeof value === "object") for (const item of Object.values(value as Row)) daysIn(item, into, depth + 1);
  return into;
}

/**
 * Veckodagen räknas av servern (2026-12-23: "klart senast på onsdag" blev i dag, en onsdag). When the person's latest words
 * that name a day name it by one weekday, the proposal's day must be that day – the coming one, strictly after today, or for time
 * that has been the latest one. What is wrong, with the right day, or null. `userTexts`: the person's words, the newest first.
 */
export function weekdayProblem(userTexts: readonly string[], input: Row, options: { now?: Date; past?: boolean } = {}): string | null {
  // The newest words that say anything about a day decide: a later "den 30/12 i stället" takes over from an earlier "på fredag".
  const text = userTexts.find((item) => HAS_WEEKDAY.test(item) || OTHER_DAY_WORDS.test(item));
  if (!text) return null;
  const named = weekdayNamed(text, options);
  const days = daysIn(input);
  if (!named || !days.size || days.has(named.day)) return null;
  const now = options.now ?? new Date();
  return `Personen skrev ${named.weekday}: det är ${named.weekday} ${named.day} (i dag är ${SWEDISH_WEEKDAYS[swedishParts(now).weekday]} ${swedishDayKey(now)}), inte ${[...days].join(" eller ")}. Använd ${named.day} och skriv veckodag och datum i svaret`;
}

// ---------- the customer the person named ----------

const PART_TYPE_CODES: Readonly<Record<string, string>> = { MACHINE: "Maskin", COMPONENT: "Komponent", PART: "Del", OTHER: "", UNKNOWN: "" };
/** Where a name ends: the next clause, not the customer ("hos Brf Lärkan och byt filter", "hos Brf Lärkan på fredag"). */
const NAME_ENDS = /\s+(och|som|med|i|på|till|ska|skall|för|att|den|där|när|innan|efter|senast|klart|var|varje)(?=\s|$).*$/i;

/**
 * The names the person's words put the work at: "hos Brf Lärkan", "åt Elana". Only words to search the customer register with; the
 * register decides whether any of them is a customer.
 */
export function namedAt(userTexts: readonly string[]): string[] {
  const names = userTexts.flatMap((text) => [...text.matchAll(/(?<![a-zåäö])(?:hos|åt)\s+([^,.;:!?\n"”]{3,80})/gi)].map((match) => match[1]!.replace(NAME_ENDS, "").trim().split(/\s+/).slice(0, 5).join(" ")));
  return [...new Set(names.filter((name) => name.length >= 3))].slice(0, 3);
}

/** The tools that make something a customer can own, with the fields that already say whose it is. */
const OWNED_BY: Readonly<Record<string, readonly string[]>> = {
  create_work_order: ["customerId", "projectId", "facilityId", "sourceTaskId", "workOrderId"], create_project: ["customerId"], create_quote: ["customerId", "projectId"],
  create_maintenance_part: ["customerId", "parentId", "placeId"],
};
/** Whether something is made without any tie to a customer. `refs`: a card's step may be tied to an earlier step instead. */
export const lacksCustomer = (tool: string, input: Row, refs: Row = {}) => Boolean(OWNED_BY[tool]) && OWNED_BY[tool]!.every((field) => !input[field] && !refs[field]);

// ---------- a customer that may already be there ----------

const plainName = (value: unknown) => String(value ?? "").toLocaleLowerCase("sv").replace(/[^a-zåäöéü0-9]+/g, " ").trim();
/**
 * The customers whose name or company holds the new customer's name as whole words, or the other way round: "Brf Lärkan" and
 * "PLATS-PROV 114226 Brf Lärkan" are similar, "Lärkans El" and "Brf Lärkan" are not. Each customer once.
 */
export function similarCustomers(input: Row, customers: readonly Row[]): Row[] {
  const name = plainName(input.name);
  if (name.length < 3) return [];
  const within = (part: string, whole: string) => part.length >= 3 && ` ${whole} `.includes(` ${part} `);
  const seen = new Set<string>();
  return customers.filter((customer) => {
    const id = String(customer.id ?? "");
    if (!id || seen.has(id)) return false;
    const hit = [plainName(customer.name), plainName(customer.company)].some((other) => within(name, other) || within(other, name));
    if (hit) seen.add(id);
    return hit;
  });
}

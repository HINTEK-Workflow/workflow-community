import { z } from "zod";
import { AliasMap, type AliasKind } from "@/lib/ai/alias";
import { formatRuleAnswer, type RuleCitation } from "@/lib/ai/assistant-rules";
import { aiMay, sharesWork, sourceAllowed, type AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { isChatProposalTool } from "@/lib/ai/chat-proposals";
import type { ProviderTool } from "@/lib/ai/structured-provider";
import { FIND_TOOLS, FIND_TOOLS_CALLS, findTools } from "@/lib/ai/tool-selection";
import { isToolName, TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { withoutMaterialPrices } from "@/lib/workflow/material-prices";
import type { MaterialRow } from "@/lib/workflow/expenses";
import { quoteLineNumbers } from "@/lib/quotes/model";

/**
 * The read tools Workflow AI may call while it answers (plan 2026-10-01, fas 1): the same small tools as the API and
 * MCP, run in the person's own session, so an answer never holds more than the person may see. Only reading – the
 * list is fixed here, and a tool that creates, changes or removes can never be added to it by a model. What a tool
 * returns goes to the model as data with names as aliases, cut to a bounded size, and each row gets a source key the
 * answer can cite.
 */
// list_notifications since 2026-10-05: "what is late or needs following up" in an open question had no tool.
// search_articles and get_article_price_history since 2026-10-08: the company's own prices (catalogue read right, Cloud only).
// list_team_work since 2026-10-09 (AI-beslut 3): the team's late and waiting work, under the admin's switch Lagöversikt.
// list_documents since 0.87.0 (Dokument): the names of a customer's and its places' documents – never their contents.
const BASE_READ_TOOLS = ["search", "get_task", "get_project", "get_customer", "list_my_work", "list_notifications", "list_projects", "list_planned_activities", "list_time_entries", "search_articles", "get_article_price_history", "list_team_work", "list_documents"] as const satisfies readonly ToolName[];
// Workflow AI som experten på systemet (2026-11-21): the help search (Hur gör jag?), quotes, what waits to be invoiced, maintenance and
// the machines' alarms. Quotes and invoicing go with selling prices only; a quote line's purchase price and markup never reach the model.
export const KNOWLEDGE_READ_TOOLS = ["search_help", "list_task_types", "list_quotes", "get_quote", "list_company_invoice_bases", "get_invoicing_overview", "list_maintenance_parts", "get_maintenance_part", "list_maintenance_due", "list_machine_alarms"] as const satisfies readonly ToolName[];
// Räkneverktygen (#62 etapp 4, 2026-12-09): counts and sums over every row the person may read, instead of a list cut at 12 rows.
export const AGGREGATE_READ_TOOLS = ["count_work", "count_work_period", "count_time", "count_deviations"] as const satisfies readonly ToolName[];
// #62 etapp 5 (2026-12-09): the read tools for Underhåll and förrådet, driftronderna, Min dag, kapaciteten, statistiken, ändringshistoriken,
// inköpen, nyheterna och tavlorna – so the chat can read what the new write tools need (their ids) and answer about it.
export const MODULE_READ_TOOLS = ["list_maintenance_places", "get_maintenance_item", "list_store_items", "list_rounds", "list_round_follow_ups", "get_my_day", "get_planning_capacity",
  "get_project_statistics", "get_project_portfolio", "get_task_statistics", "list_record_changes", "list_purchases", "list_news", "list_boards"] as const satisfies readonly ToolName[];
export const ASSISTANT_READ_TOOLS = [...BASE_READ_TOOLS, ...KNOWLEDGE_READ_TOOLS, ...AGGREGATE_READ_TOOLS, ...MODULE_READ_TOOLS] as const satisfies readonly ToolName[];
const isAggregateTool = (name: string) => (AGGREGATE_READ_TOOLS as readonly string[]).includes(name);
/** How many rows of a counting tool's lists (groups, periods) the model gets; other lists are cut at LIST_MAX. */
const AGGREGATE_LIST_MAX = 31;
export type AssistantToolName = (typeof ASSISTANT_READ_TOOLS)[number];

/** How many tool calls one answer may make, and how much of a tool's answer the model gets. */
export const ASSISTANT_MAX_TOOL_CALLS = 3;
export const TOOL_OUTPUT_MAX_CHARS = 6_000;
const LIST_MAX = 12;
/** The first source key a tool may hand out; the keys before it belong to the sources sent with the question. */
const FIRST_TOOL_SOURCE = 7;
const LAST_SOURCE = 20;

/** Which of the company's sharing choices a tool needs (each choice governs only its own sources). */
function toolShared(policy: AiSharingPolicy, name: AssistantToolName) {
  if (name === "get_customer") return policy.shareCustomers;
  // Dokument (0.87.0): file names are the company's choice Dokument och bilagor ("Filnamn, …"); the files' contents never go.
  if (name === "list_documents") return policy.shareDocuments;
  if (name === "search") return policy.shareCustomers || policy.shareDocuments || sharesWork(policy);
  if (name === "list_team_work") return sharesWork(policy) && aiMay(policy, "teamOverview");
  // The help search holds no company data: Workflow's own help texts.
  if (name === "search_help") return policy.enabled && policy.shareChatContent;
  // The machines' alarms and the rules' observations: under the company's choice Maskinanalys as well as the work's.
  if (name === "list_machine_alarms") return sharesWork(policy) && policy.shareMachines;
  // Artiklar och priser: the material of the company's work, under the same choice as tasks and projects. Only what
  // the tool returns (at most 20 articles or 50 price rows) – a price file itself never goes to the AI.
  return sharesWork(policy);
}

/** The tools this company's choices allow, in a fixed order (so the provider's prompt cache holds). */
export function assistantToolNames(policy: AiSharingPolicy): AssistantToolName[] {
  return ASSISTANT_READ_TOOLS.filter((name) => toolShared(policy, name));
}

type JsonSchema = {
  type?: string | string[]; enum?: unknown[]; const?: unknown; properties?: Record<string, JsonSchema>; required?: string[]; description?: string;
  items?: JsonSchema; anyOf?: JsonSchema[]; oneOf?: JsonSchema[];
};

const typeOfValue = (value: unknown) => value === null ? "null" : typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : typeof value === "boolean" ? "boolean" : "string";

/**
 * One part of a tool's input as strict JSON Schema, all the way down (2026-12-08): an object lists every field as required with
 * `additionalProperties: false` (an optional field may be null), an array keeps its `items`, and a choice (`anyOf`) keeps its parts.
 * Before, only the top level was converted: an array lost its `items` and a nested object its fields, which the provider refuses in
 * strict mode – every mission with such a tool (material rows, a place's attributes, a post's facts) failed – and a number-or-null
 * became a string the tool then refused. Only the type and the allowed values are kept – lengths and formats are checked by the
 * tool's own schema when the call is run, so the provider never has to understand them.
 */
function strictPart(node: JsonSchema, optional: boolean): Record<string, unknown> {
  const choices = node.anyOf ?? node.oneOf;
  if (choices?.length) {
    const parts = choices.map((choice) => strictPart(choice, false));
    if (optional && !parts.some((part) => part.type === "null")) parts.push({ type: "null" });
    return { anyOf: parts };
  }
  const values = node.enum ?? (node.const !== undefined ? [node.const] : undefined);
  const declared = Array.isArray(node.type) ? node.type.filter((type) => type !== "null") : node.type ? [node.type] : [];
  const type = declared[0] ?? (values?.length ? typeOfValue(values[0]) : "string");
  const nullable = optional || (Array.isArray(node.type) && node.type.includes("null"));
  let part: Record<string, unknown>;
  if (type === "object") {
    const required = new Set(node.required ?? []);
    const properties = Object.fromEntries(Object.entries(node.properties ?? {}).map(([key, value]) => [key, strictPart(value, !required.has(key))]));
    part = { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  } else if (type === "array") {
    part = { type: "array", items: node.items ? strictPart(node.items, false) : { type: "string" } };
  } else part = { type };
  if (nullable) part.type = [part.type, "null"];
  if (values) part.enum = nullable && !values.includes(null) ? [...values, null] : values;
  return part;
}

/** A tool's input as a strict function schema (the top level is always an object). */
export function strictToolParameters(name: ToolName): Record<string, unknown> {
  const schema = z.toJSONSchema(TOOL_CATALOG[name].input, { io: "input" }) as JsonSchema;
  return strictPart({ ...schema, type: "object" }, false);
}

/**
 * A tool call's arguments as the tool expects them: a field the model left null is left out (an optional field in the tool's own
 * schema), at every level, and placeholders in every text – also in rows and nested fields – get their real names back.
 */
export function toolArgumentsFrom(argumentsJson: string, restore: (text: string) => string): Record<string, unknown> {
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return restore(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== null).map(([key, item]) => [key, walk(item)]));
    return value;
  };
  const parsed = JSON.parse(argumentsJson || "{}") as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Indata gick inte att läsa.");
  return walk(parsed) as Record<string, unknown>;
}

/**
 * What Workflow AI is told beyond the shared description (2026-10-05): when to pick the tool and what its answer
 * holds, so the model reaches the right data in one call instead of guessing or searching twice. Fixed text, so the
 * provider's prompt cache holds.
 */
export const AI_TOOL_HINTS: Partial<Record<AssistantToolName, string>> = {
  search: "Använd för ett namn, ett ordernummer eller en plats. Ge 1–3 utmärkande ord, inte hela frågan.",
  get_task: "job är jobbets läge enligt Workflows egna regler: riskStep, completeBlockedBy (vad som saknas för Färdigställ, i ordning), startTimeBlockedBy (varför tiden inte kan startas), nextStep, bookings, cancelled (Utgått) och schedule – återge dem, gissa inte. Ett protokoll har results: avsnitt med kolumner och enheter, mätvärden per rad, gränser (limits) och reglernas bedömning (validation.deviations = utanför gräns, validation.missing = saknas). Återge reglernas bedömning, gör ingen egen.",
  get_project: "Ger projektets alla uppgifter med status, klart-datum och framsteg; använd för frågor om vad som återstår i ett projekt.",
  list_my_work: "Bara användarens egna uppgifter. filter action = behöver åtgärdas (avvikelser), active = pågående, planned = planerade, done = slutförda.",
  list_notifications: "Det som är förfallet, snart ska vara klart, behöver åtgärdas eller följas upp, och ronder att göra.",
  list_planned_activities: "Ange from och to (ÅÅÅÅ-MM-DD) räknat från today i indatan.",
  list_time_entries: "Ange from och to (ÅÅÅÅ-MM-DD) räknat från today i indatan.",
  search_articles: "För frågor om vad en artikel kostar eller vilket artikel- eller E-nummer den har. Ge 1–3 ord ur benämningen eller numret. Ange pris exkl. moms med prisdatum, bekräftat datum och leverantör; gissa aldrig ett pris som inte finns i svaret.",
  get_article_price_history: "När användaren frågar hur ett pris har ändrats; articleId från search_articles.",
  list_documents: "För \"vilka dokument finns för kund X\": hitta kunden med search eller get_customer och ge customerId. För en maskin: hitta den med list_maintenance_parts och ge machinePartId. Svaret är bara dokumentens namn och fakta om dem; du kan aldrig läsa vad som står i ett dokument, så säg det om någon frågar om innehållet.",
  list_team_work: "För arbetsledarens frågor om hela lagets arbete: vad som är förfallet, snart ska vara klart, behöver åtgärdas eller väntar. Säg vad som stoppar och vem som är ansvarig, aldrig omdömen om personer.",
  search_help: "För frågor om hur något görs eller var något finns i Workflow. Ge frågans kärna med egna ord. Svara med stegen och knapparnas namn ur träffarna, och hänvisa till sidan; lova inget som inte står där.",
  list_task_types: "För \"vilket formulär eller vilken kontroll ska jag använda\": företagets egna jobbtyper och publicerade formulär med krävd nivå. Föreslå aldrig standardtext eller tillverkarnamn.",
  list_quotes: "För frågor om offerter: vilka som väntar på svar, är accepterade eller går ut. Belopp exkl. moms som Workflow räknat; räkna aldrig själv.",
  get_quote: "En offerts rader med försäljningspris och belopp, moms och status. Lova aldrig ROT, pris eller leverans; offerten skickas av personen själv.",
  list_company_invoice_bases: "För frågor om fakturaunderlag: status DRAFT är utkast som väntar på att faktureras.",
  get_invoicing_overview: "För \"vad saknas före fakturering\" och \"vad kan vi fakturera\": färdigt arbete som inte är fakturerat, utkast som väntar och offerter att följa upp. Beloppen är Workflows egna uppskattningar.",
  list_maintenance_parts: "Hitta en maskin eller del med 1–3 ord ur namnet eller märkningen; använd sedan get_maintenance_part.",
  get_maintenance_part: "En maskins planer, kommande tillfällen, öppna arbetsordrar och historik. Återge, gissa inte orsaker.",
  list_maintenance_due: "Ange from och to (ÅÅÅÅ-MM-DD) räknat från today i indatan. late = försenat, dormant = vilande till sin dag.",
  list_machine_alarms: "Larmen och reglernas observationer. Förklara försiktigt vad de kan bero på och vad en person kan kontrollera; säg aldrig att en maskin är säker eller osäker att köra, och kvittera inget.",
  count_work: "För \"hur många\", \"per kund/ansvarig/status/vecka\" och översikter över jobben: räknar alla rader, inte bara en sida. scope all för hela laget eller företaget, mine för användarens egna. Återge siffrorna; är complete false, säg att bara de första 2 000 räknades.",
  count_work_period: "För hur mycket som skapades och blev klart under en period (förra månaden, i år, per vecka). Ange from och to räknat från today.",
  count_time: "För timmar per person, projekt, arbetsorder eller vecka. Ange from och to räknat från today. running är pågående timers som inte räknas.",
  count_deviations: "För hur många avvikelser, tillbud eller förbättringar som är öppna eller förfallna. Bara antal.",
};

export function assistantToolDefinitions(policy: AiSharingPolicy): ProviderTool[] {
  return assistantToolNames(policy).map((name) => ({ name, description: [TOOL_CATALOG[name].description, AI_TOOL_HINTS[name]].filter(Boolean).join(" "), parameters: strictToolParameters(name) }));
}

// ---------- What a tool returns, as the model sees it ----------
type Row = Record<string, unknown>;

/** Fields that always name a person, a customer or a place, whatever tool returned them. */
const FIELD_KIND: Record<string, AliasKind> = {
  assignedToName: "Person", responsibleName: "Person", contactPerson: "Person", performer: "Person", createdByName: "Person", userName: "Person",
  company: "Kund", client: "Kund", customerName: "Kund", placeName: "Anläggning", customer: "Kund", ownerName: "Kund",
  projectName: "Projekt", project: "Projekt",
  address: "Adress", workSite: "Plats", city: "Plats", postalCode: "Postnummer",
  email: "E-post", phone: "Telefon", mobile: "Telefon",
};
/** What a "name" is, by the list or object it sits in. */
// A work order's signature names the person who signed (2026-10-05: it used to reach the model as plain text).
const NAME_KIND: Record<string, AliasKind> = { signature: "Person", customers: "Kund", customer: "Kund", projects: "Projekt", project: "Projekt", facilities: "Anläggning", facility: "Anläggning", members: "Person", users: "Person" };
const TOOL_NAME_KIND: Partial<Record<AssistantToolName, AliasKind>> = { get_customer: "Kund", get_project: "Projekt", list_projects: "Projekt" };

/** Names and places become placeholders, lists are cut, everything else is masked by pattern. */
function aliased(alias: AliasMap, tool: AssistantToolName, value: unknown, parent: string, key: string): unknown {
  if (Array.isArray(value)) {
    const max = isAggregateTool(tool) ? AGGREGATE_LIST_MAX : LIST_MAX;
    const rows = value.slice(0, max).map((item) => aliased(alias, tool, item, key || parent, ""));
    return value.length > max ? [...rows, `… och ${value.length - max} till`] : rows;
  }
  if (value && typeof value === "object") {
    // A nested object named after what it is ("customer", "project") gives its "name" the right kind.
    const row = value as Row;
    const scope = key || parent;
    return Object.fromEntries(Object.entries(row).map(([field, item]) => [field, aliased(alias, tool, item, scope, field)]));
  }
  if (typeof value !== "string" || !value.trim()) return value;
  const kind = key === "name" ? NAME_KIND[parent] ?? (parent ? undefined : TOOL_NAME_KIND[tool]) : FIELD_KIND[key];
  // Links carry ids, not names; they are not sent at all.
  if (key === "url" || key === "href") return undefined;
  return kind ? alias.add(kind, value) : alias.text(value);
}

/**
 * What the model reads of a tool's answer: a protocol's raw values (keyed by the form's internal ids, with signatures)
 * are left out when its readable results are there – fewer tokens and the meaning the model needs (2026-10-05).
 */
export function modelView(tool: AssistantToolName, result: Row): Row {
  // A quote's lines (2026-11-21): the selling price and amount as Workflow counts them – the purchase price (à-pris), the markup
  // and the catalogue's own data never go to the AI provider, also when the person may see them.
  if (tool === "get_quote" && result?.quote && typeof result.quote === "object") return { ...result, quote: quoteForModel(result.quote as Row) };
  // Priser på materialraden (2026-10-09): a work order's purchase prices and markup never go to the AI provider, also
  // when the person may see them (docs/proposals/material-pris-offert-2026-10-09.md, section 7).
  if (tool === "get_task" && result?.details && typeof result.details === "object" && Array.isArray((result.details as Row).materials))
    result = { ...result, details: { ...(result.details as Row), materials: withoutMaterialPrices((result.details as { materials: MaterialRow[] }).materials) } };
  if (tool !== "get_task" || !result || !result.results || !result.details || typeof result.details !== "object") return result;
  const details = { ...(result.details as Row) };
  delete details.values;
  // The rules' judgement and the limits first: a long protocol is cut at the end, which is then only table rows.
  const { protocol, validation, limits, comment, fields, sections, ...rest } = result.results as Row;
  return { ...result, details, results: { protocol, validation, limits, comment, fields, ...rest, sections } };
}

/** A quote without its purchase prices: each line's kind, name, quantity, unit, selling unit price and amount. */
export function quoteForModel(quote: Row): Row {
  const lines = Array.isArray(quote.lines) ? (quote.lines as Row[]) : [];
  return {
    ...quote,
    lines: lines.map((line) => {
      const numbers = quoteLineNumbers({ quantity: String(line.quantity ?? ""), unitPrice: line.unitPrice as string | null | undefined, markupPercent: line.markupPercent as string | null | undefined });
      return { kind: line.kind, name: line.name, quantity: line.quantity, unit: line.unit, saleUnitPrice: numbers.saleUnitPrice, amount: numbers.amount, ...(line.rotLabour ? { rotLabour: true } : {}) };
    }),
  };
}

/** What the company's choices keep of a search (each choice governs only its own kind of source). */
function allowedSearch(policy: AiSharingPolicy, result: Row): Row {
  const work = sharesWork(policy);
  return {
    ...(work ? { projects: result.projects ?? [], tasks: result.tasks ?? [] } : {}),
    ...(policy.shareCustomers ? { customers: result.customers ?? [] } : {}),
    ...(policy.shareDocuments ? { files: result.files ?? [] } : {}),
  };
}

/**
 * A tool's answer as the model may read it, outside the chat too (Agenter, säkerhetsgranskningen 2026-11-24, G-01): a search
 * keeps only the kinds the company shares, a quote or work order loses its purchase prices, and names, places and contact
 * details become placeholders by field – the same rules as the chat's own tool runner.
 */
export function toolAnswerForModel(policy: AiSharingPolicy, alias: AliasMap, tool: string, result: unknown): unknown {
  if (!result || typeof result !== "object" || Array.isArray(result)) return alias.deep(result);
  const name = tool as AssistantToolName;
  const view = modelView(name, tool === "search" ? allowedSearch(policy, result as Row) : result as Row);
  // A first pass registers every name, so a name inside a free text is replaced as well.
  aliased(alias, name, view, "", "");
  return aliased(alias, name, view, "", "");
}

const hasHits = (result: Row) => Object.values(result).some((rows) => Array.isArray(rows) && rows.length > 0);
/** How many narrower searches are tried when the first one finds nothing. */
const NARROWER_SEARCHES = 5;

/**
 * Workflow's search matches the whole phrase, so one word too many ("kunden Elbolaget") finds nothing. When that
 * happens the rules try shorter phrases – a word dropped from either end, then the most distinctive single words –
 * instead of the model spending another call on it. The result says what was finally searched for.
 */
async function searchNarrowing(policy: AiSharingPolicy, run: (name: ToolName, input: unknown) => Promise<unknown>, query: string): Promise<Row> {
  const first = allowedSearch(policy, await run("search", { query }) as Row);
  const words = query.split(/\s+/).filter(Boolean);
  if (hasHits(first) || words.length < 2) return first;
  const phrases: string[] = [];
  for (let size = words.length - 1; size >= 2; size -= 1)
    for (let start = 0; start + size <= words.length; start += 1) phrases.push(words.slice(start, start + size).join(" "));
  // A word with a digit (an order number, a marking) says most; then the longest ones.
  const single = words.filter((word) => word.length >= 3).sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a)) || b.length - a.length).slice(0, 2);
  for (const narrower of [...phrases.slice(0, NARROWER_SEARCHES - single.length), ...single].slice(0, NARROWER_SEARCHES)) {
    const found = allowedSearch(policy, await run("search", { query: narrower }) as Row);
    if (hasHits(found)) return { ...found, searchedFor: narrower };
  }
  return first;
}

export type ToolCallRecord = { name: string; ok: boolean; preloaded?: boolean };

/**
 * Runs the model's tool calls for one answer. Everything is checked here, on the server, whatever the model asked
 * for: the tool must be one of the read tools the company's choices allow, the input must pass the tool's own schema,
 * and the number of calls is bounded. A refused call is answered with a short text (data to the model, never an
 * error that stops the answer) and is never run.
 */
/**
 * What Workflow AI is doing, in the chat's thinking line (#62 riktiga steg): the tool's own title as an ongoing act – "Söker i Workflow",
 * "Hämtar uppgift", "Tar fram ett förslag". Never an id or a name from the data.
 */
export function toolStepText(name: string): string {
  if (name === "search" || name === "search_help") return "Söker i Workflow";
  if (name.startsWith("propose_")) return "Tar fram ett förslag";
  const title = (TOOL_CATALOG as Record<string, { title: string }>)[name]?.title;
  if (!title) return "Hämtar uppgifter";
  const [verb, ...rest] = title.split(" ");
  const ongoing: Record<string, string> = { Hämta: "Hämtar", Lista: "Listar", Sök: "Söker", Visa: "Läser" };
  return ongoing[verb!] ? [ongoing[verb!], ...rest].join(" ") : `Läser: ${title.toLocaleLowerCase("sv")}`;
}

export function createAssistantToolRunner(options: {
  policy: AiSharingPolicy;
  alias: AliasMap;
  /** The tool layer shared with the API and MCP (`runTool`), in the person's own session. */
  run: (name: ToolName, input: unknown) => Promise<unknown>;
  maxCalls?: number;
  /**
   * Förslag från chatten (AI-beslut 1 och 4, 2026-10-09): the proposal tools this answer may use and the server's own
   * handler, which checks the input, the person's permission and the links and only saves an `AiProposal`. `seenIds`
   * are the ids the tools of this answer returned (and the open task's), so a proposal can only link to what the
   * server itself read in the person's session.
   */
  proposer?: { allowed: readonly string[]; handle(name: string, input: Row, seenIds: ReadonlySet<string>): Promise<Row> };
  /** Riktiga steg (#62, 2026-12-09): called with what is being done right now ("Hämtar projektet"), for the chat's thinking line. */
  onStep?: (text: string) => void;
  /** Formulär med Workflow AI (2026-11-25): false gives the answer no read tools at all, only its proposal tool. */
  readTools?: boolean;
  /**
   * Färre verktyg per fråga (#62 etapp 4): the allowed tools that were not sent with the question (lib/ai/tool-selection.ts).
   * find_tools loads some of them; the provider sends them from the next turn (`moreTools`). Only definitions – what may be RUN is
   * still the allowed list above, checked on every call.
   */
  deferred?: readonly ProviderTool[];
}) {
  const allowed = new Set<string>(options.readTools === false ? [] : assistantToolNames(options.policy));
  const proposals = new Set<string>(options.proposer?.allowed ?? []);
  const seenIds = new Set<string>();
  const maxCalls = options.maxCalls ?? ASSISTANT_MAX_TOOL_CALLS;
  const calls: ToolCallRecord[] = [];
  const citations = new Map<string, RuleCitation>();
  const keyOf = new Map<string, string>();
  const refuse = (name: string, text: string) => { calls.push({ name: name.slice(0, 64), ok: false }); return JSON.stringify({ error: text }); };

  // Calls the server made before the model was asked (preload) do not count against the model's own limit, nor do find_tools calls.
  let preloaded = 0;
  let finds = 0;
  const loaded: ProviderTool[] = [];

  async function callTool(name: string, argumentsJson: string): Promise<string> {
    if (name === FIND_TOOLS && options.deferred) return find(argumentsJson);
    if (calls.length - preloaded - finds >= maxCalls) return refuse(name, "Gränsen för verktygsanrop är nådd. Svara med det du har.");
    return execute(name, argumentsJson);
  }

  /** find_tools: some of the tools that were not sent, by the words; their definitions go with the next turn. */
  function find(argumentsJson: string): string {
    options.onStep?.("Letar fram fler verktyg");
    finds += 1;
    if (finds > FIND_TOOLS_CALLS) return refuse(FIND_TOOLS, "Inga fler verktygssökningar i det här svaret. Svara med det du har.");
    let query = "";
    try { query = String((JSON.parse(argumentsJson || "{}") as Row).query ?? "").slice(0, 200); } catch { return refuse(FIND_TOOLS, "Indata gick inte att läsa."); }
    const remaining = (options.deferred ?? []).filter((tool) => !loaded.some((item) => item.name === tool.name));
    const found = findTools(query, remaining);
    loaded.push(...found);
    calls.push({ name: FIND_TOOLS, ok: true });
    return JSON.stringify(found.length
      ? { loaded: found.map((tool) => ({ name: tool.name, description: tool.description.slice(0, 160) })), note: "Verktygen kan användas från nästa steg." }
      : { loaded: [], note: "Inget verktyg passade orden. Sök igen med ett av namnen, eller svara med det du har.", available: remaining.map((tool) => tool.name) });
  }

  /**
   * The server's own call before the model is asked (2026-10-05: the task the person has open was always
   * fetched by the model first, one whole extra round trip). Same checks as a model's call; the result goes with the
   * question, and the model's own limit is untouched.
   */
  async function preload(name: AssistantToolName, input: Row): Promise<string> {
    const before = calls.length;
    const text = await execute(name, JSON.stringify(input));
    for (const call of calls.slice(before)) call.preloaded = true;
    preloaded += calls.length - before;
    return text;
  }

  async function propose(name: string, argumentsJson: string): Promise<string> {
    let input: Row;
    try {
      const parsed = JSON.parse(argumentsJson || "{}") as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      input = restoreDeep(options.alias, parsed) as Row;
    } catch { return refuse(name, "Förslagets indata gick inte att läsa."); }
    try {
      const result = await options.proposer!.handle(name, input, seenIds);
      calls.push({ name, ok: !("error" in result) });
      return JSON.stringify(options.alias.deep(result)).slice(0, TOOL_OUTPUT_MAX_CHARS);
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      return refuse(name, typeof status === "number" && error instanceof Error ? error.message.slice(0, 200) : "Förslaget kunde inte tas fram.");
    }
  }

  async function execute(name: string, argumentsJson: string): Promise<string> {
    options.onStep?.(toolStepText(name));
    // A chat proposal tool, or the form mode's propose_form (lib/ai/form-ai.ts): only those the server allowed for this answer.
    if (options.proposer && (isChatProposalTool(name) || name === "propose_form") && proposals.has(name)) return propose(name, argumentsJson);
    if (!isToolName(name) || !allowed.has(name)) return refuse(name, "Verktyget är inte tillåtet här.");
    const tool = name as AssistantToolName;
    let input: Row;
    try {
      const parsed = JSON.parse(argumentsJson || "{}") as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      // A null is the model's way of leaving an optional field out.
      input = Object.fromEntries(Object.entries(parsed as Row).filter(([, value]) => value !== null));
    } catch { return refuse(name, "Verktygets indata gick inte att läsa."); }
    // Names the model saw as placeholders are turned back before the search, so it can ask for "[Kund 1]".
    input = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === "string" ? options.alias.restore(value) : value]));
    // The team's counts (#62 etapp 4) follow the admin's switch Lagöversikt, like list_team_work; the person's own counts do not.
    if (isAggregateTool(tool) && input.scope === "all" && !aiMay(options.policy, "teamOverview"))
      return refuse(name, "Lagöversikten är avstängd av företagets admin (Inställningar → Arbetssätt → Workflow AI). Räkna användarens egna med scope mine.");
    let result: Row;
    try {
      result = tool === "search" ? await searchNarrowing(options.policy, options.run, String(input.query ?? "")) : await options.run(tool, input) as Row;
    } catch (error) {
      // The route's own refusal (not found, not permitted, invalid input) in its own words; anything else stays inside.
      const status = (error as { status?: unknown }).status;
      return refuse(name, typeof status === "number" && error instanceof Error ? error.message.slice(0, 200) : "Verktyget kunde inte köras.");
    }
    calls.push({ name, ok: true });
    if (proposals.size) collectIds(result, seenIds);
    const view = modelView(tool, result);
    // A first pass registers every name, so a name inside a free text or a source title is replaced as well.
    aliased(options.alias, tool, view, "", "");
    const data = aliased(options.alias, tool, view, "", "");
    // The rows as sources the answer may cite, by the same rules as the direct answers.
    const sources: { key: string; title: string }[] = [];
    for (const citation of formatRuleAnswer(tool, "", result).citations.filter((item) => sourceAllowed(options.policy, item.resourceType))) {
      const id = `${citation.resourceType}:${citation.resourceId}`;
      let key = keyOf.get(id);
      if (!key) {
        const next = FIRST_TOOL_SOURCE + citations.size;
        if (next > LAST_SOURCE) break;
        key = `source-${next}`;
        keyOf.set(id, key);
        citations.set(key, citation);
      }
      sources.push({ key, title: options.alias.text(citation.title) });
    }
    // The source keys first, so a long answer that is cut still lets the model cite what it read (2026-10-05).
    const text = JSON.stringify({ sources, data });
    return text.length > TOOL_OUTPUT_MAX_CHARS ? `${text.slice(0, TOOL_OUTPUT_MAX_CHARS)}…(avkortat)` : text;
  }

  /** The definitions find_tools loaded so far, for the provider's next turn (in the order they were found). */
  const moreTools = () => [...loaded];
  return { callTool, preload, calls, citations, maxCalls, moreTools, finds: () => finds, loadedNames: () => loaded.map((tool) => tool.name) };
}

export type AssistantToolRunner = ReturnType<typeof createAssistantToolRunner>;

const ID_KEYS = new Set(["id", "taskId", "projectId", "customerId", "facilityId", "workOrderId", "workflowTaskId"]);
/** Every id a tool's answer holds, so a proposal can only link to records the server read in the person's session. */
export function collectIds(value: unknown, into: Set<string>, depth = 0) {
  if (depth > 6 || !value || typeof value !== "object") return into;
  if (Array.isArray(value)) { for (const item of value.slice(0, 200)) collectIds(item, into, depth + 1); return into; }
  for (const [key, item] of Object.entries(value as Row)) {
    if (ID_KEYS.has(key) && typeof item === "string" && item) into.add(item);
    else if (item && typeof item === "object") collectIds(item, into, depth + 1);
  }
  return into;
}

/** Placeholders the model used turned back into the real names, everywhere in a proposal's input; nulls left out at the top. */
function restoreDeep(alias: AliasMap, value: unknown, depth = 0): unknown {
  if (typeof value === "string") return alias.restore(value);
  if (Array.isArray(value)) return value.map((item) => restoreDeep(alias, item, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Row).filter(([, item]) => depth > 0 || item !== null).map(([key, item]) => [key, restoreDeep(alias, item, depth + 1)]));
  return value;
}

/** A preloaded tool answer as it goes with the question: the parsed data, the cut text as it is, nothing on a refusal. */
export function preloadedTask(text: string | null | undefined): unknown {
  if (!text) return undefined;
  try {
    const parsed = JSON.parse(text) as Row;
    return parsed && typeof parsed === "object" && "error" in parsed ? undefined : parsed;
  } catch {
    return text;
  }
}

/**
 * Whether the question is about the person's own work as a whole ("läget", "mina projekt", "vad ska jag göra idag").
 * Then the short overview is sent with the question, which is cheaper than several tool calls; otherwise it is left
 * out and the model fetches what it needs.
 */
export function isOwnWorkQuestion(question: string) {
  const text = ` ${question.toLocaleLowerCase("sv")} `;
  return [" mina ", " mitt ", " min ", " läget", " status", "försen", "förfall", "pågå", "sammanfatta", "översikt", "prioriter", " idag", " i dag", " imorgon", " i morgon", "veckan", "vad ska jag", "vad bör jag"].some((word) => text.includes(word));
}

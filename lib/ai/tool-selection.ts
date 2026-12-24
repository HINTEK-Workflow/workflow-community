import { sourcesIn, type SourceKey } from "@/lib/agents/tool-policy";
import { multiRecordSetup, namesMachinery } from "@/lib/ai/chat-card";
import { isWorkRequest } from "@/lib/ai/chat-proposals";
import { asksAboutEarlierTalk, asksToRemember, asksToRememberOrTell, asksToTellColleague } from "@/lib/ai/remember-or-tell";
import type { ProviderTool } from "@/lib/ai/structured-provider";
import { estimateAssistantInputTokens } from "@/lib/ai/task-router";

/**
 * Färre verktyg per fråga (#62 etapp 4, 2026-12-09). Before, every question sent all of Workflow AI's tools – about 33
 * definitions and 22 000 characters – also "vad betyder JFB?". Now a question gets a small core that answers most questions, the
 * tools of the open page and of the words in the question, the proposal tools when it asks for something to be done, and
 * `find_tools`, with which the model fetches the rest when it needs them (the next turn has them). What the company's choices
 * allow is decided before this, as before; this only chooses what is SENT, never what is allowed – the runner checks every call
 * against the whole allowed list. The order is fixed (core, find_tools, the rest in the catalogue's order, the proposals), so the
 * same choice always gives the same bytes for the provider's prompt cache. Pure.
 */

export const FIND_TOOLS = "find_tools";
/** The most tools one find_tools call loads, and how many such calls an answer may make. */
export const FIND_TOOLS_MAX = 6;
export const FIND_TOOLS_CALLS = 2;

/** Always sent (when the company's choices allow them): what most questions need. */
export const CORE_TOOLS = ["search", "get_task", "get_project", "get_customer", "list_my_work", "list_notifications", "count_work", "search_help"] as const;

/** The other read tools in groups by module; a page or a word chooses a group. */
export const TOOL_GROUPS = {
  team: ["list_team_work", "count_work_period"],
  projects: ["list_projects", "list_planned_activities", "count_work_period", "get_project_portfolio", "get_project_statistics"],
  planning: ["list_planned_activities", "get_planning_capacity", "get_my_day"],
  time: ["list_time_entries", "count_time"],
  quotes: ["list_quotes", "get_quote"],
  invoicing: ["list_company_invoice_bases", "get_invoicing_overview"],
  maintenance: ["list_maintenance_parts", "get_maintenance_part", "list_maintenance_due", "list_machine_alarms", "list_maintenance_places", "get_maintenance_item", "list_store_items"],
  rounds: ["list_rounds", "list_round_follow_ups"],
  articles: ["search_articles", "get_article_price_history", "list_purchases"],
  news: ["list_news", "list_boards"],
  history: ["list_record_changes"],
  documents: ["list_documents"],
  forms: ["list_task_types"],
  deviations: ["count_deviations"],
  statistics: ["count_work_period", "count_time", "count_deviations", "list_team_work", "get_task_statistics", "get_project_statistics"],
  // Steg 5 (2026-12-13): the customer list, and the search in the person's own earlier conversations (lib/ai/conversation-search.ts).
  customers: ["list_customers"],
  conversations: ["search_my_conversations"],
  // HINTEGO ai Del 1 (2026-12-20): the connections' read tools, for the people and companies the server allows them for (lib/ai/connector-tools.ts).
  connectors: ["list_connector_library", "test_connector_draft", "list_connector_functions", "run_connector_read"],
} as const satisfies Record<string, readonly string[]>;
export type ToolGroup = keyof typeof TOOL_GROUPS;

/** The groups of the page the person has open (lib/workflow/navigation.ts VIEW_LABEL). */
const VIEW_GROUPS: Record<string, readonly ToolGroup[]> = {
  stats: ["statistics", "team", "invoicing"], notifications: ["team"], tasks: ["team"], work_orders: ["team"], rounds: ["team", "rounds"], controls: ["forms"],
  projects: ["projects"], project: ["projects"], project_summary: ["projects"], project_planning: ["projects", "planning"], new_project: ["projects"],
  planning: ["planning", "team"], capacity: ["planning", "team"], time: ["time"],
  quote: ["quotes"], quotes: ["quotes"], invoice_bases: ["invoicing"], customer_invoices: ["invoicing"],
  maintenance: ["maintenance"], articles: ["articles"], news: ["news"], boards: ["news"], purchase: ["articles"], purchases: ["articles"],
  customers: ["documents", "customers"], place: ["documents"], facilities: ["documents"], documents: ["documents"],
  deviations: ["deviations"], self_inspection: ["deviations", "forms"], forms: ["forms"], new_task: ["forms"],
  // Kopplingsbiblioteket (Tjänster och nycklar) and Inställningar › Kopplingar.
  server_keys: ["connectors"], advanced: ["connectors"],
};
/** The progress line's page kinds (the older page context). */
const PAGE_KIND_GROUPS: Record<string, readonly ToolGroup[]> = { PROJECT: ["projects"] };

/** Words in the question → groups. Plain Swedish, typos aside; a miss costs one find_tools call, never a wrong answer. */
const WORD_GROUPS: [RegExp, ToolGroup[]][] = [
  [/offert/i, ["quotes"]],
  [/faktur/i, ["invoicing"]],
  // #64 (2026-12-10): "en kraftstation med en motor och en årlig kontroll i mars" is maintenance, not an agent.
  [/underhåll|maskin|larm|\bservice|drifttim|reservdel|komponent|förråd|lager|hylla|underhållsplan|\bmotor|anläggning|kraftstation|årlig|varje år|en gång om året/i, ["maintenance"]],
  [/driftrond|\brond(en|er|erna)?\b|missade|uppföljning/i, ["rounds"]],
  [/nyhet|tavl/i, ["news"]],
  [/ändringshistorik|vem ändrade|när ändrades|historik/i, ["history"]],
  [/min dag|kapacitet|beläggning/i, ["planning"]],
  [/\btid(en|er|rapport\w*|post\w*)?\b|timmar|\bjobbat|\bjobbade|\barbetat|\barbetade|rapporterat/i, ["time"]],
  [/planer\w*|bokat|bokning|kalender|schema|nästa vecka|måndag|tisdag|onsdag|torsdag|fredag|frånvar/i, ["planning"]],
  [/artikel|artiklar|\bpris|kostar|e-?nummer|grossist|leverantör|inköp/i, ["articles"]],
  [/dokument|ritning|\bfil(en|er|erna)?\b|bilag/i, ["documents"]],
  [/projekt/i, ["projects"]],
  [/laget|teamet|kollega|\bvi har\b|\bvem\b|alla (jobb|arbetsordrar|uppgifter)|per (ansvarig|person|tekniker|montör)/i, ["team"]],
  [/hur många|\bantal|per (kund|vecka|månad|projekt|status|ansvarig|person|dag|typ)|summer|statistik|totalt|fördelning|slutför|skapade|blev klara|klara (i|förra|den här)|trend|jämför/i, ["statistics"]],
  [/avvikelse|tillbud|olyck|förbättringsförslag|riskobservation/i, ["deviations"]],
  [/formulär|blankett|kontrolltyp|jobbtyp|uppgiftstyp|vilken typ|vilket protokoll|vilken kontroll/i, ["forms"]],
  [/\bkund/i, ["customers"]],
  [/koppling|integration|annat system|andra system|externt system|\bapi\b|bokföringssystem|lönesystem|affärssystem/i, ["connectors"]],
];
/** What the shared source words (lib/agents/tool-policy.ts) add. */
const SOURCE_GROUPS: Partial<Record<SourceKey, ToolGroup[]>> = { deviations: ["deviations"], time: ["time"], quotes: ["quotes"], planning: ["planning"], projects: ["projects"], invoices: ["invoicing"] };

/** The groups the words of a text name. */
export function groupsInText(text: string): ToolGroup[] {
  const groups = new Set<ToolGroup>();
  for (const [pattern, named] of WORD_GROUPS) if (pattern.test(text)) for (const group of named) groups.add(group);
  if (namesMachinery(text)) groups.add("maintenance");
  if (asksAboutEarlierTalk(text)) groups.add("conversations");
  for (const source of sourcesIn(text)) for (const group of SOURCE_GROUPS[source] ?? []) groups.add(group);
  return [...groups];
}

export const FIND_TOOLS_DEFINITION: ProviderTool = {
  name: FIND_TOOLS,
  description: "Hämtar fler verktyg när de du har inte räcker, till exempel för offerter, fakturering, underhåll och maskiner, tid, planering, artiklar och priser, dokument, formulär, avvikelser, statistik och förslag som personen godkänner. Ange med några ord vad du behöver. Verktygen du får kan du använda från nästa steg; anropet räknas inte mot gränsen för verktygsanrop.",
  parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
};

/**
 * A question is a request for something to be done – not a question that only contains such a word ("vad har jag rapporterat",
 * "vad är bokat", "hur har priset ändrats"): a work word, and not a question word first unless it asks someone to do it ("kan du …").
 */
const QUESTION_FIRST = /^\s*(vad|vilka|vilken|vilket|hur|när|var|vem|varför|finns|har|är|stämmer)\b/i;
const ASKS_TO_DO = /\b(kan|kunde|vill|skulle) du\b|\bhjälp mig\b/i;
export const asksForWork = (text: string) => isWorkRequest(text) && (!QUESTION_FIRST.test(text) || ASKS_TO_DO.test(text));

/** The proposal tools a request's words point to; propose_action (any change by Godkänn) always goes, the rest by the words. */
const PROPOSAL_WORD_TOOLS: [RegExp, string][] = [
  [/arbetsord|\bao\b|följ\w* upp|avvikelse|åtgärda/i, "propose_work_order"],
  [/fyll|utfört|utförde|material|bytte|bytt|monter|installer|dragit|kopplat/i, "propose_work_order_fill"],
  [/\btid(en)?\b|timmar|klockan|\bjobbade|\barbetade|\b\d{1,2}(:\d{2})?\s*[–-]\s*\d{1,2}(:\d{2})?\b/i, "propose_time_entry"],
  [/planera|schemalägg|fördela/i, "propose_planning"],
  [/offert/i, "propose_quote"],
  [/risk|faror|\bfara\b/i, "propose_risk_hazards"],
  [/märkskylt|typskylt|\bskylt|märkdata/i, "propose_place_nameplate"],
  [/inlägg/i, "propose_post_draft"],
  [/agent|uppdrag|varje (dag|vecka|månad|måndag|tisdag|onsdag|torsdag|fredag)|återkommande/i, "propose_agent_mission"],
  // Flerstegskortet (#69, 2026-12-11): a setup in Underhåll – a place, a machine, a part, a plan – is one card.
  [/underhåll|maskin|kraftstation|anläggning|komponent|\bmotor|\bpump|\bdel(en|ar)?\b|\bplats(en)?\b|intervall|\bservice|lägg upp|lägga upp|flera steg|\bkort(et)?\b/i, "propose_card"],
];
function proposalToolsFor(text: string, image: boolean): Set<string> {
  const named = new Set<string>(["propose_action"]);
  for (const [pattern, tool] of PROPOSAL_WORD_TOOLS) if (pattern.test(text)) named.add(tool);
  // #71: a customer with its quote, a project with its work orders – several records that hang together are one card.
  if (multiRecordSetup(text)) named.add("propose_card");
  // Steg 5 (2026-12-13): "kom ihåg att …" and "meddela Anna att …" (lib/ai/remember-or-tell.ts).
  if (asksToRemember(text)) named.add("propose_memory");
  if (asksToTellColleague(text)) named.add("propose_colleague_notice");
  if (image) { named.add("propose_place_nameplate"); named.add("propose_card"); }
  // Nothing more specific: a new work order is the most common request.
  if (named.size === 1) named.add("propose_work_order");
  return named;
}

export type ToolSelection = {
  /** What goes with the question, in a fixed order. */
  definitions: ProviderTool[];
  /** Allowed but not sent: what find_tools may load. */
  deferred: ProviderTool[];
  groups: ToolGroup[];
  proposals: boolean;
};

/**
 * The tools a question gets. `read` and `proposals` are what the company allows (in their fixed orders); `recent` are the latest
 * messages before the question (a follow-up such as "och per kund?" or "ja, gör det" keeps the earlier question's tools).
 */
export function selectAssistantTools(input: {
  read: readonly ProviderTool[]; proposals: readonly ProviderTool[]; question: string;
  recentUser?: readonly string[]; lastAnswer?: string; view?: string; pageKind?: string; workRequest?: boolean; image?: boolean;
  /** The person's own messages of the assignment the question goes on with (#71, lib/ai/assignment.ts): its words choose tools too. */
  assignment?: readonly string[];
  /**
   * What the latest answer proposed, or what still waits for Godkänn, in the server's own words (2026-12-23). A message right after a
   * proposal is most often about it – "det skulle vara 6–8, jag skrev fel", "nej, på fredag" – so it gets the proposal tools and the
   * tools of what was proposed, whatever words it uses. Before, such a correction got no tool to change anything with.
   */
  after?: readonly string[];
  /**
   * The person's earlier messages in the conversation, oldest first (2026-12-23, kostnad). The provider reads the tools BEFORE the
   * instructions, so a question that gets another set of tools than the one before pays for the whole instruction text again
   * (measured: about 8 öre instead of 2 for an ordinary question). The tools therefore stay through a conversation: what an earlier
   * message brought in is sent with the later ones as well, and the set changes only when a message adds to it.
   */
  conversation?: readonly string[];
}): ToolSelection {
  const kept = input.conversation ?? [];
  const words = [input.question, ...(input.recentUser ?? []), ...(input.assignment ?? []), ...(input.after ?? []), ...kept].join("\n");
  const groups = new Set<ToolGroup>([...groupsInText(words), ...(input.view ? VIEW_GROUPS[input.view] ?? [] : []), ...(input.pageKind ? PAGE_KIND_GROUPS[input.pageKind] ?? [] : [])]);
  const wanted = new Set<string>([...CORE_TOOLS, ...[...groups].flatMap((group) => TOOL_GROUPS[group])]);
  // A request for work – also "ja, gör det" after an answer that offered to do something, or a photo – gets the proposal tools its
  // words point to (propose_action always); the others stay one find_tools call away.
  // Of the last answer only its end, where an offer stands ("Vill du att jag skapar …?"), never its Förslag line of follow-up questions.
  const offer = (input.lastAnswer ?? "").replace(/\n?[ \t]*Förslag:[^\n]*\s*$/, "").trim().slice(-300);
  const previous = [...(input.assignment ?? []), ...(input.recentUser ?? []).slice(-1), offer];
  // "Kom ihåg …" and "meddela Anna …" are no work requests (they never become a run of their own), but they get their proposal tool.
  const revision = Boolean(input.recentUser?.length) && /\b(i stället|istället)\s*[.!]*$/i.test(input.question);
  const proposals = Boolean(input.proposals.length) && Boolean(revision || input.workRequest || input.image || input.after?.length || asksForWork(input.question) || previous.some(asksForWork) || kept.some(asksForWork) || asksToRememberOrTell(input.question));
  const proposalWords = proposals ? proposalToolsFor([input.question, ...previous, ...(input.after ?? []), ...kept].join("\n"), Boolean(input.image)) : new Set<string>();
  const core = CORE_TOOLS.flatMap((name) => input.read.filter((tool) => tool.name === name));
  const extra = input.read.filter((tool) => wanted.has(tool.name) && !(CORE_TOOLS as readonly string[]).includes(tool.name));
  const sentProposals = input.proposals.filter((tool) => proposalWords.has(tool.name));
  const definitions = [...core, FIND_TOOLS_DEFINITION, ...extra, ...sentProposals];
  const sent = new Set(definitions.map((tool) => tool.name));
  const deferred = [...input.read, ...input.proposals].filter((tool) => !sent.has(tool.name));
  return { definitions, deferred, groups: [...groups], proposals };
}

const PROPOSAL_WORDS = /förslag|föreslå|godkänn|skapa|lägg (till|in|upp)|flera steg|fyll i|registrera|rapportera|planera|boka|ändra|uppdatera|flytta|ta bort|utgå|hinder|offertutkast|inlägg|agent|uppdrag|märkskylt|riskbedöm|faror/i;
const tokens = (text: string) => new Set(text.toLocaleLowerCase("sv").split(/[^a-zåäö0-9_]+/).filter((word) => word.length >= 3));

// Try a single swapped pair only if ordinary lookup has no matches. Bound the work
// independently of the size of the model's query and reuse the catalog tokens.
function swappedWords(words: Set<string>) {
  const variants = new Set<string>();
  for (const word of [...words].slice(0, 6)) {
    if (word.length < 5 || word.length > 24) continue;
    for (let i = 0; i < word.length - 1; i++) {
      variants.add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2));
    }
  }
  return variants;
}

/**
 * find_tools: the deferred tools that fit the words – those of the groups the words name first, then by shared words in the name
 * and description; the proposal tools when the words ask for something to be done. At most FIND_TOOLS_MAX.
 */
export function findTools(query: string, deferred: readonly ProviderTool[], max = FIND_TOOLS_MAX): ProviderTool[] {
  const fromGroups = new Set<string>(groupsInText(query).flatMap((group) => TOOL_GROUPS[group]));
  const asked = tokens(query.replace(/_/g, " "));
  const wantsProposal = PROPOSAL_WORDS.test(query);
  const scored = deferred.map((tool, index) => {
    const own = tokens(`${tool.name.replace(/_/g, " ")} ${tool.description}`);
    let score = [...asked].filter((word) => own.has(word) || [...own].some((other) => other.length >= 5 && (other.startsWith(word) || word.startsWith(other)))).length;
    if (fromGroups.has(tool.name)) score += 5;
    if (tool.name.startsWith("propose_") && wantsProposal) score += 3;
    if (query.includes(tool.name)) score += 10;
    return { tool, score, index, own };
  });
  if (!scored.some((item) => item.score > 0)) {
    const variants = swappedWords(asked);
    for (const item of scored) {
      if ([...item.own].some((word) => variants.has(word))) item.score = 1;
    }
  }
  return scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, max).map((item) => item.tool);
}

/** How large the definitions are that go with a question: count, characters and estimated tokens (the chat's own estimate). */
export function toolDefinitionsSize(definitions: readonly ProviderTool[]) {
  const json = JSON.stringify(definitions);
  return { tools: definitions.length, chars: json.length, estimatedTokens: definitions.length ? estimateAssistantInputTokens(json) : 0 };
}

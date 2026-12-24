// A run's tool runner (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 3 och 6). It is the chat's own runner
// (lib/ai/assistant-tools.ts: the same read tools, the same sharing choices, placeholders and proposal tools) with what a run adds:
// - its state is plain JSON, saved after every model call and given back when the run goes on;
// - the tools `plan` and `ask_person`, which exist only in a run and are no tools of the catalog;
// - the round's own limit of counted tool calls, and the person's access checked before every call;
// - every call runs as the person (runAsAi) with the step's key (the run's id and the tool call's id), which follows a write to
//   the proposal and the change history;
// - read tools from one model call may run side by side, writes always one at a time.
// No database here: the engine gives the access check and writes what the runner hands over.
import type { AliasMap } from "@/lib/ai/alias";
import type { ConversationHit } from "@/lib/ai/conversation-search";
import { ASSISTANT_READ_TOOLS, createAssistantToolRunner, readRunnerState, toolStepText, type AssistantToolRunnerState } from "@/lib/ai/assistant-tools";
import type { AiSharingPolicy } from "@/lib/ai/sharing-policy";
import type { ProviderTool } from "@/lib/ai/structured-provider";
import { FIND_TOOLS } from "@/lib/ai/tool-selection";
import { agentToolAllowed } from "@/lib/agents/tool-policy";
import { runAsAi, runAsRunStep } from "@/lib/integrations/principal";
import { isToolName, TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { DONE_TEXT_MAX, PARALLEL_READ_TOOLS, PLAN_MAX_STEPS, PLAN_TITLE_MAX, QUESTION_MAX_OPTIONS, ROUND_PLAN_CALLS } from "./limits";
import { checkPlan, checkQuestion, RUN_EVENTS, type RunEventAction, type RunPlan, type RunQuestion } from "./model";

type Row = Record<string, unknown>;

export const PLAN_TOOL = "plan";
export const ASK_TOOL = "ask_person";

/**
 * What the run is doing right now, in the panel's words: the calls the model has made and the server is running, as they are saved
 * before they run (engine.ts). Only the tool's own title – never its input. The run's own tools (the plan, a question, finding
 * tools) are over at once and say nothing to the person. Null when no tool is running.
 */
export function runningToolText(loopState: unknown): string | null {
  const pending = (loopState as { round?: { turn?: { pending?: unknown } | null } | null } | null)?.round?.turn?.pending;
  const names = (Array.isArray(pending) ? pending : []).map((call) => (call as { name?: unknown } | null)?.name)
    .filter((name): name is string => typeof name === "string" && name !== PLAN_TOOL && name !== ASK_TOOL && name !== FIND_TOOLS);
  const texts = [...new Set(names.map(toolStepText))];
  return texts.length > 1 ? `${texts[0]} och ${texts.length - 1} till` : texts[0] ?? null;
}

/** The two tools of a run, with their descriptions word for word from docs/agent-design.md avsnitt 8. */
export const PLAN_DEFINITION: ProviderTool = {
  name: PLAN_TOOL,
  description: "Spara eller ändra körningens plan. steps är hela planen i ordning; varje steg har title (kort rubrik på svenska, högst 80 tecken) och status: pending, doing, done eller skipped. note säger kort varför planen ändras; lämna den tom första gången. Personen ser planen och varje ändring.",
  parameters: {
    type: "object",
    properties: {
      steps: { type: "array", items: { type: "object", properties: { title: { type: "string" }, status: { type: "string", enum: ["pending", "doing", "done", "skipped"] } }, required: ["title", "status"], additionalProperties: false } },
      note: { type: "string" },
    },
    required: ["steps", "note"],
    additionalProperties: false,
  },
};
export const ASK_DEFINITION: ProviderTool = {
  name: ASK_TOOL,
  description: "Ställ en fråga till personen och vänta på svaret. question är frågan på svenska, en mening. options är högst fyra korta svarsalternativ, eller en tom lista när svaret är fritt. Använd den bara när ett fel antagande vore dyrt eller inte går att ångra.",
  parameters: {
    type: "object",
    properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } } },
    required: ["question", "options"],
    additionalProperties: false,
  },
};
export const RUN_TOOL_DEFINITIONS: readonly ProviderTool[] = [PLAN_DEFINITION, ASK_DEFINITION];

/** The field a run's card names the card it replaces with (lib/ai/chat-proposals-server.ts reads it; the chat's card has no such field). */
export const CARD_REPLACES_FIELD = "replacesProposalId";
const CARD_REPLACES_TEXT = ` ${CARD_REPLACES_FIELD}: id på ett tidigare kort i den här körningen som det här kortet ersätter (id:t står i svaret från propose_card och i done), annars null. Bara det kortet slutar gälla; alla andra kort och förslag ligger kvar.`;

/**
 * A proposal tool as a run is sent it. Only the card differs: a plan may hold several cards, so a new card replaces only the card
 * it names (docs/agent-design.md avsnitt 6), where the chat's new card replaces the one it corrects (lib/ai/proposal-replace.ts).
 */
export function runProposalDefinition(definition: ProviderTool): ProviderTool {
  if (definition.name !== "propose_card") return definition;
  const parameters = definition.parameters as { properties: Row; required: string[] } & Row;
  return {
    ...definition, description: `${definition.description}${CARD_REPLACES_TEXT}`,
    parameters: { ...parameters, properties: { ...parameters.properties, [CARD_REPLACES_FIELD]: { type: ["string", "null"] } }, required: [...parameters.required, CARD_REPLACES_FIELD] },
  };
}
/** What the definitions hold of numbers, kept in step with the limits (a test compares them). */
export const RUN_TOOL_LIMITS = { planSteps: PLAN_MAX_STEPS, planTitle: PLAN_TITLE_MAX, questionOptions: QUESTION_MAX_OPTIONS };

/** One line of the run's log of what is done, as the next round's input gets it: the tool, how it went, and the ids it gave. */
export type DoneEntry = { tool: string; ok: boolean; text: string; ids?: string[]; proposalId?: string };
/** One step for the AI log (AiRunEvent), in the order the steps were made. */
export type RunStepRecord = { action: RunEventAction; data: Row };

/** The run runner's state as plain JSON: the chat runner's own state and what the run adds for the round. */
export type RunToolsState = {
  v: 1;
  runner: AssistantToolRunnerState;
  /** Counted tool calls in the round (plan, ask_person and find_tools are not counted). */
  counted: number;
  planCalls: number;
  /** The question asked in the round. */
  question: RunQuestion | null;
};

export function readRunToolsState(saved: unknown): RunToolsState {
  const row = saved && typeof saved === "object" && !Array.isArray(saved) ? saved as Row : {};
  const number = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
  const asked = checkQuestion({ question: (row.question as Row | null)?.text, options: (row.question as Row | null)?.options });
  return { v: 1, runner: readRunnerState(row.runner), counted: number(row.counted), planCalls: number(row.planCalls), question: asked.ok ? asked.question : null };
}

const READ_TOOLS = new Set<string>(ASSISTANT_READ_TOOLS);
/** A tool that only reads, so several of them may run at the same time. */
export const isParallelRead = (name: string) => READ_TOOLS.has(name) && isToolName(name) && TOOL_CATALOG[name as ToolName].effect === "read";

const ID_IN_TEXT = /"(?:id|taskId|projectId|customerId|facilityId|workOrderId|workflowTaskId)":"([A-Za-z0-9_-]{1,100})"/g;
const cut = (text: string, max = DONE_TEXT_MAX) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
const refusal = (text: string) => JSON.stringify({ error: text });
const refused = (output: string) => output.startsWith('{"error":');
const errorOf = (output: string) => { try { return String((JSON.parse(output) as Row).error ?? ""); } catch { return ""; } };

export const BLOCKED_TEXT = "Spärrat i personens inställningar. Inget förslag lades.";
export const NO_ACCESS_TEXT = "Personen har inte längre åtkomst till företaget. Inget verktyg kan köras.";
export const ROUND_LIMIT_TEXT = "Gränsen för verktygsanrop i den här omgången är nådd. Skriv en kort redovisning av läget.";

export function createRunTools(options: {
  runId: string;
  person: { organizationId: string; userId: string };
  policy: AiSharingPolicy;
  alias: AliasMap;
  /** The run's plan as it stands. */
  plan: RunPlan | null;
  /** Counted tool calls the round may make: 8, or what is left of the run's 40. */
  toolCallLimit: number;
  /** The tool layer shared with the API and MCP (`runTool`); it is always called as the person (runAsAi). */
  run: (name: ToolName, input: unknown) => Promise<unknown>;
  /** Whether the person still is an active member of an active company; asked before every call. */
  access: () => Promise<boolean>;
  proposer?: { allowed: readonly string[]; handle(name: string, input: Row, seenIds: ReadonlySet<string>, callId?: string): Promise<Row> };
  /** Allowed tools that were not sent with the round; find_tools loads some of them. */
  deferred?: readonly ProviderTool[];
  /** Sök i egna äldre samtal (steg 5): only a run from the chat has it, and only when the company shares earlier questions. */
  conversations?: (query: string) => Promise<{ hits: ConversationHit[] }>;
  /** The state to go on from: a round taken up again, or a new round's start (the run's known ids and loaded tools). */
  state?: unknown;
  /** Kopplingarnas läsverktyg (HINTEGO ai Del 1): the ones the server allowed this person (lib/ai/connector-tools.ts); a run from the chat only. */
  connectors?: readonly ToolName[];
  /**
   * A scheduled run (lib/agent-runs/start-from-schedule.ts, steg 4): the mission's own contract with its owner. Asked first for every
   * tool of the catalog – after the access check, the round's limit and the deny list, and with the step's key around it. A text is
   * the call's answer (a refusal as `{"error": …}`); null hands the call on to the chat's runner. A run from the chat has none.
   */
  own?: (name: ToolName, argumentsJson: string, step: { stepKey: string }) => Promise<string | null>;
  /** Nobody follows a scheduled run: ask_person is refused with this text, and no question is saved. */
  noPerson?: string;
  /**
   * Whom the calls run as. Default the person through the AI principal (runAsAi), as in a run from the chat. A scheduled run already
   * works inside its owner's own principal (lib/agents/server.ts asOwner; Provkör: the person's own session) and keeps it.
   */
  runAs?: <T>(work: () => Promise<T>) => Promise<T>;
}) {
  const saved = readRunToolsState(options.state);
  let plan = options.plan;
  let planChanged = false;
  let counted = saved.counted;
  let planCalls = saved.planCalls;
  let question = saved.question;
  let lostAccess = false;
  let steps: RunStepRecord[] = [];
  let done: DoneEntry[] = [];
  const runner = createAssistantToolRunner({
    policy: options.policy, alias: options.alias, run: options.run,
    // The round's limit is kept here (`counted`); the chat runner's own limit must never be the one that stops a call.
    maxCalls: Number.MAX_SAFE_INTEGER,
    ...(options.proposer ? { proposer: options.proposer } : {}),
    ...(options.deferred ? { deferred: options.deferred } : {}),
    ...(options.conversations ? { conversations: options.conversations } : {}),
    ...(options.connectors?.length ? { connectors: options.connectors } : {}),
    state: saved.runner,
  });

  const record = (tool: string, ok: boolean, extra: Row = {}) => steps.push({ action: RUN_EVENTS.tool, data: { tool, text: toolStepText(tool), ok, ...extra } });
  const parse = (argumentsJson: string): Row | null => {
    try {
      const parsed = JSON.parse(argumentsJson || "{}") as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Row : null;
    } catch { return null; }
  };
  /** Placeholders the model wrote become the real names again in what the person reads (the plan, a question). */
  const restore = (value: unknown): unknown => typeof value === "string" ? options.alias.restore(value) : Array.isArray(value) ? value.map(restore) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Row).map(([key, item]) => [key, restore(item)])) : value;

  function savePlan(argumentsJson: string): string {
    planCalls += 1;
    if (planCalls > ROUND_PLAN_CALLS) return refusal("Planen har ändrats många gånger i den här omgången. Arbeta vidare med planen som den är.");
    const input = parse(argumentsJson);
    if (!input) return refusal("Planens indata gick inte att läsa.");
    const checked = checkPlan(restore(input), plan);
    if (!checked.ok) return refusal(checked.error);
    if (checked.changed || !plan) {
      plan = checked.plan;
      planChanged = true;
      steps.push({ action: RUN_EVENTS.plan, data: { plan: checked.plan, note: checked.note } });
    }
    return JSON.stringify({ status: "saved", steps: checked.plan.length, note: "Planen är sparad och visas för personen." });
  }

  function ask(argumentsJson: string): string {
    if (question) return refusal("En fråga är redan ställd. Skriv en kort redovisning och vänta på svaret.");
    const input = parse(argumentsJson);
    if (!input) return refusal("Frågans indata gick inte att läsa.");
    const checked = checkQuestion(restore(input));
    if (!checked.ok) return refusal(checked.error);
    question = checked.question;
    steps.push({ action: RUN_EVENTS.question, data: { text: checked.question.text, options: checked.question.options } });
    return JSON.stringify({ status: "asked", note: "Frågan visas för personen. Skriv nu en kort redovisning av läget och vänta på svaret." });
  }

  /** What every call passes first: the person's access, the run's own tools, and a place within the round's limit. */
  async function before(name: string, argumentsJson: string): Promise<{ output: string } | { run: true }> {
    if (lostAccess || !(await options.access())) {
      lostAccess = true;
      record(name.slice(0, 64), false);
      return { output: refusal(NO_ACCESS_TEXT) };
    }
    if (name === PLAN_TOOL) return { output: savePlan(argumentsJson) };
    if (name === ASK_TOOL) return { output: options.noPerson ? refusal(options.noPerson) : ask(argumentsJson) };
    if (name === FIND_TOOLS && options.deferred) return { run: true };
    if (counted >= options.toolCallLimit) { record(name.slice(0, 64), false); return { output: refusal(ROUND_LIMIT_TEXT) }; }
    counted += 1;
    // The agents' deny list holds for every tool of the catalog, whatever the model asked for (lib/agents/tool-policy.ts).
    if (isToolName(name)) {
      const allowed = agentToolAllowed(name);
      if (!allowed.ok) { record(name, false); done.push({ tool: name, ok: false, text: cut(allowed.reason) }); return { output: refusal(allowed.reason) }; }
    }
    return { run: true };
  }

  /** Runs the call as the person, with the step's key following every write it makes. */
  async function execute(name: string, argumentsJson: string, callId: string | undefined): Promise<string> {
    const stepKey = `${options.runId}:${callId ?? `n${counted}`}`.slice(0, 200);
    let output: string;
    const runAs = options.runAs ?? (<T>(work: () => Promise<T>) => runAsAi(options.person, work));
    try {
      output = await runAs(() => runAsRunStep({ runId: options.runId, stepKey }, async () => {
        // A scheduled run's own contract first; what it hands on is the chat runner's, as in every other run.
        const own = options.own && isToolName(name) ? await options.own(name, argumentsJson, { stepKey }) : null;
        return own ?? runner.callTool(name, argumentsJson, callId);
      }));
    } catch {
      // The chat runner answers a refusal as data; anything it could not is still only data to the model.
      output = refusal("Verktyget kunde inte köras.");
    }
    if (name === FIND_TOOLS) return output;
    const ok = !refused(output);
    let proposal: Row | null = null;
    let answer: Row = {};
    if (ok && name.startsWith("propose_")) { try { answer = JSON.parse(output) as Row; proposal = (answer.proposal as Row | undefined) ?? null; } catch { proposal = null; } }
    const proposalId = typeof proposal?.id === "string" ? proposal.id : undefined;
    // Tillåt alltid, Fråga, Blockera (steg 3): the proposal tool's own status. "applied": carried out at once, with what was made;
    // "blocked": the person has blocked that kind of change and nothing was laid.
    const applied = Boolean(proposalId) && answer.status === "applied";
    const blocked = answer.status === "blocked";
    record(name.slice(0, 64), ok && !blocked, { ...(proposalId ? { proposalId } : {}), ...(applied ? { always: true } : {}), ...(blocked ? { blocked: true } : {}) });
    const ids = ok && !proposalId ? [...new Set([...output.matchAll(ID_IN_TEXT)].map((match) => match[1]!))].slice(0, 8) : [];
    done.push({
      tool: name.slice(0, 64), ok: ok && !blocked,
      text: cut(applied ? String(answer.done || `Utfört under Tillåt alltid: ${String(proposal?.summary ?? "")}`) : proposalId ? `Förslag lagt, väntar på Godkänn: ${String(proposal?.summary ?? "")}` : blocked ? BLOCKED_TEXT : ok ? argumentsJson.replace(/\s+/g, " ") : errorOf(output) || "Misslyckades."),
      ...(ids.length ? { ids } : {}), ...(proposalId ? { proposalId } : {}),
    });
    return output;
  }

  async function callTool(name: string, argumentsJson: string, callId?: string): Promise<string> {
    const first = await before(name, argumentsJson);
    return "output" in first ? first.output : execute(name, argumentsJson, callId);
  }

  /**
   * Several calls from one model call. Read tools that stand next to each other run side by side, at most four at a time; a write, a
   * proposal, the plan and a question run alone, in the order the model asked. The results come back in the model's order.
   */
  async function callTools(calls: { name: string; argumentsJson: string; callId: string; allowed: boolean }[]): Promise<string[]> {
    const outputs: string[] = new Array(calls.length).fill("");
    let index = 0;
    while (index < calls.length) {
      const call = calls[index]!;
      if (!call.allowed) { outputs[index] = refusal(ROUND_LIMIT_TEXT); index += 1; continue; }
      if (!isParallelRead(call.name)) { outputs[index] = await callTool(call.name, call.argumentsJson, call.callId); index += 1; continue; }
      // The reads that follow each other: each takes its place within the limit in order, then they run together.
      const group: { at: number; work: Promise<string> }[] = [];
      while (index < calls.length && group.length < PARALLEL_READ_TOOLS && calls[index]!.allowed && isParallelRead(calls[index]!.name)) {
        const read = calls[index]!;
        const first = await before(read.name, read.argumentsJson);
        group.push({ at: index, work: "output" in first ? Promise.resolve(first.output) : execute(read.name, read.argumentsJson, read.callId) });
        index += 1;
      }
      const results = await Promise.all(group.map((item) => item.work));
      group.forEach((item, position) => { outputs[item.at] = results[position]!; });
    }
    return outputs;
  }

  return {
    callTool, callTools,
    moreTools: runner.moreTools,
    citations: runner.citations,
    snapshot: (): RunToolsState => ({ v: 1, runner: runner.snapshot(), counted, planCalls, question }),
    plan: () => plan,
    /** True once since the last call when the plan was saved or changed. */
    takePlanChanged: () => { const changed = planChanged; planChanged = false; return changed; },
    question: () => question,
    counted: () => counted,
    lostAccess: () => lostAccess,
    /** The steps and the log lines made since the last take, for the engine to save. */
    takeSteps: () => { const taken = steps; steps = []; return taken; },
    takeDone: () => { const taken = done; done = []; return taken; },
  };
}

export type RunTools = ReturnType<typeof createRunTools>;

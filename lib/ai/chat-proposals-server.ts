import "server-only";
import { prisma } from "@/lib/db";
import {
  CHAT_PROPOSAL_KIND, chatProposalInput, chatProposalSummary, chatWorkOrderPayload, isChatProposalTool, quoteFromProjectMaterials, riskTableKey, timeProposalProblem,
  type ChatProposalTool,
} from "@/lib/ai/chat-proposals";
import { withoutEmptyFields } from "@/lib/ai/empty-fields";
import { planningLastDay, planningProposal, unplannedTasks } from "@/lib/ai/proposals";
import { CARD_KIND, isPlanTool, planWordingProblem } from "@/lib/ai/chat-card";
import { planStepExtras } from "@/lib/ai/card-check";
import { aiMay, type AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { ApiError, requireModule, requireWorkflowPermission, type Context } from "@/lib/kfid/server";
import * as projectsRoute from "@/app/api/projects/route";
import * as placesRoute from "@/app/api/places/route";
import { callRoute, ToolError } from "@/lib/tools/call-route";
import { readWholeTask, runTool } from "@/lib/tools/registry";
import { isRiskAssessmentTask } from "@/lib/workflow/risk-step";
import { workflowSubjectForTask } from "@/lib/workflow/permissions";
import type { FormDocument } from "@/lib/workflow/form-document";
import { proposalNote } from "@/lib/ai/conversation-notes";
import { proposalChoice } from "@/lib/agent-runs/permissions";
import { readPersonRunPermissions } from "@/lib/agent-runs/permissions-server";
import { appendMemoryLine, MEMORY_KIND, MEMORY_PLACE, memoryLine, memoryLineProblem, noteSecretProblem } from "@/lib/ai/memory-lines";
import { MEMORY_MAX, readMemories } from "@/lib/ai/memory";
import { findColleague } from "@/lib/ai/colleague-notice-server";
import { COLLEAGUE_NOTICE_KIND, colleagueNoteText } from "@/lib/workflow/team-notice";

type Row = Record<string, unknown>;

/** A refusal the model reads as data (and says in its own words); nothing is saved. */
const refusal = (error: string): Row => ({ error });
const CLOSED = new Set(["COMPLETED", "CANCELLED"]);

/** The server's own check: the route's refusal in its own words, anything else stays inside. */
async function checked<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (error) {
    if (error instanceof ToolError || error instanceof ApiError) throw Object.assign(new Error(error.message), { status: error.status });
    throw error;
  }
}

/**
 * The proposal tools' server side (2026-10-09, AI-beslut 1 och 4). Each call is checked again here, whatever
 * the model asked for: the company's switches, the input schema, the person's own permission for the change, that
 * every linked record was read by the server in the person's session (an id the model invented is refused) and the
 * rules of the kind (open work order, time within bounds, an extended risk assessment). Then only an `AiProposal` is
 * saved for the person who asked, in the conversation; nothing else is changed.
 */
export function createChatProposer(options: { ctx: Context; policy: AiSharingPolicy; conversationId: string; runId: string | null; openTaskId?: string | null; now?: Date;
  /** #69 (2026-12-11): ids the server itself wrote into the conversation – what Godkänn created and what earlier answers' tools found. */
  knownIds?: ReadonlySet<string>;
  /** The person's own latest messages, for whether an interval is theirs or the AI's own proposal. */
  userTexts?: readonly string[];
  /** A new photo came with this question, or with an earlier one of the assignment and the person's chat still has it (#71): it can be saved on a machine a card creates, on Godkänn. */
  photoAvailable?: boolean;
  /**
   * A run (lib/agent-runs, 2026-12-13): its proposals carry the run's id and the step's key (the run's id and the tool call's id).
   * The same step made twice – a run taken up again after an interruption – gives the proposal that is already there and the same
   * answer, never a second proposal (the unique key [agentRunId, stepKey]).
   */
  agentRunId?: string | null }) {
  const { ctx, policy } = options;
  const created: { id: string; kind: string; status: string; payload: unknown }[] = [];
  // The step being handled right now; a run makes one write at a time, so one value is enough.
  let stepKey: string | null = null;
  // Status (promptändring 4). "pending": nothing is saved before the person's Godkänn. "applied": the person has chosen Tillåt alltid
  // for that kind of change and it is carried out (steg 3, lib/agent-runs/always.ts) – with what was made, its ids and its link, from
  // the server's own result. "blocked": the person has blocked that kind of change, and no proposal is laid.
  type Saved = { id: string; kind: string; status: string; payload: unknown; result?: unknown };
  type Answer = { status: "pending" | "applied"; proposal: { id: string; kind: string; summary: string }; note: string; done?: string; refs?: { type: string; id: string }[]; url?: string };
  const answerFor = (proposal: Saved): Answer => {
    const about = { id: proposal.id, kind: proposal.kind, summary: chatProposalSummary(proposal.kind, proposal.payload as Row) };
    const result = (proposal.result ?? {}) as Row;
    if (proposal.status === "APPLIED" && result.always === true) {
      const made = proposalNote({ kind: proposal.kind, status: "APPLIED", payload: proposal.payload, result: proposal.result, proposedByMessageId: null });
      return { status: "applied", proposal: about, done: made?.text ?? "", refs: made?.refs ?? [], url: typeof result.url === "string" ? result.url : "",
        note: "Utfört direkt, eftersom personen har valt Tillåt alltid för den här sortens ändring. Det visas för personen som utfört, med Ångra." };
    }
    return { status: "pending", proposal: about, note: "Förslaget visas för personen med Godkänn och Avvisa. Inget är sparat förrän personen klickar Godkänn." };
  };
  const BLOCKED: Row = { status: "blocked", note: "Personen har spärrat den här sortens ändring i sina inställningar. Inget förslag är lagt." };
  /** The person's own Blockera for what the tool would propose (the kind, or the tool of one change and of every step of a card). */
  async function blocked(tool: ChatProposalTool, raw: Row) {
    const permissions = await readPersonRunPermissions({ organizationId: ctx.organizationId, userId: ctx.user.id });
    if (!Object.keys(permissions.kinds).length && !Object.keys(permissions.tools).length) return false;
    const kind = CHAT_PROPOSAL_KIND[tool];
    const payload = tool === "propose_card" ? { steps: Array.isArray(raw.steps) ? raw.steps : [] } : raw;
    return proposalChoice(permissions, kind, payload) === "block";
  }
  /**
   * Tillåt alltid: a run's proposal that has just been laid is carried out at once when the narrow way's every condition holds
   * (lib/agent-runs/always.ts reads them anew). Otherwise it stays as it is, with Godkänn.
   */
  async function afterSaved(proposal: Saved): Promise<Answer> {
    if (!options.agentRunId || !stepKey || proposal.status !== "PENDING") return answerFor(proposal);
    const { applyUnderAlways } = await import("@/lib/agent-runs/always");
    const outcome = await applyUnderAlways(ctx, { proposalId: proposal.id, runId: options.agentRunId, stepKey });
    if (!outcome.applied) return answerFor(proposal);
    const at = created.findIndex((item) => item.id === proposal.id);
    if (at >= 0) created[at] = { ...created[at]!, status: outcome.proposal.status };
    return answerFor(outcome.proposal);
  }
  /** Ids the proposer itself has read while it checked a card; they may be linked to like those a tool returned. */
  const ownIds = new Set<string>();
  /**
   * A step that would make a place whose name already stands in Underhåll: what the model is told, with the place's id. Told once per
   * place: proposed again all the same, it is a place of its own with the same name (the person decides on the card).
   */
  async function existingPlace(steps: readonly Row[]): Promise<string | null> {
    const made = steps.flatMap((step, index) => step.tool === "create_maintenance_place" && !(step.refs as Row).parentId ? [{ index, input: step.input as Row }] : []);
    if (!made.length) return null;
    const { runAsAi } = await import("@/lib/integrations/principal");
    const read = await runAsAi({ organizationId: ctx.organizationId, userId: ctx.user.id }, () => runTool("list_maintenance_places", { limit: 200 })).catch(() => null) as { places?: Row[] } | null;
    const name = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase("sv");
    const twins = made.flatMap(({ index, input }) => (read?.places ?? []).filter((place) => !ownIds.has(String(place.id)) && name(place.name) === name(input.name) && (!input.parentId || place.parentId === input.parentId)).slice(0, 1).map((place) => ({ index, place })));
    for (const { place } of twins) ownIds.add(String(place.id));
    return twins.length ? `${twins.map(({ index, place }) => `Steg ${index + 1}: platsen ”${String(place.name)}” finns redan (id ${String(place.id)}).`).join(" ")} Använd dess id och hoppa över steget; räkna om @-hänvisningarna.` : null;
  }
  const stepProposal = (key: string) => prisma.aiProposal.findFirst({ where: { agentRunId: options.agentRunId!, stepKey: key, organizationId: ctx.organizationId, createdById: ctx.user.id }, select: { id: true, kind: true, status: true, payload: true, result: true } });

  async function save(kind: string, resource: { type: string; id: string }, payload: Row) {
    const step = options.agentRunId && stepKey ? { agentRunId: options.agentRunId, stepKey } : null;
    let proposal;
    try {
      proposal = await prisma.aiProposal.create({
        data: { organizationId: ctx.organizationId, createdById: ctx.user.id, conversationId: options.conversationId, runId: options.runId, moduleId: "workflow", kind, resourceType: resource.type, resourceId: resource.id, payload: payload as never, ...(step ?? {}) },
        select: { id: true, kind: true, status: true, payload: true },
      });
    } catch (error) {
      // The step was already made (two attempts at the same moment): the proposal that is there is the answer.
      const existing = step && (error as { code?: unknown }).code === "P2002" ? await stepProposal(step.stepKey) : null;
      if (!existing) throw error;
      return answerFor(existing);
    }
    created.push(proposal);
    return afterSaved(proposal);
  }

  async function handle(name: string, raw: Row, seen: ReadonlySet<string>): Promise<Row> {
    if (!isChatProposalTool(name)) return refusal("Verktyget är inte tillåtet här.");
    // A step of a run that already gave a proposal: the same answer, and nothing new is saved.
    if (options.agentRunId && stepKey) {
      const existing = await stepProposal(stepKey);
      // Laid but not carried out (the run was interrupted in between): the narrow way is tried again, and carries out only what still
      // waits. One that is already carried out answers "applied" with what was made – never a second time.
      if (existing) { if (!created.some((item) => item.id === existing.id)) created.push(existing); return afterSaved(existing); }
    }
    const tool = name as ChatProposalTool;
    if (await blocked(tool, raw)) return BLOCKED;
    if (tool === "propose_risk_hazards" ? !aiMay(policy, "riskTogether") : !aiMay(policy, "chatProposals")) return refusal("Företagets admin har inte tillåtit det här förslaget.");
    raw = withoutEmptyFields(chatProposalInput[tool], raw);
    const parsed = chatProposalInput[tool].safeParse(raw);
    if (!parsed.success) return refusal(parsed.error.issues[0]?.message ?? "Förslagets indata stämmer inte.");
    // Links only to what the server itself read in this answer, or the task the person has open.
    const known = (value: string | null | undefined) => !value || value === options.openTaskId || seen.has(value) || ownIds.has(value) || Boolean(options.knownIds?.has(value));

    if (tool === "propose_work_order") {
      const input = chatProposalInput.propose_work_order.parse(raw);
      if (![input.sourceTaskId, input.projectId, input.customerId].every(known)) return refusal("Kopplingen måste vara en uppgift, ett projekt eller en kund som du har hämtat med ett verktyg.");
      requireWorkflowPermission(ctx, "work-order", "create");
      let links: { projectId?: string | null; customerId?: string | null; facilityId?: string | null; sourceTaskId?: string | null } = {};
      if (input.sourceTaskId) {
        const source = await checked(() => readWholeTask(input.sourceTaskId!));
        links = { projectId: source.projectId as string | null, customerId: source.customerId as string | null, facilityId: source.facilityId as string | null, sourceTaskId: String(source.id) };
      } else if (input.projectId) {
        const project = await checked(() => runTool("get_project", { projectId: input.projectId })) as Row;
        links = { projectId: String(project.id), customerId: (project.customerId as string | null) ?? null, facilityId: (project.facilityId as string | null) ?? null };
      } else if (input.customerId) {
        await checked(() => runTool("get_customer", { customerId: input.customerId }));
        links = { customerId: input.customerId };
      }
      const payload = chatWorkOrderPayload(input, links);
      return save("WORK_ORDER", { type: links.sourceTaskId ? "WORKFLOW_TASK" : links.projectId ? "PROJECT" : links.customerId ? "CUSTOMER" : "CHAT", id: links.sourceTaskId ?? links.projectId ?? links.customerId ?? options.conversationId }, payload);
    }

    if (tool === "propose_work_order_fill") {
      const input = chatProposalInput.propose_work_order_fill.parse(raw);
      if (!known(input.taskId)) return refusal("Arbetsordern måste vara den öppna eller en som du har hämtat med get_task.");
      const task = await checked(() => readWholeTask(input.taskId));
      if (task.kind !== "WORK_ORDER") return refusal("Bara en arbetsorder kan fyllas i så här.");
      if (CLOSED.has(String(task.status))) return refusal("Arbetsordern är färdigställd eller har utgått och ändras inte.");
      requireWorkflowPermission(ctx, "work-order", "edit");
      return save("WORK_ORDER_FILL", { type: "WORKFLOW_TASK", id: String(task.id) }, { taskId: String(task.id), title: String(task.title ?? ""), version: task.version, executionNotes: input.executionNotes, deviations: input.deviations, materials: input.materials });
    }

    if (tool === "propose_time_entry") {
      const input = chatProposalInput.propose_time_entry.parse(raw);
      if (!known(input.taskId)) return refusal("Uppgiften måste vara den öppna eller en som du har hämtat med ett verktyg.");
      const problem = timeProposalProblem(input.startedAt, input.endedAt, options.now);
      if (problem) return refusal(problem);
      const clicked = await checked(() => readWholeTask(input.taskId));
      // Arbetsordern styr (2026-10-26): the proposal is for the work order the time lands on, and says so.
      const ownerId = clicked.kind === "WORK_ORDER" ? String(clicked.id) : typeof clicked.workOrderId === "string" && clicked.workOrderId ? clicked.workOrderId : null;
      if (!ownerId) return refusal("Uppgiften saknar arbetsorder; tid rapporteras på en arbetsorder.");
      const task = ownerId === String(clicked.id) ? clicked : await checked(() => readWholeTask(ownerId));
      if (CLOSED.has(String(task.status))) return refusal("Arbetsordern är färdigställd eller har utgått; tid rättas i tidrapporten.");
      const startedAt = new Date(input.startedAt).toISOString();
      const endedAt = new Date(input.endedAt).toISOString();
      return save("TIME_ENTRY", { type: "WORKFLOW_TASK", id: String(task.id) }, { taskId: String(task.id), title: String(task.title ?? ""), startedAt, endedAt, ...(input.note ? { note: input.note } : {}) });
    }

    if (tool === "propose_planning") {
      const input = chatProposalInput.propose_planning.parse(raw);
      if (!known(input.projectId)) return refusal("Projektet måste vara ett som du har hämtat med get_project.");
      requireWorkflowPermission(ctx, "projects", "create");
      const project = await checked(() => runTool("get_project", { projectId: input.projectId })) as Row;
      const planned = await checked(() => runTool("list_planned_activities", { projectId: input.projectId })) as { activities?: Row[] };
      const tasks = unplannedTasks(project, planned.activities ?? []);
      if (!tasks.length) return refusal("Projektets öppna uppgifter är redan planerade.");
      const keyOf = new Map(tasks.map((task, index) => [task.id, `t${index + 1}`]));
      const lastDay = planningLastDay(project, options.now);
      const { activities, leftOut } = planningProposal(String(project.id), tasks, {
        activities: input.activities.flatMap((item) => keyOf.has(item.taskId) ? [{ key: keyOf.get(item.taskId)!, day: item.day, startHour: item.startHour, hours: item.hours }] : []),
        note: input.note,
      }, lastDay, options.now);
      if (!activities.length) return refusal(`Inget av förslagen höll sig inom reglerna: oplanerade uppgifter i projektet, vardagar från i morgon till ${lastDay}, kl. 07–17.${leftOut.length ? ` Inte med: ${leftOut.join("; ")}.` : ""}`);
      const saved = await save("PROJECT_PLANNING", { type: "PROJECT", id: String(project.id) }, { activities, note: input.note, ...(leftOut.length ? { leftOut } : {}) });
      // What did not fit is told to the model as well as on the card, so that it can say so or propose another time.
      return leftOut.length ? { ...saved, leftOut } : saved;
    }

    if (tool === "propose_quote") {
      const input = chatProposalInput.propose_quote.parse(raw);
      if (!known(input.projectId)) return refusal("Projektet måste vara ett som du har hämtat med get_project.");
      requireWorkflowPermission(ctx, "quotes", "edit");
      // The project's summed material, read with the route's own price right (prices only for those who may see them).
      const project = await checked(async () => ((await callRoute(projectsRoute.GET, "GET", `/api/projects?id=${encodeURIComponent(input.projectId)}`)).projects as Row[] | undefined)?.[0]);
      if (!project) return refusal("Projektet hittades inte.");
      const made = quoteFromProjectMaterials(project, input);
      if (!made.quote.lines.length) return refusal("Projektet har inget material med antal att göra en offert av. Fyll i material på arbetsordrarna först, eller skapa offerten i Offerter.");
      return save("QUOTE", { type: "PROJECT", id: String(project.id) }, made);
    }

    if (tool === "propose_place_nameplate") {
      // Märkskylt (2026-11-21): the place is the work order's own, read by the server – never an id the model gave.
      const input = chatProposalInput.propose_place_nameplate.parse(raw);
      if (!known(input.taskId)) return refusal("Arbetsordern måste vara den öppna eller en som du har hämtat med get_task.");
      const task = await checked(() => readWholeTask(input.taskId));
      const placeId = typeof task.facilityId === "string" ? task.facilityId : "";
      if (!placeId) return refusal("Arbetsordern har ingen plats. Välj plats på arbetsordern först, eller lägg uppgifterna i utfört arbete.");
      requireWorkflowPermission(ctx, "customers", "edit");
      const place = await checked(async () => (await callRoute(placesRoute.GET, "GET", `/api/places?id=${encodeURIComponent(placeId)}`)).place as Row | undefined);
      if (!place?.id) return refusal("Platsen hittades inte.");
      return save("PLACE_NAMEPLATE", { type: "PLACE", id: String(place.id) }, { placeId: String(place.id), placeName: String(place.name ?? ""), taskId: String(task.id),
        manufacturer: input.manufacturer, model: input.model, serialNumber: input.serialNumber, ratings: input.ratings });
    }

    if (tool === "propose_post_draft") {
      // Inlägg are the company's admin's, in a company with Webb och inlägg on (as /api/meta/posts); a draft only, never published here.
      if (!ctx.admin) return refusal("Inlägg görs av en administratör. Säg det till personen.");
      requireModule(ctx, "web_posts");
      const input = chatProposalInput.propose_post_draft.parse(raw);
      return save("POST_DRAFT", { type: "CHAT", id: options.conversationId }, { heading: input.heading.slice(0, 60), body: input.body, caption: input.caption });
    }

    if (tool === "propose_agent_mission") {
      // Tolka and Kontrollera (2026-11-21): the server reads the person's words and checks the mission; what is unclear is asked.
      const input = chatProposalInput.propose_agent_mission.parse(raw);
      const { interpretForOwner } = await import("@/lib/agents/server");
      const read = await interpretForOwner(ctx, input.text);
      if (read.questions.length) return { questions: read.questions.map((item) => item.question), note: "Inget är sparat. Ställ frågorna till personen ordagrant och föreslå uppdraget igen med svaren." };
      if (!read.check.ok) return refusal(`Uppdraget kan inte skapas ännu: ${read.check.problems.map((item) => item.message).join(" ")}`);
      const autoPublish = (read.draft.target.kind === "post" || read.draft.target.kind === "news") && read.draft.target.publish === "auto";
      return save("AGENT_MISSION", { type: "CHAT", id: options.conversationId }, { draft: read.draft, scheduleText: read.check.scheduleText, nextRunAt: read.check.nextRunAt, summary: read.check.summary, cautions: read.check.cautions, autoPublish });
    }

    if (tool === "propose_action") {
      // Every catalog tool the person may use – also one that removes something (#62) – except the deny-list (lib/agents/tool-policy.ts) and
      // the spärrlista (lib/tools/blocked.ts); the route checks the rights again on Godkänn.
      const input = chatProposalInput.propose_action.parse(raw);
      const { agentToolAllowed, toolTitle } = await import("@/lib/agents/tool-policy");
      const { TOOL_CATALOG } = await import("@/lib/tools/catalog");
      const allowed = agentToolAllowed(input.tool);
      if (!allowed.ok) return refusal(allowed.reason);
      const definition = TOOL_CATALOG[input.tool as keyof typeof TOOL_CATALOG];
      if (definition.effect === "read") return refusal("Läsverktyg används direkt, inte som förslag.");
      // Read as it was meant and checked by the tool's own schema; everything that is wrong is told at once, with the fields (#71).
      const { checkProposalInput, CORRECT_AND_GO_ON, toolFieldGuide } = await import("@/lib/ai/proposal-input");
      const fields = checkProposalInput(input.tool, input.input, { userTexts: options.userTexts ?? [], now: options.now });
      if (!fields.ok) return refusal(`${toolTitle(input.tool)}: ${fields.problems.join("; ")}. Fält (* krävs): ${toolFieldGuide(input.tool)}. ${CORRECT_AND_GO_ON}`);
      const parsedArgs = { data: fields.input };
      const ids = Object.entries(parsedArgs.data as Row).filter(([key, value]) => /Id$/.test(key) && typeof value === "string").map(([, value]) => String(value));
      if (!ids.every((value) => known(value))) return refusal("Använd bara id som du har hämtat med ett verktyg.");
      // Intervall ur allmän kunskap (#69): never leaning on a manufacturer or a manual, and marked as the AI's own when the person did not name it.
      const wording = isPlanTool(input.tool) ? planWordingProblem(parsedArgs.data as Row) : null;
      if (wording) return refusal(wording);
      // Kopplingarnas förslag (HINTEGO ai Del 1): who may, the definition's own rules, never a key in it, the function and the right –
      // checked now, and the card's lines in Workflow's own words (lib/tools/connector-proposals.ts).
      const { connectorProposal, isConnectorProposalTool } = await import("@/lib/tools/connector-proposals");
      const connector = isConnectorProposalTool(input.tool) ? await connectorProposal(ctx, input.tool, parsedArgs.data as Row) : null;
      if (connector && "problem" in connector) return refusal(`${toolTitle(input.tool)}: ${connector.problem} ${CORRECT_AND_GO_ON}`);
      if (connector) return save("ACTION", { type: "CHAT", id: options.conversationId }, { tool: input.tool, input: parsedArgs.data as Row, title: toolTitle(input.tool), lines: connector.lines, removes: connector.removes });
      // Godkänn-kortet (#62): the fields in Workflow's own words, with what they are now where the record can be read, and whether it removes something.
      const { snapshotBefore } = await import("@/lib/ai/action-snapshot");
      const { actionLines } = await import("@/lib/tools/field-labels");
      const { runAsAi } = await import("@/lib/integrations/principal");
      const before = await runAsAi({ organizationId: ctx.organizationId, userId: ctx.user.id }, () => snapshotBefore(input.tool, parsedArgs.data as Row)).catch(() => null);
      const extras = planStepExtras(input.tool, parsedArgs.data as Row, actionLines(parsedArgs.data as Row, before), options.userTexts ?? []);
      return save("ACTION", { type: "CHAT", id: options.conversationId }, { tool: input.tool, input: parsedArgs.data as Row, title: toolTitle(input.tool),
        lines: extras.lines, removes: definition.effect === "delete", ...(extras.aiInterval ? { aiInterval: extras.aiInterval } : {}) });
    }

    if (tool === "propose_card") {
      // Flerstegskortet (#69, beslut 2026-12-11): every step is checked as a propose_action would be – the block list, the tool's own
      // input, ids only the server has read – and a reference may only point at an earlier step that creates something. Nothing is
      // run here; on Godkänn each step runs as the person, and the route checks the rights again.
      const input = chatProposalInput.propose_card.parse(raw);
      // A run's card names the card it replaces (the run's own variant of the tool, lib/agent-runs/tools.ts); the chat's card has no such field.
      const replaces = options.agentRunId && typeof raw.replacesProposalId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(raw.replacesProposalId) ? raw.replacesProposalId : null;
      const { checkCard } = await import("@/lib/ai/card-check");
      const card = checkCard(input, { known: (id) => known(id), userTexts: options.userTexts ?? [], now: options.now, photoAvailable: options.photoAvailable });
      if (!card.ok) return refusal(card.error);
      // Inga dubbletter (#71): a place that already stands in Underhåll is used, never made again.
      const twin = await existingPlace(card.payload.steps);
      if (twin) return refusal(twin);
      const saved = await save(CARD_KIND, { type: "CHAT", id: options.conversationId }, card.payload);
      const mine = { conversationId: options.conversationId, organizationId: ctx.organizationId, createdById: ctx.user.id, kind: CARD_KIND, status: "PENDING" as const };
      if (options.agentRunId) {
        // In a run (docs/agent-design.md avsnitt 6): a plan may hold several cards, so a new card replaces only the card it names –
        // one of the run's own cards that still waits. Every other card and proposal stays, and can be approved.
        if (replaces && replaces !== saved.proposal.id) await prisma.aiProposal.updateMany({ where: { ...mine, id: replaces, agentRunId: options.agentRunId }, data: { status: "EXPIRED" } });
        return saved;
      }
      // A new card replaces the conversation's earlier cards that still wait ("var 6:e månad i stället" gives a new card): the old one
      // can no longer be approved, so the same machine is never made twice.
      await prisma.aiProposal.updateMany({ where: { ...mine, id: { not: saved.proposal.id } }, data: { status: "EXPIRED" } });
      return saved;
    }

    if (tool === "propose_memory") {
      // Minne (steg 5, 2026-12-13): only a proposal is saved here. The memory itself is written by the person's own Godkänn
      // (lib/api-handlers/ai-proposals.ts) and by nothing else – no run, no Tillåt alltid, no mission.
      const input = chatProposalInput.propose_memory.parse(raw);
      const scope = input.scope === "company" ? "COMPANY" : "USER";
      if (!policy.enabled || !policy.shareChatContent) return refusal(`Minnet används inte i det här företaget, så inget kan sparas där.`);
      if (scope === "COMPANY" && !ctx.admin) return refusal("Företagets minne ändras bara av en administratör. Föreslå raden till personens eget minne (scope user) om den passar där, annars säg det till personen.");
      // `raw` is the text as the model wrote it, names still as placeholders (PLACEHOLDER_KEEPING_TOOLS): a name is refused, never saved.
      const problem = memoryLineProblem(input.text, typeof raw.text === "string" ? raw.text : input.text);
      if (problem) return refusal(problem);
      const line = memoryLine(input.text);
      const memories = await readMemories(ctx.organizationId, ctx.user.id);
      const fits = appendMemoryLine(scope === "COMPANY" ? memories.company : memories.user, line, MEMORY_MAX);
      if (!fits.ok) return refusal(fits.reason === "duplicate" ? "Det står redan i minnet. Inget behöver sparas." : fits.reason === "full" ? `Minnet är fullt. Personen kan korta det under ${MEMORY_PLACE}; föreslå raden igen efter det.` : "Minnesraden är tom.");
      return save(MEMORY_KIND, { type: "CHAT", id: options.conversationId }, { scope, text: line });
    }

    if (tool === "propose_colleague_notice") {
      // Notis till en kollega (steg 5, 2026-12-13): the server itself finds the one active colleague in the person's own company –
      // never an address, never anyone outside. The colleague is looked up again at Godkänn (lib/ai/colleague-notice-server.ts).
      const input = chatProposalInput.propose_colleague_notice.parse(raw);
      const text = colleagueNoteText(input.text);
      if (!text) return refusal("Notisen är tom.");
      if (noteSecretProblem(text)) return refusal("En notis får aldrig innehålla lösenord, koder eller nycklar. Skriv den utan dem.");
      const found = await findColleague(ctx, input.recipient);
      if (!found.ok) return refusal(found.error);
      return save(COLLEAGUE_NOTICE_KIND, { type: "CHAT", id: options.conversationId }, { recipientId: found.colleague.userId, recipientName: found.colleague.name, text });
    }

    // propose_risk_hazards
    const input = chatProposalInput.propose_risk_hazards.parse(raw);
    if (!known(input.taskId)) return refusal("Riskbedömningen måste vara den öppna eller en som du har hämtat med get_task.");
    const task = await checked(() => readWholeTask(input.taskId));
    const details = (task.data as { kind?: string; details?: Row } | undefined)?.details ?? {};
    const key = task.kind === "FORM" && isRiskAssessmentTask({ kind: String(task.kind), formArea: task.formArea as string | null | undefined, data: task.data }) ? riskTableKey(details.document as FormDocument | undefined) : null;
    // The simplified risk step lives on the job itself: its questions are always answered by the person.
    if (!key) return refusal("Faror föreslås bara i en utökad riskbedömning (riskbedömningsformuläret). Den förenklade riskbedömningens frågor svarar personen själv på.");
    if (CLOSED.has(String(task.status))) return refusal("Riskbedömningen är färdigställd och ändras inte.");
    requireWorkflowPermission(ctx, workflowSubjectForTask(String(task.kind), task.formArea as string | null | undefined), "edit");
    return save("RISK_HAZARDS", { type: "WORKFLOW_TASK", id: String(task.id) }, { taskId: String(task.id), title: String(task.title ?? ""), hazards: input.hazards });
  }

  return {
    /** `callId`: the tool call's id at the provider; in a run it gives the step's key. */
    handle: async (name: string, raw: Row, seen: ReadonlySet<string>, callId?: string) => {
      stepKey = options.agentRunId && callId ? `${options.agentRunId}:${callId}`.slice(0, 200) : null;
      try { return await handle(name, raw, seen); } catch (error) {
        // A missing permission or a record the person may not read is said plainly; nothing was saved.
        if (error instanceof ApiError) return refusal(error.message);
        throw error;
      } finally { stepKey = null; }
    },
    created,
  };
}

import { randomUUID } from "node:crypto";
import { currentPrincipal, runVia } from "@/lib/integrations/principal";
import { isMcpPayload } from "@/lib/mcp/approval";
import { snapshotBefore } from "@/lib/ai/action-snapshot";
import { APPLY_CLAIM_MS, claimable, claimProposal, releaseProposal } from "@/lib/ai/proposal-claim";
import { CARD_KIND, cardResultMessage, verifyCardPlans, CardStepUnclear, isPlanTool, runCardSteps, type CardStepResult } from "@/lib/ai/chat-card";
import { cardStepRunner } from "@/lib/ai/card-steps";
import { pendingProposalsOfRun, runAfterDecision, type RunDecision } from "@/lib/agent-runs/start-from-message";
import { NextResponse } from "next/server";
import * as tasksRoute from "@/app/api/workflow-tasks/route";
import * as quotesRoute from "@/app/api/quotes/route";
import * as timeRoute from "@/app/api/workflow-time/route";
import * as placesRoute from "@/app/api/places/route";
import { addHazardRows, applyNameplate, fillWorkOrderDetails, nameplateUntouched, riskTableKey, undoHazardRows, undoWorkOrderFill, type PlaceNameplate, type WorkOrderFill } from "@/lib/ai/chat-proposals";
import { PLACE_ATTRIBUTE_LIMIT, placeObjectOf } from "@/lib/workflow/maintenance";
import type { FormDocument, FormValues } from "@/lib/workflow/form-document";
import { runStructuredAgent } from "@/lib/ai/agent-run";
import { AliasMap } from "@/lib/ai/alias";
import {
  applyWorkOrderEdits, parseProposalRequest, planningLastDay, planningMaterial, planningOutputSchema, planningProposal, riskMaterial, riskMeasuresOutputSchema,
  riskMeasuresPayload, summaryOutputSchema, taskDeviations, unplannedTasks, workOrderMaterial, workOrderOutputSchema, workOrderPayload,
  writerInstructions, type CardEdits, type PlanningPayload, type ProposalKind, type WorkOrderPayload,
} from "@/lib/ai/proposals";
import { readCachedResult, resultCacheKey, storeCachedResult } from "@/lib/ai/result-cache";
import { routeAiModel } from "@/lib/ai/model-catalog";
import { aiMay, getAiSharingPolicy, sharesWork } from "@/lib/ai/sharing-policy";
import { callRoute, ToolError } from "@/lib/tools/call-route";
import { readWholeTask, runTool, savedTaskShape } from "@/lib/tools/registry";
import { prisma } from "@/lib/db";
import { ApiError, body, checkOrigin, context, failure, requireModule, type Context } from "@/lib/kfid/server";
import { assertSystemAgentOn, withExtraInstruction } from "@/lib/agents/system-agents-server";
import { AI_SYMBOL_PATH_MAX, sanitizeSymbolPath, symbolAiCandidates, symbolAiOutputSchema } from "@/lib/maintenance/map-symbols";
import { addCompanySymbol, removeCompanySymbol } from "@/lib/maintenance/map-symbols-server";
import { callerOf, requireMaintenance } from "@/lib/maintenance/server";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { appendMemoryLine, MEMORY_KIND, MEMORY_PLACE, memoryLineProblem, memoryScopeText, removeMemoryLine } from "@/lib/ai/memory-lines";
import { MEMORY_MAX, readMemories, writeMemory } from "@/lib/ai/memory";
import { COLLEAGUE_NOTICE_KIND } from "@/lib/workflow/team-notice";

export const dynamic = "force-dynamic";

/** A proposal can be used for a day; after that the material may have changed and a new one is made. */
const FRESH_MS = 24 * 60 * 60 * 1000;
type Row = Record<string, unknown>;

/** The route's own refusals as the API's errors, in their own words. */
async function tool<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (error) {
    if (error instanceof ToolError) throw new ApiError(error.status, error.message);
    throw error;
  }
}

async function save(ctx: Context, kind: ProposalKind, source: { type: string; id: string }, payload: unknown, runId: string | null) {
  return prisma.aiProposal.create({
    data: { organizationId: ctx.organizationId, createdById: ctx.user.id, moduleId: "workflow", kind, resourceType: source.type, resourceId: source.id, payload: payload as never, runId },
    select: { id: true, kind: true, status: true, payload: true },
  });
}

const CLOSED = new Set(["COMPLETED", "CANCELLED"]);
type TaskData = { kind: string; details: Row };
/** A task saved again through the tasks route with new details (the version, permission and rules are the route's). */
const saveDetails = (task: Row, details: Row) => tool(() => callRoute(tasksRoute.POST, "POST", "/api/workflow-tasks", { action: "save", task: { ...savedTaskShape(task), data: { ...(task.data as TaskData), details } } }));
const taskUrl = (task: Row) => `/?view=workflow_task&taskId=${encodeURIComponent(String(task.id))}&taskType=${encodeURIComponent(String(task.kind))}`;
/** Only what nobody has touched since it was applied is taken back (every save raises the version). */
async function untouched(taskId: string, version: unknown) {
  const task = await tool(() => readWholeTask(taskId));
  if (task.version !== version || CLOSED.has(String(task.status))) throw new ApiError(409, "Uppgiften har ändrats sedan förslaget användes och ångras inte automatiskt. Ändra den i Workflow.");
  return task;
}

/** A place as the person may read it (the places route in the person's own session). */
async function readPlace(placeId: string) {
  const place = (await tool(() => callRoute(placesRoute.GET, "GET", `/api/places?id=${encodeURIComponent(placeId)}`))).place as Row | undefined;
  if (!place?.id) throw new ApiError(404, "Platsen hittades inte.");
  return place;
}

/** The person's own proposal, in their company. */
async function own(ctx: Context, proposalId: string) {
  const proposal = await prisma.aiProposal.findFirst({ where: { id: proposalId, organizationId: ctx.organizationId, createdById: ctx.user.id } });
  if (!proposal) throw new ApiError(404, "Förslaget finns inte.");
  return proposal;
}

/** PENDING → APPLIED or REJECTED (dismissed); APPLIED → UNDONE. Who decided and when is kept on the proposal. */
/** A change in another system whose answer never came back, or whose request was cut (sluttestet 2026-12-23). */
const OUTSIDE_UNCLEAR_TEXT = "Det går inte att se om ändringen blev gjord i det andra systemet. Kontrollera där innan du gör om den.";

const decide = (ctx: Context, proposalId: string, status: "APPLIED" | "REJECTED" | "UNDONE", result?: unknown) =>
  prisma.aiProposal.update({
    where: { id: proposalId },
    data: { status, reviewedById: ctx.user.id, reviewedAt: new Date(), ...(status === "APPLIED" ? { appliedAt: new Date() } : {}), ...(result === undefined ? {} : { result: result as never }) },
    select: { id: true, kind: true, status: true, result: true },
  });

/**
 * Workflow AI's proposals (plan 2026-10-01, fas 2). `create` lets the writer agent word a proposal from material the
 * rules prepared, in the person's own session; nothing is created. `apply` carries a proposal out with the ordinary
 * tool – the same permission, validation and history as doing it by hand – once the person has clicked. `undo` takes
 * back what an applied proposal created, and `dismiss` records that it was not wanted. A proposal belongs to the
 * person who asked for it.
 */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    if (ctx.organization.storageMode !== "HINTEK_CLOUD") throw new ApiError(409, `Förslag från ${AI_NAME} kräver serverlagring.`);
    const input = parseProposalRequest(await body(request));

    if (input.action === "create") {
      // De inbyggda agenterna (2026-11-21): an agent the company's admin switched off makes no proposal.
      // The company's extra instruction for the agent (2026-11-23) goes after its own instructions, as data.
      const extra = await assertSystemAgentOn(ctx.organizationId, ({ SUMMARY: "summary", WORK_ORDER: "work-order-proposal", RISK_MEASURES: "risk", PROJECT_PLANNING: "planning" } as Record<string, string>)[input.kind] ?? "");
      const alias = new AliasMap();
      const base = { organizationId: ctx.organizationId, actorId: ctx.user.id, agentId: "workflow-writer" as const, taskKind: "WRITING" as const, requestKey: `proposal:${randomUUID()}`, instructions: withExtraInstruction(writerInstructions(input.kind), extra) };

      if (input.kind === "SUMMARY") {
        // The same material gives the same text for a day, without a new call or credits (fas 0).
        const cacheKey = resultCacheKey({ organizationId: ctx.organizationId, agentId: "workflow-writer", model: routeAiModel("WRITING").model, material: `${extra}\n${input.label}\n${input.draft}` });
        const cached = readCachedResult(cacheKey);
        const source = { type: "SUMMARY", id: input.sourceId ?? "unsaved" };
        if (cached) return NextResponse.json({ proposal: await save(ctx, "SUMMARY", source, { text: cached.answer }, null), chargedCredits: 0, reused: true });
        const outcome = await runStructuredAgent({ ...base, surface: "summary", subject: { type: "WORKFLOW_TASK", id: source.id }, shared: (policy) => policy.shareChatContent,
          input: JSON.stringify({ label: input.label, draft: alias.text(input.draft) }), schema: summaryOutputSchema, schemaName: "hintek_summary" });
        if (!outcome.used) return NextResponse.json({ proposal: null, reason: outcome.reason });
        const text = alias.restore(outcome.output.text);
        storeCachedResult(cacheKey, text, outcome.model);
        return NextResponse.json({ proposal: await save(ctx, "SUMMARY", source, { text }, outcome.runId), chargedCredits: outcome.chargedCredits, reused: false });
      }

      if (input.kind === "MAP_SYMBOL") {
        // Egna symboler → Skapa med AI (2026-12-07): who may change Underhåll describes a symbol; the model gets only that text and
        // the symbol rules (the same as the external AI package), and its drawings pass the same sanitising as an import. Nothing is
        // saved until the person keeps one.
        requireModule(ctx, "upkeep");
        requireMaintenance(callerOf(ctx), "edit");
        const outcome = await runStructuredAgent({ ...base, surface: "proposal-map-symbol", subject: { type: "MAP_SYMBOL", id: "company" }, shared: (policy) => policy.shareChatContent,
          input: JSON.stringify({ description: input.description }), schema: symbolAiOutputSchema, schemaName: "hintek_map_symbols" });
        if (!outcome.used) return NextResponse.json({ proposal: null, reason: outcome.reason });
        const candidates = symbolAiCandidates(outcome.output);
        if (!candidates.length) return NextResponse.json({ proposal: null, reason: "Ritningarna gick inte att använda. Försök igen, gärna med en kortare och tydligare beskrivning.", chargedCredits: outcome.chargedCredits });
        return NextResponse.json({ proposal: await save(ctx, "MAP_SYMBOL", { type: "MAP_SYMBOL", id: "company" }, { description: input.description, candidates }, outcome.runId), chargedCredits: outcome.chargedCredits });
      }

      if (input.kind === "WORK_ORDER") {
        // The whole task as the person may read it (the form's own document is needed to find its deviations).
        const task = ((await tool(() => callRoute(tasksRoute.GET, "GET", `/api/workflow-tasks?id=${encodeURIComponent(input.sourceTaskId)}`))).tasks as Row[] | undefined)?.[0];
        if (!task) throw new ApiError(404, "Uppgiften hittades inte.");
        const deviations = taskDeviations(task);
        if (!deviations.length) return NextResponse.json({ proposal: null, reason: "Uppgiften har inga avvikelser att åtgärda. Skapa en vanlig arbetsorder om något ändå ska göras." });
        for (const [kind, value] of [["Projekt", (task.project as Row | null)?.name], ["Kund", (task.customer as Row | null)?.name], ["Person", task.assignedToName]] as const) if (typeof value === "string") alias.add(kind, value);
        const outcome = await runStructuredAgent({ ...base, surface: "proposal-work-order", subject: { type: "WORKFLOW_TASK", id: String(task.id) }, shared: sharesWork,
          input: JSON.stringify(alias.deep(workOrderMaterial(task, deviations))), schema: workOrderOutputSchema, schemaName: "hintek_work_order_proposal" });
        if (!outcome.used) return NextResponse.json({ proposal: null, reason: outcome.reason });
        const payload = workOrderPayload(task, { ...outcome.output, title: alias.restore(outcome.output.title), description: alias.restore(outcome.output.description) });
        return NextResponse.json({ proposal: await save(ctx, "WORK_ORDER", { type: "WORKFLOW_TASK", id: String(task.id) }, payload, outcome.runId), chargedCredits: outcome.chargedCredits });
      }

      if (input.kind === "RISK_MEASURES") {
        // A saved assessment must be one the person may read; an unsaved one has only what the person just typed.
        if (input.sourceTaskId) await tool(() => runTool("get_task", { taskId: input.sourceTaskId }));
        const outcome = await runStructuredAgent({ ...base, surface: "proposal-risk-measures", subject: { type: "WORKFLOW_TASK", id: input.sourceTaskId ?? "unsaved" }, shared: sharesWork,
          input: JSON.stringify(alias.deep(riskMaterial(input.title, input.risks))), schema: riskMeasuresOutputSchema, schemaName: "hintek_risk_measures" });
        if (!outcome.used) return NextResponse.json({ proposal: null, reason: outcome.reason });
        const measures = riskMeasuresPayload(input.risks, outcome.output).map((item) => ({ ...item, measure: alias.restore(item.measure) }));
        if (!measures.length) return NextResponse.json({ proposal: null, reason: `${AI_NAME} hade inga förslag för de här riskerna.` });
        return NextResponse.json({ proposal: await save(ctx, "RISK_MEASURES", { type: "WORKFLOW_TASK", id: input.sourceTaskId ?? "unsaved" }, { measures }, outcome.runId), chargedCredits: outcome.chargedCredits });
      }

      // PROJECT_PLANNING
      const project = await tool(() => runTool("get_project", { projectId: input.projectId })) as Row;
      const planned = await tool(() => runTool("list_planned_activities", { projectId: input.projectId })) as { activities?: Row[] };
      const tasks = unplannedTasks(project, planned.activities ?? []);
      if (!tasks.length) return NextResponse.json({ proposal: null, reason: "Projektets öppna uppgifter är redan planerade." });
      alias.add("Projekt", String(project.name ?? ""));
      const lastDay = planningLastDay(project);
      const outcome = await runStructuredAgent({ ...base, surface: "proposal-planning", subject: { type: "PROJECT", id: String(project.id) }, shared: sharesWork,
        input: JSON.stringify(alias.deep(planningMaterial(project, tasks))), schema: planningOutputSchema, schemaName: "hintek_planning_proposal" });
      if (!outcome.used) return NextResponse.json({ proposal: null, reason: outcome.reason });
      const { activities, leftOut } = planningProposal(String(project.id), tasks, outcome.output, lastDay);
      if (!activities.length) return NextResponse.json({ proposal: null, reason: `${AI_NAME}:s förslag höll sig inte inom projektets ram.${leftOut.length ? ` ${leftOut.join(". ")}.` : ""} Planera uppgifterna i Planering.` });
      return NextResponse.json({ proposal: await save(ctx, "PROJECT_PLANNING", { type: "PROJECT", id: String(project.id) }, { activities, note: alias.restore(outcome.output.note), ...(leftOut.length ? { leftOut } : {}) }, outcome.runId), chargedCredits: outcome.chargedCredits });
    }

    // Godkänn, Avvisa and Ångra are the person's own (#62 etapp 6): never through a key, an app, an agent or Workflow AI's tools.
    if (currentPrincipal()) throw new ApiError(403, "Förslag godkänns av en person i Workflow.");

    if (input.action === "apply-all") {
      // Godkänn alla (steg 2): the run's waiting proposals, oldest first, ONE AT A TIME through the very same path as a single
      // Godkänn in the person's session (applyProposal: the claim, the tool, the rights and the history again for each). One that
      // is refused is told with its reason and the rest go on; the run starts once, when the last one is decided.
      const person = { organizationId: ctx.organizationId, userId: ctx.user.id };
      const ids = await pendingProposalsOfRun(person, input.runId);
      if (!ids) throw new ApiError(404, "Arbetet finns inte.");
      const results: ({ id: string; ok: true; proposal: unknown } | { id: string; ok: false; status: number; error: string })[] = [];
      let run: Awaited<ReturnType<typeof afterDecision>> = null;
      for (const id of ids) {
        try {
          const applied = await applyProposal(ctx, await own(ctx, id), {});
          results.push({ id, ok: true, proposal: applied.proposal });
          run = (await afterDecision(ctx, id, "approved")) ?? run;
        } catch (error) {
          if (!(error instanceof ApiError)) console.warn(`[ai-proposals] apply-all ${id}: ${error instanceof Error ? error.name : "error"}`);
          results.push({ id, ok: false, status: error instanceof ApiError ? error.status : 500, error: error instanceof ApiError ? error.message : "Det gick inte just nu." });
        }
      }
      return NextResponse.json({ results, applied: results.filter((result) => result.ok).length, failed: results.filter((result) => !result.ok).length, run });
    }

    const proposal = await own(ctx, input.id);

    if (input.action === "dismiss") {
      const rejected = await dismissProposal(ctx, proposal);
      return NextResponse.json({ proposal: rejected, ...withRun(await afterDecision(ctx, proposal.id, "rejected")) });
    }

    if (input.action === "apply") {
      const applied = await applyProposal(ctx, proposal, { edits: input.edits, selected: input.selected, card: input.card });
      return NextResponse.json({ ...applied, ...withRun(await afterDecision(ctx, proposal.id, "approved")) });
    }

    if (input.action === "photo") {
      // Bilden på maskinen (#69, punkt 5): the person's own browser saved the photo through the ordinary route for a part's pictures
      // (app/api/maintenance/images, with its own checks). Here the card only notes it – for the picture that really is on the part
      // the card created, in the person's own company.
      const done = proposal.result as { photo?: { step: number; wanted: boolean; partId: string | null; saved?: boolean } } | null;
      if (proposal.kind !== CARD_KIND || proposal.status !== "APPLIED" || !done?.photo?.wanted || !done.photo.partId) throw new ApiError(409, "Kortet har ingen bild att spara.");
      const image = await prisma.machinePartImage.findFirst({ where: { id: input.imageId, organizationId: ctx.organizationId, partId: done.photo.partId }, select: { id: true } });
      if (!image) throw new ApiError(404, "Bilden hittades inte.");
      return NextResponse.json({ proposal: await prisma.aiProposal.update({ where: { id: proposal.id }, data: { result: { ...done, photo: { ...done.photo, saved: true, imageId: image.id } } as never }, select: { id: true, kind: true, status: true, result: true } }) });
    }

    // undo
    const undone = await undoProposal(ctx, proposal);
    return NextResponse.json({ ...undone, ...withRun(await afterDecision(ctx, proposal.id, "undone")) });
  } catch (error) {
    return failure(error);
  }
}

export type ProposalRow = Awaited<ReturnType<typeof own>>;

/**
 * Avvisa: the proposal was not wanted, and who said so is kept on it. One function for the chat's Avvisa and for a mission's
 * (lib/agents/server.ts decideChange). Only a proposal that still waits – one decision per proposal, also on a double click (the
 * state is changed in one statement); ACCEPTED is the short claim of a Godkänn (lib/ai/proposal-claim.ts), and one left by a request
 * that crashed may be turned down.
 */
export async function dismissProposal(ctx: Context, proposal: ProposalRow) {
  if (currentPrincipal()) throw new ApiError(403, "Förslag godkänns av en person i Workflow.");
  if (!claimable(proposal)) throw new ApiError(409, proposal.status === "ACCEPTED" ? "Förslaget används redan. Vänta ett ögonblick." : "Förslaget är redan hanterat.");
  const now = new Date();
  const rejected = await prisma.aiProposal.updateMany({
    where: { id: proposal.id, organizationId: ctx.organizationId, OR: [{ status: "PENDING" }, { status: "ACCEPTED", reviewedAt: { lt: new Date(now.getTime() - APPLY_CLAIM_MS) } }] },
    data: { status: "REJECTED", reviewedById: ctx.user.id, reviewedAt: now },
  });
  if (rejected.count !== 1) throw new ApiError(409, "Förslaget är redan hanterat.");
  return prisma.aiProposal.findUniqueOrThrow({ where: { id: proposal.id }, select: { id: true, kind: true, status: true, result: true } });
}

/**
 * A decision on a proposal that belongs to a run (HINTEGO ai som agent, steg 2): written as a step of the run, and the run is
 * queued when nothing of it waits any more. The decision itself is already saved, so this never fails it; a run that missed the
 * step is set going with Fortsätt. The answer then carries `run: { id, status }`.
 */
async function afterDecision(ctx: Context, proposalId: string, decision: RunDecision): Promise<{ id: string; status: string } | null> {
  try {
    const run = await runAfterDecision({ organizationId: ctx.organizationId, userId: ctx.user.id }, proposalId, { decision });
    return run ? { id: run.runId, status: run.status } : null;
  } catch (error) {
    console.warn(`[ai-proposals] run after decision: ${error instanceof Error ? error.name : "error"}`);
    return null;
  }
}
const withRun = (run: { id: string; status: string } | null) => (run ? { run } : {});

/**
 * Använd – and Auto (2026-11-21), which uses the same path at once for the kinds Ångra takes back: the proposal carried out
 * with the ordinary tool in the person's own session, with the same permission, validation and history as doing it by hand.
 * `auto` marks the result, so the card says what was saved instead of offering Använd.
 *
 * `mission` (steg 4, 2026-12-13): a change a mission's run proposed, approved on the mission's page (lib/agents/server.ts
 * decideChange – never set from a request's body). It waits there as long as its run is shown, as it did before it was a
 * proposal, so the day's limit does not apply to it.
 */
export async function applyProposal(ctx: Context, proposal: ProposalRow, input: { edits?: Parameters<typeof applyWorkOrderEdits>[1]; selected?: number[]; auto?: boolean; card?: CardEdits; mission?: boolean }) {
  // Godkänn is the person's own act (#62 etapp 6): never inside a key's, an app's, an agent's or Workflow AI's own call.
  if (currentPrincipal()) throw new ApiError(403, "Förslag godkänns av en person i Workflow.");
  // PENDING, or a claim left by a request that never finished (free again after two minutes, lib/ai/proposal-claim.ts).
  if (!claimable(proposal)) throw new ApiError(409, proposal.status === "ACCEPTED" ? "Förslaget används redan. Vänta ett ögonblick." : "Förslaget är redan hanterat.");
  // Only for a proposal that really is a mission's (filed under the mission, outside every conversation).
  const waitsOnMission = input.mission === true && proposal.resourceType === "AGENT_MISSION" && !proposal.conversationId;
  if (!waitsOnMission && Date.now() - proposal.createdAt.getTime() > FRESH_MS) throw new ApiError(409, "Förslaget är för gammalt. Be om ett nytt.");
  // One Använd at a time (2026-12-08): a double click, two tabs or Auto and Använd together once made two work orders. The proposal is
  // claimed first; a second click finds it taken. The claim is the status ACCEPTED with who and when (2026-12-10: a PENDING proposal may
  // not carry a reviewer – the database's AiProposal_review_shape refused the earlier claim, so Använd/Godkänn failed). A claim left by
  // a crashed request is free again after two minutes, and a failed Godkänn frees it at once so the person can try again.
  const now = new Date();
  const claimed = await claimProposal(prisma, { id: proposal.id, organizationId: ctx.organizationId, userId: ctx.user.id, now });
  if (!claimed) throw new ApiError(409, "Förslaget används redan. Vänta ett ögonblick.");
  try {
    // Godkänn in the chat (#62): the person approved it, so it runs in their session, and the record's history says "via Workflow AI" –
    // or "via MCP" for what the person's own AI app proposed over MCP (#62 etapp 6).
    return await runVia(isMcpPayload(proposal.payload) ? "MCP" : "AI", () => applyClaimed(ctx, proposal, input));
  } catch (error) {
    await releaseProposal(prisma, { id: proposal.id, organizationId: ctx.organizationId, now }).catch(() => undefined);
    throw error;
  }
}

/**
 * A claimed proposal carried out with the ordinary tools, as whoever the caller is. It has exactly two callers, and each has made
 * its own checks and holds the claim: `applyProposal` above (the person's Godkänn – never a key, an app, an agent or the AI), and
 * the narrow way of Tillåt alltid (lib/agent-runs/always.ts, steg 3), which passes `always` with the run's id. Nothing else may
 * call it. Under `always` the result is marked `always: true` and the history's line says Tillåt alltid and names the run.
 */
export async function carryOutClaimedProposal(ctx: Context, proposal: ProposalRow, input: { always: { runId: string } }) {
  return applyClaimed(ctx, proposal, input);
}

async function applyClaimed(ctx: Context, proposal: ProposalRow, input: { edits?: Parameters<typeof applyWorkOrderEdits>[1]; selected?: number[]; auto?: boolean; card?: CardEdits; always?: { runId: string } }) {
  const mark = (result: Record<string, unknown>) => (input.always ? { ...result, always: true } : input.auto ? { ...result, auto: true } : result);
  const how = input.always ? ` under Tillåt alltid (körning ${input.always.runId})` : input.auto ? " i Auto" : " efter Godkänn";
  {
    {
      if (proposal.kind === CARD_KIND) {
        // Flerstegskortet (#69, beslut 2026-12-11): one Godkänn runs the steps in order, each as the person with the ordinary tool –
        // the block list, the tool's own input check and the route's rights again for every step. A later step gets the id of what
        // an earlier one made. A step that fails stops the card; what was made before it stays and is shown with its link.
        const policy = await getAiSharingPolicy(ctx.organizationId);
        if (!aiMay(policy, "chatProposals")) throw new ApiError(403, `Företagets admin har stängt av den här sortens förslag från ${AI_NAME}.`);
        const payload = proposal.payload as { title: string; steps: { tool: string; title: string; input: Row; refs?: Record<string, number> }[]; photo?: { step: number; existingPartId?: string } };
        const { agentToolAllowed, PROPOSED_ALONE_REASON, PROPOSED_ALONE_TOOLS } = await import("@/lib/agents/tool-policy");
        const { isToolName, TOOL_CATALOG } = await import("@/lib/tools/catalog");
        // The person's own change of an interval on the card (only a plan step's), checked by the tool's own input below.
        const intervals = input.card?.intervals ?? {};
        for (const key of Object.keys(intervals)) if (!isPlanTool(payload.steps[Number(key) - 1]?.tool ?? "")) throw new ApiError(400, "Bara en underhållsplans intervall kan ändras på kortet.");
        const steps = payload.steps.map((step, index) => ({ tool: step.tool, refs: step.refs ?? {}, input: intervals[String(index + 1)] ? { ...step.input, ...intervals[String(index + 1)] } : step.input }));
        // Every step is marked started before its tool runs and done after it, and its key follows the write into the change
        // history, so a Godkänn that was cut in the middle never makes a record twice (lib/ai/card-steps.ts).
        const marked = cardStepRunner(proposal);
        const result = await runCardSteps(steps, (step, index) => marked(step.tool, index, async () => {
          const allowed = agentToolAllowed(step.tool);
          if (!allowed.ok) throw new ApiError(403, allowed.reason);
          if (PROPOSED_ALONE_TOOLS.has(step.tool)) throw new ApiError(403, PROPOSED_ALONE_REASON);
          if (!isToolName(step.tool) || TOOL_CATALOG[step.tool].effect === "read" || TOOL_CATALOG[step.tool].effect === "delete") throw new ApiError(403, "Verktyget är inte tillåtet i ett kort.");
          const parsed = TOOL_CATALOG[step.tool].input.safeParse(step.input);
          if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Indata stämmer inte för verktyget.");
          const before = await tool(() => snapshotBefore(step.tool, parsed.data as Row));
          const created = await tool(() => runTool(step.tool as never, parsed.data)) as Row;
          return { created, before, url: typeof created.url === "string" ? created.url : "" };
        }), (error) => (error instanceof ApiError || error instanceof ToolError || error instanceof CardStepUnclear ? error.message : "Det gick inte just nu."));
        const done = result.steps.filter((step): step is Extract<CardStepResult, { status: "done" }> => step.status === "done");
        await prisma.administrationEvent.create({ data: { organizationId: ctx.organizationId, actorId: ctx.user.id, action: "ai_action",
          detail: `${AI_NAME} körde kortet ”${payload.title.slice(0, 120)}” (${done.length} av ${steps.length} steg: ${done.map((step) => step.tool).join(", ")})${input.always ? how : " efter Godkänn"}.` } }).catch(() => undefined);
        // Bilden (punkt 5): saved by the person's own browser afterwards, only when the step that makes the machine ran and the person left the choice on.
        const verification = await verifyCardPlans(result, async (partId) =>
          await runTool("get_maintenance_part", { partId }) as { plans?: Row[] });
        const photoStep = payload.photo ? result.steps[payload.photo.step - 1] : null;
        let partId: string | null = null;
        if (photoStep?.status === "done") {
          if (photoStep.tool === "create_maintenance_part" && typeof photoStep.created.id === "string") partId = photoStep.created.id;
          if (photoStep.tool === "create_maintenance_plan" && payload.photo?.existingPartId === photoStep.input.partId)
            partId = payload.photo?.existingPartId ?? null;
        }
        const photo = payload.photo ? { step: payload.photo.step, wanted: input.card?.photo !== false && Boolean(partId), partId } : null;
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ steps: result.steps, failedAt: result.failedAt, url: [...done].reverse().find((step) => step.url)?.url ?? "",
          message: [cardResultMessage(result, payload.steps.map((step) => step.title)), verification].filter(Boolean).join(" "), verification, ...(photo ? { photo } : {}), ...(Object.keys(intervals).length ? { intervals } : {}) })) };
      }
      if (proposal.kind === "ACTION") {
        // Any catalog tool but the deny-list, run as the person; what it changed is kept so Ångra can put it back where it can.
        const payload = proposal.payload as { tool: string; input: Row; title: string };
        // Over MCP (#62 etapp 6) the key's scope decided which tools could be proposed; the agents' deny-list is for Workflow AI and
        // agents (it holds the tools meant for external keys). A write tool only, and still the company's MCP switch.
        const mcp = isMcpPayload(proposal.payload) ? proposal.payload : null;
        if (mcp) {
          const { isToolName, TOOL_CATALOG } = await import("@/lib/tools/catalog");
          if (!isToolName(mcp.tool) || TOOL_CATALOG[mcp.tool].effect === "read") throw new ApiError(403, "Verktyget är inte tillåtet här.");
          const { companyAllowsMcp, MCP_OFF_REASON } = await import("@/lib/integrations/mcp-access");
          if (!(await companyAllowsMcp(ctx.organizationId))) throw new ApiError(403, MCP_OFF_REASON);
          // A key or app revoked after it proposed this (#62): its proposals can no longer be approved.
          if (mcp.keyId) {
            const live = mcp.keyKind === "oauth"
              ? await prisma.oAuthGrant.findFirst({ where: { id: mcp.keyId, organizationId: ctx.organizationId, revokedAt: null }, select: { id: true } })
              : await prisma.integrationKey.findFirst({ where: { id: mcp.keyId, organizationId: ctx.organizationId, revokedAt: null }, select: { id: true } });
            if (!live) throw new ApiError(409, "Nyckeln eller appen som föreslog ändringen är återkallad, så förslaget kan inte godkännas.");
          }
        } else {
          const { agentToolAllowed } = await import("@/lib/agents/tool-policy");
          const allowed = agentToolAllowed(payload.tool);
          if (!allowed.ok) throw new ApiError(403, allowed.reason);
        }
        // A change in another system (run_connector_change) cannot be looked up afterwards, so it is marked before it is sent: a request
        // that was cut, or an answer that never came, closes the proposal as unclear instead of offering the same change again.
        const outside = payload.tool === "run_connector_change";
        const unclear = async (message: string, url: unknown) => {
          await prisma.administrationEvent.create({ data: { organizationId: ctx.organizationId, actorId: ctx.user.id, action: mcp ? "integration_call" : "ai_action",
            detail: `${mcp ? mcp.source : AI_NAME} körde ${payload.title.toLowerCase()} (${payload.tool}) efter Godkänn. Inget säkert svar kom, så det är oklart om ändringen blev gjord.` } }).catch(() => undefined);
          return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ tool: payload.tool, created: {}, before: null, url: typeof url === "string" ? url : "", unclear: true, message })) };
        };
        if (outside && (proposal.result as Row | null)?.sent === true) return await unclear(OUTSIDE_UNCLEAR_TEXT, "");
        const markSent = (sent: boolean) => prisma.aiProposal.updateMany({ where: { id: proposal.id, organizationId: ctx.organizationId, status: "ACCEPTED" }, data: { result: sent ? { sent } : {} } });
        const before = outside ? null : await tool(() => snapshotBefore(payload.tool, payload.input));
        if (outside) await markSent(true);
        let result: Row;
        try {
          result = await tool(() => runTool(payload.tool as never, payload.input)) as Row;
        } catch (error) {
          if (!outside) throw error;
          // Workflow or the other system said no: nothing was changed, and the person may try again.
          if (error instanceof ApiError || error instanceof ToolError) { await markSent(false); throw error; }
          return await unclear(OUTSIDE_UNCLEAR_TEXT, "");
        }
        if (result.unclear === true) return await unclear(String(result.message ?? OUTSIDE_UNCLEAR_TEXT), result.url);
        // The same line as a key's direct change (lib/tools/dispatch.ts) for MCP, so the history names the key or the app.
        await prisma.administrationEvent.create({ data: { organizationId: ctx.organizationId, actorId: ctx.user.id, action: mcp ? "integration_call" : "ai_action",
          detail: mcp ? `${mcp.source} körde ${payload.title.toLowerCase()} (${payload.tool}) efter Godkänn.` : `${AI_NAME} körde ${payload.title.toLowerCase()} (${payload.tool})${how}.` } }).catch(() => undefined);
        const url = typeof result.url === "string" ? result.url : typeof payload.input.taskId === "string" ? `/?view=workflow_task&taskId=${encodeURIComponent(payload.input.taskId)}&taskType=WORK_ORDER` : typeof payload.input.projectId === "string" ? `/?view=project&projectId=${encodeURIComponent(payload.input.projectId)}` : "";
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ tool: payload.tool, created: result, before, url, message: `${payload.title} är gjort.` })) };
      }
      if (proposal.kind === MEMORY_KIND || proposal.kind === COLLEAGUE_NOTICE_KIND) {
        // Minne och notis till en kollega (steg 5, 2026-12-13): only by the person's own Godkänn. Never under Tillåt alltid, never in
        // Auto and never for a mission – they are not in the list (lib/agent-runs/permissions.ts), and this refuses them all the same.
        if (input.always || input.auto || !proposal.conversationId) throw new ApiError(403, "Det här förslaget godkänns alltid av personen själv.");
        const policy = await getAiSharingPolicy(ctx.organizationId);
        if (!policy.enabled || !policy.shareChatContent || !aiMay(policy, "chatProposals")) throw new ApiError(403, `Företagets admin har stängt av den här sortens förslag från ${AI_NAME}.`);
        if (proposal.kind === MEMORY_KIND) {
          // The line is added last in the memory as it is NOW; what stands there is never changed and never cut to make room.
          const payload = proposal.payload as { scope?: unknown; text?: unknown };
          const scope = payload.scope === "COMPANY" ? "COMPANY" as const : "USER" as const;
          if (scope === "COMPANY" && !ctx.admin) throw new ApiError(403, "Bara företagets admin ändrar företagets AI-minne.");
          const text = typeof payload.text === "string" ? payload.text : "";
          const problem = memoryLineProblem(text);
          if (problem) throw new ApiError(422, problem);
          const memories = await readMemories(ctx.organizationId, ctx.user.id);
          const added = appendMemoryLine(scope === "COMPANY" ? memories.company : memories.user, text, MEMORY_MAX);
          if (!added.ok) throw new ApiError(409, added.reason === "duplicate" ? "Det står redan i minnet." : added.reason === "full" ? `Minnet är fullt. Korta det under ${MEMORY_PLACE} och be om förslaget igen.` : "Minnesraden är tom.");
          await writeMemory(ctx.organizationId, scope, ctx.user.id, added.content);
          if (scope === "COMPANY") await prisma.administrationEvent.create({ data: { actorId: ctx.user.id, organizationId: ctx.organizationId, action: "ai_memory", detail: `Lade till en rad i företagets AI-minne på förslag av ${AI_NAME}.` } }).catch(() => undefined);
          return { proposal: await decide(ctx, proposal.id, "APPLIED", { scope, line: added.line, message: `Sparat i ${memoryScopeText(scope)}. Du ser och ändrar det under ${MEMORY_PLACE}.` }) };
        }
        // The colleague is looked up again now, in the sender's own company: one who has left since the proposal gets nothing.
        const payload = proposal.payload as { recipientId?: unknown; text?: unknown };
        const { sendColleagueNote } = await import("@/lib/ai/colleague-notice-server");
        const colleague = await sendColleagueNote(ctx, { proposalId: proposal.id, recipientId: typeof payload.recipientId === "string" ? payload.recipientId : "", text: typeof payload.text === "string" ? payload.text : "" });
        return { proposal: await decide(ctx, proposal.id, "APPLIED", { recipientId: colleague.userId, message: `Notisen är skickad till ${colleague.name}. Den visas i klockan i Workflow.` }) };
      }
      if (proposal.kind === "POST_DRAFT") {
        // Inlägg: the company's admin, the module on; saved as a draft and never published from here.
        if (!ctx.admin) throw new ApiError(403, "Bara en företagsadministratör kan göra det.");
        requireModule(ctx, "web_posts");
        const payload = proposal.payload as { heading: string; body: string; caption: string };
        const { createPost } = await import("@/lib/meta/server");
        const post = await createPost({ userId: ctx.user.id, organizationId: ctx.organizationId }, { heading: payload.heading, body: payload.body, caption: payload.caption, link: null });
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ postId: post.id, url: `/?view=company_posts&post=${encodeURIComponent(post.id)}`, message: `Utkastet ”${payload.heading}” är sparat under Inlägg.` })) };
      }
      if (proposal.kind === "AGENT_MISSION") {
        // An agent mission (2026-11-21): checked again now; one that would publish by itself is saved paused, to be switched on
        // under Agenter where its target is shown in full.
        const payload = proposal.payload as { draft: unknown; autoPublish?: boolean };
        const { createMission } = await import("@/lib/agents/server");
        const created = await createMission(ctx, payload.draft, { active: !payload.autoPublish, via: "chat" });
        const mission = created.mission;
        const next = mission.nextRunAt ? new Date(mission.nextRunAt) : null;
        const { runTimeText } = await import("@/lib/agents/model");
        const message = payload.autoPublish
          ? `Uppdraget ”${mission.name}” ligger pausat under Agenter. Det ska publicera automatiskt, så du slår på det där när du har sett var det publicerar.`
          : `Uppdraget ”${mission.name}” ligger under Agenter. Det körs ${mission.scheduleText.toLocaleLowerCase("sv")}${next ? `, första gången ${runTimeText(next)}` : ""}.`;
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ missionId: mission.id, url: `/?view=agents&mission=${encodeURIComponent(mission.id)}`, message })) };
      }
      if (proposal.kind === "MAP_SYMBOL") {
        // Behåll: the chosen drawing, sanitised once more, added to the company's own symbols by the person who may change Underhåll.
        requireModule(ctx, "upkeep");
        const candidates = (proposal.payload as { candidates?: { name: string; path: string; line?: boolean }[] }).candidates ?? [];
        const chosen = candidates[input.selected?.[0] ?? 0];
        if (!chosen) throw new ApiError(400, "Välj en av ritningarna.");
        const clean = sanitizeSymbolPath(chosen.path, AI_SYMBOL_PATH_MAX);
        if ("error" in clean) throw new ApiError(422, clean.error);
        const symbolId = await addCompanySymbol(callerOf(ctx), { name: chosen.name, path: clean.path, ...(chosen.line ? { line: true } : {}) });
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ symbolId, message: `${chosen.name} finns nu bland företagets egna symboler.` })) };
      }
      if (proposal.kind === "WORK_ORDER") {
        // The person's own changes to title, description and date; the links stay those of the source task.
        const payload = applyWorkOrderEdits(proposal.payload as WorkOrderPayload, input.edits ?? {});
        const created = await tool(() => runTool("create_work_order", payload)) as { id: string; version: number; url: string };
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ taskId: created.id, version: created.version, url: created.url, message: `Arbetsordern ”${String(payload.title ?? "")}” är sparad som Planerad, utan ansvarig.` })) };
      }
      if (proposal.kind === "PROJECT_PLANNING") {
        const all = (proposal.payload as { activities: PlanningPayload }).activities;
        const chosen = input.selected ? all.filter((_, index) => input.selected!.includes(index)) : all;
        if (!chosen.length) throw new ApiError(400, "Välj minst en aktivitet.");
        const activityIds: string[] = [];
        try {
          for (const activity of chosen) activityIds.push(String((await runTool("create_planned_activity", activity) as { id: string }).id));
        } catch (error) {
          // Nothing half-done: what was created before the refusal is taken back.
          for (const activityId of activityIds) await runTool("delete_planned_activity", { activityId }).catch(() => {});
          throw error instanceof ToolError ? new ApiError(error.status, error.message) : error;
        }
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ activityIds, message: `${activityIds.length} uppgifter är planerade.` })) };
      }
      // Förslag från chatten (2026-10-09, AI-beslut 1 och 4), carried out with the ordinary tools in the person's
      // session. The admin's switch is checked again here: a proposal made before it was switched off is not applied.
      if (proposal.conversationId && ["WORK_ORDER_FILL", "TIME_ENTRY", "QUOTE", "RISK_HAZARDS", "WORK_ORDER", "PROJECT_PLANNING", "PLACE_NAMEPLATE", "FORM_DRAFT"].includes(proposal.kind)) {
        const policy = await getAiSharingPolicy(ctx.organizationId);
        if (proposal.kind === "RISK_HAZARDS" ? !aiMay(policy, "riskTogether") : !aiMay(policy, "chatProposals")) throw new ApiError(403, `Företagets admin har stängt av den här sortens förslag från ${AI_NAME}.`);
      }
      if (proposal.kind === "FORM_DRAFT") {
        // Formulär med Workflow AI (2026-11-25): Skapa utkast – read again by the import's checks and saved as a draft by the forms
        // route itself; never published, and a change only to the draft it was made on.
        const { applyFormDraft } = await import("@/lib/ai/form-ai-server");
        return { proposal: await decide(ctx, proposal.id, "APPLIED", await applyFormDraft(ctx, proposal.payload as never)) };
      }
      if (proposal.kind === "WORK_ORDER_FILL") {
        const payload = proposal.payload as WorkOrderFill & { taskId: string };
        const task = await tool(() => readWholeTask(payload.taskId));
        if (task.kind !== "WORK_ORDER" || CLOSED.has(String(task.status))) throw new ApiError(409, "Arbetsordern är färdigställd eller har utgått och ändras inte.");
        const filled = fillWorkOrderDetails((task.data as TaskData).details, { executionNotes: payload.executionNotes, deviations: payload.deviations, materials: payload.materials ?? [] });
        const saved = await saveDetails(task, filled.details);
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ taskId: String(task.id), version: saved.version, undo: filled.undo, url: taskUrl(task) })) };
      }
      if (proposal.kind === "TIME_ENTRY") {
        const payload = proposal.payload as { taskId: string; startedAt: string; endedAt: string; note?: string };
        const created = await tool(() => runTool("report_time", { taskId: payload.taskId, startedAt: payload.startedAt, endedAt: payload.endedAt, ...(payload.note ? { note: payload.note } : {}) })) as { id: string; warning?: unknown };
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ entryId: created.id, warning: created.warning ?? null, url: "/?view=time" })) };
      }
      if (proposal.kind === "RISK_HAZARDS") {
        const payload = proposal.payload as { taskId: string; hazards: { hazard: string; measure: string }[] };
        const task = await tool(() => readWholeTask(payload.taskId));
        const details = (task.data as TaskData).details;
        const key = riskTableKey(details.document as FormDocument | undefined);
        if (!key || CLOSED.has(String(task.status))) throw new ApiError(409, "Riskbedömningen kan inte ta emot faror just nu.");
        const added = addHazardRows(details.values as FormValues, key, payload.hazards);
        const saved = await saveDetails(task, { ...details, values: added.values });
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ taskId: String(task.id), version: saved.version, undo: added.undo, url: taskUrl(task) })) };
      }
      if (proposal.kind === "PLACE_NAMEPLATE") {
        // Märkskylt (2026-11-21): the fields the plate gave, written to the place with the ordinary tool; the old values are kept for Ångra.
        const payload = proposal.payload as PlaceNameplate & { placeId: string };
        const { next, before } = applyNameplate(placeObjectOf(await readPlace(payload.placeId)), payload, PLACE_ATTRIBUTE_LIMIT);
        const saved = await tool(() => runTool("update_place", { placeId: payload.placeId, ...next })) as { url?: string };
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ placeId: payload.placeId, applied: next, undo: before, url: saved.url ?? `/?view=place&placeId=${encodeURIComponent(payload.placeId)}` })) };
      }
      if (proposal.kind === "QUOTE") {
        // A draft only; sending it to the customer is always the person's own step in Offerter.
        const created = await tool(() => callRoute(quotesRoute.POST, "POST", "/api/quotes", { action: "create", quote: (proposal.payload as { quote: unknown }).quote })) as { id: string };
        return { proposal: await decide(ctx, proposal.id, "APPLIED", mark({ quoteId: created.id, url: `/?view=quote&quoteId=${encodeURIComponent(created.id)}`, message: "Offertutkastet är sparat. Du skickar det själv från Offerter." })) };
      }
      // A text or a measure is put in the open editor by the page itself and saved with the person's own Spara.
      return { proposal: await decide(ctx, proposal.id, "APPLIED") };
    }
  }
}

/** Ångra: takes back what an applied proposal (or Auto) made, while nobody has changed it since. */
export async function undoProposal(ctx: Context, proposal: ProposalRow) {
  {
    if (proposal.status !== "APPLIED") throw new ApiError(409, "Det finns inget att ångra för det här förslaget.");
    if (proposal.kind === CARD_KIND) {
      // Flerstegskortet (#69): the steps are taken back in reverse order, each as its own tool would be (undoAction). A step that
      // cannot be taken back stops Ångra there; the card keeps which steps are back and which remain.
      const done = proposal.result as { steps: CardStepResult[] } & Row;
      const steps = [...(done.steps ?? [])];
      const { toolTitle } = await import("@/lib/agents/tool-policy");
      for (let index = steps.length - 1; index >= 0; index -= 1) {
        const step = steps[index]!;
        if (step.status !== "done") continue;
        try {
          await undoAction(step.tool, step.created ?? {}, step.before, step.input);
          steps[index] = { status: "undone", tool: step.tool };
        } catch (error) {
          await prisma.aiProposal.update({ where: { id: proposal.id }, data: { result: { ...done, steps } as never } });
          if (error instanceof ApiError) throw new ApiError(409, `Steg ${index + 1} (${toolTitle(step.tool)}) gick inte att ångra: ${error.message} Stegen efter det är ångrade; ta bort resten i Workflow om det inte ska finnas.`);
          throw error;
        }
      }
      return { proposal: await decide(ctx, proposal.id, "UNDONE", { ...done, steps }) };
    }
    if (proposal.kind === "ACTION") {
      const done = proposal.result as { tool: string; created: Row; before: Row | null };
      await undoAction(done.tool, done.created ?? {}, done.before, (proposal.payload as { input: Row }).input);
      return { proposal: await decide(ctx, proposal.id, "UNDONE") };
    }
    if (proposal.kind === MEMORY_KIND) {
      // Exactly the line Godkänn added, and nothing else. When the person has changed or removed it since, nothing is touched.
      const made = (proposal.result ?? {}) as { scope?: unknown; line?: unknown };
      const scope = made.scope === "COMPANY" ? "COMPANY" as const : "USER" as const;
      if (scope === "COMPANY" && !ctx.admin) throw new ApiError(403, "Bara företagets admin ändrar företagets AI-minne.");
      const memories = await readMemories(ctx.organizationId, ctx.user.id);
      const rest = removeMemoryLine(scope === "COMPANY" ? memories.company : memories.user, typeof made.line === "string" ? made.line : "");
      if (rest === null) throw new ApiError(409, `Raden finns inte längre i minnet som den sparades. Ändra minnet under ${MEMORY_PLACE}.`);
      await writeMemory(ctx.organizationId, scope, ctx.user.id, rest);
      if (scope === "COMPANY") await prisma.administrationEvent.create({ data: { actorId: ctx.user.id, organizationId: ctx.organizationId, action: "ai_memory", detail: `Tog tillbaka en rad i företagets AI-minne som ${AI_NAME} hade föreslagit.` } }).catch(() => undefined);
      return { proposal: await decide(ctx, proposal.id, "UNDONE") };
    }
    if (proposal.kind === COLLEAGUE_NOTICE_KIND) {
      // The notice leaves the colleague's bell; what the colleague has already read cannot be unread.
      const { takeBackColleagueNote } = await import("@/lib/ai/colleague-notice-server");
      await takeBackColleagueNote(ctx, proposal.id);
      return { proposal: await decide(ctx, proposal.id, "UNDONE") };
    }
    if (proposal.kind === "MAP_SYMBOL") {
      const made = proposal.result as { symbolId?: string } | null;
      if (made?.symbolId) await removeCompanySymbol(callerOf(ctx), made.symbolId);
      return { proposal: await decide(ctx, proposal.id, "UNDONE") };
    }
    if (proposal.kind === "FORM_DRAFT") {
      const { undoFormDraft } = await import("@/lib/ai/form-ai-server");
      await undoFormDraft(ctx, (proposal.result ?? {}) as never);
      return { proposal: await decide(ctx, proposal.id, "UNDONE") };
    }
    const made = proposal.result as { postId?: string; missionId?: string };
    if (proposal.kind === "POST_DRAFT" && made.postId) {
      const { getPost, deletePost } = await import("@/lib/meta/server");
      const post = await getPost(ctx.organizationId, made.postId).catch(() => null);
      if (post && post.status !== "draft") throw new ApiError(409, "Inlägget är redan publicerat och tas inte bort härifrån.");
      if (post) await deletePost({ userId: ctx.user.id, organizationId: ctx.organizationId }, made.postId);
    }
    if (proposal.kind === "AGENT_MISSION" && made.missionId) {
      const { deleteMission } = await import("@/lib/agents/server");
      await deleteMission(ctx, made.missionId).catch((error) => { if (!(error instanceof ApiError && error.status === 404)) throw error; });
    }
    const result = proposal.result as { taskId?: string; version?: number; activityIds?: string[] };
    if (proposal.kind === "WORK_ORDER" && result.taskId) {
      const task = await tool(() => runTool("get_task", { taskId: result.taskId })) as Row;
      // Only a work order nobody has touched since it was created is taken back; anything else is the person's to remove.
      // (Every save raises the version, so the same version means nobody has changed it.)
      if (task.version !== result.version || task.status === "COMPLETED" || Number(task.totalDurationSec ?? 0) > 0)
        throw new ApiError(409, "Arbetsordern har ändrats sedan den skapades och tas inte bort automatiskt. Ta bort den i Workflow om den inte ska finnas.");
      await tool(() => callRoute(tasksRoute.DELETE, "DELETE", `/api/workflow-tasks?id=${encodeURIComponent(result.taskId!)}`));
    }
    if (proposal.kind === "WORK_ORDER_FILL" && result.taskId) {
      const task = await untouched(result.taskId, result.version);
      await saveDetails(task, undoWorkOrderFill((task.data as TaskData).details, (proposal.result as { undo: { executionNotes: string; deviations: string; rowIds: string[] } }).undo));
    }
    if (proposal.kind === "RISK_HAZARDS" && result.taskId) {
      const task = await untouched(result.taskId, result.version);
      const details = (task.data as TaskData).details;
      await saveDetails(task, { ...details, values: undoHazardRows(details.values as FormValues, (proposal.result as { undo: { key: string; filled: string[]; appended: string[] } }).undo) });
    }
    if (proposal.kind === "PLACE_NAMEPLATE") {
      const plate = proposal.result as { placeId: string; applied: ReturnType<typeof applyNameplate>["next"]; undo: ReturnType<typeof applyNameplate>["before"] };
      // Only what nobody has changed since: otherwise the person changes the place by hand.
      if (!nameplateUntouched(placeObjectOf(await readPlace(plate.placeId)), plate.applied)) throw new ApiError(409, "Platsen har ändrats sedan förslaget användes och ångras inte automatiskt. Ändra den i Workflow.");
      await tool(() => runTool("update_place", { placeId: plate.placeId, ...plate.undo }));
    }
    const chat = proposal.result as { entryId?: string; quoteId?: string };
    if (proposal.kind === "TIME_ENTRY" && chat.entryId) await tool(() => callRoute(timeRoute.POST, "POST", "/api/workflow-time", { action: "delete", id: chat.entryId, reason: "" }));
    // Only a draft can be taken back; a quote that has been sent stays as it was sent.
    if (proposal.kind === "QUOTE" && chat.quoteId) await tool(() => callRoute(quotesRoute.POST, "POST", "/api/quotes", { action: "delete", id: chat.quoteId }));
    if (proposal.kind === "PROJECT_PLANNING") for (const activityId of result.activityIds ?? []) await tool(() => runTool("delete_planned_activity", { activityId })).catch((error) => { if (!(error instanceof ApiError && error.status === 404)) throw error; });
    return { proposal: await decide(ctx, proposal.id, "UNDONE") };
  }
}

/** Ångra for a catalog action: the opposite tool, or the fields as they were. Anything else is refused plainly. */
async function undoAction(name: string, created: Row, before: Row | null, input: Row) {
  const id = typeof created.id === "string" ? created.id : null;
  switch (name) {
    case "create_work_order": {
      if (!id) break;
      const task = await tool(() => runTool("get_task", { taskId: id })) as Row;
      if (task.version !== created.version || task.status === "COMPLETED" || Number(task.totalDurationSec ?? 0) > 0) throw new ApiError(409, "Arbetsordern har ändrats sedan den skapades och tas inte bort automatiskt.");
      await tool(() => callRoute(tasksRoute.DELETE, "DELETE", `/api/workflow-tasks?id=${encodeURIComponent(id)}`));
      return;
    }
    case "create_planned_activity": if (id) await tool(() => runTool("delete_planned_activity", { activityId: id })); return;
    case "report_time": if (id) await tool(() => callRoute(timeRoute.POST, "POST", "/api/workflow-time", { action: "delete", id, reason: "" })); return;
    case "cancel_task": await tool(() => runTool("restore_task", { taskId: input.taskId })); return;
    case "report_obstacle": await tool(() => runTool("resolve_obstacle", { taskId: input.taskId })); return;
    case "update_task": if (before) await tool(() => runTool("update_task", { taskId: input.taskId, ...Object.fromEntries(Object.entries(before).filter(([, value]) => value !== undefined)) })); return;
    case "update_project": if (before) await tool(() => runTool("update_project", { projectId: input.projectId, ...before })); return;
    case "update_customer": if (before) await tool(() => runTool("update_customer", { customerId: input.customerId, ...before })); return;
    // #62 etapp 5 (lib/agents/tool-policy.ts UNDOABLE_TOOLS): the opposite tool; its route refuses when something hangs on it since.
    case "create_quote": if (id) await tool(() => runTool("delete_quote", { quoteId: id })); return;
    case "create_round": if (id) await tool(() => runTool("delete_round", { scheduleId: id })); return;
    case "withdraw_spare_part": if (id) await tool(() => runTool("return_spare_part", { withdrawalId: id })); return;
    case "create_maintenance_part": if (id) await tool(() => runTool("delete_maintenance_part", { partId: id })); return;
    case "create_maintenance_place": if (id) await tool(() => runTool("delete_maintenance_place", { maintenancePlaceId: id })); return;
    case "create_maintenance_item": if (id) await tool(() => runTool("delete_maintenance_item", { maintenanceItemId: id })); return;
    case "create_maintenance_plan": if (id) await tool(() => runTool("delete_maintenance_plan", { planId: id })); return;
    case "create_store_location": if (id) await tool(() => runTool("delete_store_location", { locationId: id })); return;
  }
  throw new ApiError(409, "Den här ändringen går inte att ångra automatiskt. Ändra tillbaka den i Workflow.");
}

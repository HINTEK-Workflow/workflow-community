import { assistantConnectorTools, connectorToolDefinitions } from "@/lib/ai/connector-tools";
import { openShown } from "@/lib/integrations/engine/shown";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ApiError,
  body,
  checkOrigin,
  context,
  failure,
} from "@/lib/kfid/server";
import { getWorkflowAgent } from "@/lib/ai/agent-registry";
import { answerOpenRequest } from "@/lib/ai/open-request-server";
import { readOpenRequest, type OpenTarget } from "@/lib/ai/open-request";
import { assignmentCalls, isCancel, openAssignment, setsUpMaintenance, settledAnswers } from "@/lib/ai/assignment";
import { afterFailedStart, becomesRun, goesToActiveRun } from "@/lib/agent-runs/requests";
import { answerRun, backgroundRunsAllowed, startRunFromMessage } from "@/lib/agent-runs/start-from-message";
import { activeRunInConversation } from "@/lib/agent-runs/store";
import { quoteAiRun } from "@/lib/ai/cost-policy";
import { routeAiModel } from "@/lib/ai/model-catalog";
import { aiProviderStatus } from "@/lib/ai/provider-status";
import {
  compensateFailedAiRun,
  markAiRunStarted,
  reserveAiRun,
  settleAiRun,
} from "@/lib/ai/run-ledger";
import {
  assistantInputTokenLimit,
  assistantTaskLimits,
  chatTaskKind,
  estimateAssistantInputTokens,
} from "@/lib/ai/task-router";
import { WEB_SEARCH_DEFINITION, withWebSources } from "@/lib/ai/web-search";
import { searchWebForChat, webSearchStatusFor } from "@/lib/ai/web-search-server";
import { actionAnswer, isPageQuestion, type RuleCitation, type RulePlan } from "@/lib/ai/assistant-rules";
import { answerForPage, answerWithoutAi, answerWithRules, helpSearchAnswer, planAnswer, searchSources, workContext } from "@/lib/ai/assistant-engine";
import { AliasMap } from "@/lib/ai/alias";
import { aiRunPricing } from "@/lib/ai/credit-settings-server";
import { readMemories } from "@/lib/ai/memory";
import {
  assistantInstructionTokens,
  assistantSources,
  claimsProposal,
  compactHistory,
  NOTHING_PROPOSED,
  NOTHING_PROPOSED_NOTE,
  executeWorkflowAssistant,
  historyRefs,
} from "@/lib/ai/workflow-assistant";
import { AI_RATE_LIMIT_REASON, allowAiCall } from "@/lib/ai/rate-limit";
import { AI_COMPANY_LIMIT_REASON, allowCompanyAiCall } from "@/lib/ai/company-limit";
import { ASSISTANT_MAX_TOOL_CALLS, assistantToolDefinitions, createAssistantToolRunner, isOwnWorkQuestion, preloadedTask, TOOL_OUTPUT_MAX_CHARS } from "@/lib/ai/assistant-tools";
import { FIND_TOOLS_MAX, selectAssistantTools } from "@/lib/ai/tool-selection";
import { answerMeasurement } from "@/lib/ai/answer-metrics";
import { ASSISTANT_MAX_CORRECTIONS, CHAT_PROPOSAL_DEFINITIONS, chatProposalSummary, chatProposalToolNames, isWorkRequest, type ChatProposalTool } from "@/lib/ai/chat-proposals";
import { companyAgents } from "@/lib/agents/system-agents-server";
import { allowedProposalTools, focusInstruction, SYSTEM_AGENTS } from "@/lib/agents/system-agents";
import { createChatProposer } from "@/lib/ai/chat-proposals-server";
import { conversationSearchAllowed, conversationSearchDefinitions } from "@/lib/ai/conversation-search";
import { searchMyConversations } from "@/lib/ai/conversation-search-server";
import { runTool } from "@/lib/tools/registry";
import { runAsAi } from "@/lib/integrations/principal";
import { openRecordTool } from "@/lib/ai/open-page";
import { WORKFLOW_KNOWLEDGE_VERSION } from "@/lib/ai/knowledge/workflow-knowledge";
import { readCachedResult, resultCacheKey, storeCachedResult } from "@/lib/ai/result-cache";
import { configuredAssistantProvider, euRefusal } from "@/lib/ai/assistant-provider";
import { companyKeyErrorReason } from "@/lib/ai/company-key-server";
import { providerFailureReason } from "@/lib/ai/structured-provider";
import type { AssistantLive } from "@/lib/ai/workflow-assistant";
import { aiMay, getAiSharingPolicy, operatorPausedText, sharesWork, sourceAllowed } from "@/lib/ai/sharing-policy";
import { publicInstance } from "@/lib/instance";
import { readLimitedUpload } from "@/lib/security/limited-body";
import { CHAT_IMAGE_MAX_BYTES, CHAT_REQUEST_MAX_BYTES, IMAGE_TOO_LARGE, IMAGE_WRONG_TYPE, imageMessageNote } from "@/lib/ai/chat-media";
import { IMAGES_OFF } from "@/lib/ai/azure-settings";
import { prepareChatImage } from "@/lib/ai/chat-image";
import { attachmentImage, chatMediaStatus } from "@/lib/ai/chat-media-server";
import { executeFormAssistant, FORM_AI_DEFINITION, FORM_AI_KEPT_ANSWER, FORM_AI_MAX_OUTPUT_TOKENS, FORM_AI_MAX_TOOL_CALLS, FORM_AI_OWN_PROTOCOL_REQUIRED, FORM_AI_SURFACE, FORM_AI_TOOL, formAiInstructions, formModeSchema, formProposalOutlives } from "@/lib/ai/form-ai";
import { answerStream } from "@/lib/ai/answer-stream";
import { createFormProposer, formAiDraftFor, readFormAiSkill } from "@/lib/ai/form-ai-server";
import { requireFormAdmin } from "@/lib/kfid/form-server";
import { conversationState, followUpToAi } from "@/lib/ai/follow-up";
import { conversationNotes, shownCitations, withFoundSources } from "@/lib/ai/conversation-notes";
import { CARD_KIND, CARD_LOOP_BUDGET_MS, CARD_REASONING_EFFORT, multiStepLikely, WEB_LOOP_BUDGET_MS } from "@/lib/ai/chat-card";
import type { AzureRouteModel } from "@/lib/ai/azure-settings";
import { AI_NAME } from "@/lib/ai/assistant-name";

export const dynamic = "force-dynamic";

const idSchema = z.string().min(1).max(100);
/** The progress line's step, sent by "Fråga Workflow AI" on a tip (2026-10-01): kinds and steps only, never names. */
const pageSchema = z.object({
  kind: z.enum(["WORK_ORDER", "RISK_ASSESSMENT", "FORM", "PROJECT"]),
  step: z.string().max(60).nullable(),
  hint: z.string().max(400).nullable(),
  steps: z.array(z.object({ label: z.string().max(60), state: z.enum(["done", "current", "upcoming", "skipped"]) })).max(8),
  tip: z.string().max(500).nullable(),
  label: z.string().max(120).optional(),
  taskId: idSchema.optional(),
  missing: z.array(z.string().max(200)).max(10).optional(),
  /** "tip": asked from a tip's "Fråga Workflow AI"; "page": the page the person is on while typing a question. */
  source: z.enum(["tip", "page", "summary"]).optional(),
  /** Sammanställ resultat: the rules' summary, which the AI turns into a finished text (2026-10-01). */
  draft: z.string().max(4000).optional(),
}).strict();
/**
 * Sidkontext (#62, 2026-12-09): the page the person has open – its view, its name and the ids in its address. The record is
 * fetched with the person's rights before the model is asked (förhämtning, on whenever AI is on), so "den här" means that record.
 */
const atSchema = z.object({
  view: z.string().trim().min(1).max(40).regex(/^[a-z0-9_-]+$/),
  label: z.string().trim().max(120).optional(),
  ids: z.object({ taskId: idSchema, projectId: idSchema, customerId: idSchema, quoteId: idSchema }).partial().strict().optional(),
}).strict();
const requestSchema = z.union([
  // The older two-step flow: the question was saved first, and this answers it.
  z.object({ messageId: idSchema }).strict(),
  // One round trip (2026-10-01: "långsam"): the question is saved and answered in the same request.
  // Bilder (2026-11-21): a photo already on a work order goes by its id; a new photo goes as the form's file (readChatRequest).
  // mode: kept for older clients; since #62 (2026-12-09) there is no Auto – every change waits for Godkänn.
  // form (2026-11-25): Formulär med Workflow AI – the question is about a form for Skapa formulär (lib/ai/form-ai.ts).
  z.object({ content: z.string().trim().min(1).max(8_000), conversationId: idSchema.optional(), page: pageSchema.optional(), at: atSchema.optional(), imageAttachmentId: idSchema.optional(), mode: z.enum(["manual", "auto"]).optional(), form: formModeSchema.optional(),
    /** Webbsökning (#69): the globe is on in this conversation. */ web: z.boolean().optional(),
    /** Samma uppdrag (#71): the person's chat still has the photo of an earlier question in this conversation, so a card may offer to save it. */ photoKept: z.boolean().optional() }).strict(),
]);

/**
 * The chat's request: JSON as before, or – with a new photo (2026-11-21) – a form with the same JSON in `payload` and the photo in
 * `image`, read with a ceiling. The photo is prepared on the server (EXIF gone, at most 1600 px) and kept only in this request.
 */
async function readChatRequest(request: Request) {
  if (!/^\s*multipart\/form-data\b/i.test(request.headers.get("content-type") ?? "")) return { input: requestSchema.parse(await body(request)), image: null };
  const form = await readLimitedUpload(request, CHAT_REQUEST_MAX_BYTES, { tooLarge: IMAGE_TOO_LARGE, notAForm: "Bilden kunde inte skickas. Försök igen." });
  let payload: unknown;
  try { payload = JSON.parse(String(form.get("payload") ?? "")); } catch { throw new ApiError(400, "Ogiltig JSON."); }
  const input = requestSchema.parse(payload);
  if ("messageId" in input) throw new ApiError(400, "En bild skickas med en ny fråga.");
  const file = form.get("image");
  if (!(file instanceof File)) throw new ApiError(400, IMAGE_WRONG_TYPE);
  if (file.size > CHAT_IMAGE_MAX_BYTES) throw new ApiError(413, IMAGE_TOO_LARGE);
  return { input, image: { image: await prepareChatImage(new Uint8Array(await file.arrayBuffer())), name: file.name || "foto" } };
}

/** The model used for answers from the rules (no AI provider, no credits). */
const RULES_MODEL = "Workflow – direkt svar";

function titleFromMessage(content: string) {
  const firstLine = content.split(/\r?\n/, 1)[0].replace(/\s+/g, " ").trim();
  return firstLine.length > 64 ? `${firstLine.slice(0, 61)}…` : firstLine;
}

const messageSelect = {
  id: true, content: true, conversationId: true, createdAt: true,
  // citations (#62 etapp 4): an earlier answer's ids go with the compact history (refs), never its source texts.
  conversation: { select: { title: true, messages: { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: 24, select: { id: true, role: true, content: true, citations: true, model: true, createdAt: true } } } },
};

/**
 * Workflow AI (2026-09-30): rule-first. The question is answered with Workflow's own tools when it can be (the
 * person's own lists, reminders, time, planning, projects, customers, search) – immediately, without credits and
 * without anything leaving Workflow. Only questions that need interpretation, summarising or analysis go to the AI
 * model, which the server picks at the level of the task (the company's admin chooses the AI-profil, 2026-10-24) and which
 * charges the company's credits. With ?stream=1 the answer streams to the chat (see POST below).
 */
async function answer(request: Request, live?: AssistantLive) {
  try {
    checkOrigin(request);
    const ctx = await context();
    // Workflow AI's own tool calls run as the AI principal (#62): the person's rights, but every guard against keys holds too.
    const aiPerson = { organizationId: ctx.organizationId, userId: ctx.user.id };
    const read = await readChatRequest(request);
    const input = read.input;
    if (ctx.organization.storageMode !== "HINTEK_CLOUD") throw new ApiError(409, "Assistenten kräver serverlagring.");
    // Formulär med Workflow AI (2026-11-25): checked before the question is saved – the person may edit forms (the forms
    // route's own rule, 2026-11-26), the company's AI is on with its proposals, and a photo goes only when the person has ticked that it is the company's
    // own protocol (the upphovsrätt rule). A photo from a work order never goes in form mode.
    const form = !("messageId" in input) && input.form ? input.form : null;
    if (form) {
      requireFormAdmin(ctx);
      if ("imageAttachmentId" in input && input.imageAttachmentId) throw new ApiError(400, "Bifoga bilden av protokollet direkt i formulärläget.");
      if (read.image && form.ownProtocol !== true) throw new ApiError(400, FORM_AI_OWN_PROTOCOL_REQUIRED);
      const early = await getAiSharingPolicy(ctx.organizationId);
      if (!early.enabled || !early.shareChatContent) throw new ApiError(409, `${AI_NAME} är av för företaget. Skapa formuläret med extern AI i stället.`);
      if (!aiMay(early, "chatProposals")) throw new ApiError(409, `Företagets admin har stängt av förslag från ${AI_NAME}.`);
    }
    // Bilder (2026-11-21): a photo needs the AI model and a model that reads photos; checked before the question is saved, so
    // nothing is kept when it cannot be read. A photo already on a work order is read here, with the person's own rights.
    const attached = !("messageId" in input) && input.imageAttachmentId
      ? await attachmentImage(ctx, input.imageAttachmentId).then(({ image, name }) => ({ image, name }))
      : read.image;
    if (attached) {
      const early = await getAiSharingPolicy(ctx.organizationId);
      if (!early.enabled || !early.shareChatContent) throw new ApiError(409, `${AI_NAME} är av för företaget, så bilden kan inte läsas.`);
      const media = await chatMediaStatus(ctx.organizationId);
      if (!media.images.ready) throw new ApiError(409, media.images.reason ?? IMAGES_OFF);
    }
    const message = "messageId" in input
      ? await prisma.aiMessage.findFirst({
        where: { id: input.messageId, organizationId: ctx.organizationId, authorId: ctx.user.id, role: "USER", conversation: { createdById: ctx.user.id, status: "ACTIVE" } },
        select: messageSelect,
      })
      : await prisma.$transaction(async (tx) => {
        const conversation = input.conversationId
          ? await tx.aiConversation.findFirst({ where: { id: input.conversationId, organizationId: ctx.organizationId, createdById: ctx.user.id, status: "ACTIVE" }, select: { id: true } })
          : await tx.aiConversation.create({ data: { organizationId: ctx.organizationId, createdById: ctx.user.id, title: titleFromMessage(input.content) }, select: { id: true } });
        if (!conversation) throw new ApiError(404, "AI-konversationen finns inte.");
        // The photo itself is never kept here; the message says one went with it, so the conversation reads right afterwards.
        const content = attached ? `${input.content}\n${imageMessageNote(attached.name)}`.slice(0, 8_100) : input.content;
        const created = await tx.aiMessage.create({ data: { conversationId: conversation.id, organizationId: ctx.organizationId, authorId: ctx.user.id, role: "USER", content }, select: { id: true } });
        await tx.aiConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date() } });
        return tx.aiMessage.findUniqueOrThrow({ where: { id: created.id }, select: messageSelect });
      });
    if (!message) throw new ApiError(404, "AI-meddelandet finns inte.");
    if (message.conversation.messages[0]?.id !== message.id)
      throw new ApiError(409, "Bara konversationens senaste meddelande kan skickas.");
    const conversation = { id: message.conversationId, title: message.conversation.title };
    const userMessage = { id: message.id, role: "USER" as const, content: message.content, citations: [], model: null, createdAt: message.createdAt };

    /** An answer without the model: saved as it is, no credits. `open`: the page the app opens for the person (#71). */
    const saveDirect = async (content: string, citations: unknown[], open?: OpenTarget, proposals: { id: string }[] = [], closedProposals: { id: string; status: string }[] = []) => {
      const saved = await prisma.$transaction(async (tx) => {
        const created = await tx.aiMessage.create({ data: { conversationId: message.conversationId, organizationId: ctx.organizationId, role: "ASSISTANT", content: content.slice(0, 12_000), citations: citations as never, model: RULES_MODEL } });
        if (proposals.length) await tx.aiProposal.updateMany({ where: { id: { in: proposals.map((item) => item.id) }, organizationId: ctx.organizationId }, data: { proposedByMessageId: created.id } });
        await tx.aiConversation.update({ where: { id: message.conversationId }, data: { lastMessageAt: created.createdAt } });
        return created;
      });
      return NextResponse.json({ conversation, userMessage, message: proposals.length ? { ...saved, proposals } : saved, chargedCredits: 0, mode: "RULES", reused: false, ...(open ? { open } : {}), ...(closedProposals.length ? { closedProposals } : {}) });
    };

    const requestKey = `assistant:${message.id}`;
    const existing = await prisma.aiRun.findUnique({
      where: {
        organizationId_requestKey: {
          organizationId: ctx.organizationId,
          requestKey,
        },
      },
      include: { assistantMessage: true },
    });
    if (existing?.status === "COMPLETED" && existing.assistantMessage) {
      return NextResponse.json({
        runId: existing.id,
        conversation,
        userMessage,
        message: { ...existing.assistantMessage, citations: shownCitations(existing.assistantMessage.citations) },
        chargedCredits: existing.chargedCredits,
        mode: "AI",
        reused: true,
      });
    }
    if (existing)
      throw new ApiError(409, "AI-körningen är redan startad eller avslutad. Spara en ny fråga för att försöka igen.");

    // 1. Rules: the same tools as the API and MCP, in the person's own session.
    // In form mode the page's step is not part of the question: only the form is.
    const page = form ? undefined : "page" in input ? input.page : undefined;
    const at = form ? undefined : "at" in input ? input.at : undefined;
    // A question from a tip's "Fråga Workflow AI" is about the current step: the AI model when it is on, else the rules.
    // From a tip the question is about the step (AI when it is on). Typed on a page (2026-10-01: "den förstår inte att
    // jag är på kontrollsidan"), a question about the page – how to fill it in, what is missing, the next step – is
    // answered from the page's own rules for free; any other question is planned as usual, with the page as context.
    const fromTip = page && page.source !== "page" && !attached;
    // Arbete i bakgrunden (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 5). Only in a company whose admin
    // has switched it on; with the switch off nothing below differs from before. The answer for a run comes AT ONCE, as JSON (or,
    // with ?stream=1, as the stream's single "done" line), and has no `message`:
    //   { conversation, userMessage, run: { id, status }, chargedCredits: 0, mode: "RUN", reused }
    // The panel then reads the run from GET /api/ai/runs?id=… . `reused`: the same message was sent again and its run is given back.
    const summaryPage = page?.source === "summary" && Boolean(page.draft);
    const background = !form && !fromTip && !summaryPage && (await backgroundRunsAllowed(ctx.organizationId))
      // A photo goes along only when the model behind a run's level says Bilder; otherwise it is answered here as before.
      && (!attached || (await chatMediaStatus(ctx.organizationId, routeAiModel("AGENT_RUN").model as AzureRouteModel)).images.ready);
    // En bild följer med arbetet (#71): the photo is kept in this process's memory while the run works, never in the database (lib/agent-runs/photo.ts).
    const photoKept = "photoKept" in input && input.photoKept === true && !attached;
    const runPhoto = attached ? { messageId: message.id, tokens: attached.image.tokens, dataUrl: attached.image.dataUrl, fresh: Boolean(read.image), attachmentId: "imageAttachmentId" in input ? input.imageAttachmentId ?? null : null } : null;
    const runAnswer = (run: { id: string; status: string }, reused: boolean) => NextResponse.json({ conversation, userMessage, run, chargedCredits: 0, mode: "RUN", reused });
    // Öppna sidor (#71, 2026-12-14): "öppna Övre stationen", "visa mina försenade jobb". Read by rules from this very message, and
    // the address is built by the server from Workflow's own views or a record the person may read (lib/ai/open-request.ts). The chat
    // gets `open` once, with this answer; it is never saved, so reading the conversation again opens nothing.
    const opening = form || fromTip || summaryPage || attached ? null : readOpenRequest(message.content);
    const opened = opening ? await runAsAi(aiPerson, () => answerOpenRequest(ctx, opening)) : null;
    if (opened && opening && !(opening.kind === "view" && opening.answer)) return saveDirect(opened.answer, opened.citations, opened.open);
    // A message written in a conversation whose run is not ended goes to the run: the answer to its question, or – while it works,
    // waits for Godkänn or is queued – a new instruction its next round reads. Never a second answer beside the run's own.
    if (!opened && goesToActiveRun({ backgroundRuns: background, form: Boolean(form), fromTip: Boolean(fromTip), summary: summaryPage })) {
      const active = await activeRunInConversation(aiPerson, message.conversationId);
      if (active?.startMessageId === message.id) return runAnswer({ id: active.id, status: active.status }, true);
      if (active) {
        const told = await answerRun(aiPerson, active.id, message.content, { messageSaved: true, ...(runPhoto ? { photo: runPhoto } : {}) });
        // Ended in this very moment: the message is answered the ordinary way below.
        if (told.ok) return runAnswer({ id: active.id, status: told.status }, false);
      }
    }
    // A question with a photo always goes to the model: the rules cannot look at it.
    // Webbsökning (#69, beslut 2026-12-12): on for the whole conversation, so every question in it goes to the model, which decides
    // whether the web is needed. The company's choice is checked again here.
    const web = !form && "web" in input && input.web === true && (await webSearchStatusFor(ctx.organizationId)).ready;
    const aboutPage = !web && Boolean(page && !fromTip && !attached && isPageQuestion(message.content));
    if (page && aboutPage) {
      const direct = answerForPage(page, "");
      const saved = await prisma.$transaction(async (tx) => {
        const created = await tx.aiMessage.create({ data: { conversationId: message.conversationId, organizationId: ctx.organizationId, role: "ASSISTANT", content: direct.answer.slice(0, 12_000), citations: direct.citations as never, model: RULES_MODEL } });
        await tx.aiConversation.update({ where: { id: message.conversationId }, data: { lastMessageAt: created.createdAt } });
        return created;
      });
      return NextResponse.json({ conversation, userMessage, message: saved, chargedCredits: 0, mode: "RULES", reused: false });
    }
    // A form is always written by the model; the rules have nothing to answer it with.
    let plan: RulePlan = fromTip || attached || form || web ? { kind: "ai" as const, reason: "interpretation" as const, searchQuery: null } : planAnswer(message.content);
    // Hur gör jag (2026-11-21): the help search answers at once when the rules find it surely; otherwise the model answers with
    // search_help among its tools, and without the model the search's best hits are the answer.
    let helpFallback: { answer: string; citations: unknown[] } | null = null;
    if (plan.kind === "tool" && plan.tool === "search_help") {
      const helpPlan = plan;
      const help = await runAsAi(aiPerson, () => helpSearchAnswer(helpPlan));
      if (!help.confident) { helpFallback = help.direct; plan = { kind: "ai", reason: "open-question", searchQuery: null }; }
    }
    // Förslag från chatten (2026-10-09, AI-beslut 1): "skapa / lägg till / planera …" goes to Workflow AI, which
    // takes part with a proposal, when the company's AI is on and its admin allows proposals; otherwise the rules' link.
    const actionPlan = plan.kind === "action" ? plan : null;
    if (actionPlan) {
      const early = await getAiSharingPolicy(ctx.organizationId);
      if (early.enabled && early.shareChatContent && chatProposalToolNames(early).length) plan = { kind: "ai", reason: "interpretation", searchQuery: null };
    }
    // Följdmeddelanden når AI:n (#69, beslut 2026-12-11): while a conversation is going – the latest answer was the model's, or a
    // proposal waits for Godkänn – "ja, gör det", "fortsätt", "var 6:e månad" or "och hydraulmotorn?" goes to the model, which has the
    // conversation, instead of becoming a word search or "Varsågod!" (lib/ai/follow-up.ts). Only when the company's AI is on and
    // shares Tidigare frågor i samma konversation: without them the model would get the follow-up alone. What Godkänn, Avvisa and
    // Ångra did to the conversation's proposals is read here once, for this and for the notes the model gets (steg 2).
    const earlier = message.conversation.messages.slice(1);
    const conversationProposals = earlier.length && !form ? await prisma.aiProposal.findMany({
      where: { conversationId: message.conversationId, organizationId: ctx.organizationId, createdById: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 20,
      select: { kind: true, status: true, payload: true, result: true, proposedByMessageId: true, createdAt: true },
    }) : [];
    // Avbryt stänger förslaget på riktigt (2026-12-23: the answer said "Jag avbröt förslaget" while it still waited, with
    // Godkänn). The person's own "avbryt" is the same decision as Avvisa on the card: every proposal of the chat that waits in this
    // conversation is closed by the server, by rule, and the answer says what was done. A run's proposals follow the run (Stoppa).
    if (!form && !opened && isCancel(message.content)) {
      const waiting = await prisma.aiProposal.findMany({ where: { conversationId: message.conversationId, organizationId: ctx.organizationId, createdById: ctx.user.id, status: "PENDING", agentRunId: null }, select: { id: true } });
      if (waiting.length) {
        await prisma.aiProposal.updateMany({ where: { id: { in: waiting.map((item) => item.id) }, organizationId: ctx.organizationId, status: "PENDING" }, data: { status: "REJECTED", reviewedById: ctx.user.id, reviewedAt: new Date() } });
        return saveDirect(waiting.length === 1 ? "Jag har avbrutit förslaget. Inget sparades." : `Jag har avbrutit de ${waiting.length} förslag som väntade. Inget sparades.`, [], undefined, [], waiting.map((item) => ({ id: item.id, status: "REJECTED" })));
      }
    }
    const talk = conversationState(earlier, RULES_MODEL, conversationProposals.filter((item) => item.status === "PENDING" && Date.now() - item.createdAt.getTime() < 24 * 60 * 60 * 1000).length);
    // Samma uppdrag (#71): the assignment this message belongs to – the request itself, or a short reply that goes on with it.
    const assignment = form || fromTip || summaryPage ? null : openAssignment([...message.conversation.messages].reverse(), settledAnswers(conversationProposals));
    let followUpRules: Exclude<RulePlan, { kind: "ai" }> | null = null;
    if (plan.kind !== "ai" && !opened && (followUpToAi(message.content, plan, talk) || (assignment?.continues && talk.aiAnswered))) {
      const early = await getAiSharingPolicy(ctx.organizationId);
      if (early.enabled && early.shareChatContent && early.shareConversationHistory) { followUpRules = plan; plan = { kind: "ai", reason: "interpretation", searchQuery: null }; }
    }
    const searchQuery = plan.kind === "ai" ? plan.searchQuery : null;
    // Without the AI model a work request still gets the rules' answer: where in Workflow it is done.
    // In form mode the way without Workflow AI is the external AI, beside the import in Skapa formulär.
    const withoutAi = async (reason: string) => form ? { answer: `Formuläret kan inte tas fram med ${AI_NAME} just nu. ${reason} Du kan skapa det med extern AI under Skapa formulär.`, citations: [] }
      : actionPlan ? actionAnswer(actionPlan.what) : helpFallback ?? (followUpRules ? runAsAi(aiPerson, () => answerWithRules(followUpRules!)) : runAsAi(aiPerson, () => answerWithoutAi(searchQuery, reason, message.content)));
    // "Visa mina försenade jobb" opens the list and gives the rules' answer beside it; what the rules cannot answer is only opened.
    if (opened && plan.kind !== "tool") return saveDirect(opened.answer, opened.citations, opened.open);
    if (plan.kind !== "ai") {
      // Hjälp names the proposals only when the company's AI and its admin's switch allow them (the same test as above).
      const helpPolicy = plan.kind === "help" ? await getAiSharingPolicy(ctx.organizationId) : null;
      const direct = await runAsAi(aiPerson, () => answerWithRules(plan, { proposals: Boolean(helpPolicy?.enabled && helpPolicy.shareChatContent && chatProposalToolNames(helpPolicy).length), openTaskId: page?.taskId ?? at?.ids?.taskId ?? null }));
      return saveDirect(direct.answer, direct.citations, opened?.open);
    }

    // 2. AI: only when it is switched on for the company, allowed by its sharing choices and paid by its credits.
    const provider = await aiProviderStatus(ctx.organizationId);
    const agent = getWorkflowAgent("workflow-assistant");
    const sharingPolicy = await getAiSharingPolicy(ctx.organizationId);
    // The company's AI-profil and EU choice (2026-10-24): a profile that is not ready refuses AI, never another provider.
    const euStop = sharingPolicy.enabled ? await euRefusal(ctx.organizationId) : null;
    const aiReady = !euStop && sharingPolicy.enabled && sharingPolicy.shareChatContent && provider.enabled && provider.configured && agent?.lifecycle === "ENABLED";
    const shareSources = sharingPolicy.shareCustomers || sharingPolicy.shareDocuments || sharesWork(sharingPolicy);
    if (!aiReady) {
      // Without AI the best the rules can do: the one clear match's details, or a search for the question's words.
      // What Workflow has not switched on comes first: the company's admin cannot fix that (MOB-05, 2026-10-18).
      // Workflow AI för företaget (2026-12-08): Workflow's own switch is told as Workflow's, never as the admin's.
      const reason = euStop ? euStop : sharingPolicy.pausedByOperator ? operatorPausedText(publicInstance().operator)
        : !provider.enabled || !provider.configured || agent?.lifecycle !== "ENABLED"
        ? "AI-modellen är inte påslagen på servern ännu."
        : `Företagets admin har inte slagit på ${AI_NAME} för tolkning och sammanfattningar (under Inställningar › Arbetssätt › ${AI_NAME}).`;
      const direct = page && fromTip ? answerForPage(page, `AI-modellen kan resonera kring steget när den är påslagen. ${reason}`) : await withoutAi(reason);
      return saveDirect(direct.answer, direct.citations);
    }

    // Where the answer was asked for, so tokens and cost can be measured per place (plan 2026-10-01, fas 0).
    const isSummary = page?.source === "summary" && Boolean(page.draft);
    const baseSurface = form ? FORM_AI_SURFACE : attached ? "chat-image" : isSummary ? "summary" : fromTip ? "tip" : page ? "chat-page" : "chat";
    // Skriv med AI on unchanged material: the text already written is given back, without a new call or credits.
    const cacheKey = isSummary ? resultCacheKey({ organizationId: ctx.organizationId, agentId: "workflow-assistant", model: routeAiModel("SIMPLE_CHAT").model, material: `${page?.label ?? ""}\n${page?.draft ?? ""}` }) : null;
    const cached = cacheKey ? readCachedResult(cacheKey) : null;
    if (cached) {
      const saved = await prisma.$transaction(async (tx) => {
        const created = await tx.aiMessage.create({ data: { conversationId: message.conversationId, organizationId: ctx.organizationId, role: "ASSISTANT", content: cached.answer, citations: [], model: cached.model } });
        await tx.aiConversation.update({ where: { id: message.conversationId }, data: { lastMessageAt: created.createdAt } });
        return created;
      });
      return NextResponse.json({ conversation, userMessage, message: saved, chargedCredits: 0, mode: "AI", reused: true });
    }
    // A protection in the background: many AI answers in a minute get the best direct answer instead.
    if (!allowAiCall(ctx.user.id)) {
      const direct = page && fromTip ? answerForPage(page, AI_RATE_LIMIT_REASON) : await withoutAi(AI_RATE_LIMIT_REASON);
      return saveDirect(direct.answer, direct.citations);
    }
    if (!(await allowCompanyAiCall(ctx.organizationId))) {
      const direct = page && fromTip ? answerForPage(page, AI_COMPANY_LIMIT_REASON) : await withoutAi(AI_COMPANY_LIMIT_REASON);
      return saveDirect(direct.answer, direct.citations);
    }

    // The server decides how much AI is needed: with Workflow sources a search answer (low effort), without a plain
    // answer (no extra reasoning). The person never picks a model.
    // Read tools for the answer (fas 1): only for a typed question, and only the ones the company's choices allow. A
    // summary is written from its draft and a tip's question is about the step, so neither gets tools.
    const alias = new AliasMap();
    // Förslag från chatten (AI-beslut 1 och 4) and up to five calls for a work request (AI-beslut 2), each under the
    // admin's own switch. The proposal tools only save a proposal; the person applies it with the ordinary tool.
    // De inbyggda agenterna (2026-11-21): an agent the company switched off takes its proposal tools away; its focus goes with the
    // company's memory, after the rules, as data.
    const agents = await companyAgents(ctx.organizationId, ctx.user.id);
    const proposalNames = (isSummary || fromTip || form ? [] : allowedProposalTools(chatProposalToolNames(sharingPolicy), (agentId) => agents.get(agentId) ?? null)) as ChatProposalTool[];
    // Färre verktyg per fråga (#62 etapp 4): what the company allows is decided as before; a question is SENT only the core, the open
    // page's and the words' tools, the proposal tools for a work request, and find_tools for the rest (lib/ai/tool-selection.ts).
    // Sök i egna äldre samtal (steg 5, 2026-12-13): last among the read tools, and only when the company shares earlier questions.
    // Kopplingarnas läsverktyg (HINTEGO ai Del 1): only the ones this person and this company may use, decided here for every answer;
    // what they show the person beside the answer is collected in `shown` and handed to the page with it, never stored.
    const connectorNames = isSummary || fromTip || form ? [] : await assistantConnectorTools(ctx);
    const shown = openShown();
    const allowedRead = isSummary || fromTip || form ? [] : [...assistantToolDefinitions(sharingPolicy), ...conversationSearchDefinitions(sharingPolicy), ...connectorToolDefinitions(connectorNames)];
    const allowedProposalDefinitions = proposalNames.map((name) => CHAT_PROPOSAL_DEFINITIONS[name]);
    const selection = allowedRead.length || allowedProposalDefinitions.length ? selectAssistantTools({
      read: allowedRead, proposals: allowedProposalDefinitions, question: message.content,
      recentUser: earlier.filter((item) => item.role === "USER").slice(0, 2).map((item) => item.content).reverse(),
      // The tools stay through the conversation (the provider's prompt cache): every earlier message of the person, oldest first.
      conversation: earlier.filter((item) => item.role === "USER").map((item) => item.content).reverse(),
      lastAnswer: earlier.find((item) => item.role === "ASSISTANT")?.content,
      view: at?.view, pageKind: page?.kind, workRequest: Boolean(actionPlan || assignment), image: Boolean(attached), assignment: assignment?.texts,
      // What the latest answer proposed, or what still waits: a message right after it is most often about it.
      after: conversationProposals.filter((item) => item.status === "PENDING" || (item.proposedByMessageId && item.proposedByMessageId === earlier.find((message) => message.role === "ASSISTANT")?.id))
        .slice(0, 3).map((item) => chatProposalSummary(item.kind, (item.payload ?? {}) as Record<string, unknown>)),
    }) : null;
    // Form mode: one tool only, propose_form – no read tools, so nothing of the company's work can be fetched into the answer.
    const toolDefinitions = form ? [FORM_AI_DEFINITION] : [...(selection ? selection.definitions : []), ...(web && !isSummary && !fromTip ? [WEB_SEARCH_DEFINITION] : [])];
    const focus = SYSTEM_AGENTS.filter((agent) => agent.kind === "proposal" && agents.get(agent.id)?.on && agents.get(agent.id)?.focus).map((agent) => `${agent.name}: ${focusInstruction(agents.get(agent.id)!.focus)}`).join("\n");
    // Flerstegskortet (#69, beslut 2026-12-11): an answer that is likely to build a card – and only that one – takes the larger model,
    // the work request's five calls and a longer tool loop. With a photo only when the larger model's card says Bilder.
    const lastAnswer = earlier.find((item) => item.role === "ASSISTANT")?.content;
    const cardLikely = !isSummary && !fromTip && !form && multiStepLikely({ question: assignment?.texts.join("\n") ?? message.content, cardOffered: Boolean(selection?.definitions.some((tool) => tool.name === "propose_card")), image: Boolean(attached) || Boolean(assignment?.photo), followUp: Boolean(followUpRules) || talk.aiAnswered, lastAnswer });
    const multiStep = cardLikely && (!attached || (await chatMediaStatus(ctx.organizationId, routeAiModel("WORKFLOW_PROPOSAL").model as AzureRouteModel)).images.ready);
    // Arbete i bakgrunden: a work request – also a short reply that goes on with one, and one with a photo (#71) – or a multi-step
    // question becomes a run when the company has it on. The run is started
    // and the answer is its id (the shape above); the work itself is done by the worker, as the person, round by round. Without the
    // switch, with web search or when the run may not start, the question is answered here as before; a full queue
    // or a run already going in the conversation is told in plain words.
    if (becomesRun({ backgroundRuns: background, workRequest: isWorkRequest(message.content) || Boolean(assignment), multiStep, form: Boolean(form), fromTip: Boolean(fromTip), summary: isSummary, web })) {
      const started = await startRunFromMessage(aiPerson, { conversationId: message.conversationId, messageId: message.id, ...(runPhoto ? { photo: runPhoto } : {}), photoKept: photoKept && Boolean(assignment?.photo) });
      if (started.ok) {
        const row = started.created ? null : await prisma.agentRun.findFirst({ where: { id: started.runId, organizationId: ctx.organizationId, ownerId: ctx.user.id }, select: { status: true } });
        return runAnswer({ id: started.runId, status: row?.status ?? "queued" }, !started.created);
      }
      if (afterFailedStart(started.code) === "reason") return saveDirect(started.reason, []);
    }
    const surface = multiStep ? "chat-card" : baseSurface;
    const maxCalls = assignmentCalls({ workRequest: isWorkRequest(message.content) || Boolean(assignment), multiStep, moreToolCalls: aiMay(sharingPolicy, "moreToolCalls"), base: ASSISTANT_MAX_TOOL_CALLS });
    // A refused proposal is corrected in the same answer, besides the calls (#71).
    const corrections = proposalNames.length ? ASSISTANT_MAX_CORRECTIONS : 0;
    // Konversationens anteckningar (#69, steg 2): what the person did with the earlier answers' proposals and what Godkänn created,
    // and the ids the earlier answers' tools found – sent only when the company shares Tidigare frågor i samma konversation.
    const sharesHistory = sharingPolicy.shareConversationHistory && !isSummary;
    const notes = sharesHistory ? conversationNotes(conversationProposals) : { byMessage: new Map<string, string[]>(), createdIds: [] };
    const knownIds = new Set<string>([...notes.createdIds, ...(sharesHistory ? earlier.flatMap((item) => historyRefs(item.citations)?.map((ref) => ref.id) ?? []) : [])]);
    const proposerOptions = { ctx, policy: sharingPolicy, conversationId: message.conversationId, runId: null as string | null, openTaskId: page?.taskId ?? at?.ids?.taskId ?? null,
      knownIds, userTexts: assignment ? [...assignment.texts].reverse() : [message.content], photoAvailable: Boolean(read.image) || (photoKept && Boolean(assignment?.photo)),
      // Ersätt bara vid ändring (2026-12-23): a proposal of the assignment that goes on is corrected; one from before it is another thing.
      assignmentSince: assignment?.continues ? message.conversation.messages.at(-1 - assignment.indexes[0]!)?.createdAt ?? null : null };
    // The draft the form question is about (the one open in the builder, or the one this conversation made), and the package's rules.
    const [formDraft, formSkill] = form ? await Promise.all([formAiDraftFor(ctx, { templateId: form.templateId, conversationId: message.conversationId }), readFormAiSkill()]) : [null, null];
    const formOptions = { ctx, conversationId: message.conversationId, runId: null as string | null, draft: formDraft ? { templateId: formDraft.templateId, draftRevision: formDraft.draftRevision } : null };
    const chatProposer = !form && proposalNames.length ? createChatProposer(proposerOptions) : null;
    const proposer = form ? createFormProposer(formOptions) : chatProposer;
    const allowedProposals: readonly string[] = form ? [FORM_AI_TOOL] : proposalNames;
    const toolRunner = toolDefinitions.length ? createAssistantToolRunner({ policy: sharingPolicy, alias, run: (name, input) => shown.run(() => runAsAi(aiPerson, () => runTool(name, input))), connectors: connectorNames, onStep: live?.onStep, maxCalls: form ? FORM_AI_MAX_TOOL_CALLS : maxCalls, maxCorrections: corrections, keepLastForProposal: Boolean(selection?.proposals) && (isWorkRequest(message.content) || Boolean(assignment)),
      ...(web ? { web: (query: string, turn: number) => searchWebForChat({ organizationId: ctx.organizationId, actorId: ctx.user.id, conversationId: message.conversationId, messageId: message.id, turn, query, signal: live?.signal }) } : {}), ...(form ? { readTools: false } : {}), ...(proposer ? { proposer: { allowed: allowedProposals, handle: proposer.handle } } : {}), ...(selection ? { deferred: selection.deferred } : {}),
      // The person's own earlier conversations: who is asking is read from the session inside (never an argument from the model).
      ...(allowedRead.length && conversationSearchAllowed(sharingPolicy) ? { conversations: (query: string) => runAsAi(aiPerson, () => searchMyConversations({ query, exceptConversationId: message.conversationId })) } : {}) }) : null;
    // One more turn for a find_tools call, which does not count against the person's limit (the runner keeps that).
    const loopCalls = toolRunner ? toolRunner.maxCalls + (selection?.deferred.length ? 1 : 0) + corrections : 0;
    // Everything the answer is built on is read side by side (2026-10-05: these reads ran one after another
    // before the model was even asked): the search, the memories, the work overview and the task the person has open.
    // A summary is written from its draft alone: no memory, no work overview and no earlier messages are sent.
    // Alias för grunduppgifter (2026-10-01): one map (above) for everything this answer sends; the answer is
    // restored. The work overview goes with a question about the person's own work as a whole – cheaper than several
    // tool calls; any other question leaves it out and fetches what it needs with the tools.
    // What the company allows, not only what this question was sent: the open record is read whichever tools the question got.
    const offered = (name: string) => allowedRead.some((tool) => tool.name === name);
    const openTaskId = toolRunner && offered("get_task") ? page?.taskId ?? at?.ids?.taskId ?? null : null;
    // The other record the page shows (#62): a quote, a project or a customer, in that order, when no task is open.
    const openRecord = toolRunner && !openTaskId && !isSummary && !fromTip ? openRecordTool(at, offered) : null;
    // Form mode sends nothing of this: no search, no memory, no work overview (only what the person sends, and the open draft).
    // An assignment that sets up machines (#71): the places and the machines are read here, side by side, instead of one model turn each.
    const beforehand = toolRunner && multiStep && setsUpMaintenance(assignment) ? (["list_maintenance_places", "list_maintenance_parts"] as const).filter(offered) : [];
    const [found, memory, work, openTask, openRecordText, fetched] = await Promise.all([
      shareSources && searchQuery && !form ? runAsAi(aiPerson, () => searchSources(searchQuery)) : Promise.resolve([]),
      isSummary || form ? Promise.resolve({ company: "", user: "" }) : readMemories(ctx.organizationId, ctx.user.id),
      sharesWork(sharingPolicy) && !isSummary && !fromTip && !form && isOwnWorkQuestion(message.content) ? runAsAi(aiPerson, () => workContext(alias)) : Promise.resolve(undefined),
      openTaskId && toolRunner ? toolRunner.preload("get_task", { taskId: openTaskId }) : Promise.resolve(null),
      openRecord && toolRunner ? toolRunner.preload(openRecord.tool, openRecord.input) : Promise.resolve(null),
      // 50: the most list_maintenance_parts takes (2026-12-23: with 60 the read was refused every time, and the answer made it again itself).
      Promise.all(beforehand.map(async (tool) => ({ tool, text: await toolRunner!.preload(tool, { limit: 50 }) }))),
    ]);
    const alreadyFetched = fetched.flatMap((item) => { const data = preloadedTask(item.text); return data ? [{ tool: item.tool, data }] : []; });
    const sources = assistantSources(found.filter((item) => sourceAllowed(sharingPolicy, item.resourceType)).map((item) => ({ ...item })));
    const currentTask = preloadedTask(openTask);
    const currentRecord = openRecord ? preloadedTask(openRecordText) : undefined;
    // Form mode has its tool, so it answers at the chat's own level (the model whose card says Bilder, lib/ai/chat-media-server.ts);
    // one of its turns may hold the whole form.
    // Routning (#62 etapp 4): a work request that may propose takes the proposal route; everything else the small model, as before.
    const taskKind = chatTaskKind({ question: message.content, hasTools: Boolean(toolRunner), hasSources: sources.length > 0, proposalsOffered: Boolean(selection?.proposals), fixed: Boolean(form || (attached && !multiStep) || isSummary || fromTip), multiStep });
    const policy = routeAiModel(taskKind);
    // A card's answer on the proposal route keeps within the assistant's own ceiling for a whole answer (outputPerTurnWithin).
    const routeLimits = assistantTaskLimits(taskKind);
    // #71: more calls do not make each turn shorter – the turns share the answer's ceiling, and the loop turns to the answer before
    // it is reached (tokenBudget below). Counted on the work request's five calls, as before.
    // 2026-12-23 ("Svaret blev för långt och avbröts" on one card of three): a turn keeps the route's own limit. Before, the answer's
    // ceiling was divided evenly between the turns (20 000 / 7 = 2 857 for a card), although most turns use a fraction of their share
    // and the one that writes the card – with its reasoning – needs more. The ceiling for the whole answer is the same as before and
    // is kept by the loop itself: it turns to the answer before the ceiling can be passed (tokenBudget below).
    const limits = form ? { ...routeLimits, maxOutputTokens: FORM_AI_MAX_OUTPUT_TOKENS } : routeLimits;
    const completeHistory = [...message.conversation.messages].reverse().map((item, index) => ({
      role: item.role,
      content: item.content,
      // Samma uppdrag (#71): what the person has said in the assignment goes along whole, however long the conversation gets.
      ...(assignment?.indexes.includes(index) ? { whole: true } : {}),
      // Kompakt historik (#62 etapp 4): the ids an earlier answer cited go along, never its source texts.
      ...(item.role === "ASSISTANT" && historyRefs(item.citations) ? { refs: historyRefs(item.citations) } : {}),
      // Konversationens anteckningar (#69): Godkänn, Avvisa and Ångra on this answer's proposals, with what was created.
      ...(item.role === "ASSISTANT" && notes.byMessage.get(item.id)?.length ? { notes: notes.byMessage.get(item.id) } : {}),
    }));
    // Older messages go in as their first line only (fewer tokens); the latest ones whole.
    const history = compactHistory(sharesHistory
      ? completeHistory
      : completeHistory.slice(-1));
    const estimatedInputTokens = estimateAssistantInputTokens([
      memory.company, memory.user,
      ...history.map((item) => item.content),
      ...sources.flatMap((source) => [source.title, source.description]),
      work ? JSON.stringify(work) : "", page ? JSON.stringify(page) : "", openTask ?? "", openRecordText ?? "", ...fetched.map((item) => item.text),
      toolDefinitions.length ? JSON.stringify(toolDefinitions) : "",
      // What find_tools may add during the answer: the largest tools it can load at once.
      selection?.deferred.length ? JSON.stringify([...selection.deferred].sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length).slice(0, FIND_TOOLS_MAX)) : "",
      // Form mode's instructions are the package's whole reference, and the open draft goes with every turn.
      formSkill ? formAiInstructions(formSkill) : "", formDraft ? JSON.stringify(formDraft) : "",
    ].join("\n")) + (attached?.image.tokens ?? 0) + assistantInstructionTokens();
    // With tools an answer takes up to one turn per call and a last one, and every turn sends the question and the
    // earlier results again: the run reserves for all of them (what is not used is released at the settlement).
    const turns = toolRunner ? loopCalls + 1 : 1;
    // In form mode the form the model wrote in one turn is input to the next.
    const toolOutputTokens = toolRunner ? loopCalls * (Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) + (form ? FORM_AI_MAX_OUTPUT_TOKENS : 0)) : 0;
    const inputTokenLimit = assistantInputTokenLimit({ estimatedTokens: estimatedInputTokens, minimumInputTokens: limits.minimumInputTokens, maxOutputTokensPerTurn: limits.maxOutputTokens, turns, toolOutputTokens });
    const maxOutputTokens = form ? limits.maxOutputTokens * turns : Math.min(limits.maxOutputTokens * turns, Math.max(agent?.limits.maxOutputTokens ?? 0, limits.maxOutputTokens));
    // The product owner sets the least an AI answer costs (2026-10-01); the run stores it.
    const { minimumCredits, fx, free, creditValueOre, policy: pricing } = await aiRunPricing(taskKind, ctx.organizationId);
    const quote = quoteAiRun({
      taskKind,
      policy: pricing,
      inputTokenLimit,
      maxOutputTokens,
      usdSekRateMicros: fx.usdSekRateMicros,
      minimumCredits,
      free,
      creditValueOre,
    });
    // A read: no wallet yet means a zero balance (2026-10-08); the reservation creates the wallet when credits are spent.
    const wallet = (await prisma.creditWallet.findUnique({ where: { organizationId: ctx.organizationId }, select: { balance: true } })) ?? { balance: 0 };
    // Without enough credits the person still gets the best direct answer, with the reason (2026-10-01: an error
    // message instead of an answer made the chat feel broken).
    if (wallet.balance < quote.reservedCredits) {
      const reason = `Företaget har för få AI-krediter för AI-modellen (minst ${quote.reservedCredits} krävs, ${wallet.balance} finns).`;
      const direct = page && fromTip ? answerForPage(page, reason) : await withoutAi(reason);
      return saveDirect(direct.answer, direct.citations);
    }

    const reserved = await reserveAiRun({
      organizationId: ctx.organizationId,
      subject: { type: "WORKFLOW_ASSISTANT", id: message.conversationId },
      actorId: ctx.user.id,
      agentId: "workflow-assistant",
      minimumCredits,
      free,
      creditValueOre,
      taskKind,
      policy: pricing,
      requestKey,
      surface,
      estimatedInputTokens,
      inputTokenLimit,
      maxOutputTokens,
      usdSekRateMicros: fx.usdSekRateMicros,
      fxSource: fx.source,
      fxEffectiveDate: fx.effectiveDate,
    });
    await markAiRunStarted(ctx.organizationId, reserved.run.id, ctx.user.id);
    proposerOptions.runId = reserved.run.id;
    formOptions.runId = reserved.run.id;
    // Proposals made before an answer failed are never offered: the person sees no answer to apply them from.
    const expireProposals = async () => {
      if (proposer?.created.length) await prisma.aiProposal.updateMany({ where: { id: { in: proposer.created.map((item) => item.id) }, organizationId: ctx.organizationId, status: "PENDING" }, data: { status: "EXPIRED" } });
      // What the failed answer's proposals had taken the place of waits again: the person never saw anything replace it.
      if (chatProposer?.replaced.length) await prisma.aiProposal.updateMany({ where: { id: { in: chatProposer.replaced }, organizationId: ctx.organizationId, status: "EXPIRED" }, data: { status: "PENDING" } });
    };
    // The exception: a form the server has already read and approved (lib/ai/form-ai.ts formProposalOutlives). Nothing is charged for it.
    const keptFormAnswer = () => saveDirect(FORM_AI_KEPT_ANSWER, [], undefined, proposer?.created ?? []);

    // Det som sägs ska vara gjort (2026-12-23): an answer that says a proposal waits for Godkänn, when this answer laid none and none
    // waits in the conversation, is not true. The model is told once and may lay it (the loop); what still says so gets the truth added.
    const waitedBefore = conversationProposals.some((item) => item.status === "PENDING");
    const saysProposedWithoutOne = (text: string) => Boolean(chatProposer) && !chatProposer!.created.length && !waitedBefore && claimsProposal(text);
    let providerResult;
    // Mätning (#62 etapp 4): when the answer started and when its first text reached the person.
    const startedAt = Date.now();
    const timing: { firstTextAt: number | null } = { firstTextAt: null };
    const measuredLive: AssistantLive | undefined = live ? { ...live, onText: (text: string) => { timing.firstTextAt ??= Date.now(); live.onText(text); } } : undefined;
    try {
      providerResult = form && formSkill && toolRunner ? await executeFormAssistant(await configuredAssistantProvider(ctx.organizationId), {
        ...(measuredLive ? { live: measuredLive } : {}),
        skill: formSkill,
        model: policy.model,
        reasoningEffort: policy.reasoningEffort,
        maxOutputTokens: limits.maxOutputTokens,
        organizationId: ctx.organizationId,
        actorId: ctx.user.id,
        history,
        draft: formDraft ? { templateId: formDraft.templateId, meta: formDraft.meta, document: formDraft.document } : null,
        alias,
        ...(attached ? { images: [attached.image.dataUrl] } : {}),
        tools: { definitions: toolDefinitions, maxToolCalls: toolRunner.maxCalls, callTool: toolRunner.callTool },
      }) : await executeWorkflowAssistant(await configuredAssistantProvider(ctx.organizationId), {
        ...(measuredLive ? { live: measuredLive } : {}),
        model: policy.model,
        reasoningEffort: multiStep ? CARD_REASONING_EFFORT : policy.reasoningEffort,
        maxOutputTokens: limits.maxOutputTokens,
        organizationId: ctx.organizationId,
        actorId: ctx.user.id,
        history,
        sources,
        memory: { company: [memory.company, focus].filter(Boolean).join("\n"), user: memory.user },
        workContext: work,
        currentTask,
        ...(currentRecord ? { currentRecord: { tool: openRecord!.tool, data: currentRecord } } : {}),
        ...(at ? { openPage: { view: at.view, ...(at.label ? { label: at.label } : {}), ...(at.ids ? { ids: at.ids } : {}) } } : {}),
        pageContext: page,
        ...(alreadyFetched.length ? { alreadyFetched } : {}),
        photoKept: proposerOptions.photoAvailable && !attached,
        notShared: [...(sharingPolicy.shareCustomers ? [] : ["kunder"]), ...(sharingPolicy.shareDocuments ? [] : ["dokument och bilagor"])],
        alias,
        ...(attached ? { images: [attached.image.dataUrl] } : {}),
        ...(toolRunner ? { tools: { definitions: toolDefinitions, maxToolCalls: loopCalls, shownCalls: toolRunner.maxCalls, callTool: toolRunner.callTool, citations: toolRunner.citations, moreTools: toolRunner.moreTools, proposalsAllowed: Boolean(selection?.proposals), verifyAnswer: (text: string) => saysProposedWithoutOne(text) ? NOTHING_PROPOSED : null, tokenBudget: { inputTokens: inputTokenLimit, outputTokens: maxOutputTokens, outputPerTurn: limits.maxOutputTokens, toolResultTokens: Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) },
          ...(multiStep ? { loopBudgetMs: CARD_LOOP_BUDGET_MS } : web || assignment ? { loopBudgetMs: WEB_LOOP_BUDGET_MS } : {}) } } : {}),
      });
      // Which tools the answer used and which knowledge pack it had (AI-planen 2.1, 2026-10-09), in the run's own log:
      // names, outcome and the version, never what was asked or found. Written for every answer, also without tool calls.
      // Mätning (#62 etapp 4): also turns, calls, the size of the tool definitions sent, cached tokens, the route and the first text.
      await prisma.aiRunEvent.create({ data: { runId: reserved.run.id, organizationId: ctx.organizationId, actorId: ctx.user.id, action: "tools_called", data: answerMeasurement({
        calls: toolRunner?.calls ?? [], definitions: toolDefinitions, loaded: toolRunner?.loadedNames() ?? [], deferredCount: selection?.deferred.length ?? 0,
        turns: "turns" in providerResult && typeof providerResult.turns === "number" ? providerResult.turns : undefined, usage: providerResult.usage,
        taskKind, model: pricing.model, startedAt, firstTextAt: timing.firstTextAt, finishedAt: Date.now(), knowledge: WORKFLOW_KNOWLEDGE_VERSION, historyMessages: history.length,
        // #69: a follow-up the rules handed over, the larger model for a card, and how many steps the card got – for the cost per card.
        followUp: Boolean(followUpRules), multiStep, cardSteps: ((proposer?.created.find((item) => item.kind === CARD_KIND)?.payload as { steps?: unknown[] } | undefined)?.steps ?? []).length,
      }) } });
    } catch (error) {
      // Why it failed, without any content: the error kind and our own short reason (2026-10-02: the cause was invisible).
      console.error(`${AI_NAME} provider failed`, error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "Unknown");
      // Avbrott (2026-10-24): the person stopped the answer or closed the chat. Nothing is settled – the reservation is
      // returned like after any provider error, and nothing of the half answer is saved.
      const aborted = Boolean(live?.signal?.aborted) || (error instanceof Error && /Abort/.test(error.name));
      const kept = formProposalOutlives({ form: Boolean(form), aborted, created: proposer?.created ?? [] });
      if (!kept) await expireProposals();
      await compensateFailedAiRun({
        organizationId: ctx.organizationId,
        runId: reserved.run.id,
        actorId: ctx.user.id,
        failureCode: aborted ? "CLIENT_ABORTED" : "PROVIDER_FAILED",
      });
      if (kept) return keptFormAnswer();
      if (aborted) throw new ApiError(409, "Svaret avbröts. Inget drogs för svaret.");
      // The company's own AI key said no (2026-11-27): its own reason, never a quiet move to Workflow's key.
      const ownKey = companyKeyErrorReason(error);
      if (ownKey) throw new ApiError(502, ownKey);
      // What the person can do something about (too long, the content filter, busy, slow), never the provider's own text (2026-12-08).
      throw new ApiError(502, `${providerFailureReason(error) ?? "AI-leverantören kunde inte slutföra svaret. Försök igen om en stund."} Inget drogs för svaret.`);
    }

    if (saysProposedWithoutOne(providerResult.answer)) providerResult = { ...providerResult, answer: `${providerResult.answer}\n\n${NOTHING_PROPOSED_NOTE}` };
    const citations = withWebSources<RuleCitation>(providerResult.citations, toolRunner?.webSources ?? []);
    let settled;
    try {
      settled = await settleAiRun({
        organizationId: ctx.organizationId,
        runId: reserved.run.id,
        actorId: ctx.user.id,
        providerResponseId: providerResult.providerResponseId,
        usage: providerResult.usage,
        assistantMessage: {
          conversationId: message.conversationId,
          content: providerResult.answer,
          // Verktygens fynd (#69, steg 2): after the cited sources, the kind and id of what the tools found without being cited –
          // never shown, only for the next turn's refs.
          citations: withFoundSources(citations, [...(toolRunner?.citations.values() ?? []), ...(chatProposer?.found ?? [])]),
          // The model that answered (on Azure the model behind the deployment), as the run records it.
          model: pricing.model,
        },
      });
    } catch {
      const kept = formProposalOutlives({ form: Boolean(form), aborted: false, created: proposer?.created ?? [] });
      if (!kept) await expireProposals();
      await compensateFailedAiRun({
        organizationId: ctx.organizationId,
        runId: reserved.run.id,
        actorId: ctx.user.id,
        failureCode: "SETTLEMENT_FAILED",
      });
      if (kept) return keptFormAnswer();
      throw new ApiError(502, "AI-svaret kunde inte sparas säkert. Inget drogs för svaret.");
    }

    if (cacheKey) storeCachedResult(cacheKey, providerResult.answer, policy.model);
    // The settled run's own message (saved atomically with the settlement), so the panel can show it without a reload.
    const assistantMessage = await prisma.aiMessage.findUnique({ where: { runId: settled.run.id }, select: { id: true, role: true, content: true, citations: true, model: true, createdAt: true } });
    // The answer's proposals belong to its message, so the conversation shows them again when it is opened.
    const proposals: { id: string; kind: string; status: string; payload: unknown; result?: unknown }[] = proposer?.created ?? [];
    if (proposals.length && assistantMessage) await prisma.aiProposal.updateMany({ where: { id: { in: proposals.map((item) => item.id) }, organizationId: ctx.organizationId }, data: { proposedByMessageId: assistantMessage.id } });
    // Auto is gone (#62, 2026-12-09): an older client's "auto" is read as the chat, and every change waits for Godkänn.
    return NextResponse.json({
      runId: settled.run.id,
      conversation,
      userMessage,
      // `shown`: what the connections' tools showed the person beside the answer (a table from another system, a try). Only in this
      // response: it is not part of the saved message, so it is gone when the conversation is opened again.
      message: { ...(assistantMessage ?? { id: settled.run.id, role: "ASSISTANT", content: providerResult.answer, model: pricing.model, createdAt: new Date() }), citations, proposals, ...(shown.shown.length ? { shown: shown.shown } : {}) },
      chargedCredits: settled.run.chargedCredits,
      // What is left, shown in the panel instead of only what the answer cost (2026-10-01).
      balance: (await prisma.creditWallet.findUnique({ where: { organizationId: ctx.organizationId }, select: { balance: true } }))?.balance ?? null,
      mode: "AI",
      reused: false,
      // Earlier proposals this answer's proposals took the place of: their cards on the screen stop offering Godkänn.
      ...(chatProposer?.replaced.length ? { closedProposals: chatProposer.replaced.map((id) => ({ id, status: "EXPIRED" })) } : {}),
    });
  } catch (error) {
    return failure(error);
  }
}

/**
 * Strömning till chatten (2026-10-24, svar 6): with ?stream=1 the answer is sent as it is written, as lines of JSON
 * (application/x-ndjson): {"type":"delta","text"} for each piece of the answer (real names already restored), {"type":"reset"} when
 * the model turned to a tool after all, {"type":"step","text"} when a tool starts, an empty line when it has been quiet for a while
 * (lib/ai/answer-stream.ts), and last {"type":"done","status","body"} with exactly what the plain call answers. The
 * checks, the reservation, the tool calls (run by the server) and the settlement are the same code as without streaming. When the
 * person closes the chat or presses Stoppa, the request's signal stops the provider and the reservation is returned.
 */
export async function POST(request: Request) {
  if (new URL(request.url).searchParams.get("stream") !== "1") return answer(request);
  const stream = answerStream(async (send) => {
    const response = await answer(request, { onText: (text) => send({ type: "delta", text }), onReset: () => send({ type: "reset" }), onStep: (text) => send({ type: "step", text }), signal: request.signal });
    let body: unknown;
    try { body = await response.json(); } catch { body = { error: "Svaret kunde inte läsas." }; }
    send({ type: "done", status: response.status, body });
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

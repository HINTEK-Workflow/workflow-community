// /api/ai/runs – the person's own runs in the chat (HINTEGO ai som agent, steg 1 och 2, 2026-12-13; docs/agent-design.md avsnitt 5).
// The panel reads a run here while it works and tells it what the person does. A run is started by the chat's entry
// (POST /api/ai/chat), never here.
//
//   GET  /api/ai/runs?id=<runId>&after=<N>            → 200 { run: RunView }
//   GET  /api/ai/runs?conversation=<id>&after=<N>     → 200 { run: RunView | null }   (the conversation's run that is not ended)
//        `after`: the number of the latest step the panel has read (RunView.lastSeq); only the steps after it are sent.
//        400 when neither or both of id and conversation are given; 404 for a run that is not the person's own in the company.
//   POST /api/ai/runs { id, action: "stop" | "answer" | "continue" | "end", text? }   → 200 { run: RunView }
//        stop: Stoppa. answer: `text` (1–2000 characters) is the answer to the run's question – or, to a run that works, a new
//        instruction it reads in its next round. continue: Fortsätt – more credits at the ceiling, or on without the proposals
//        that are not decided. end: Avsluta a run that waits.
//        400 for a body that does not fit; 404 for a run that is not the person's own; 409 with the reason when the run's state
//        does not allow the action (already ended, waiting for an answer and asked to continue, switched off for the company).
//
// RunView (lib/agent-runs/store.ts): id, conversationId, startMessageId, status (queued | running | waiting | done | failed |
// stopped), goal, plan [{ id, title, status }] | null, waitingFor ({ kind: "approval", proposalIds } | { kind: "question", text,
// options } | { kind: "credits" }) | null, chargedCredits, creditCap, left, draftText, message, doing, stopRequested, events
// [{ seq, action, data, createdAt }], lastSeq, messages [{ id, role, content, citations, model, createdAt, proposals
// [{ id, kind, status, payload, result }] }], createdAt, finishedAt.
//
// Only the person's own session: a key, an app, an agent and the AI's own tools are refused (and the route is on the block list,
// lib/tools/blocked.ts). Every read and every action is for the session's person in the session's company; another's run is 404.
// Reading notes that the panel has the run in view, which decides whether a notice is sent (lib/agent-runs/notice.ts).
import { NextResponse } from "next/server";
import { currentPrincipal } from "@/lib/integrations/principal";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { parseRunQuery, runActionSchema } from "@/lib/agent-runs/requests";
import { activeRunForConversation, answerRun, continueRun, endRun, readRun, stopRun, wakeAgentRunWorker, type RunActionResult } from "@/lib/agent-runs/start-from-message";

export const dynamic = "force-dynamic";

const NOT_FOUND = "Arbetet finns inte.";

/** The session's person. A run is the person's own: never read or steered through a key, an app, an agent or the AI's tools. */
async function person() {
  if (currentPrincipal()) throw new ApiError(403, "Ett arbete i bakgrunden läses och styrs av personen själv i Workflow.");
  const ctx = await context();
  if (ctx.integration) throw new ApiError(403, "Ett arbete i bakgrunden läses och styrs av personen själv i Workflow.");
  return { organizationId: ctx.organizationId, userId: ctx.user.id };
}

export async function GET(request: Request) {
  try {
    const who = await person();
    const query = parseRunQuery(new URL(request.url).searchParams);
    if (!query) throw new ApiError(400, "Ange id eller conversation.");
    const run = query.by === "id" ? await readRun(who, query.id, query.after) : await activeRunForConversation(who, query.conversationId, query.after);
    if (query.by === "id" && !run) throw new ApiError(404, NOT_FOUND);
    // A run that is queued is taken at once when the panel asks (the worker otherwise looks every fifteen seconds).
    if (run?.status === "queued") wakeAgentRunWorker();
    return NextResponse.json({ run }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const who = await person();
    const parsed = runActionSchema.safeParse(await body(request));
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Begäran stämmer inte.");
    const input = parsed.data;
    // Another's run, or one in another company, is not there at all – before anything is tried on it.
    if (!(await readRun(who, input.id, 2_147_483_647))) throw new ApiError(404, NOT_FOUND);
    let result: RunActionResult;
    if (input.action === "stop") result = await stopRun(who, input.id);
    else if (input.action === "answer") result = await answerRun(who, input.id, input.text);
    else if (input.action === "continue") result = await continueRun(who, input.id);
    else result = await endRun(who, input.id);
    if (!result.ok) throw new ApiError(409, result.reason);
    const run = await readRun(who, input.id, 2_147_483_647);
    if (!run) throw new ApiError(404, NOT_FOUND);
    return NextResponse.json({ run }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

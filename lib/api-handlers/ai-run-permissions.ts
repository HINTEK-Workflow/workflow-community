// /api/ai/run-permissions – the person's own Tillåt alltid, Fråga, Blockera (HINTEGO ai som agent, steg 3, 2026-12-13;
// docs/agent-design.md avsnitt 7).
//
//   GET  /api/ai/run-permissions → 200 { permissions: { kinds, tools }, rows: [{ type, key, label, always, reason }], labels, companyAllows, background }
//   POST /api/ai/run-permissions { type: "kind" | "tool", key, choice: "always" | "ask" | "block" } → the same as GET
//        400 for a body that does not fit, a kind or tool that is not a row, and Tillåt alltid on a row that cannot have it.
//
// Only the person's own session, for the session's person in the session's company: a key, an app, an agent and the AI's own tools
// are refused, and the route is on the block list (lib/tools/blocked.ts) – the agent can never change what it is allowed to do.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentPrincipal } from "@/lib/integrations/principal";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { RUN_CHOICE_LABEL, RUN_CHOICES, runPermissionRow, withRunChoice } from "@/lib/agent-runs/permissions";
import { readPersonRunPermissions, runPermissionsView, savePersonRunPermissions } from "@/lib/agent-runs/permissions-server";
import { AI_NAME } from "@/lib/ai/assistant-name";

export const dynamic = "force-dynamic";

const REFUSAL = `Vad ${AI_NAME} får göra utan att fråga väljer personen själv i Workflow.`;
const changeSchema = z.object({ type: z.enum(["kind", "tool"]), key: z.string().trim().min(1).max(64), choice: z.enum(RUN_CHOICES) }).strict();

async function person() {
  if (currentPrincipal()) throw new ApiError(403, REFUSAL);
  const ctx = await context();
  if (ctx.integration) throw new ApiError(403, REFUSAL);
  return { organizationId: ctx.organizationId, userId: ctx.user.id };
}

export async function GET() {
  try {
    return NextResponse.json(await runPermissionsView(await person()), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const who = await person();
    const parsed = changeSchema.safeParse(await body(request));
    if (!parsed.success) throw new ApiError(400, "Valet stämmer inte.");
    const row = runPermissionRow(parsed.data.type, parsed.data.key);
    if (!row) throw new ApiError(400, "Den sortens ändring finns inte.");
    const next = withRunChoice(await readPersonRunPermissions(who), parsed.data);
    if (!next) throw new ApiError(400, `${row.label} kan inte stå på Tillåt alltid. ${row.reason ?? ""}`.trim());
    await savePersonRunPermissions(who, next);
    await prisma.administrationEvent.create({ data: { organizationId: who.organizationId, actorId: who.userId, action: "agent_settings",
      detail: `Valde ${RUN_CHOICE_LABEL[parsed.data.choice]} för ${row.label} (${row.key}) i sina egna val för ${AI_NAME}.`.slice(0, 500) } }).catch(() => undefined);
    return NextResponse.json(await runPermissionsView(who), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

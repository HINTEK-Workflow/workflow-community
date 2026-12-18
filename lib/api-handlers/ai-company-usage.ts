import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { publicInstance } from "@/lib/instance";
import { ApiError, body, checkOrigin, context, failure } from "@/lib/kfid/server";
import { companyAiUsage } from "@/lib/ai/usage-server";
import { setCompanyWeeklyQuota } from "@/lib/ai/weekly-quota-server";
import { getStoredAiSharingPolicy, setAiPausedByOperator } from "@/lib/ai/sharing-policy";
import { AI_NAME } from "@/lib/ai/assistant-name";

export const dynamic = "force-dynamic";

async function superadmin() {
  const ctx = await context();
  if (ctx.user.role !== "SUPERADMIN") throw new ApiError(403, "Bara installationens administratör kan göra det.");
  return ctx;
}
const companyId = z.string().min(1).max(100);

/** Workflow AI för företaget is Cloud's (2026-12-08): Community has no operator who switches a company's AI off. */
const pauseOffered = () => !publicInstance().community;

/**
 * Workflow AI per kundföretag (2026-11-21): the superadmin sees a company's weekly quota (what it comes from and the cost),
 * this week's use and the last weeks as metadata – answers and shares, never a question, an answer or who asked. In Cloud also whether
 * Workflow has switched the company's AI off (2026-12-08) – a setting, never the company's data.
 */
export async function GET(request: Request) {
  try {
    const ctx = await superadmin();
    const organizationId = companyId.parse(new URL(request.url).searchParams.get("organizationId"));
    if (!(await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } }))) throw new ApiError(404, "Företaget finns inte.");
    const [usage, policy] = await Promise.all([
      companyAiUsage(organizationId, { userId: ctx.user.id, kind: "superadmin" }),
      getStoredAiSharingPolicy(organizationId),
    ]);
    return NextResponse.json({ usage, ownQuotaKr: policy.weeklyQuotaKr ?? null, ...(pauseOffered() ? { paused: Boolean(policy.pausedByOperator) } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_quota"), organizationId: companyId, quotaKr: z.number().int().min(0).max(10_000).nullable() }).strict(),
  z.object({ action: z.literal("set_paused"), organizationId: companyId, paused: z.boolean() }).strict(),
]);

/**
 * A company's own weekly quota in kr (null: the installation's rule again), or – in Cloud – Workflow AI för företaget switched off or on
 * (2026-12-08). Only the superadmin, with the session and the page's own origin; each change is logged in the company's history.
 */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await superadmin();
    const input = inputSchema.parse(await body(request));
    if (!(await prisma.organization.findUnique({ where: { id: input.organizationId }, select: { id: true } }))) throw new ApiError(404, "Företaget finns inte.");
    if (input.action === "set_paused") {
      if (!pauseOffered()) throw new ApiError(404, "Det finns inte i den här installationen.");
      const before = Boolean((await getStoredAiSharingPolicy(input.organizationId)).pausedByOperator);
      if (before !== input.paused) {
        await setAiPausedByOperator(input.organizationId, input.paused);
        await prisma.administrationEvent.create({ data: { actorId: ctx.user.id, organizationId: input.organizationId, action: input.paused ? "ai_operator_paused" : "ai_operator_resumed",
          detail: input.paused ? `${publicInstance().operator} stängde av ${AI_NAME} för företaget.` : `${publicInstance().operator} slog på ${AI_NAME} för företaget igen. Företagets egna AI-val gäller.` } });
      }
      return NextResponse.json({ usage: await companyAiUsage(input.organizationId, { userId: ctx.user.id, kind: "superadmin" }), paused: input.paused });
    }
    await setCompanyWeeklyQuota(input.organizationId, input.quotaKr);
    await prisma.administrationEvent.create({ data: { actorId: ctx.user.id, organizationId: input.organizationId, action: "ai_week_quota_set",
      detail: input.quotaKr === null ? `Veckokvoten för ${AI_NAME} följer abonnemanget igen.` : `Egen veckokvot för ${AI_NAME}: ${input.quotaKr} kr.` } });
    return NextResponse.json({ usage: await companyAiUsage(input.organizationId, { userId: ctx.user.id, kind: "superadmin" }), ownQuotaKr: input.quotaKr });
  } catch (error) {
    return failure(error);
  }
}
